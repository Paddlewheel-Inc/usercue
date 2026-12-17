import {
  isPmProvider,
  type PmConfig,
  type PmCreateMode,
  type PmProvider,
  stripHtml,
} from "@usercue/shared";
import { db } from "./db";
import { decryptSecret } from "./secret";
import { fetchIntegration } from "./transport";

export class PmError extends Error {}

export interface PmOptions {
  targets: { id: string; name: string }[];
  issueTypes: string[];
  states: { id: string; name: string }[];
}

interface Card {
  id: string;
  key: string;
  url: string;
}

interface CardInput {
  title: string;
  body: string;
  url: string;
  votes: number;
}

interface Adapter {
  options(secret: string, config: PmConfig): Promise<PmOptions>;
  create(secret: string, config: PmConfig, input: CardInput): Promise<Card>;
  move(secret: string, config: PmConfig, card: Card, state: string): Promise<void>;
}

async function call<T>(url: string, init: RequestInit, label: string): Promise<T> {
  let response: Response;
  try {
    response = await fetchIntegration(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PmError(`Couldn't reach ${label}.`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new PmError(`${label} rejected the credentials.`);
  }
  if (!response.ok) {
    const reason = providerMessage(await response.json().catch(() => null));
    if (reason) throw new PmError(`${label}: ${reason}`);
    if (response.status === 404) {
      throw new PmError(`${label} couldn't find that project, list, or card.`);
    }
    throw new PmError(`${label} answered with ${response.status}.`);
  }
  return (await response.json()) as T;
}

function providerMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const reply = body as {
    errors?: unknown;
    errorMessages?: unknown;
    err?: unknown;
  };
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  if (Array.isArray(reply.errors)) {
    const first = reply.errors[0] as {
      message?: unknown;
      extensions?: { userPresentableMessage?: unknown };
    };
    return text(first?.extensions?.userPresentableMessage) || text(first?.message);
  }
  if (Array.isArray(reply.errorMessages) && text(reply.errorMessages[0])) {
    return text(reply.errorMessages[0]);
  }
  if (reply.errors && typeof reply.errors === "object") {
    const first = Object.values(reply.errors as Record<string, unknown>).find((value) =>
      text(value),
    );
    if (first) return text(first);
  }
  return text(reply.err);
}

function description(input: CardInput) {
  const votes = input.votes === 1 ? "1 vote" : `${input.votes} votes`;
  return `${input.body}${input.body ? "\n\n" : ""}From UserCue (${votes}): ${input.url}`;
}

const linear: Adapter = {
  async options(secret, config) {
    const data = await call<{
      data?: {
        teams: {
          nodes: { id: string; name: string; states: { nodes: { id: string; name: string }[] } }[];
        };
      };
      errors?: { message: string }[];
    }>(
      "https://api.linear.app/graphql",
      {
        method: "POST",
        headers: { Authorization: secret, "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "{ teams { nodes { id name states { nodes { id name } } } } }",
        }),
      },
      "Linear",
    );
    if (!data.data) throw new PmError(data.errors?.[0]?.message ?? "Linear didn't answer.");
    const teams = data.data.teams.nodes;
    const team = teams.find((item) => item.id === config.teamId);
    return {
      targets: teams.map(({ id, name }) => ({ id, name })),
      issueTypes: [],
      states: team?.states.nodes ?? [],
    };
  },
  async create(secret, config, input) {
    const data = await call<{
      data?: { issueCreate: { issue: { id: string; identifier: string; url: string } } };
      errors?: { message: string }[];
    }>(
      "https://api.linear.app/graphql",
      {
        method: "POST",
        headers: { Authorization: secret, "Content-Type": "application/json" },
        body: JSON.stringify({
          query:
            "mutation Create($input: IssueCreateInput!) { issueCreate(input: $input) { issue { id identifier url } } }",
          variables: {
            input: { teamId: config.teamId, title: input.title, description: description(input) },
          },
        }),
      },
      "Linear",
    );
    const issue = data.data?.issueCreate.issue;
    if (!issue) throw new PmError(data.errors?.[0]?.message ?? "Linear didn't create the issue.");
    return { id: issue.id, key: issue.identifier, url: issue.url };
  },
  async move(secret, _config, card, state) {
    const data = await call<{ errors?: { message: string }[] }>(
      "https://api.linear.app/graphql",
      {
        method: "POST",
        headers: { Authorization: secret, "Content-Type": "application/json" },
        body: JSON.stringify({
          query:
            "mutation Move($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }",
          variables: { id: card.id, stateId: state },
        }),
      },
      "Linear",
    );
    if (data.errors?.length)
      throw new PmError(data.errors[0]?.message ?? "Linear refused the move.");
  },
};

