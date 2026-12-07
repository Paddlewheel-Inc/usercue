import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { decryptSecret, encryptSecret, hashSecret } from "./secret";
import { fetchIntegration } from "./transport";

export const GITHUB_KINDS = ["issue", "pull", "release"] as const;
export type GithubKind = (typeof GITHUB_KINDS)[number];
export const SHIPPABLE_STATES = ["merged", "released"];

const STALE_SECONDS = 10 * 60;
const TIMEOUT_MS = 5000;
const API = "https://api.github.com";

export interface GithubTarget {
  kind: GithubKind;
  owner: string;
  repo: string;
  ref: string;
}

export interface GithubLinkRow {
  id: number;
  post_id: number;
  kind: GithubKind;
  owner: string;
  repo: string;
  ref: string;
  url: string;
  public: number;
  title: string;
  state: string;
  fetched_at: number | null;
  fetch_error: string;
  created_at: number;
  state_changed_at?: number | null;
}

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

const encodeTag = (tag: string) => tag.split("/").map(encodeURIComponent).join("/");

export function parseGithubUrl(input: string): GithubTarget | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const [owner, repo, section, ...rest] = parts;
  if (!owner || !repo || !OWNER.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") {
    return null;
  }
  const base = { owner: owner.toLowerCase(), repo: repo.toLowerCase() };
  if ((section === "issues" || section === "pull") && rest[0] && /^\d{1,9}$/.test(rest[0])) {
    if (Number(rest[0]) < 1) return null;
    return { kind: section === "pull" ? "pull" : "issue", ...base, ref: String(Number(rest[0])) };
  }
  if (section === "releases" && rest[0] === "tag" && rest.length > 1) {
    let tag: string;
    try {
      tag = rest.slice(1).map(decodeURIComponent).join("/");
    } catch {
      return null;
    }
    if (!tag || tag.length > 200 || /[\s\p{Cc}]/u.test(tag)) return null;
    // git refuses these too, and they would step out of the release path on the API
    if (tag.split("/").some((part) => part === "" || part === "." || part === "..")) return null;
    return { kind: "release", ...base, ref: tag };
  }
  return null;
}

export function githubUrl(target: GithubTarget): string {
  const root = `https://github.com/${target.owner}/${target.repo}`;
  if (target.kind === "release") return `${root}/releases/tag/${encodeTag(target.ref)}`;
  return `${root}/${target.kind === "pull" ? "pull" : "issues"}/${target.ref}`;
}

export function fallbackTitle(target: GithubTarget): string {
  const name = `${target.owner}/${target.repo}`;
  return target.kind === "release" ? `${name} ${target.ref}` : `${name}#${target.ref}`;
}

interface Snapshot {
  title: string;
  state: string;
  at: number | null;
}

type IssueBody = { title?: string; state?: string; closed_at?: string | null };
type PullBody = IssueBody & { merged?: boolean; merged_at?: string | null; draft?: boolean };
type ReleaseBody = {
  name?: string | null;
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
};

