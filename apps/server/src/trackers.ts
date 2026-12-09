import { createHmac, timingSafeEqual } from "node:crypto";
import { ISSUE_TRACKER_LABELS, type IssueState, type IssueTracker } from "@usercue/shared";
import { db } from "./db";
import { epochOf } from "./github";
import { pmConnection } from "./pm";
import { decryptSecret, encryptSecret, hashSecret } from "./secret";
import { fetchIntegration } from "./transport";

const STALE_SECONDS = 10 * 60;
const TIMEOUT_MS = 8000;
const LINEAR_API = "https://api.linear.app/graphql";
export const LINEAR_WEBHOOK_WINDOW_MS = 60_000;
export const DONE_STATE: IssueState = "done";

export interface IssueLinkRow {
  id: number;
  post_id: number;
  provider: IssueTracker;
  key: string;
  external_id: string;
  url: string;
  public: number;
  title: string;
  state: string;
  state_name: string;
  fetched_at: number | null;
  fetch_error: string;
  created_at: number;
  state_changed_at: number | null;
}

export const issueLinkColumns = `id, post_id, provider, key, external_id, url, public, title, state,
  state_name, fetched_at, fetch_error, created_at, state_changed_at`;

export interface IssueRef {
  provider: IssueTracker | null;
  key: string;
  host?: string;
}

const LINEAR_KEY = /^[A-Z][A-Z0-9]{0,9}-[1-9][0-9]{0,8}$/;
const JIRA_KEY = /^[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,8}$/;
const ATLASSIAN_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$/;

function keyFrom(value: string | undefined | null): string | null {
  if (!value) return null;
  const key = value.trim().toUpperCase();
  return JIRA_KEY.test(key) ? key : null;
}

export function parseIssueRef(input: string): IssueRef | null {
  const text = input.trim();
  if (!text || text.length > 500) return null;
  const bare = keyFrom(text);
  if (bare && !text.includes("/")) {
    return { provider: LINEAR_KEY.test(bare) ? null : "jira", key: bare };
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "linear.app" || host === "www.linear.app") {
    const at = parts.indexOf("issue");
    const key = at === 1 ? keyFrom(parts[2]) : null;
    return key && LINEAR_KEY.test(key) ? { provider: "linear", key } : null;
  }
  if (ATLASSIAN_HOST.test(host)) {
    let key: string | null = null;
    if (parts[0] === "browse" && parts.length === 2) key = keyFrom(parts[1]);
    if (!key) key = keyFrom(url.searchParams.get("selectedIssue"));
    if (!key && parts.at(-2) === "issues") key = keyFrom(parts.at(-1));
    return key ? { provider: "jira", key, host } : null;
  }
  return null;
}

export function normaliseJiraSite(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!ATLASSIAN_HOST.test(host)) return null;
  return `https://${host}`;
}

export function linearState(type: string | null | undefined): IssueState | "" {
  switch (type) {
    case "triage":
    case "backlog":
      return "backlog";
    case "unstarted":
      return "todo";
    case "started":
      return "in_progress";
    case "completed":
      return "done";
    case "canceled":
      return "canceled";
    default:
      return "";
  }
}

export function jiraState(category: string | null | undefined): IssueState | "" {
  if (category === "new") return "todo";
  if (category === "indeterminate") return "in_progress";
  if (category === "done") return "done";
  return "";
}