function jiraBase(config: PmConfig) {
  const site = config.site?.replace(/\/+$/, "") ?? "";
  if (!/^https:\/\/[^/\s]+$/.test(site)) throw new PmError("Add your Jira site address.");
  return site;
}

const jiraHeaders = (secret: string, config: PmConfig) => ({
  Authorization: `Basic ${Buffer.from(`${config.email ?? ""}:${secret}`).toString("base64")}`,
  Accept: "application/json",
  "Content-Type": "application/json",
});

const jira: Adapter = {
  async options(secret, config) {
    const site = jiraBase(config);
    const projects = await call<{ values: { key: string; name: string }[] }>(
      `${site}/rest/api/3/project/search?maxResults=100`,
      { headers: jiraHeaders(secret, config) },
      "Jira",
    );
    let issueTypes: string[] = [];
    let states: { id: string; name: string }[] = [];
    if (config.projectKey) {
      const types = await call<{ name: string; statuses: { name: string }[] }[]>(
        `${site}/rest/api/3/project/${encodeURIComponent(config.projectKey)}/statuses`,
        { headers: jiraHeaders(secret, config) },
        "Jira",
      );
      issueTypes = types.map((type) => type.name);
      const chosen = types.find((type) => type.name === config.issueType) ?? types[0];
      states = [...new Set(chosen?.statuses.map((status) => status.name) ?? [])].map((name) => ({
        id: name,
        name,
      }));
    }
    return {
      targets: projects.values.map((project) => ({ id: project.key, name: project.name })),
      issueTypes,
      states,
    };
  },
  async create(secret, config, input) {
    const site = jiraBase(config);
    const text = description(input);
    const issue = await call<{ id: string; key: string }>(
      `${site}/rest/api/3/issue`,
      {
        method: "POST",
        headers: jiraHeaders(secret, config),
        body: JSON.stringify({
          fields: {
            project: { key: config.projectKey },
            issuetype: { name: config.issueType || "Task" },
            summary: input.title.slice(0, 250),
            description: {
              type: "doc",
              version: 1,
              content: text.split("\n\n").map((paragraph) => ({
                type: "paragraph",
                content: paragraph ? [{ type: "text", text: paragraph }] : [],
              })),
            },
          },
        }),
      },
      "Jira",
    );
    return { id: issue.id, key: issue.key, url: `${site}/browse/${issue.key}` };
  },
  async move(secret, config, card, state) {
    const site = jiraBase(config);
    const path = `${site}/rest/api/3/issue/${encodeURIComponent(card.key || card.id)}/transitions`;
    const { transitions } = await call<{ transitions: { id: string; to: { name: string } }[] }>(
      path,
      { headers: jiraHeaders(secret, config) },
      "Jira",
    );
    const transition = transitions.find(
      (item) => item.to.name.toLowerCase() === state.toLowerCase(),
    );
    if (!transition) {
      throw new PmError(`Jira can't move ${card.key} to ${state} from its current status.`);
    }
    const response = await fetchIntegration(path, {
      method: "POST",
      headers: jiraHeaders(secret, config),
      body: JSON.stringify({ transition: { id: transition.id } }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new PmError(`Jira answered with ${response.status}.`);
  },
};

const clickupList = (config: PmConfig) => {
  if (!config.listId || !/^\d{1,20}$/.test(config.listId)) {
    throw new PmError("Add the ClickUp list ID.");
  }
  return config.listId;
};

const clickup: Adapter = {
  async options(secret, config) {
    const list = await call<{ name: string; statuses: { status: string }[] }>(
      `https://api.clickup.com/api/v2/list/${clickupList(config)}`,
      { headers: { Authorization: secret } },
      "ClickUp",
    );
    return {
      targets: [{ id: clickupList(config), name: list.name }],
      issueTypes: [],
      states: list.statuses.map((item) => ({ id: item.status, name: item.status })),
    };
  },
  async create(secret, config, input) {
    const task = await call<{ id: string; url: string; custom_id?: string | null }>(
      `https://api.clickup.com/api/v2/list/${clickupList(config)}/task`,
      {
        method: "POST",
        headers: { Authorization: secret, "Content-Type": "application/json" },
        body: JSON.stringify({ name: input.title, description: description(input) }),
      },
      "ClickUp",
    );
    return { id: task.id, key: task.custom_id || task.id, url: task.url };
  },
  async move(secret, _config, card, state) {
    await call(
      `https://api.clickup.com/api/v2/task/${encodeURIComponent(card.id)}`,
      {
        method: "PUT",
        headers: { Authorization: secret, "Content-Type": "application/json" },
        body: JSON.stringify({ status: state }),
      },
      "ClickUp",
    );
  },
};

function trelloAuth(config: PmConfig, secret: string) {
  if (!config.apiKey?.trim()) throw new PmError("Add the Trello API key.");
  if (!secret.trim()) throw new PmError("Add the Trello API token.");
  return { key: config.apiKey.trim(), token: secret.trim() };
}

function trelloUrl(
  path: string,
  auth: { key: string; token: string },
  query?: Record<string, string>,
) {
  const url = new URL(`https://api.trello.com/1${path}`);
  url.searchParams.set("key", auth.key);
  url.searchParams.set("token", auth.token);
  for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);
  return url.href;
}

const trello: Adapter = {
  async options(secret, config) {
    const auth = trelloAuth(config, secret);
    const boards = await call<{ id: string; name: string }[]>(
      trelloUrl("/members/me/boards", auth, { fields: "name", filter: "open" }),
      { method: "GET" },
      "Trello",
    );
    let states: { id: string; name: string }[] = [];
    if (config.boardId) {
      const lists = await call<{ id: string; name: string }[]>(
        trelloUrl(`/boards/${encodeURIComponent(config.boardId)}/lists`, auth, {
          fields: "name",
          filter: "open",
        }),
        { method: "GET" },
        "Trello",
      );
      states = lists.map((list) => ({ id: list.id, name: list.name }));
    }
    return {
      targets: boards.map((board) => ({ id: board.id, name: board.name })),
      issueTypes: [],
      states,
    };
  },
  async create(secret, config, input) {
    const auth = trelloAuth(config, secret);
    if (!config.listId?.trim()) throw new PmError("Choose the Trello list for new cards.");
    const card = await call<{ id: string; shortLink?: string; shortUrl?: string; url?: string }>(
      trelloUrl("/cards", auth),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idList: config.listId,
          name: input.title.slice(0, 500),
          desc: description(input),
        }),
      },
      "Trello",
    );
    const key = card.shortLink || card.id;
    const url = card.shortUrl || card.url || `https://trello.com/c/${key}`;
    return { id: card.id, key, url };
  },
  async move(secret, config, card, state) {
    const auth = trelloAuth(config, secret);
    await call(
      trelloUrl(`/cards/${encodeURIComponent(card.id)}`, auth),
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idList: state }),
      },
      "Trello",
    );
  },
};

