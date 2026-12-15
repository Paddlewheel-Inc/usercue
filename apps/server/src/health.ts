import {
  AUTH_PROVIDER_META,
  AUTH_PROVIDERS,
  CAPTCHA_PROVIDER_LABELS,
  PM_PROVIDER_LABELS,
} from "@usercue/shared";
import { captchaSettings } from "./captcha";
import { db } from "./db";
import { env } from "./env";
import { mailboxSnapshot } from "./imapPoll";
import { inboundActivity } from "./inbound";
import { emailTestActivity } from "./mail";
import { pmConnection } from "./pm";
import {
  canRead,
  groupSecrets,
  readCiphers,
  type SavedCipher,
  type SettingsPage,
  unreadableMessage,
} from "./savedSecrets";
import { keySource } from "./secret";
import { smtpPasswordSource } from "./smtp";
import { trackerSettings } from "./trackers";
import { listWebhooks } from "./webhooks";
import { getWorkspace } from "./workspace";

export type HealthStatus = "ok" | "off" | "problem";

export interface HealthCheck {
  id: string;
  group: string;
  label: string;
  status: HealthStatus;
  detail: string;
  at: number | null;
  href: string | null;
  test: "email" | "imap" | "webhook" | "project-management" | "linear" | "jira" | null;
  webhookId: number | null;
}

type SecretState = "empty" | "saved" | "unreadable";

const pageHref = (page: SettingsPage) => `/admin/settings/${page}`;

const listProviders = db.query<{ provider: string; client_id: string; enabled: number }>(
  "SELECT provider, client_id, enabled FROM oauth_providers ORDER BY provider",
);

