import { AUTH_PROVIDER_META, type AuthProviderId } from "@usercue/shared";
import { db } from "./db";
import { currentKey, decryptWith, encryptWith, keySource } from "./secret";

export type SettingsPage =
  | "notifications"
  | "integrations"
  | "project-management"
  | "auth"
  | "captchas"
  | "security";

export interface CipherColumn {
  table:
    | "workspace"
    | "inbound_settings"
    | "oauth_providers"
    | "webhooks"
    | "users"
    | "pm_connection"
    | "app_sign_in";
  key: "id" | "provider";
  column: string;
  name: string;
  unit?: readonly [string, string];
  page: SettingsPage;
}

const workspace = (column: string, name: string, page: SettingsPage): CipherColumn => ({
  table: "workspace",
  key: "id",
  column,
  name,
  page,
});

export const CIPHER_COLUMNS: readonly CipherColumn[] = [
  workspace("postbound_key_cipher", "Postbound API key", "notifications"),
  workspace("smtp_pass_cipher", "SMTP password", "notifications"),
  workspace("slack_webhook_cipher", "Slack webhook", "notifications"),
  workspace("slack_changelog_cipher", "Slack changelog webhook", "notifications"),
  workspace("discord_webhook_cipher", "Discord webhook", "notifications"),
  workspace("discord_changelog_cipher", "Discord changelog webhook", "notifications"),
  workspace("teams_webhook_cipher", "Teams webhook", "notifications"),
  workspace("teams_changelog_cipher", "Teams changelog webhook", "notifications"),
  workspace("inbound_secret_cipher", "Email in signing secret", "integrations"),
  workspace("ai_key_cipher", "AI assist API key", "integrations"),
  workspace("github_token_cipher", "GitHub token", "integrations"),
  workspace("github_webhook_secret_cipher", "GitHub webhook secret", "integrations"),
  workspace("recaptcha_secret_cipher", "reCAPTCHA secret key", "captchas"),
  workspace("hcaptcha_secret_cipher", "hCaptcha secret key", "captchas"),
  workspace("discord_bot_cipher", "Discord bot token", "integrations"),
  workspace("linear_api_key_cipher", "Linear API key", "integrations"),
  workspace("linear_webhook_secret_cipher", "Linear webhook signing secret", "integrations"),
  workspace("jira_api_token_cipher", "Jira API token", "integrations"),
  workspace("jira_webhook_secret_cipher", "Jira webhook secret", "integrations"),
  {
    table: "pm_connection",
    key: "id",
    column: "secret_cipher",
    name: "Project management key",
    page: "project-management",
  },
  {
    table: "app_sign_in",
    key: "id",
    column: "secret_cipher",
    name: "Sign in from your app secret",
    page: "auth",
  },
  {
    table: "inbound_settings",
    key: "id",
    column: "imap_pass_cipher",
    name: "IMAP password",
    page: "integrations",
  },
  {
    table: "oauth_providers",
    key: "provider",
    column: "secret_cipher",
    name: "sign-in secret",
    page: "auth",
  },
  {
    table: "webhooks",
    key: "id",
    column: "url_cipher",
    name: "Webhook URL",
    unit: ["webhook", "webhooks"],
    page: "integrations",
  },
  {
    table: "webhooks",
    key: "id",
    column: "secret_cipher",
    name: "Webhook signing secret",
    unit: ["webhook", "webhooks"],
    page: "integrations",
  },
  {
    table: "users",
    key: "id",
    column: "totp_secret_cipher",
    name: "Two-factor",
    unit: ["account", "accounts"],
    page: "security",
  },
  {
    table: "users",
    key: "id",
    column: "totp_pending_cipher",
    name: "Two-factor setup in progress",
    unit: ["account", "accounts"],
    page: "security",
  },
];

export interface SavedCipher {
  column: CipherColumn;
  key: string | number;
  value: string;
}

export interface SecretGroup {
  name: string;
  page: SettingsPage;
  count: number;
  text: string;
}

export function settingName(column: CipherColumn, key: string | number): string {
  if (column.table !== "oauth_providers") return column.name;
  const label = AUTH_PROVIDER_META[key as AuthProviderId]?.label ?? String(key);
  return `${label} ${column.name}`;
}

export async function readCiphers(lock = false): Promise<SavedCipher[]> {
  const found: SavedCipher[] = [];
  for (const column of CIPHER_COLUMNS) {
    const rows = await db
      .query<{ key: string | number; value: string }>(
        `SELECT ${column.key} AS key, ${column.column} AS value FROM ${column.table}
         WHERE ${column.column} <> '' ORDER BY ${column.key}${lock ? " FOR UPDATE" : ""}`,
      )
      .all();
    for (const row of rows) found.push({ column, key: row.key, value: row.value });
  }
  return found;
}

export function canRead(value: string, key: Buffer = currentKey()): boolean {
  try {
    decryptWith(key, value);
    return true;
  } catch {
    return false;
  }
}

export function groupSecrets(items: SavedCipher[]): SecretGroup[] {
  const groups = new Map<string, SecretGroup>();
  for (const item of items) {
    const name = settingName(item.column, item.key);
    const group = groups.get(name) ?? { name, page: item.column.page, count: 0, text: name };
    group.count += 1;
    const unit = item.column.unit;
    if (unit) group.text = `${name} for ${group.count} ${group.count === 1 ? unit[0] : unit[1]}`;
    groups.set(name, group);
  }
  return [...groups.values()];
}

export async function unreadableSecrets(): Promise<SavedCipher[]> {
  return (await readCiphers()).filter((item) => !canRead(item.value));
}

const listText = (groups: SecretGroup[]) => groups.map((group) => group.text).join(", ");

export function unreadableMessage(groups: SecretGroup[]): string {
  return `Can't read ${listText(groups)}. The key in ${keySource()} has changed since they were saved. Restore the old key, or save them again.`;
}

export async function warnUnreadableSecrets(): Promise<void> {
  try {
    const groups = groupSecrets(await unreadableSecrets());
    if (groups.length === 0) return;
    const people = groups.some((group) => group.page === "security")
      ? " People whose two-factor can't be read need to set it up again."
      : "";
    console.warn(
      `Warning: can't read these saved settings: ${listText(groups)}. SECRET_KEY or DATA_DIR/.secret has changed since they were saved. Restore the old key, or save those settings again.${people}`,
    );
  } catch (error) {
    console.warn("Could not check saved settings against the encryption key:", error);
  }
}

export class UnreadableSecretsError extends Error {
  constructor(readonly groups: SecretGroup[]) {
    super(`Can't read ${listText(groups)} with the current key.`);
    this.name = "UnreadableSecretsError";
  }
}

export async function rotateSecrets(from: Buffer, to: Buffer): Promise<SecretGroup[]> {
  return db.transaction(async () => {
    const saved = await readCiphers(true);
    const unreadable = saved.filter((item) => !canRead(item.value, from));
    if (unreadable.length > 0) throw new UnreadableSecretsError(groupSecrets(unreadable));
    for (const { column, key, value } of saved) {
      await db
        .query(
          `UPDATE ${column.table} SET ${column.column} = ? WHERE ${column.key} = ? AND ${column.column} = ?`,
        )
        .run(encryptWith(to, decryptWith(from, value)), key, value);
    }
    return groupSecrets(saved);
  });
}