export function verifyLinearSignature(secret: string, body: string, header: string): boolean {
  const given = header.trim();
  if (!/^[0-9a-f]{64}$/i.test(given)) return false;
  const expected = createHmac("sha256", secret).update(body, "utf8").digest();
  const actual = Buffer.from(given, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function freshLinearTimestamp(value: unknown, now = Date.now()): boolean {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(now - value) <= LINEAR_WEBHOOK_WINDOW_MS
  );
}

export class TrackerError extends Error {
  constructor(
    message: string,
    readonly permanent = false,
  ) {
    super(message);
  }
}

interface SettingsRow {
  linear_key: string;
  linear_webhook: string;
  jira_site: string;
  jira_email: string;
  jira_token: string;
  jira_webhook: string;
}

const readSettings = db.query<SettingsRow>(
  `SELECT linear_api_key_cipher AS linear_key, linear_webhook_secret_cipher AS linear_webhook,
     jira_site, jira_email, jira_api_token_cipher AS jira_token,
     jira_webhook_secret_cipher AS jira_webhook
   FROM workspace WHERE id = 1`,
);

const reveal = (cipher: string | undefined) => {
  if (!cipher) return "";
  try {
    return decryptSecret(cipher);
  } catch {
    return "";
  }
};

interface JiraAuth {
  site: string;
  email: string;
  token: string;
}

interface Credentials {
  linear: string;
  jira: JiraAuth | null;
  shared: { linear: boolean; jira: boolean };
}

async function credentials(): Promise<Credentials> {
  const row = await readSettings.get();
  let linear = reveal(row?.linear_key);
  let jira: JiraAuth | null = null;
  const token = reveal(row?.jira_token);
  const site = row?.jira_site ? normaliseJiraSite(row.jira_site) : null;
  if (token && site && row?.jira_email) jira = { site, email: row.jira_email, token };
  const shared = { linear: false, jira: false };
  if (!linear || !jira) {
    const pm = await pmConnection().catch(() => null);
    if (pm?.secret && pm.provider === "linear" && !linear) {
      linear = pm.secret;
      shared.linear = true;
    }
    const pmSite = pm?.config.site ? normaliseJiraSite(pm.config.site) : null;
    if (pm?.secret && pm.provider === "jira" && !jira && pmSite && pm.config.email) {
      jira = { site: pmSite, email: pm.config.email, token: pm.secret };
      shared.jira = true;
    }
  }
  return { linear, jira, shared };
}

export async function connectedTrackers() {
  const creds = await credentials();
  return { linear: Boolean(creds.linear), jira: Boolean(creds.jira) };
}

export async function trackerSettings() {
  const row = await readSettings.get();
  const creds = await credentials();
  return {
    linear: {
      apiKeySet: Boolean(row?.linear_key),
      usesProjectManagementKey: creds.shared.linear,
      webhookSecretSet: Boolean(row?.linear_webhook),
    },
    jira: {
      site: row?.jira_site ?? "",
      email: row?.jira_email ?? "",
      apiTokenSet: Boolean(row?.jira_token),
      usesProjectManagementToken: creds.shared.jira,
      webhookSecretSet: Boolean(row?.jira_webhook),
    },
  };
}

export async function trackerWebhookSecret(provider: IssueTracker): Promise<string> {
  const row = await readSettings.get();
  return reveal(provider === "linear" ? row?.linear_webhook : row?.jira_webhook);
}

const writeLinearKey = db.query(
  "UPDATE workspace SET linear_api_key_cipher = ?, linear_api_key_hash = ? WHERE id = 1",
);
const writeLinearWebhook = db.query(
  "UPDATE workspace SET linear_webhook_secret_cipher = ? WHERE id = 1",
);
const writeJiraAccount = db.query(
  "UPDATE workspace SET jira_site = ?, jira_email = ? WHERE id = 1",
);
const writeJiraToken = db.query(
  "UPDATE workspace SET jira_api_token_cipher = ?, jira_api_token_hash = ? WHERE id = 1",
);
const writeJiraWebhook = db.query(
  "UPDATE workspace SET jira_webhook_secret_cipher = ? WHERE id = 1",
);

export async function saveLinearKey(key: string | null) {
  await writeLinearKey.run(key ? encryptSecret(key) : "", key ? hashSecret(key) : "");
}

export async function saveLinearWebhookSecret(secret: string | null) {
  await writeLinearWebhook.run(secret ? encryptSecret(secret) : "");
}

export async function saveJiraAccount(site: string, email: string) {
  await writeJiraAccount.run(site, email);
}

export async function saveJiraToken(token: string | null) {
  await writeJiraToken.run(token ? encryptSecret(token) : "", token ? hashSecret(token) : "");
}

export async function saveJiraWebhookSecret(secret: string | null) {
  await writeJiraWebhook.run(secret ? encryptSecret(secret) : "");
}

async function send(url: string, init: RequestInit, label: string): Promise<Response> {
  try {
    return await fetchIntegration(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new TrackerError(`${label} did not respond.`);
  }
}

interface LinearReply<T> {
  data?: T | null;
  errors?: { message?: string; extensions?: { code?: string; userPresentableMessage?: string } }[];
}

async function linearQuery<T>(
  key: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  if (!key) throw new TrackerError("Add a Linear API key in Settings, Integrations.", true);
  const res = await send(
    LINEAR_API,
    {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    },
    "Linear",
  );
  const reply = (await res.json().catch(() => null)) as LinearReply<T> | null;
  const error = reply?.errors?.[0];
  if (
    res.status === 401 ||
    res.status === 403 ||
    error?.extensions?.code === "AUTHENTICATION_ERROR"
  ) {
    throw new TrackerError("Linear rejected the API key.", true);
  }
  if (res.status === 429 || error?.extensions?.code === "RATELIMITED") {
    throw new TrackerError("Linear rate limit reached. Try again soon.");
  }
  if (error) {
    const text = error.extensions?.userPresentableMessage || error.message || "";
    if (/not found/i.test(text)) throw new TrackerError("Not found in Linear.", true);
    throw new TrackerError(`Linear: ${text || "the request failed."}`);
  }
  if (!res.ok || !reply?.data) throw new TrackerError(`Linear returned ${res.status}.`);
  return reply.data;
}

const jiraHeaders = (auth: JiraAuth) => ({
  Authorization: `Basic ${Buffer.from(`${auth.email}:${auth.token}`).toString("base64")}`,
  Accept: "application/json",
});

async function jiraGet<T>(auth: JiraAuth | null, path: string): Promise<T> {
  if (!auth) {
    throw new TrackerError(
      "Add your Jira site, email, and API token in Settings, Integrations.",
      true,
    );
  }
  const res = await send(`${auth.site}${path}`, { headers: jiraHeaders(auth) }, "Jira");
  if (res.status === 401 || res.status === 403) {
    throw new TrackerError("Jira rejected the email or API token.", true);
  }
  if (res.status === 404) {
    throw new TrackerError("Not found in Jira, or the account can't see it.", true);
  }
  if (res.status === 429) throw new TrackerError("Jira rate limit reached. Try again soon.");
  if (!res.ok) throw new TrackerError(`Jira returned ${res.status}.`);
  return (await res.json()) as T;
}

export interface IssueSnapshot {
  key: string;
  externalId: string;
  url: string;
  title: string;
  state: IssueState | "";
  stateName: string;
  at: number | null;
}

interface LinearIssue {
  id: string;
  identifier: string;
  title: string;
  url: string;
  completedAt?: string | null;
  canceledAt?: string | null;
  state?: { name?: string; type?: string } | null;
}

const safeLinearUrl = (value: unknown) => {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && url.hostname === "linear.app" ? url.toString() : "";
  } catch {
    return "";
  }
};

async function fetchLinear(key: string, ref: string): Promise<IssueSnapshot> {
  const data = await linearQuery<{ issue: LinearIssue | null }>(
    key,
    "query Issue($id: String!) { issue(id: $id) { id identifier title url completedAt canceledAt state { name type } } }",
    { id: ref },
  );
  const issue = data.issue;
  if (!issue) throw new TrackerError("Not found in Linear.", true);
  const state = linearState(issue.state?.type);
  return {
    key: keyFrom(issue.identifier) ?? ref,
    externalId: String(issue.id ?? ""),
    url: safeLinearUrl(issue.url),
    title: String(issue.title ?? ""),
    state,
    stateName: String(issue.state?.name ?? ""),
    at:
      state === "done"
        ? epochOf(issue.completedAt)
        : state === "canceled"
          ? epochOf(issue.canceledAt)
          : null,
  };
}

interface JiraIssue {
  id?: string;
  key?: string;
  fields?: {
    summary?: string;
    statuscategorychangedate?: string | null;
    status?: { name?: string; statusCategory?: { key?: string } };
  };
}

async function fetchJira(auth: JiraAuth | null, ref: string): Promise<IssueSnapshot> {
  const issue = await jiraGet<JiraIssue>(
    auth,
    `/rest/api/3/issue/${encodeURIComponent(ref)}?fields=summary,status,statuscategorychangedate`,
  );
  const key = keyFrom(issue.key) ?? ref;
  const state = jiraState(issue.fields?.status?.statusCategory?.key);
  return {
    key,
    externalId: String(issue.id ?? ""),
    url: auth ? `${auth.site}/browse/${key}` : "",
    title: String(issue.fields?.summary ?? ""),
    state,
    stateName: String(issue.fields?.status?.name ?? ""),
    at: state === "done" ? epochOf(issue.fields?.statuscategorychangedate) : null,
  };
}

export async function fetchIssue(provider: IssueTracker, ref: string): Promise<IssueSnapshot> {
  const creds = await credentials();
  return provider === "linear" ? fetchLinear(creds.linear, ref) : fetchJira(creds.jira, ref);
}

export async function jiraSiteHost(): Promise<string | null> {
  const creds = await credentials();
  return creds.jira ? new URL(creds.jira.site).hostname : null;
}

export async function testTracker(provider: IssueTracker): Promise<string> {
  const creds = await credentials();
  if (provider === "linear") {
    const data = await linearQuery<{ viewer: { name?: string }; organization: { name?: string } }>(
      creds.linear,
      "{ viewer { name } organization { name } }",
    );
    return `Connected to ${data.organization?.name || "Linear"} as ${data.viewer?.name || "you"}.`;
  }
  const me = await jiraGet<{ displayName?: string }>(creds.jira, "/rest/api/3/myself");
  const host = creds.jira ? new URL(creds.jira.site).hostname : "Jira";
  return `Connected to ${host} as ${me.displayName || "you"}.`;
}

const changedAtSql = `state_changed_at = COALESCE($at::bigint, CASE WHEN state IS DISTINCT FROM $state
     THEN EXTRACT(EPOCH FROM NOW())::BIGINT ELSE state_changed_at END)`;

const saveSnapshot = db.query(
  `UPDATE post_issue_links AS l
   SET title = $title, ${changedAtSql}, state = $state, state_name = $stateName,
       external_id = CASE WHEN $externalId = '' THEN external_id ELSE $externalId END,
       url = CASE WHEN $url = '' THEN url ELSE $url END,
       key = CASE WHEN EXISTS (
         SELECT 1 FROM post_issue_links o
         WHERE o.post_id = l.post_id AND o.provider = l.provider AND o.key = $key AND o.id <> l.id
       ) THEN key ELSE $key END,
       fetched_at = EXTRACT(EPOCH FROM NOW())::BIGINT, fetch_error = ''
   WHERE id = $id`,
);
const saveFailure = db.query(
  `UPDATE post_issue_links
   SET fetched_at = EXTRACT(EPOCH FROM NOW())::BIGINT, fetch_error = ?
   WHERE id = ?`,
);

export async function storeSnapshot(id: number, snapshot: IssueSnapshot) {
  await saveSnapshot.run({
    id,
    title: snapshot.title.slice(0, 500),
    state: snapshot.state,
    stateName: snapshot.stateName.slice(0, 100),
    at: snapshot.at,
    externalId: snapshot.externalId.slice(0, 100),
    url: snapshot.url.slice(0, 500),
    key: snapshot.key,
  });
}

export async function storeFailure(id: number, message: string) {
  await saveFailure.run(message.slice(0, 300), id);
}

const inFlight = new Map<number, Promise<void>>();

export function refreshIssueLink(link: IssueLinkRow): Promise<void> {
  const running = inFlight.get(link.id);
  if (running) return running;
  const task = (async () => {
    try {
      await storeSnapshot(link.id, await fetchIssue(link.provider, link.external_id || link.key));
    } catch (error) {
      const message =
        error instanceof TrackerError
          ? error.message
          : `Could not reach ${ISSUE_TRACKER_LABELS[link.provider]}.`;
      await saveFailure.run(message, link.id).catch(() => undefined);
    } finally {
      inFlight.delete(link.id);
    }
  })();
  inFlight.set(link.id, task);
  return task;
}

export function isIssueStale(link: IssueLinkRow, now = Math.floor(Date.now() / 1000)): boolean {
  return link.fetched_at === null || now - link.fetched_at > STALE_SECONDS;
}

export function refreshStaleIssues(links: IssueLinkRow[]) {
  for (const link of links) {
    if (isIssueStale(link)) void refreshIssueLink(link);
  }
}

const findByIssue = db.query<IssueLinkRow>(
  `SELECT ${issueLinkColumns} FROM post_issue_links
   WHERE provider = $provider
     AND (($externalId <> '' AND external_id = $externalId) OR ($key <> '' AND key = $key))`,
);

export async function refreshMatchingIssues(
  provider: IssueTracker,
  externalId: string,
  key: string,
): Promise<number> {
  const rows = await findByIssue.all({
    provider,
    externalId: externalId.slice(0, 100),
    key: keyFrom(key) ?? "",
  });
  await Promise.all(rows.map((row) => refreshIssueLink(row)));
  return rows.length;
}

export function serializeIssueLink(row: IssueLinkRow, staff: boolean) {
  return {
    id: row.id,
    provider: row.provider,
    key: row.key,
    url: row.url || null,
    title: row.title || row.key,
    state: (row.state || null) as IssueState | null,
    stateName: row.state_name || null,
    public: row.public === 1,
    fetchedAt: row.fetched_at,
    error: staff ? row.fetch_error || null : null,
  };
}
