import { recordAuditAs } from "./audit";
import { unsubscribeUser } from "./changelogSubscribers";
import { db } from "./db";
import { emailEnabled, emailTimestamp, escapeHtml, plainSubject, sendEmail } from "./mail";
import { isPrimaryOwner } from "./primary-owner";
import { copyUserName } from "./userNames";
import { workspaceBranding } from "./workspace";

export const DELETED_NAME = "Deleted user";

const lockOwnerRole = db.query("SELECT id FROM roles WHERE key = 'owner' FOR NO KEY UPDATE");
const lockWorkspace = db.query("SELECT id FROM workspace WHERE id = 1 FOR UPDATE");
const lockPerson = db.query<{ id: number; name: string; email: string | null; suspended: number }>(
  "SELECT id, name, email, suspended FROM users WHERE id = ? AND kind = 'person' FOR UPDATE",
);
const isActiveOwner = db.query<{ owner: boolean }>(
  `SELECT EXISTS (
     SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ? AND r.key = 'owner'
   ) AS owner`,
);
const lockActiveOwners = db.query<{ id: number }>(
  `SELECT u.id FROM users u
   JOIN user_roles ur ON ur.user_id = u.id
   JOIN roles r ON r.id = ur.role_id
   WHERE r.key = 'owner' AND u.suspended = 0
   ORDER BY u.id
   FOR UPDATE OF u`,
);
const deletePerson = db.query("DELETE FROM users WHERE id = ?");

export type DeletionResult =
  | { status: "deleted"; name: string; email: string }
  | { status: "missing" }
  | { status: "primary_owner" }
  | { status: "last_owner" };

export async function deleteOwnAccount(userId: number): Promise<DeletionResult> {
  return db.transaction(async (): Promise<DeletionResult> => {
    await lockOwnerRole.run();
    await lockWorkspace.run();
    const person = await lockPerson.get(userId);
    if (!person) return { status: "missing" };
    if (await isPrimaryOwner(userId)) return { status: "primary_owner" };
    if ((await isActiveOwner.get(userId))?.owner && !person.suspended) {
      const owners = await lockActiveOwners.all();
      if (owners.length <= 1) return { status: "last_owner" };
    }
    await recordAuditAs(
      { id: userId, name: person.name },
      "user.self_deleted",
      `${person.name} deleted their account`,
    );
    await copyUserName(userId, person.name, DELETED_NAME);
    await unsubscribeUser(userId);
    await deletePerson.run(userId);
    return { status: "deleted", name: person.name, email: person.email ?? "" };
  });
}

export async function sendAccountDeletedEmail(
  to: string,
  now = new Date(),
): Promise<{ sent: boolean; error?: string }> {
  if (!to || !(await emailEnabled())) return { sent: false };
  const site = plainSubject((await workspaceBranding()).name) || "UserCue";
  return sendEmail({
    to,
    subject: `Your ${site} account was deleted`,
    html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:440px;margin:0 auto;padding:32px 8px;color:#18181b">
  <p style="font-size:16px;font-weight:600;margin:0 0 8px">Your account was deleted</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 12px">
    Your ${escapeHtml(site)} account was deleted on ${emailTimestamp(now)}. You've been signed out everywhere, and your posts and comments now show as ${DELETED_NAME}.
  </p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0">
    If this wasn't you, contact the team that runs ${escapeHtml(site)} straight away.
  </p>
</div>`,
  });
}
