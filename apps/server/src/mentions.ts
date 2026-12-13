import { LIMITS, parseMentionIds, parseRoleMentionIds, stripHtml } from "@usercue/shared";
import { db } from "./db";
import { addNotification } from "./inbox";
import { sendMentionEmail } from "./mail";
import { emailKindEnabled, sendNotice } from "./mailpolicy";
import { emailOrigin } from "./origin";
import { unsubscribeLinks } from "./unsubscribe";
import { userCanViewPost } from "./visibility";

const findUser = db.query<{ id: number; email: string | null }>(
  "SELECT id, CASE WHEN email_updates = 1 THEN email END AS email FROM users WHERE id = ? AND suspended = 0 AND kind = 'person'",
);
const findRole = db.query<{ id: number; name: string }>("SELECT id, name FROM roles WHERE id = ?");
const listRoleMembers = db.query<{ id: number; email: string | null }>(
  "SELECT id, CASE WHEN email_updates = 1 THEN email END AS email FROM users WHERE id IN (SELECT user_id FROM user_roles WHERE role_id = ?) AND suspended = 0 AND kind = 'person' ORDER BY id LIMIT 200",
);
const findAvatar = db.query<{ avatar_url: string | null }>(
  "SELECT avatar_url FROM users WHERE id = ?",
);

const WINDOW_MS = 60_000;
const MAX_EMAILS_PER_COMMENT = 25;

function createLimiter(max: number) {
  const recent = new Map<number, number[]>();
  return (userId: number): boolean => {
    const now = Date.now();
    const prior = (recent.get(userId) ?? []).filter((at) => now - at < WINDOW_MS);
    if (prior.length >= max) {
      recent.set(userId, prior);
      return false;
    }
    prior.push(now);
    recent.set(userId, prior);
    if (recent.size > 2_000) {
      for (const [id, times] of recent) {
        const live = times.filter((at) => now - at < WINDOW_MS);
        if (live.length) recent.set(id, live);
        else recent.delete(id);
      }
    }
    return true;
  };
}

const allowEmail = createLimiter(3);
const allowNotification = createLimiter(30);

interface Recipient {
  email: string | null;
  roleName: string;
}

interface MentionOptions {
  html: string;
  origin: string;
  path: string;
  commentId: number;
  title: string;
  authorName: string;
  authorId: number | null;
  authorStaff: boolean;
  alreadyMentioned?: string[];
}

export async function notifyMentions(options: MentionOptions): Promise<void> {
  try {
    await deliver(options);
  } catch (err) {
    console.error("mention delivery failed", err instanceof Error ? err.message : err);
  }
}

async function deliver(options: MentionOptions): Promise<void> {
  if (!options.path.startsWith("/")) return;

  const earlier = options.alreadyMentioned ?? [];
  const skipUsers = new Set(earlier.flatMap((html) => parseMentionIds(html)));
  const skipRoles = new Set(earlier.flatMap((html) => parseRoleMentionIds(html)));
  const userIds = parseMentionIds(options.html)
    .filter((id) => id !== options.authorId)
    .slice(0, LIMITS.mentions)
    .filter((id) => !skipUsers.has(id));
  const roleIds = options.authorStaff
    ? parseRoleMentionIds(options.html)
        .slice(0, LIMITS.roleMentions)
        .filter((id) => !skipRoles.has(id))
    : [];
  if (!userIds.length && !roleIds.length) return;

  const recipients = new Map<number, Recipient>();
  for (const id of userIds) {
    const person = await findUser.get(id);
    if (person) recipients.set(person.id, { email: person.email, roleName: "" });
  }
  for (const roleId of roleIds) {
    const role = await findRole.get(roleId);
    if (!role) continue;
    for (const member of await listRoleMembers.all(roleId)) {
      if (member.id === options.authorId || recipients.has(member.id)) continue;
      recipients.set(member.id, { email: member.email, roleName: role.name });
    }
  }
  const postMatch = /^\/post\/(\d{1,10})(?:[/?#]|$)/.exec(options.path);
  if (postMatch) {
    const postId = Number(postMatch[1]);
    for (const userId of [...recipients.keys()]) {
      if (!(await userCanViewPost(userId, postId))) recipients.delete(userId);
    }
  }
  if (!recipients.size) return;

  const target = `${options.path}#comment-${options.commentId}`;
  const excerpt = stripHtml(options.html).slice(0, 140);
  const avatar =
    options.authorId === null ? "" : ((await findAvatar.get(options.authorId))?.avatar_url ?? "");

  for (const [userId, recipient] of recipients) {
    if (!allowNotification(userId)) continue;
    await addNotification({
      userId,
      kind: recipient.roleName ? "role" : "mention",
      actorId: options.authorId,
      actorName: options.authorName,
      actorAvatar: avatar,
      roleName: recipient.roleName,
      title: options.title,
      excerpt,
      path: target,
    });
  }

  const origin = emailOrigin(options.origin);
  if (!origin || !(await emailKindEnabled("mention"))) return;
  const url = `${origin}${target}`;
  let sent = 0;
  for (const [userId, recipient] of recipients) {
    if (sent >= MAX_EMAILS_PER_COMMENT) break;
    if (!recipient.email || !allowEmail(userId)) continue;
    sent += 1;
    const email = recipient.email;
    await sendNotice({
      kind: "mention",
      userId,
      item: { title: options.title, url, note: `${options.authorName} mentioned you` },
      send: () =>
        sendMentionEmail({
          to: email,
          authorName: options.authorName,
          title: options.title,
          url,
          accountUrl: `${origin}/account`,
          unsubscribe: unsubscribeLinks(origin, userId, "updates"),
        }),
    });
  }
}
