import { recordAuditAs } from "./audit";
import { db } from "./db";
import { withinPlanLimit } from "./entitlements";
import { jobOrigin } from "./origin";
import { completeReset, createResetToken, lookupReset, RESET_TTL } from "./password-reset";
import { memberRoleId, ownerRoleId, parsePermissions, setUserRoles, userRoleIds } from "./roles";
import { turnOffTwoFactor } from "./two-factor";
import { oauthOnly } from "./workspace";

export interface AdminIo {
  out(line: string): void;
  err(line: string): void;
  secret(prompt: string): Promise<string>;
}

interface Person {
  id: number;
  name: string;
  email: string | null;
  suspended: number;
  totp_enabled: number;
  has_password: boolean;
  passkeys: number;
  roles: string;
  permissions: string;
  owner: boolean;
}

const CONSOLE = { id: null, name: "Server console" };
const LIST_LIMIT = 50;

const personColumns = `
  u.id, u.name, u.email, u.suspended, u.totp_enabled, u.password_hash <> '' AS has_password,
  (SELECT COUNT(*)::int FROM passkeys p WHERE p.user_id = u.id) AS passkeys,
  COALESCE((
    SELECT string_agg(r.name, ', ' ORDER BY r.position, r.id)
    FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id
  ), '') AS roles,
  COALESCE((
    SELECT jsonb_agg(DISTINCT perm)
    FROM user_roles ur JOIN roles r ON r.id = ur.role_id
    CROSS JOIN LATERAL jsonb_array_elements_text(r.permissions::jsonb) AS perm
    WHERE ur.user_id = u.id
  ), '[]'::jsonb)::text AS permissions,
  EXISTS (
    SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = u.id AND r.key = 'owner'
  ) AS owner`;

const byEmail = db.query<Person>(
  `SELECT ${personColumns} FROM users u WHERE lower(u.email) = ? AND u.kind = 'person'`,
);
const byId = db.query<Person>(
  `SELECT ${personColumns} FROM users u WHERE u.id = ? AND u.kind = 'person'`,
);
const search = db.query<Person>(
  `SELECT ${personColumns} FROM users u
   WHERE u.kind = 'person'
     AND (?::text = '' OR u.name ILIKE '%' || ? || '%' OR COALESCE(u.email, '') ILIKE '%' || ? || '%')
   ORDER BY owner DESC, u.id
   LIMIT ?`,
);
const activeOwners = db.query<{ n: number }>(
  `SELECT COUNT(DISTINCT u.id)::int AS n FROM users u
   JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
   WHERE r.key = 'owner' AND u.suspended = 0 AND u.kind = 'person'`,
);
const endSessions = db.query("DELETE FROM sessions WHERE user_id = ?");
const removePasskeys = db.query("DELETE FROM passkeys WHERE user_id = ?");
const setSuspended = db.query("UPDATE users SET suspended = ? WHERE id = ?");

const HELP = `UserCue admin commands

  usercue users [search]                 List accounts, or find them by name or email
  usercue reset-password <who>           Print a one-time link to choose a new password
  usercue reset-password <who> --set     Type a new password here instead
  usercue 2fa off <who>                  Turn off two-factor and remove passkeys
  usercue sessions end <who>             Sign someone out everywhere
  usercue owner add <who>                Make someone an owner
  usercue suspend <who>                  Suspend an account and sign it out
  usercue unsuspend <who>                Lift a suspension

<who> is an email address or an account number from "usercue users".
Every change is recorded in Settings > Audit log as "Server console".`;

function label(person: Person) {
  return person.email ? `${person.name} <${person.email}>` : person.name;
}