const ADAPTERS: Record<PmProvider, Adapter> = { linear, jira, clickup, trello };

interface ConnectionRow {
  provider: string;
  enabled: number;
  secret_cipher: string;
  secret_hash: string;
  config: string;
  create_mode: string;
  create_statuses: string;
  status_map: string;
  last_error: string;
  last_error_at: number | null;
}

const readConnection = db.query<ConnectionRow>("SELECT * FROM pm_connection WHERE id = 1");
const writeError = db.query(
  "UPDATE pm_connection SET last_error = ?, last_error_at = CASE WHEN ? = '' THEN NULL ELSE EXTRACT(EPOCH FROM NOW())::BIGINT END WHERE id = 1",
);
const readLink = db.query<{
  provider: string;
  external_id: string;
  key: string;
  url: string;
  created_at: number;
}>("SELECT provider, external_id, key, url, created_at FROM pm_links WHERE post_id = ?");
const insertLink = db.query(
  `INSERT INTO pm_links (post_id, provider, external_id, key, url) VALUES (?, ?, ?, ?, ?)
   ON CONFLICT (post_id) DO NOTHING`,
);
const deleteLink = db.query("DELETE FROM pm_links WHERE post_id = ?");
const trackIssue = db.query(
  `INSERT INTO post_issue_links (post_id, provider, key, external_id, url, title, created_by)
   VALUES (?, ?, ?, ?, ?, ?, NULL)
   ON CONFLICT (post_id, provider, key) DO NOTHING`,
);
const postForCard = db.query<{ title: string; body: string; vote_count: number }>(
  "SELECT title, body, vote_count FROM posts WHERE id = ?",
);

