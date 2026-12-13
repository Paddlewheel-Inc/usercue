import { type AuthorKind, type Status, stripHtml } from "@usercue/shared";
import { db } from "./db";
import { embedColor, embedTemplate, fillEmbed } from "./discordEmbeds";
import { accentHex } from "./og";
import { decryptSecret } from "./secret";
import { fetchIntegration } from "./transport";
import { isPublicPost } from "./visibility";
import { findWorkflowStatus, workflowName } from "./workflow";
import { getWorkspace, type WorkspaceRow, workspaceBranding } from "./workspace";

interface PostInfo {
  id: number;
  title: string;
  body: string;
  authorName: string;
  authorAvatar?: string | null;
  authorKind?: AuthorKind;
  boardName: string;
  status: Status;
  voteCount?: number;
}

export function authorLabel(author: { authorName: string; authorKind?: AuthorKind }) {
  return author.authorKind === "bot" ? `${author.authorName} (bot)` : author.authorName;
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

function authorIconUrl(
  origin: string,
  post: Pick<PostInfo, "authorName" | "authorAvatar">,
): string | undefined {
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

function embedImage(origin: string, html: string): { url: string } | undefined {
  if (!isPublicHttpOrigin(origin)) return undefined;
  for (const match of html.matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/gi)) {
    const src = match[1] ?? "";
    const path = src.startsWith(`${origin}/`) ? src.slice(origin.length) : src;
    if (/^\/api\/uploads\/[A-Za-z0-9_-]+\.(?:png|jpg|gif)$/i.test(path)) {
      return { url: `${origin}${path}` };
    }
  }
  return undefined;
}

const readMessageId = db.query<{ message_id: string }>(
  "SELECT message_id FROM post_discord WHERE post_id = ?",
);
const saveMessageId = db.query(
  `INSERT INTO post_discord (post_id, message_id) VALUES (?, ?)
   ON CONFLICT (post_id) DO UPDATE SET message_id = EXCLUDED.message_id`,
);

const readChangelogMessageId = db.query<{ message_id: string }>(
  "SELECT message_id FROM changelog_discord WHERE entry_id = ?",
);
const saveChangelogMessageId = db.query(
  `INSERT INTO changelog_discord (entry_id, message_id) VALUES (?, ?)
   ON CONFLICT (entry_id) DO UPDATE SET message_id = EXCLUDED.message_id`,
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

export async function slackConfigured(workspace?: WorkspaceRow): Promise<boolean> {
  return Boolean((workspace ?? (await getWorkspace())).slack_webhook_cipher);
}

export async function discordConfigured(workspace?: WorkspaceRow): Promise<boolean> {
  return Boolean((workspace ?? (await getWorkspace())).discord_webhook_cipher);
}

export async function teamsConfigured(workspace?: WorkspaceRow): Promise<boolean> {
  return Boolean((workspace ?? (await getWorkspace())).teams_webhook_cipher);
}

async function chatUrl(
  provider: "discord" | "teams" | "slack",
  kind: "suggestions" | "changelog",
): Promise<string | null> {
  const workspace = await getWorkspace();
  if (workspace[`${provider}_enabled`] !== 1) return null;
  let cipher = workspace[`${provider}_webhook_cipher`];
  if (kind === "changelog") {
    if (workspace[`${provider}_split`] === 1) cipher = workspace[`${provider}_changelog_cipher`];
    else if (workspace[`${provider}_changelog`] !== 1) return null;
  }
  if (!cipher) return null;
  try {
    return decryptSecret(cipher).trim();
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
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const message = (await response.json()) as { id?: string };
    return message.id ?? null;
  } catch {
    return null;
  }
}

async function editMessage(
  url: string,
  messageId: string,
  payload: unknown,
): Promise<"edited" | "gone" | "failed"> {
  try {
    const response = await fetchIntegration(`${url}/messages/${messageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return "edited";
    return response.status === 404 ? "gone" : "failed";
  } catch {
    return "failed";
  }
}

const DISCORD_LIMITS = { title: 256, description: 4096, author: 256, footer: 2048, total: 6000 };

interface EmbedText {
  title?: string;
  description?: string;
  author?: { name: string };
  footer?: { text: string };
  fields?: { name: string; value: string }[];
}

const embedSize = (embed: EmbedText) =>
  (embed.title?.length ?? 0) +
  (embed.description?.length ?? 0) +
  (embed.author?.name.length ?? 0) +
  (embed.footer?.text.length ?? 0) +
  (embed.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0);

function fitEmbed<T extends EmbedText>(embed: T): T {
  let over = embedSize(embed) - DISCORD_LIMITS.total;
  if (over <= 0) return embed;
  const fitted = { ...embed };
  if (fitted.description) {
    const keep = fitted.description.length - over;
    fitted.description = keep > 1 ? clip(fitted.description, keep) : undefined;
    over = embedSize(fitted) - DISCORD_LIMITS.total;
  }
  if (over > 0 && fitted.footer) {
    const keep = fitted.footer.text.length - over;
    fitted.footer = keep > 1 ? { text: clip(fitted.footer.text, keep) } : undefined;
  }
  return fitted;
}

async function postEmbed(origin: string, post: PostInfo) {
  const status = await findWorkflowStatus.get(post.status);
  const { template } = await embedTemplate("suggestion");
  const votes = post.voteCount ?? 0;
  const values = {
    title: post.title,
    body: stripHtml(post.body).slice(0, 300),
    author: authorLabel(post),
    board: post.boardName,
    status: status?.name ?? post.status,
    votes: `${votes} ${votes === 1 ? "vote" : "votes"}`,
    site: (await workspaceBranding()).name,
  };
  const author = fillEmbed(template.author, values, DISCORD_LIMITS.author);
  const footer = fillEmbed(template.footer, values, DISCORD_LIMITS.footer);
  const icon = authorIconUrl(origin, post);
  return fitEmbed({
    title:
      fillEmbed(template.title, values, DISCORD_LIMITS.title) ||
      clip(post.title, DISCORD_LIMITS.title),
    url: `${origin}/post/${post.id}`,
    description: fillEmbed(template.description, values, DISCORD_LIMITS.description) || undefined,
    color: embedColor(template.color || status?.color || "#a8a29e"),
    ...(author ? { author: { name: author, ...(icon ? { icon_url: icon } : {}) } } : {}),
    ...(template.fields
      ? {
          fields: [
            { name: "📄 Category", value: values.board, inline: true },
            { name: "📊 Status", value: values.status, inline: true },
            { name: "🔼 Votes", value: values.votes, inline: false },
          ],
        }
      : {}),
    image: template.image ? embedImage(origin, post.body) : undefined,
    ...(footer ? { footer: { text: footer } } : {}),
    timestamp: new Date().toISOString(),
  });
}

async function syncPostMessage(origin: string, post: PostInfo): Promise<void> {
  const url = (await chatUrl("discord", "suggestions"))?.replace(/\/+$/, "");
  if (!url) return;

  const payload = { embeds: [await postEmbed(origin, post)] };
  const existing = (await readMessageId.get(post.id))?.message_id ?? "";
  if (existing && (await editMessage(url, existing, payload)) !== "gone") return;

  const created = await postMessage(url, payload);
  if (created && created !== existing) await saveMessageId.run(post.id, created);
}

async function sendCard(url: string, payload: unknown): Promise<void> {
  try {
    await fetchIntegration(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  } catch {}
}

function adaptiveCard(body: Record<string, unknown>[], actions: Record<string, unknown>[]) {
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
          actions,
        },
      },
    ],
  };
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
      { title: "Author", value: authorLabel(post) },
    ],
  });
  return adaptiveCard(body, [{ type: "Action.OpenUrl", title: "Open suggestion", url: link }]);
}

async function postTeams(origin: string, post: PostInfo, activity: string): Promise<void> {
  const url = await chatUrl("teams", "suggestions");
  if (!url || !isTeamsWebhook(url)) return;
  await sendCard(url, await teamsCard(origin, post, activity));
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
  const url = await chatUrl("slack", "suggestions");
  if (!url || !isSlackWebhook(url)) return;
  await sendCard(url, await slackMessage(origin, post, activity));
}

function codeText(html: string): string {
  return html
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

const CHAT_TEXT_LIMIT = 1500;

export function changelogText(
  html: string,
  bold: (label: string) => string,
  fenced = false,
): string {
  const blocks: string[] = [];
  const marked = html
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/g, (_, inner: string) => {
      const text = codeText(inner).replace(/^\n+|\n+$/g, "");
      blocks.push(fenced ? `\`\`\`\n${text}\n\`\`\`` : text);
      return `<div>\uE000${blocks.length - 1}\uE001</div>`;
    })
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/g, (_, inner: string) =>
      fenced ? `\`${inner}\`` : inner,
    );
  const text = marked
    .replace(
      /<span data-section="(\w+)"[^>]*>[^<]*<\/span>/g,
      (_, label: string) => `${bold(label)} `,
    )
    .replace(/<li[^>]*>/g, "• ")
    .replace(/<\/(?:p|h[1-6]|ul|ol|blockquote|pre)>/g, "\n\n")
    .replace(/<\/div>\s*<div[^>]*>/g, "\n")
    .replace(/<br\s*\/?>|<\/li>|<\/?div[^>]*>|<(?:p|h[1-6]|ul|ol|blockquote|pre)\b[^>]*>/g, "\n")
    .split("\n")
    .map(stripHtml)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(/\uE000(\d+)\uE001/g, (_, index: string) => blocks[Number(index)] ?? "");
  const cut = text.slice(0, CHAT_TEXT_LIMIT);
  if (!fenced || cut.length === text.length || (cut.match(/```/g)?.length ?? 0) % 2 === 0) {
    return cut;
  }
  return `${cut.slice(0, CHAT_TEXT_LIMIT - 4)}\n\`\`\``;
}

const DISCORD_FIELD_LIMIT = 1024;

const clip = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

export interface ChangelogNotice {
  id: number;
  title: string;
  body: string;
  published_at: number;
  author_name: string;
  author_avatar: string | null;
  contributors: string | null;
}

async function syncChangelogMessage(origin: string, entry: ChangelogNotice): Promise<void> {
  const url = (await chatUrl("discord", "changelog"))?.replace(/\/+$/, "");
  if (!url) return;

  const icon = authorIconUrl(origin, {
    authorName: entry.author_name,
    authorAvatar: entry.author_avatar,
  });
  const description = changelogText(entry.body, (label) => `**${label}**`, true).replace(
    /^(\*\*(?:New|Changed|Fixed|Removed)\*\*.*)\n+/gm,
    "$1\n\n",
  );
  const { template } = await embedTemplate("changelog");
  const values = {
    title: entry.title,
    body: description,
    author: entry.author_name,
    contributors: entry.contributors ?? "",
    site: (await workspaceBranding()).name,
  };
  const author = fillEmbed(template.author, values, DISCORD_LIMITS.author);
  const footer = fillEmbed(template.footer, values, DISCORD_LIMITS.footer);
  const payload = {
    embeds: [
      fitEmbed({
        title:
          fillEmbed(template.title, values, DISCORD_LIMITS.title) ||
          clip(entry.title, DISCORD_LIMITS.title),
        url: origin ? `${origin}/changelog/${entry.id}` : undefined,
        description:
          fillEmbed(template.description, values, DISCORD_LIMITS.description) || undefined,
        color: embedColor(template.color || accentHex((await getWorkspace()).accent)),
        fields:
          template.fields && entry.contributors
            ? [{ name: "👥 Contributors", value: clip(entry.contributors, DISCORD_FIELD_LIMIT) }]
            : undefined,
        ...(author ? { author: { name: author, ...(icon ? { icon_url: icon } : {}) } } : {}),
        image: template.image ? embedImage(origin, entry.body) : undefined,
        ...(footer ? { footer: { text: footer } } : {}),
        timestamp: new Date(entry.published_at * 1000).toISOString(),
      }),
    ],
  };
  const existing = (await readChangelogMessageId.get(entry.id))?.message_id ?? "";
  if (existing && (await editMessage(url, existing, payload)) !== "gone") return;

  const created = await postMessage(url, payload);
  if (created) await saveChangelogMessageId.run(entry.id, created);
}

export async function refreshChangelogMessage(
  origin: string,
  entry: ChangelogNotice,
): Promise<void> {
  if (await readChangelogMessageId.get(entry.id)) await syncChangelogMessage(origin, entry);
}

export async function notifyChangelog(origin: string, entry: ChangelogNotice): Promise<void> {
  const link = origin ? `${origin}/changelog/${entry.id}` : undefined;
  const published = new Date(entry.published_at * 1000).toISOString().replace(/\.\d+Z$/, "Z");
  const byline = `Posted by ${entry.author_name}`;
  const sends: Promise<unknown>[] = [];

  sends.push(syncChangelogMessage(origin, entry));

  const teams = await chatUrl("teams", "changelog");
  if (teams && isTeamsWebhook(teams)) {
    const lines = changelogText(entry.body, (label) => `**${label}**`).split("\n");
    const body: Record<string, unknown>[] = [
      { type: "TextBlock", text: byline, size: "Small", weight: "Bolder", isSubtle: true },
      { type: "TextBlock", text: entry.title, size: "Medium", weight: "Bolder", wrap: true },
      ...lines.filter(Boolean).map((text) => ({ type: "TextBlock", text, wrap: true })),
      ...(entry.contributors
        ? [{ type: "FactSet", facts: [{ title: "Contributors", value: entry.contributors }] }]
        : []),
      {
        type: "TextBlock",
        text: `{{DATE(${published}, SHORT)}} {{TIME(${published})}}`,
        size: "Small",
        isSubtle: true,
      },
    ];
    const actions = link ? [{ type: "Action.OpenUrl", title: "Open update", url: link }] : [];
    sends.push(sendCard(teams, adaptiveCard(body, actions)));
  }

  const slack = await chatUrl("slack", "changelog");
  if (slack && isSlackWebhook(slack)) {
    const title = escapeSlack(entry.title);
    const text = escapeSlack(changelogText(entry.body, (label) => `*${label}*`, true));
    const section = (value: string) => ({ type: "section", text: { type: "mrkdwn", text: value } });
    const date = `<!date^${entry.published_at}^{date_short_pretty} at {time}|${published}>`;
    sends.push(
      sendCard(slack, {
        text: `New update: ${entry.title}`,
        blocks: [
          section(link ? `*<${link}|${title}>*` : `*${title}*`),
          ...(text ? [section(text)] : []),
          ...(entry.contributors
            ? [section(`*Contributors*\n${escapeSlack(entry.contributors)}`)]
            : []),
          {
            type: "context",
            elements: [{ type: "mrkdwn", text: `${escapeSlack(byline)} · ${date}` }],
          },
        ],
      }),
    );
  }

  await Promise.all(sends);
}

export async function notifyNewPost(origin: string, post: PostInfo): Promise<void> {
  if (!(await isPublicPost(post.id))) return;
  await Promise.all([
    syncPostMessage(origin, post),
    postTeams(origin, post, "New post"),
    postSlack(origin, post, "New post"),
  ]);
}

export async function refreshPostMessage(origin: string, post: PostInfo): Promise<void> {
  if (!(await isPublicPost(post.id))) return;
  const url = (await chatUrl("discord", "suggestions"))?.replace(/\/+$/, "");
  const existing = (await readMessageId.get(post.id))?.message_id;
  if (!url || !existing) return;
  await editMessage(url, existing, { embeds: [await postEmbed(origin, post)] });
}

export async function notifyStatusChange(
  origin: string,
  post: PostInfo,
  actorName: string,
  commented = false,
): Promise<void> {
  if (!(await isPublicPost(post.id))) return;
  const moved = `${actorName} moved this to ${await workflowName(post.status)}`;
  const activity = commented ? `${moved} and commented` : moved;
  await Promise.all([
    syncPostMessage(origin, post),
    postTeams(origin, post, activity),
    postSlack(origin, post, activity),
  ]);
}

export async function notifyComment(
  origin: string,
  post: PostInfo,
  comment: { authorName: string; authorKind?: AuthorKind },
): Promise<void> {
  if (!(await isPublicPost(post.id))) return;
  const activity = `${authorLabel(comment)} commented`;
  await Promise.all([
    syncPostMessage(origin, post),
    postTeams(origin, post, activity),
    postSlack(origin, post, activity),
  ]);
}