function describe(person: Person) {
  const notes = [
    person.roles || "no role",
    person.suspended ? "suspended" : "",
    person.has_password ? "" : "no password",
    person.totp_enabled ? "two-factor on" : "",
    person.passkeys ? `${person.passkeys} passkey${person.passkeys === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return `#${person.id}  ${label(person)}  (${notes.join(", ")})`;
}

async function findPerson(who: string | undefined): Promise<Person | string> {
  const target = who?.trim() ?? "";
  if (!target) return "Say who: an email address or an account number from usercue users.";
  const id = /^#?\d+$/.test(target) ? Number(target.replace("#", "")) : null;
  const person =
    id !== null && Number.isSafeInteger(id)
      ? await byId.get(id)
      : await byEmail.get(target.toLowerCase());
  return person ?? `No account found for ${target}. Run usercue users to see who's here.`;
}

async function listUsers(io: AdminIo, term: string) {
  const people = await search.all(term, term, term, LIST_LIMIT + 1);
  if (!people.length) {
    io.out(term ? `No accounts match ${term}.` : "No accounts yet.");
    return 0;
  }
  for (const person of people.slice(0, LIST_LIMIT)) io.out(describe(person));
  if (people.length > LIST_LIMIT) {
    io.out(`Showing the first ${LIST_LIMIT}. Add a search to narrow it down.`);
  }
  return 0;
}

async function askPassword(io: AdminIo): Promise<string | null> {
  const first = await io.secret("New password: ");
  if (first.length < 8 || first.length > 200) {
    io.err("Use between 8 and 200 characters.");
    return null;
  }
  const again = await io.secret("Type it again: ");
  if (again !== first) {
    io.err("The two passwords don't match. Nothing was changed.");
    return null;
  }
  return first;
}

async function resetPassword(io: AdminIo, person: Person, set: boolean) {
  if (person.suspended) {
    io.err(`${label(person)} is suspended. Run usercue unsuspend ${person.id} first.`);
    return 1;
  }
  if (await oauthOnly()) {
    io.err(
      "This site only allows sign-in with GitHub, Google, Discord, Roblox or Microsoft, so passwords aren't used.",
    );
    return 1;
  }
  if (set) {
    const password = await askPassword(io);
    if (!password) return 1;
    const token = await createResetToken(person.id, null, RESET_TTL, true);
    const reset = await lookupReset(token);
    if (!reset || !(await completeReset(reset.id, await Bun.password.hash(password)))) {
      io.err("Could not save the new password. Nothing was changed.");
      return 1;
    }
    await recordAuditAs(CONSOLE, "user.updated", `Set a new password for ${person.name}`);
    io.out(`Saved a new password for ${label(person)}.`);
    io.out("They've been signed out everywhere, and any passkeys were removed.");
    return 0;
  }
  const token = await createResetToken(person.id, null, RESET_TTL, true);
  const origin = jobOrigin();
  await recordAuditAs(
    CONSOLE,
    "user.reset_link",
    `Created a password reset link for ${person.name}`,
  );
  io.out(`Reset link for ${label(person)}. It works once, within an hour:`);
  io.out("");
  io.out(`  ${origin}/reset-password/${token}`);
  io.out("");
  if (!origin) {
    io.out("PUBLIC_URL isn't set, so put your site's address in front of that link.");
  }
  io.out("Choosing a new password signs them out everywhere and removes their passkeys.");
  if (person.totp_enabled) {
    io.out(
      `Two-factor stays on. If they've lost their authenticator, also run usercue 2fa off ${person.id}`,
    );
  }
  return 0;
}

async function twoFactorOff(io: AdminIo, person: Person) {
  if (!person.totp_enabled && !person.passkeys) {
    io.out(`${label(person)} doesn't have two-factor or passkeys. Nothing to do.`);
    return 0;
  }
  await db.transaction(async () => {
    await turnOffTwoFactor(person.id);
    await removePasskeys.run(person.id);
  });
  await recordAuditAs(CONSOLE, "user.two_factor", `Turned off two-factor for ${person.name}`);
  io.out(
    `Turned off two-factor for ${label(person)} and removed their recovery codes and passkeys.`,
  );
  io.out("They can sign in with their password, then set two-factor up again in Account.");
  return 0;
}

async function signOut(io: AdminIo, person: Person) {
  const ended = (await endSessions.run(person.id)).changes;
  await recordAuditAs(CONSOLE, "user.updated", `Signed ${person.name} out everywhere`);
  io.out(`Signed ${label(person)} out of ${ended} ${ended === 1 ? "session" : "sessions"}.`);
  return 0;
}

async function addOwner(io: AdminIo, person: Person) {
  if (person.owner) {
    io.out(`${label(person)} is already an owner.`);
    return 0;
  }
  if (person.suspended) {
    io.err(`${label(person)} is suspended. Run usercue unsuspend ${person.id} first.`);
    return 1;
  }
  const ownerId = await ownerRoleId();
  const memberId = await memberRoleId();
  const kept = (await userRoleIds(person.id)).filter((roleId) => roleId !== memberId);
  const addsSeat = !parsePermissions(person.permissions).includes("dashboard");
  const outcome = await withinPlanLimit("staffSeats", addsSeat ? 1 : 0, () =>
    setUserRoles(person.id, [...kept, ownerId]),
  );
  if ("blocked" in outcome) {
    io.err(outcome.blocked.error);
    return 1;
  }
  await recordAuditAs(CONSOLE, "staff.promoted", `Made ${person.name} an owner`);
  io.out(`${label(person)} is now an owner.`);
  return 0;
}

async function suspend(io: AdminIo, person: Person, suspended: boolean) {
  if (Boolean(person.suspended) === suspended) {
    io.out(`${label(person)} is already ${suspended ? "suspended" : "active"}.`);
    return 0;
  }
  if (suspended && person.owner && ((await activeOwners.get())?.n ?? 0) <= 1) {
    io.err(`${label(person)} is the only active owner. Make someone else an owner first.`);
    return 1;
  }
  await db.transaction(async () => {
    await setSuspended.run(suspended ? 1 : 0, person.id);
    if (suspended) await endSessions.run(person.id);
  });
  await recordAuditAs(
    CONSOLE,
    "user.updated",
    `Updated ${person.name}: ${suspended ? "suspended" : "unsuspended"}`,
  );
  io.out(`${label(person)} is ${suspended ? "suspended and signed out" : "no longer suspended"}.`);
  return 0;
}

export async function runAdmin(args: string[], io: AdminIo): Promise<number> {
  const [command = "help", ...rest] = args;
  const flags = rest.filter((arg) => arg.startsWith("--"));
  const words = rest.filter((arg) => !arg.startsWith("--"));
  const unknownFlag = flags.find((flag) => !(command === "reset-password" && flag === "--set"));
  if (unknownFlag) {
    io.err(`${unknownFlag} isn't an option for ${command}. Run usercue help.`);
    return 64;
  }

  const withPerson = async (who: string | undefined, run: (person: Person) => Promise<number>) => {
    const person = await findPerson(who);
    if (typeof person === "string") {
      io.err(person);
      return 1;
    }
    return run(person);
  };

  switch (command) {
    case "help":
    case "--help":
    case "-h":
      io.out(HELP);
      return 0;
    case "users":
      return listUsers(io, words.join(" ").trim());
    case "reset-password":
      return withPerson(words[0], (person) => resetPassword(io, person, flags.includes("--set")));
    case "2fa":
      if (words[0] !== "off") break;
      return withPerson(words[1], (person) => twoFactorOff(io, person));
    case "sessions":
      if (words[0] !== "end") break;
      return withPerson(words[1], (person) => signOut(io, person));
    case "owner":
      if (words[0] !== "add") break;
      return withPerson(words[1], (person) => addOwner(io, person));
    case "suspend":
      return withPerson(words[0], (person) => suspend(io, person, true));
    case "unsuspend":
      return withPerson(words[0], (person) => suspend(io, person, false));
  }
  io.err(`Unknown command: ${args.join(" ")}`);
  io.err("");
  io.err(HELP);
  return 64;
}
