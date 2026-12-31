import type { BoardVisibility } from "@usercue/shared";

export interface ConfirmRequest {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
}

export interface PendingConfirm extends ConfirmRequest {
  resolve: (ok: boolean) => void;
}

type Listener = (request: PendingConfirm | null) => void;

let listener: Listener | null = null;

export function onConfirmRequest(next: Listener) {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}

export function confirmChange(request: ConfirmRequest | null): Promise<boolean> {
  if (!request) return Promise.resolve(true);
  if (!listener) return Promise.resolve(false);
  const notify = listener;
  return new Promise((resolve) => {
    let settled = false;
    notify({
      ...request,
      resolve: (ok) => {
        if (settled) return;
        settled = true;
        notify(null);
        resolve(ok);
      },
    });
  });
}

export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function people(count: number) {
  return count === 1 ? "1 person" : `${count} people`;
}

export function guestFeedbackChange(allow: boolean): ConfirmRequest | null {
  if (allow) return null;
  return {
    title: "Turn off guest posting?",
    body: "People who aren't signed in won't be able to post, comment or vote until you turn it back on.",
    action: "Turn off",
  };
}

export function changelogChange(publish: boolean): ConfirmRequest | null {
  if (publish) return null;
  return {
    title: "Hide the changelog?",
    body: "Visitors won't see your updates or the RSS feed until you publish it again. Nothing is deleted.",
    action: "Hide changelog",
  };
}

export function roadmapChange(show: boolean): ConfirmRequest | null {
  if (show) return null;
  return {
    title: "Hide the roadmap?",
    body: "Visitors won't see the roadmap page or its links until you show it again. Suggestions and their statuses stay public.",
    action: "Hide roadmap",
  };
}

export function passwordSignInChange(oauthOnly: boolean): ConfirmRequest | null {
  if (!oauthOnly) return null;
  return {
    title: "Turn off password sign-in?",
    body: "Email and password sign-in stops for everyone, including staff and you. Check your own account is linked to a sign-in method first.",
    action: "Turn off passwords",
    danger: true,
  };
}

export function isLastSignInMethod(
  oauthOnly: boolean,
  providers: { id: string; enabled: boolean }[],
  id: string,
): boolean {
  if (!oauthOnly) return false;
  const others = providers.filter((provider) => provider.enabled && provider.id !== id);
  return providers.some((provider) => provider.id === id && provider.enabled) && !others.length;
}

const LAST_METHOD =
  " Password sign-in is off and this is the last sign-in method, so nobody, including you, will be able to sign in.";

export function providerChange(
  label: string,
  wasEnabled: boolean,
  enabled: boolean,
  last: boolean,
): ConfirmRequest | null {
  if (!wasEnabled || enabled) return null;
  return {
    title: `Turn off ${label} sign-in?`,
    body: `People who sign in with ${label} won't be able to until you turn it back on.${last ? LAST_METHOD : ""}`,
    action: "Turn off",
    danger: last,
  };
}

export function providerRemoval(label: string, last: boolean): ConfirmRequest {
  return {
    title: `Remove ${label}?`,
    body: `People who sign in with ${label} won't be able to, and its stored secret is deleted. You'll need the client secret again to add it back.${last ? LAST_METHOD : ""}`,
    action: `Remove ${label}`,
    danger: true,
  };
}

export function appSignInChange(enabled: boolean): ConfirmRequest | null {
  if (enabled) return null;
  return {
    title: "Turn off sign-in from your app?",
    body: "People who come from your app won't be signed in here until you turn it back on. Their accounts stay.",
    action: "Turn off",
  };
}

export function trustEmailsChange(trust: boolean): ConfirmRequest | null {
  if (!trust) return null;
  return {
    title: "Trust email addresses from your app?",
    body: "Anyone whose email from your app matches an account here is linked to it and signed in straight away. Links made while this is on stay if you turn it off later.",
    action: "Trust emails",
    danger: true,
  };
}

export const REPLACE_SIGNING_SECRET: ConfirmRequest = {
  title: "Replace the signing secret?",
  body: "Tokens signed with the old secret stop working straight away. Put the new secret on your server.",
  action: "Replace secret",
  danger: true,
};

const VISIBILITY_RANK: Record<BoardVisibility, number> = { public: 0, members: 1, roles: 2 };

export function boardAccessChange(
  board: string,
  from: { visibility: BoardVisibility; roleIds: number[] },
  to: { visibility: BoardVisibility; roleIds: number[] },
  roleName: (id: number) => string,
): ConfirmRequest | null {
  const title = `Limit who can see ${board}?`;
  const action = "Limit access";
  const staff = " Staff with dashboard access still see it.";
  const allowed = listNames(to.roleIds.map(roleName));
  if (from.visibility === "roles" && to.visibility === "roles") {
    const removed = from.roleIds.filter((id) => !to.roleIds.includes(id));
    if (!removed.length) return null;
    const names = listNames(removed.map(roleName));
    return {
      title,
      body: `People with the ${names} ${removed.length === 1 ? "role" : "roles"} won't see ${board} or its posts any more, unless another of their roles is still allowed.${staff}`,
      action,
    };
  }
  if (VISIBILITY_RANK[to.visibility] <= VISIBILITY_RANK[from.visibility]) return null;
  if (to.visibility === "members") {
    return {
      title,
      body: `Guests won't see ${board} or its posts any more. Only people who are signed in will.`,
      action,
    };
  }
  return {
    title,
    body: `Only people with the ${allowed} ${to.roleIds.length === 1 ? "role" : "roles"} will see ${board} and its posts. Everyone else, including guests, loses access.${staff}`,
    action,
  };
}