export function epochOf(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export function pullChangedAt(pull: PullBody): number | null {
  const state = pullState(pull);
  if (state === "merged") return epochOf(pull.merged_at);
  if (state === "closed") return epochOf(pull.closed_at);
  return null;
}

export function releaseChangedAt(release: ReleaseBody): number | null {
  return release.draft ? null : epochOf(release.published_at);
}

function issueChangedAt(issue: IssueBody): number | null {
  return issue.state === "closed" ? epochOf(issue.closed_at) : null;
}

export function pullState(pull: PullBody): string {
  if (pull.merged || pull.merged_at) return "merged";
  if (pull.state === "closed") return "closed";
  return pull.draft ? "draft" : "open";
}

export function releaseState(release: ReleaseBody): string {
  if (release.draft) return "draft";
  return release.prerelease ? "prerelease" : "released";
}

export class GithubError extends Error {}

const readSecrets = db.query<{ token: string; webhook: string }>(
  `SELECT github_token_cipher AS token, github_webhook_secret_cipher AS webhook
   FROM workspace WHERE id = 1`,
);

export async function githubSecretsSet() {
  const row = await readSecrets.get();
  return { token: Boolean(row?.token), webhook: Boolean(row?.webhook) };
}

export async function githubWebhookSecret(): Promise<string | null> {
  const cipher = (await readSecrets.get())?.webhook;
  if (!cipher) return null;
  try {
    return decryptSecret(cipher);
  } catch {
    return null;
  }
}

const writeToken = db.query(
  "UPDATE workspace SET github_token_cipher = ?, github_token_hash = ? WHERE id = 1",
);
const writeWebhookSecret = db.query(
  "UPDATE workspace SET github_webhook_secret_cipher = ? WHERE id = 1",
);

export async function saveGithubToken(token: string | null) {
  await writeToken.run(token ? encryptSecret(token) : "", token ? hashSecret(token) : "");
}

export async function saveGithubWebhookSecret(secret: string | null) {
  await writeWebhookSecret.run(secret ? encryptSecret(secret) : "");
}

async function githubToken(): Promise<string> {
  const cipher = (await readSecrets.get())?.token;
  if (!cipher) return "";
  try {
    return decryptSecret(cipher);
  } catch {
    return "";
  }
}

async function request(path: string): Promise<unknown> {
  const token = await githubToken();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "UserCue",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetchIntegration(`${API}${path}`, {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new GithubError("GitHub did not respond.");
  }
  if (res.status === 404) {
    throw new GithubError(
      token ? "Not found on GitHub." : "Not found on GitHub. Private repositories need a token.",
    );
  }
  if (res.status === 403 || res.status === 429) {
    throw new GithubError("GitHub rate limit reached. Add a token to raise it.");
  }
  if (res.status === 401) throw new GithubError("GitHub rejected the saved token.");
  if (!res.ok) throw new GithubError(`GitHub returned ${res.status}.`);
  return res.json();
}

export async function fetchSnapshot(target: GithubTarget): Promise<Snapshot> {
  const repo = `/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`;
  if (target.kind === "pull") {
    const pull = (await request(`${repo}/pulls/${target.ref}`)) as PullBody;
    return { title: String(pull.title ?? ""), state: pullState(pull), at: pullChangedAt(pull) };
  }
  if (target.kind === "issue") {
    const issue = (await request(`${repo}/issues/${target.ref}`)) as IssueBody;
    return {
      title: String(issue.title ?? ""),
      state: issue.state === "closed" ? "closed" : "open",
      at: issueChangedAt(issue),
    };
  }
  const release = (await request(`${repo}/releases/tags/${encodeTag(target.ref)}`)) as ReleaseBody;
  return {
    title: String(release.name || release.tag_name || target.ref),
    state: releaseState(release),
    at: releaseChangedAt(release),
  };
}

const changedAtSql = (state: string, at: string) =>
  `state_changed_at = COALESCE(${at}::bigint, CASE WHEN state IS DISTINCT FROM ${state}
     THEN EXTRACT(EPOCH FROM NOW())::BIGINT ELSE state_changed_at END)`;

const saveSnapshot = db.query(
  `UPDATE post_github_links
   SET title = $title, ${changedAtSql("$state", "$at")}, state = $state,
       fetched_at = EXTRACT(EPOCH FROM NOW())::BIGINT, fetch_error = ''
   WHERE id = $id`,
);
const saveFailure = db.query(
  `UPDATE post_github_links
   SET fetched_at = EXTRACT(EPOCH FROM NOW())::BIGINT, fetch_error = ?
   WHERE id = ?`,
);

const inFlight = new Map<number, Promise<void>>();

export function refreshLink(link: GithubLinkRow): Promise<void> {
  const running = inFlight.get(link.id);
  if (running) return running;
  const task = (async () => {
    try {
      const snapshot = await fetchSnapshot(link);
      await saveSnapshot.run({
        title: snapshot.title.slice(0, 500),
        state: snapshot.state,
        at: snapshot.at,
        id: link.id,
      });
    } catch (error) {
      const message = error instanceof GithubError ? error.message : "Could not reach GitHub.";
      await saveFailure.run(message, link.id).catch(() => undefined);
    } finally {
      inFlight.delete(link.id);
    }
  })();
  inFlight.set(link.id, task);
  return task;
}

export function isStale(link: GithubLinkRow, now = Math.floor(Date.now() / 1000)): boolean {
  return link.fetched_at === null || now - link.fetched_at > STALE_SECONDS;
}

export function refreshStale(links: GithubLinkRow[]) {
  for (const link of links) {
    if (isStale(link)) void refreshLink(link);
  }
}

export function verifyGithubSignature(secret: string, body: string, header: string): boolean {
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match?.[1]) return false;
  const expected = createHmac("sha256", secret).update(body, "utf8").digest();
  const given = Buffer.from(match[1], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const updateByTarget = db.query<{ id: number }>(
  `UPDATE post_github_links
   SET title = $title, ${changedAtSql("$state", "$at")}, state = $state,
       fetched_at = EXTRACT(EPOCH FROM NOW())::BIGINT, fetch_error = ''
   WHERE kind IN (SELECT jsonb_array_elements_text($kinds::text::jsonb)) AND owner = $owner AND repo = $repo AND ref = $ref
   RETURNING id`,
);

interface WebhookPayload {
  repository?: { full_name?: string };
  pull_request?: PullBody & { number?: number };
  issue?: IssueBody & { number?: number; pull_request?: unknown };
  release?: ReleaseBody;
}

export async function applyGithubEvent(event: string, payload: WebhookPayload): Promise<number> {
  const [owner, repo] = (payload.repository?.full_name ?? "").toLowerCase().split("/");
  if (!owner || !repo) return 0;
  const base = { owner, repo };
  let update: {
    kinds: GithubKind[];
    ref: string;
    title: string;
    state: string;
    at: number | null;
  } | null = null;
  if (event === "pull_request" && payload.pull_request?.number) {
    update = {
      kinds: ["pull", "issue"],
      ref: String(payload.pull_request.number),
      title: String(payload.pull_request.title ?? ""),
      state: pullState(payload.pull_request),
      at: pullChangedAt(payload.pull_request),
    };
  } else if (event === "issues" && payload.issue?.number && !payload.issue.pull_request) {
    update = {
      kinds: ["issue"],
      ref: String(payload.issue.number),
      title: String(payload.issue.title ?? ""),
      state: payload.issue.state === "closed" ? "closed" : "open",
      at: issueChangedAt(payload.issue),
    };
  } else if (event === "release" && payload.release?.tag_name) {
    update = {
      kinds: ["release"],
      ref: payload.release.tag_name,
      title: String(payload.release.name || payload.release.tag_name),
      state: releaseState(payload.release),
      at: releaseChangedAt(payload.release),
    };
  }
  if (!update) return 0;
  const rows = await updateByTarget.all({
    ...base,
    kinds: JSON.stringify(update.kinds),
    ref: update.ref,
    title: update.title.slice(0, 500),
    state: update.state,
    at: update.at,
  });
  return rows.length;
}
