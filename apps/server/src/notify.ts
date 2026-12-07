import { type Status, stripHtml } from "@usercue/shared";
import { db } from "./db";
import { decryptSecret } from "./secret";
import { fetchIntegration } from "./transport";
import { isPublicPost } from "./visibility";
import { findWorkflowStatus, workflowName } from "./workflow";
import { getWorkspace } from "./workspace";

interface PostInfo {
  id: number;
  title: string;
  body: string;
  authorName: string;
  authorAvatar?: string | null;
  boardName: string;
  status: Status;
  voteCount?: number;
}

function isPublicHttpOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
    if (host.endsWith(".local") || host.endsWith(".internal")) return false;
    return true;
  } catch {
    return false;
  }
}

function allowedAvatarHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "cdn.discordapp.com" ||
    host.endsWith(".discordapp.com") ||
    host === "avatars.githubusercontent.com" ||
    host.endsWith(".googleusercontent.com") ||
    host.endsWith(".rbxcdn.com") ||
    host === "www.roblox.com"
  );
}

function authorIconUrl(origin: string, post: PostInfo): string | undefined {
  const avatar = post.authorAvatar?.trim();
  if (avatar) {
    if (/^\/api\/uploads\/[A-Za-z0-9._-]+$/.test(avatar)) {
      if (!isPublicHttpOrigin(origin)) return undefined;
      return `${origin}${avatar}`;
    }
    if (/^https:\/\//i.test(avatar)) {
      try {
        const url = new URL(avatar);
        if (allowedAvatarHost(url.hostname)) return url.href;
      } catch {}
    }
  }
  if (!isPublicHttpOrigin(origin)) return undefined;
  const name = encodeURIComponent(post.authorName.trim().slice(0, 80) || "?");
  return `${origin}/api/og/avatar.png?name=${name}`;
}

const readMessageId = db.query<{ message_id: string }>(
  "SELECT message_id FROM post_discord WHERE post_id = ?",
);
const saveMessageId = db.query(
  `INSERT INTO post_discord (post_id, message_id) VALUES (?, ?)
   ON CONFLICT (post_id) DO UPDATE SET message_id = EXCLUDED.message_id`,
);

export function isDiscordWebhook(url: string): boolean {
  return /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w.-]+\/?$/.test(
    url.trim(),
  );
}

export function isTeamsWebhook(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;
  if (host === "outlook.office.com" || host === "outlook.office365.com") {
    return path.startsWith("/webhook/");
  }
  if (host === "webhook.office.com" || host.endsWith(".webhook.office.com")) {
    return path.includes("/webhookb2/");
  }
  if (host.endsWith(".logic.azure.com")) return path.includes("/workflows/");
  if (host.endsWith(".powerplatform.com") || host.endsWith(".powerautomate.com")) {
    return path.length > 1;
  }
  return false;
}

export function isSlackWebhook(url: string): boolean {
  return /^https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[\w/-]+$/.test(url.trim());
}

export async function slackConfigured(): Promise<boolean> {
  return Boolean((await getWorkspace()).slack_webhook_cipher);
}

export async function discordConfigured(): Promise<boolean> {
  return Boolean((await getWorkspace()).discord_webhook_cipher);
}

export async function teamsConfigured(): Promise<boolean> {
  return Boolean((await getWorkspace()).teams_webhook_cipher);
}