export function permissionRemoval(
  role: { name: string; userCount: number },
  before: string[],
  after: string[],
  label: (permission: string) => string,
): ConfirmRequest | null {
  const removed = before.filter((permission) => !after.includes(permission));
  if (!removed.length || role.userCount === 0) return null;
  return {
    title: `Take ${listNames(removed.map(label))} away from ${role.name}?`,
    body: `${people(role.userCount)} with the ${role.name} role ${role.userCount === 1 ? "loses" : "lose"} it straight away, unless another of their roles gives it to them.`,
    action: "Remove permission",
  };
}

export function userRoleRemoval(
  person: string,
  before: number[],
  after: number[],
  roleName: (id: number) => string,
): ConfirmRequest | null {
  const removed = before.filter((id) => !after.includes(id));
  if (!removed.length) return null;
  const names = listNames(removed.map(roleName));
  return {
    title: `Remove the ${names} ${removed.length === 1 ? "role" : "roles"} from ${person}?`,
    body: `${person} loses anything ${removed.length === 1 ? "that role lets" : "those roles let"} them do straight away.`,
    action: removed.length === 1 ? "Remove role" : "Remove roles",
  };
}

export function suspendChange(person: string, suspend: boolean): ConfirmRequest | null {
  if (!suspend) return null;
  return {
    title: `Suspend ${person}?`,
    body: `${person} is signed out and can't post, comment or vote until you restore them.`,
    action: "Suspend",
    danger: true,
  };
}

export function warningRemoval(person: string): ConfirmRequest {
  return {
    title: `Remove this warning from ${person}?`,
    body: `It is taken off ${person}'s warning history. The message they already received stays in their Messages.`,
    action: "Remove warning",
    danger: true,
  };
}

export function userDeletion(person: string): ConfirmRequest {
  return {
    title: `Delete ${person}'s account?`,
    body: `${person} is signed out and their account is deleted. This can't be undone.`,
    action: "Delete account",
    danger: true,
  };
}

export function twoFactorChange(require: boolean): ConfirmRequest | null {
  if (!require) return null;
  return {
    title: "Require two-factor for staff?",
    body: "Staff who sign in with a password and haven't set up two-factor can't open the dashboard until they do.",
    action: "Require two-factor",
  };
}

export function extraConfirmationChange(label: string, on: boolean): ConfirmRequest | null {
  if (on) return null;
  return {
    title: "Stop asking staff to confirm?",
    body: `Staff with permission can go ahead with ${label.toLowerCase()} without entering their password or a code.`,
    action: "Stop asking",
  };
}

export function primaryOwnerChange(owner: string): ConfirmRequest {
  return {
    title: `Make ${owner} the primary owner?`,
    body: `You stay an owner, but only ${owner} can hand primary ownership back to you.`,
    action: "Transfer",
    danger: true,
  };
}

export function emailDeliveryChange(
  service: string,
  wasEnabled: boolean,
  enabled: boolean,
): ConfirmRequest | null {
  if (!wasEnabled || enabled) return null;
  return {
    title: `Stop sending email with ${service}?`,
    body: `Invites, password reset links, digests and alerts won't go out through ${service} until you turn it back on.`,
    action: "Stop sending",
  };
}

export function emailProviderSwitch(
  current: string | null,
  next: string,
  replaced: string | null,
): ConfirmRequest | null {
  if (!current || current === next) return null;
  const stops =
    replaced === current
      ? `These settings replace the ${current} ones, and email goes out through ${next}.`
      : `${current} stops sending email. Its settings stay saved, so you can switch back.`;
  const replaces =
    replaced && replaced !== current ? ` These settings replace the saved ${replaced} ones.` : "";
  return {
    title: `Send email with ${next} instead?`,
    body: `${stops}${replaces}`,
    action: "Switch",
  };
}

export function smtpSaveChange(
  name: string,
  saved: string | null,
  sending: string | null,
  enabled: boolean,
): ConfirmRequest | null {
  const replaced = saved && saved !== name ? saved : null;
  if (enabled) return emailProviderSwitch(sending, name, replaced) ?? smtpReplacement(replaced);
  if (!sending || sending !== saved) return smtpReplacement(replaced);
  if (!replaced) return emailDeliveryChange(name, true, false);
  return {
    title: `Stop sending email with ${replaced}?`,
    body: `These ${name} settings replace the ${replaced} ones. Invites, password reset links, digests and alerts won't go out until you turn sending back on.`,
    action: "Stop sending",
  };
}

function smtpReplacement(replaced: string | null): ConfirmRequest | null {
  if (!replaced) return null;
  return {
    title: `Replace the ${replaced} settings?`,
    body: `Only one SMTP service can be saved at a time, so these settings replace the saved ${replaced} ones. You'll need the ${replaced} password again to switch back.`,
    action: "Replace",
  };
}

export function autoArchiveChange(days: number, currentDays: number): ConfirmRequest | null {
  if (days <= 0 || (currentDays > 0 && days >= currentDays)) return null;
  return {
    title: "Archive finished suggestions?",
    body: `Suggestions that have been complete or closed for ${days} ${days === 1 ? "day" : "days"} or more leave the boards and roadmap within the hour. Staff can bring them back one at a time from Archived.`,
    action: "Archive",
    danger: true,
  };
}