const parse = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

export interface Connection {
  provider: PmProvider;
  enabled: boolean;
  secret: string;
  secretHint: string | null;
  config: PmConfig;
  createMode: PmCreateMode;
  createStatuses: string[];
  statusMap: Record<string, string>;
  lastError: string;
  lastErrorAt: number | null;
}

export async function pmConnection(): Promise<Connection | null> {
  const row = await readConnection.get();
  if (!row || !isPmProvider(row.provider)) return null;
  let secret = "";
  try {
    secret = row.secret_cipher ? decryptSecret(row.secret_cipher) : "";
  } catch {
    secret = "";
  }
  return {
    provider: row.provider,
    enabled: row.enabled === 1,
    secret,
    secretHint: row.secret_hash ? row.secret_hash.slice(0, 12) : null,
    config: parse<PmConfig>(row.config, {}),
    createMode: (["manual", "created", "status"].includes(row.create_mode)
      ? row.create_mode
      : "manual") as PmCreateMode,
    createStatuses: parse<string[]>(row.create_statuses, []),
    statusMap: parse<Record<string, string>>(row.status_map, {}),
    lastError: row.last_error,
    lastErrorAt: row.last_error_at,
  };
}

export async function pmOptions(connection: Connection) {
  if (!connection.secret) throw new PmError("Add the credentials first.");
  return ADAPTERS[connection.provider].options(connection.secret, connection.config);
}

export async function cardFor(postId: number) {
  const row = await readLink.get(postId);
  return row
    ? { provider: row.provider, key: row.key, url: row.url, createdAt: row.created_at }
    : null;
}

export async function unlinkCard(postId: number) {
  await deleteLink.run(postId);
}

async function noteError(error: unknown) {
  const message = error instanceof PmError ? error.message : "The card update failed.";
  await writeError.run(message, message);
  return message;
}

const inFlight = new Map<number, Promise<Awaited<ReturnType<typeof cardFor>>>>();

export async function createCard(postId: number, origin: string, connection?: Connection | null) {
  const active = connection ?? (await pmConnection());
  if (!active?.enabled || !active.secret) throw new PmError("Connect a project tool first.");
  const pending = inFlight.get(postId);
  if (pending) return pending;
  const existing = await cardFor(postId);
  if (existing) return existing;
  const post = await postForCard.get(postId);
  if (!post) throw new PmError("Post not found.");
  const job = (async () => {
    try {
      const card = await ADAPTERS[active.provider].create(active.secret, active.config, {
        title: post.title,
        body: stripHtml(post.body).slice(0, 2000),
        url: `${origin}/post/${postId}`,
        votes: post.vote_count,
      });
      await insertLink.run(postId, active.provider, card.id, card.key, card.url);
      if ((active.provider === "linear" || active.provider === "jira") && card.key) {
        await trackIssue
          .run(postId, active.provider, card.key.toUpperCase(), card.id, card.url, post.title)
          .catch(() => undefined);
      }
      await writeError.run("", "");
      return cardFor(postId);
    } catch (error) {
      await noteError(error);
      throw error;
    } finally {
      inFlight.delete(postId);
    }
  })();
  inFlight.set(postId, job);
  return job;
}

export async function pmPostCreated(postId: number, origin: string) {
  try {
    const connection = await pmConnection();
    if (connection?.enabled && connection.createMode === "created") {
      await createCard(postId, origin, connection);
    }
  } catch {}
}

export async function pmStatusChanged(postId: number, status: string, origin: string) {
  try {
    const connection = await pmConnection();
    if (!connection?.enabled || !connection.secret) return;
    let link = await readLink.get(postId);
    if (!link && connection.createMode === "status" && connection.createStatuses.includes(status)) {
      await createCard(postId, origin, connection);
      link = await readLink.get(postId);
    }
    const state = connection.statusMap[status];
    if (!link || link.provider !== connection.provider || !state) return;
    await ADAPTERS[connection.provider].move(
      connection.secret,
      connection.config,
      { id: link.external_id, key: link.key, url: link.url },
      state,
    );
    await writeError.run("", "");
  } catch (error) {
    await noteError(error);
  }
}