async function webhookUrl(): Promise<string | null> {
  const workspace = await getWorkspace();
  if (workspace.discord_enabled !== 1 || !workspace.discord_webhook_cipher) return null;
  try {
    return decryptSecret(workspace.discord_webhook_cipher).trim().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

async function postMessage(url: string, payload: unknown): Promise<string | null> {
  try {
    const response = await fetchIntegration(`${url}?wait=true`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return null;
    const message = (await response.json()) as { id?: string };
    return message.id ?? null;
  } catch {
    return null;
  }
}

async function editMessage(url: string, messageId: string, payload: unknown): Promise<boolean> {
  try {
    const response = await fetchIntegration(`${url}/messages/${messageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function postEmbed(origin: string, post: PostInfo) {
  const status = await findWorkflowStatus.get(post.status);
  const excerpt = stripHtml(post.body).slice(0, 300);
  const votes = post.voteCount ?? 0;
  const icon = authorIconUrl(origin, post);
  return {
    title: post.title,
    url: `${origin}/post/${post.id}`,
    description: excerpt || undefined,
    color: Number.parseInt((status?.color ?? "#a8a29e").slice(1), 16),
    author: {
      name: `Posted by ${post.authorName}`,
      ...(icon ? { icon_url: icon } : {}),
    },
    fields: [
      { name: "📄 Category", value: post.boardName, inline: true },
      { name: "📊 Status", value: status?.name ?? post.status, inline: true },
      {
        name: "🔼 Votes",
        value: `${votes} ${votes === 1 ? "vote" : "votes"}`,
        inline: false,
      },
    ],
    timestamp: new Date().toISOString(),
  };
}

async function syncPostMessage(origin: string, post: PostInfo): Promise<void> {
  const url = await webhookUrl();
  if (!url) return;

  const payload = { embeds: [await postEmbed(origin, post)] };
  const existing = (await readMessageId.get(post.id))?.message_id ?? "";
  if (existing && (await editMessage(url, existing, payload))) return;

  const created = await postMessage(url, payload);
  if (created && created !== existing) await saveMessageId.run(post.id, created);
}

async function teamsWebhookUrl(): Promise<string | null> {
  const workspace = await getWorkspace();
  if (workspace.teams_enabled !== 1 || !workspace.teams_webhook_cipher) return null;
  try {
    return decryptSecret(workspace.teams_webhook_cipher).trim();
  } catch {
    return null;
  }
}

async function teamsCard(origin: string, post: PostInfo, activity: string) {
  const excerpt = stripHtml(post.body).slice(0, 300);
  const link = `${origin}/post/${post.id}`;
  const body: Record<string, unknown>[] = [
    {
      type: "TextBlock",
      text: activity,
      size: "Small",
      weight: "Bolder",
      wrap: true,
      isSubtle: true,
    },
    { type: "TextBlock", text: post.title, size: "Medium", weight: "Bolder", wrap: true },
  ];
  if (excerpt) body.push({ type: "TextBlock", text: excerpt, wrap: true });
  body.push({
    type: "FactSet",
    facts: [
      { title: "Category", value: post.boardName },
      { title: "Status", value: await workflowName(post.status) },
      {
        title: "Votes",
        value: `${post.voteCount ?? 0} ${(post.voteCount ?? 0) === 1 ? "vote" : "votes"}`,
      },
      { title: "Author", value: post.authorName },
    ],
  });
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body,
          actions: [{ type: "Action.OpenUrl", title: "Open suggestion", url: link }],
        },
      },
    ],
  };
}

async function postTeams(origin: string, post: PostInfo, activity: string): Promise<void> {
  const url = await teamsWebhookUrl();
  if (!url || !isTeamsWebhook(url)) return;
  try {
    await fetchIntegration(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(await teamsCard(origin, post, activity)),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  } catch {}
}

async function slackWebhookUrl(): Promise<string | null> {
  const workspace = await getWorkspace();
  if (workspace.slack_enabled !== 1 || !workspace.slack_webhook_cipher) return null;
  try {
    return decryptSecret(workspace.slack_webhook_cipher).trim();
  } catch {
    return null;
  }
}

function escapeSlack(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function slackMessage(origin: string, post: PostInfo, activity: string) {
  const excerpt = stripHtml(post.body).slice(0, 300);
  const votes = post.voteCount ?? 0;
  const blocks: Record<string, unknown>[] = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*<${origin}/post/${post.id}|${escapeSlack(post.title)}>*\n${escapeSlack(activity)}`,
      },
    },
  ];
  if (excerpt) {
    blocks.push({ type: "section", text: { type: "mrkdwn", text: escapeSlack(excerpt) } });
  }
  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: `${escapeSlack(post.boardName)} · ${escapeSlack(await workflowName(post.status))} · ${votes} ${votes === 1 ? "vote" : "votes"}`,
      },
    ],
  });
  return { text: `${activity}: ${post.title}`, blocks };
}

async function postSlack(origin: string, post: PostInfo, activity: string): Promise<void> {
  const url = await slackWebhookUrl();
  if (!url || !isSlackWebhook(url)) return;
  try {
    await fetchIntegration(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(await slackMessage(origin, post, activity)),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  } catch {}
}

export async function notifyNewPost(origin: string, post: PostInfo): Promise<void> {
  if (!(await isPublicPost(post.id))) return;
  await Promise.all([
    syncPostMessage(origin, post),
    postTeams(origin, post, "New post"),
    postSlack(origin, post, "New post"),
  ]);
}

export async function notifyStatusChange(
  origin: string,
  post: PostInfo,
  actorName: string,
): Promise<void> {
  if (!(await isPublicPost(post.id))) return;
  const activity = `${actorName} moved this to ${await workflowName(post.status)}`;
  await Promise.all([
    syncPostMessage(origin, post),
    postTeams(origin, post, activity),
    postSlack(origin, post, activity),
  ]);
}

export async function notifyComment(
  origin: string,
  post: PostInfo,
  comment: { authorName: string },
): Promise<void> {
  if (!(await isPublicPost(post.id))) return;
  const activity = `${comment.authorName} commented`;
  await Promise.all([
    syncPostMessage(origin, post),
    postTeams(origin, post, activity),
    postSlack(origin, post, activity),
  ]);
}