export async function healthReport(): Promise<HealthCheck[]> {
  const saved = await readCiphers();
  const unreadable = saved.filter((item) => !canRead(item.value));
  const bad = new Set(unreadable.map(id));
  const present = new Set(saved.map(id));
  const secret = (table: string, column: string, key: string | number = 1): SecretState => {
    const name = `${table}.${column}.${key}`;
    if (!present.has(name)) return "empty";
    return bad.has(name) ? "unreadable" : "saved";
  };
  const workspaceSecret = (column: string) => secret("workspace", column);

  const workspace = await getWorkspace();
  const checks: HealthCheck[] = [];
  const add = (
    check: Omit<HealthCheck, "at" | "test" | "webhookId" | "href"> &
      Partial<Pick<HealthCheck, "at" | "test" | "webhookId">> & {
        page?: SettingsPage | null;
      },
  ) => {
    const { page, ...rest } = check;
    checks.push({
      at: null,
      test: null,
      webhookId: null,
      ...rest,
      href: page ? pageHref(page) : null,
    });
  };
  const unreadableText = (name: string) =>
    `The saved ${name} can't be read because the encryption key changed. Save it again.`;

  const groups = groupSecrets(unreadable);
  add({
    id: "key",
    group: "Encryption",
    label: "Encryption key",
    status: groups.length ? "problem" : "ok",
    detail: groups.length
      ? unreadableMessage(groups)
      : saved.length
        ? `All ${saved.length} saved ${saved.length === 1 ? "secret" : "secrets"} can be read. The key comes from ${keySource()}.`
        : `No saved secrets yet. The key comes from ${keySource()}.`,
    page: groups.find((group) => group.page !== "security")?.page ?? null,
  });

  const lastTest = emailTestActivity();
  const testNote = lastTest
    ? ` Last test ${lastTest.ok ? "worked" : `failed: ${lastTest.message}`}`
    : "";
  if (workspace.postbound_enabled === 1) {
    const key = workspaceSecret("postbound_key_cipher");
    const hasKey = key === "saved" || (key === "empty" && Boolean(env.postboundApiKey));
    const from = workspace.postbound_from || env.postboundFrom;
    add({
      id: "email-out",
      group: "Email",
      label: "Outgoing email",
      ...(key === "unreadable"
        ? { status: "problem", detail: unreadableText("Postbound API key") }
        : !hasKey || !from
          ? {
              status: "problem",
              detail: "Postbound is turned on, but the API key or sender address is missing.",
            }
          : { status: "ok", detail: `Sending with Postbound from ${from}.${testNote}` }),
      page: "notifications",
      test: "email",
      at: lastTest?.at ?? null,
    });
  } else if (workspace.smtp_enabled === 1) {
    const host = (workspace.smtp_host || env.smtpHost).trim();
    const from = (workspace.smtp_from || env.smtpFrom).trim();
    const pass =
      smtpPasswordSource(workspace) === "saved" ? workspaceSecret("smtp_pass_cipher") : "saved";
    add({
      id: "email-out",
      group: "Email",
      label: "Outgoing email",
      ...(pass === "unreadable"
        ? { status: "problem", detail: unreadableText("SMTP password") }
        : !host || !from
          ? {
              status: "problem",
              detail: "SMTP is turned on, but the server or sender address is missing.",
            }
          : { status: "ok", detail: `Sending with SMTP through ${host}.${testNote}` }),
      page: "notifications",
      test: "email",
      at: lastTest?.at ?? null,
    });
  } else {
    add({
      id: "email-out",
      group: "Email",
      label: "Outgoing email",
      status: "off",
      detail: "Email is turned off. Set up SMTP or Postbound to send invites and updates.",
      page: "notifications",
    });
  }

  const mailbox = await mailboxSnapshot();
  const inboundSecretState = workspaceSecret("inbound_secret_cipher");
  if (workspace.inbound_enabled === 1) {
    const activity = inboundActivity();
    add({
      id: "email-in-postbound",
      group: "Email",
      label: "Email in (Postbound)",
      ...(inboundSecretState === "unreadable"
        ? { status: "problem", detail: unreadableText("email in signing secret") }
        : inboundSecretState === "empty"
          ? { status: "problem", detail: "Email in is turned on, but there's no signing secret." }
          : activity && !activity.ok
            ? { status: "problem", detail: `Last email failed: ${activity.message}` }
            : {
                status: "ok",
                detail: activity ? `Last email: ${activity.message}` : "Waiting for email.",
              }),
      at: activity?.at ?? null,
      page: "integrations",
    });
  }
  if (mailbox.enabled) {
    const pass = secret("inbound_settings", "imap_pass_cipher");
    add({
      id: "email-in-imap",
      group: "Email",
      label: "Email in (IMAP)",
      ...(pass === "unreadable"
        ? { status: "problem", detail: unreadableText("IMAP password") }
        : mailbox.last && !mailbox.last.ok
          ? { status: "problem", detail: `Last check failed: ${mailbox.last.message}` }
          : {
              status: "ok",
              detail: mailbox.last
                ? `Checking ${mailbox.user} on ${mailbox.host}.`
                : `Checking ${mailbox.user} on ${mailbox.host}. Not checked yet.`,
            }),
      at: mailbox.last?.at ?? null,
      page: "integrations",
      test: "imap",
    });
  }
  if (workspace.inbound_enabled !== 1 && !mailbox.enabled) {
    add({
      id: "email-in",
      group: "Email",
      label: "Email in",
      status: "off",
      detail: "Turn on email in to make suggestions from emails.",
      page: "integrations",
    });
  }

  const providers = (await listProviders.all()).filter((row) => row.enabled === 1);
  for (const id of AUTH_PROVIDERS) {
    const row = providers.find((item) => item.provider === id);
    if (!row) continue;
    const label = AUTH_PROVIDER_META[id].label;
    const state = secret("oauth_providers", "secret_cipher", id);
    add({
      id: `sign-in-${id}`,
      group: "Sign-in",
      label: `${label} sign-in`,
      ...(state === "unreadable"
        ? { status: "problem", detail: unreadableText(`${label} client secret`) }
        : state === "empty" || !row.client_id
          ? { status: "problem", detail: "The client ID or secret is missing." }
          : { status: "ok", detail: "Turned on." }),
      page: "auth",
    });
  }
  if (providers.length === 0) {
    add({
      id: "sign-in",
      group: "Sign-in",
      label: "Sign-in providers",
      status: "off",
      detail: "Only email and password sign-in is on.",
      page: "auth",
    });
  }

  const token = workspaceSecret("github_token_cipher");
  const hook = workspaceSecret("github_webhook_secret_cipher");
  add({
    id: "github",
    group: "Integrations",
    label: "GitHub",
    ...(token === "unreadable"
      ? { status: "problem", detail: unreadableText("GitHub token") }
      : hook === "unreadable"
        ? { status: "problem", detail: unreadableText("GitHub webhook secret") }
        : token === "saved"
          ? {
              status: "ok",
              detail:
                hook === "saved" ? "Token and webhook secret saved." : "Token saved. No webhook.",
            }
          : hook === "saved"
            ? { status: "ok", detail: "Webhook secret saved. No token, so only public repos." }
            : { status: "off", detail: "No GitHub token saved." }),
    page: "integrations",
  });

  const webhooks = await listWebhooks();
  for (const row of webhooks) {
    const url = secret("webhooks", "url_cipher", row.id);
    const signing = secret("webhooks", "secret_cipher", row.id);
    add({
      id: `webhook-${row.id}`,
      group: "Integrations",
      label: `Webhook “${row.name}”`,
      ...(url === "unreadable" || signing === "unreadable"
        ? {
            status: "problem",
            detail: `The saved ${url === "unreadable" ? "URL" : "signing secret"} can't be read because the encryption key changed. Remove this webhook and add it again.`,
          }
        : row.enabled !== 1
          ? { status: "off", detail: "Turned off." }
          : row.last_delivery_at === null
            ? { status: "ok", detail: "No deliveries yet." }
            : row.last_error
              ? {
                  status: "problem",
                  detail: `Last delivery failed${row.last_status ? ` (${row.last_status})` : ""}: ${row.last_error}`,
                }
              : {
                  status: "ok",
                  detail: `Last delivery worked${row.last_status ? ` (${row.last_status})` : ""}.`,
                }),
      at: row.last_delivery_at,
      page: "integrations",
      test: url === "unreadable" || signing === "unreadable" ? null : "webhook",
      webhookId: row.id,
    });
  }
  if (webhooks.length === 0) {
    add({
      id: "webhooks",
      group: "Integrations",
      label: "Webhooks",
      status: "off",
      detail: "No webhooks added.",
      page: "integrations",
    });
  }

  const chats = [
    { id: "slack", label: "Slack", enabled: workspace.slack_enabled },
    { id: "discord", label: "Discord", enabled: workspace.discord_enabled },
    { id: "teams", label: "Teams", enabled: workspace.teams_enabled },
  ] as const;
  for (const chat of chats) {
    const main = workspaceSecret(`${chat.id}_webhook_cipher`);
    const changelog = workspaceSecret(`${chat.id}_changelog_cipher`);
    add({
      id: `chat-${chat.id}`,
      group: "Integrations",
      label: chat.label,
      ...(chat.enabled !== 1
        ? { status: "off", detail: "Turned off." }
        : main === "unreadable"
          ? { status: "problem", detail: unreadableText(`${chat.label} webhook URL`) }
          : changelog === "unreadable"
            ? { status: "problem", detail: unreadableText(`${chat.label} changelog webhook URL`) }
            : main === "empty"
              ? { status: "problem", detail: "Turned on, but there's no webhook URL." }
              : { status: "ok", detail: "Posting to your channel." }),
      page: "notifications",
    });
  }

  const pm = await pmConnection();
  const pmSecret = secret("pm_connection", "secret_cipher");
  const pmLabel = pm ? PM_PROVIDER_LABELS[pm.provider] : "";
  add({
    id: "project-management",
    group: "Integrations",
    label: "Project management",
    ...(!pm
      ? { status: "off", detail: "Not connected." }
      : !pm.enabled
        ? { status: "off", detail: `${pmLabel} is connected but turned off.` }
        : pmSecret === "unreadable"
          ? { status: "problem", detail: unreadableText(`${pmLabel} credentials`) }
          : pmSecret === "empty"
            ? { status: "problem", detail: `Turned on, but there are no ${pmLabel} credentials.` }
            : pm.lastError
              ? { status: "problem", detail: `Last card update failed: ${pm.lastError}` }
              : { status: "ok", detail: `Connected to ${pmLabel}.` }),
    at: pm?.enabled && pm.lastError ? pm.lastErrorAt : null,
    page: "project-management",
    test: pm?.enabled && pmSecret === "saved" ? "project-management" : null,
  });

  const trackers = await trackerSettings();
  const linearKey = workspaceSecret("linear_api_key_cipher");
  const linearHook = workspaceSecret("linear_webhook_secret_cipher");
  const linearOn = linearKey === "saved" || trackers.linear.usesProjectManagementKey;
  add({
    id: "linear-issues",
    group: "Integrations",
    label: "Linear issue links",
    ...(linearKey === "unreadable"
      ? { status: "problem", detail: unreadableText("Linear API key") }
      : linearHook === "unreadable"
        ? { status: "problem", detail: unreadableText("Linear webhook signing secret") }
        : !linearOn
          ? { status: "off", detail: "Not connected." }
          : {
              status: "ok",
              detail: trackers.linear.usesProjectManagementKey
                ? "Connected with the project management key."
                : "Connected.",
            }),
    page: "integrations",
    test: linearOn ? "linear" : null,
  });

  const jiraToken = workspaceSecret("jira_api_token_cipher");
  const jiraHook = workspaceSecret("jira_webhook_secret_cipher");
  const jiraAccount = Boolean(trackers.jira.site && trackers.jira.email);
  const jiraOn = (jiraToken === "saved" && jiraAccount) || trackers.jira.usesProjectManagementToken;
  add({
    id: "jira-issues",
    group: "Integrations",
    label: "Jira issue links",
    ...(jiraToken === "unreadable"
      ? { status: "problem", detail: unreadableText("Jira API token") }
      : jiraHook === "unreadable"
        ? { status: "problem", detail: unreadableText("Jira webhook secret") }
        : jiraToken === "saved" && !jiraAccount
          ? { status: "problem", detail: "Add the Jira site and email to finish connecting." }
          : !jiraOn
            ? { status: "off", detail: "Not connected." }
            : {
                status: "ok",
                detail: trackers.jira.usesProjectManagementToken
                  ? "Connected with the project management token."
                  : "Connected.",
              }),
    page: "integrations",
    test: jiraOn ? "jira" : null,
  });

  const aiKey = workspaceSecret("ai_key_cipher");
  add({
    id: "ai",
    group: "Integrations",
    label: "AI assist",
    ...(workspace.ai_enabled !== 1
      ? { status: "off", detail: "Turned off." }
      : aiKey === "unreadable"
        ? { status: "problem", detail: unreadableText("AI assist API key") }
        : !workspace.ai_base_url || !workspace.ai_model
          ? { status: "problem", detail: "Turned on, but the base URL or model is missing." }
          : { status: "ok", detail: `Using ${workspace.ai_model}.` }),
    page: "integrations",
  });

  const captcha = await captchaSettings();
  const recaptcha = workspaceSecret("recaptcha_secret_cipher");
  const hcaptcha = workspaceSecret("hcaptcha_secret_cipher");
  const actions = Object.entries(captcha.actions)
    .filter(([, on]) => on)
    .map(([action]) => action);
  add({
    id: "captcha",
    group: "Security",
    label: "Captcha",
    ...(recaptcha === "unreadable"
      ? { status: "problem", detail: unreadableText("reCAPTCHA secret key") }
      : hcaptcha === "unreadable"
        ? { status: "problem", detail: unreadableText("hCaptcha secret key") }
        : !captcha.provider && env.captchaProvider
          ? {
              status: "problem",
              detail: `CAPTCHA_PROVIDER is set to ${env.captchaProvider}, but its keys are missing.`,
            }
          : captcha.provider && actions.length
            ? {
                status: "ok",
                detail: `${CAPTCHA_PROVIDER_LABELS[captcha.provider]} on ${actions.join(", ")}.`,
              }
            : { status: "off", detail: "Not turned on for anything." }),
    page: "captchas",
  });

  return checks;
}

function id(item: SavedCipher) {
  return `${item.column.table}.${item.column.column}.${item.key}`;
}
