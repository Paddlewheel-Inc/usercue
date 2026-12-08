import { errorCode, errorMessage, UserCueError } from "./errors.js";
import { type Page, type PaginateOptions, paginate } from "./paginate.js";
import type {
  Board,
  BoardForm,
  BoardVisibility,
  Changelog,
  CreatePostInput,
  CreateReportInput,
  CreateTaskInput,
  FollowState,
  Me,
  Ok,
  Post,
  PostAuthor,
  PostDetail,
  PostListParams,
  PostVisibility,
  PostVisibilitySetting,
  ProgressItem,
  ReportGroup,
  ResolveReportInput,
  RoadmapPage,
  SimilarPost,
  StatusCategory,
  Tag,
  Task,
  TaskCounts,
  TaskListParams,
  UpdatePostInput,
  UpdateTaskInput,
  WorkflowStatus,
  WorkflowStatusInput,
} from "./types.js";

export type QueryValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly (string | number)[];
export type Query = Record<string, QueryValue>;
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface UserCueOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
}

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  retry?: boolean;
}

interface RawResponse {
  status: number;
  statusText: string;
  headers: Headers;
  text: string;
}

const API_PREFIX = "/api/v1";
const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS", "PUT", "DELETE"]);
const RETRY_STATUSES = new Set([408, 425, 429]);
const MAX_RETRY_WAIT_MS = 60_000;

class Timeout extends Error {}

const shouldRetry = (status: number) => RETRY_STATUSES.has(status) || status >= 500;
const segment = (value: string | number) => encodeURIComponent(String(value));

export function encodeQuery(query: Query | undefined): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      if (value.length) params.append(key, value.join(","));
      continue;
    }
    params.append(key, String(value));
  }
  const search = params.toString();
  return search ? `?${search}` : "";
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

function parseBody(response: RawResponse): unknown {
  if (!response.text) return undefined;
  if (!(response.headers.get("content-type") ?? "").includes("json")) return response.text;
  try {
    return JSON.parse(response.text);
  } catch {
    return response.text;
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class UserCue {
  readonly baseUrl: string;
  readonly posts: PostsResource;
  readonly boards: BoardsResource;
  readonly tags: TagsResource;
  readonly workflow: WorkflowResource;
  readonly changelog: ChangelogResource;
  readonly tasks: TasksResource;
  readonly reports: ReportsResource;
  readonly #apiKey: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;
  readonly #retries: number;
  readonly #retryDelayMs: number;

  constructor(options: UserCueOptions) {
    if (!options?.baseUrl) throw new TypeError("UserCue needs a baseUrl.");
    if (!options.apiKey) throw new TypeError("UserCue needs an apiKey.");
    const baseUrl = options.baseUrl
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/api\/v1$/, "");
    try {
      new URL(baseUrl);
    } catch {
      throw new TypeError("baseUrl must be an absolute URL, such as https://feedback.example.com.");
    }
    const fetchImpl = options.fetch ?? globalThis.fetch?.bind(globalThis);
    if (!fetchImpl) throw new TypeError("No fetch is available. Pass one in the fetch option.");
    this.baseUrl = baseUrl;
    this.#apiKey = options.apiKey;
    this.#fetch = fetchImpl;
    this.#timeoutMs = options.timeoutMs ?? 30_000;
    this.#retries = Math.max(0, Math.floor(options.retries ?? 2));
    this.#retryDelayMs = Math.max(0, options.retryDelayMs ?? 500);
    this.posts = new PostsResource(this);
    this.boards = new BoardsResource(this);
    this.tags = new TagsResource(this);
    this.workflow = new WorkflowResource(this);
    this.changelog = new ChangelogResource(this);
    this.tasks = new TasksResource(this);
    this.reports = new ReportsResource(this);
  }

  me(): Promise<Me> {
    return this.request("GET", "/me");
  }

  paginate<T>(fetchPage: (page: Page) => Promise<T[]>, options?: PaginateOptions) {
    return paginate(fetchPage, options);
  }

  url(path: string, query?: Query): string {
    const clean = path.startsWith("/") ? path : `/${path}`;
    const prefixed =
      clean === API_PREFIX || clean.startsWith(`${API_PREFIX}/`) ? clean : `${API_PREFIX}${clean}`;
    return `${this.baseUrl}${prefixed}${encodeQuery(query)}`;
  }

  async request<T = unknown>(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const verb = method.toUpperCase();
    const url = this.url(path, options.query);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: "application/json",
    };
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    const retry = options.retry ?? IDEMPOTENT_METHODS.has(verb);

    for (let attempt = 0; ; attempt++) {
      const canRetry = retry && attempt < this.#retries;
      const backoff = this.#retryDelayMs * 2 ** attempt;
      let response: RawResponse;
      try {
        response = await this.#send(verb, url, headers, body, options.signal);
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (canRetry) {
          await sleep(backoff, options.signal);
          continue;
        }
        const timedOut = error instanceof Timeout;
        throw new UserCueError(
          timedOut
            ? `UserCue did not answer within ${this.#timeoutMs / 1000} seconds.`
            : `Could not reach UserCue: ${error instanceof Error ? error.message : String(error)}`,
          {
            status: 0,
            code: timedOut ? "timeout" : "network_error",
            method: verb,
            url,
            cause: timedOut ? undefined : error,
          },
        );
      }

      const payload = parseBody(response);
      if (response.status >= 200 && response.status < 300) return payload as T;

      const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
      const wait = retryAfter === null ? backoff : retryAfter * 1000;
      if (canRetry && shouldRetry(response.status) && wait <= MAX_RETRY_WAIT_MS) {
        await sleep(wait, options.signal);
        continue;
      }
      throw new UserCueError(errorMessage(payload, response.status, response.statusText), {
        status: response.status,
        code: errorCode(payload),
        body: payload,
        retryAfter,
        method: verb,
        url,
      });
    }
  }

  async #send(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<RawResponse> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.#timeoutMs);
    const onAbort = () => controller.abort(signal?.reason);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    const fetchImpl = this.#fetch;
    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
      return {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
        text: await response.text(),
      };
    } catch (error) {
      if (timedOut) throw new Timeout();
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}

type ListQuery<P> = Omit<P, "limit" | "offset">;

export class PostsResource {
  readonly #client: UserCue;

  constructor(client: UserCue) {
    this.#client = client;
  }

  list(params: PostListParams = {}): Promise<Post[]> {
    return this.#client.request("GET", "/posts", { query: { ...params } });
  }

  iterate(params: ListQuery<PostListParams> = {}, options: PaginateOptions = {}) {
    return paginate((page) => this.list({ ...params, ...page }), { pageSize: 100, ...options });
  }

  get(id: number): Promise<PostDetail> {
    return this.#client.request("GET", `/posts/${segment(id)}`);
  }

  create(input: CreatePostInput): Promise<Post> {
    return this.#client.request("POST", "/posts", { body: input });
  }

  update(id: number, patch: UpdatePostInput): Promise<Post> {
    return this.#client.request("PATCH", `/posts/${segment(id)}`, { body: patch });
  }

  /** Delete a post. A `reason` is sent to the author as a private message. */
  delete(id: number, options: { reason?: string } = {}): Promise<Ok & { messaged?: boolean }> {
    return this.#client.request("DELETE", `/posts/${segment(id)}`, {
      query: { reason: options.reason },
    });
  }

  deleteComment(id: number, commentId: number): Promise<Ok> {
    return this.#client.request("DELETE", `/posts/${segment(id)}/comments/${segment(commentId)}`);
  }

  pin(id: number, pinned = true): Promise<{ ok: true; pinned: boolean }> {
    return this.#client.request("POST", `/posts/${segment(id)}/pin`, { body: { pinned } });
  }

  archive(id: number, archived = true): Promise<{ ok: true; archived: boolean }> {
    return this.#client.request("POST", `/posts/${segment(id)}/archive`, { body: { archived } });
  }

  merge(id: number, targetId: number): Promise<{ targetId: number }> {
    return this.#client.request("POST", `/posts/${segment(id)}/merge`, { body: { targetId } });
  }

  getFollow(id: number): Promise<FollowState> {
    return this.#client.request("GET", `/posts/${segment(id)}/follow`);
  }

  follow(id: number): Promise<FollowState> {
    return this.#client.request("POST", `/posts/${segment(id)}/follow`);
  }

  unfollow(id: number): Promise<FollowState> {
    return this.#client.request("DELETE", `/posts/${segment(id)}/follow`);
  }

  similar(q: string): Promise<{ posts: SimilarPost[] }> {
    return this.#client.request("GET", "/posts/similar", { query: { q } });
  }

  authors(params: { board?: string } = {}): Promise<PostAuthor[]> {
    return this.#client.request("GET", "/posts/authors", { query: { ...params } });
  }

  getVisibility(id: number): Promise<PostVisibilitySetting> {
    return this.#client.request("GET", `/posts/${segment(id)}/visibility`);
  }

  setVisibility(
    id: number,
    input: { visibility: PostVisibility; roleIds?: number[] },
  ): Promise<PostVisibilitySetting> {
    return this.#client.request("PUT", `/posts/${segment(id)}/visibility`, { body: input });
  }

  progress(id: number): Promise<{ items: ProgressItem[] }> {
    return this.#client.request("GET", `/posts/${segment(id)}/progress`);
  }
}

type BoardSummary = Pick<Board, "id" | "slug" | "name" | "icon">;

export class BoardsResource {
  readonly #client: UserCue;

  constructor(client: UserCue) {
    this.#client = client;
  }

  list(): Promise<Board[]> {
    return this.#client.request("GET", "/boards");
  }

  form(slug: string): Promise<BoardForm> {
    return this.#client.request("GET", `/boards/${segment(slug)}/form`);
  }

  roles(): Promise<{ id: number; name: string }[]> {
    return this.#client.request("GET", "/boards/roles");
  }

  setGuidelines(slug: string, guidelines: string): Promise<BoardSummary & { guidelines: string }> {
    return this.#client.request("PUT", `/boards/${segment(slug)}/guidelines`, {
      body: { guidelines },
    });
  }

  setVisibility(
    slug: string,
    input: { visibility: BoardVisibility; roleIds?: number[] },
  ): Promise<BoardSummary & { visibility: BoardVisibility; roleIds: number[] }> {
    return this.#client.request("PUT", `/boards/${segment(slug)}/visibility`, { body: input });
  }
}

export class TagsResource {
  readonly #client: UserCue;

  constructor(client: UserCue) {
    this.#client = client;
  }

  list(): Promise<Tag[]> {
    return this.#client.request("GET", "/tags");
  }
}

export class WorkflowResource {
  readonly #client: UserCue;

  constructor(client: UserCue) {
    this.#client = client;
  }

  list(): Promise<WorkflowStatus[]> {
    return this.#client.request("GET", "/workflow");
  }

  create(input: WorkflowStatusInput & { category: StatusCategory }): Promise<WorkflowStatus> {
    return this.#client.request("POST", "/workflow", { body: input });
  }

  update(id: string, input: WorkflowStatusInput): Promise<WorkflowStatus> {
    return this.#client.request("PATCH", `/workflow/${segment(id)}`, { body: input });
  }

  roadmap(): Promise<RoadmapPage> {
    return this.#client.request("GET", "/workflow/roadmap");
  }

  setRoadmap(input: { title: string; intro: string }): Promise<RoadmapPage> {
    return this.#client.request("PUT", "/workflow/roadmap", { body: input });
  }
}

export class ChangelogResource {
  readonly #client: UserCue;

  constructor(client: UserCue) {
    this.#client = client;
  }

  list(): Promise<Changelog> {
    return this.#client.request("GET", "/changelog");
  }
}

export class TasksResource {
  readonly #client: UserCue;

  constructor(client: UserCue) {
    this.#client = client;
  }

  list(params: TaskListParams = {}): Promise<Task[]> {
    return this.#client.request("GET", "/tasks", { query: { ...params } });
  }

  iterate(params: ListQuery<TaskListParams> = {}, options: PaginateOptions = {}) {
    return paginate((page) => this.list({ ...params, ...page }), { pageSize: 200, ...options });
  }

  counts(params: ListQuery<TaskListParams> = {}): Promise<TaskCounts> {
    return this.#client.request("GET", "/tasks/counts", { query: { ...params } });
  }

  create(input: CreateTaskInput): Promise<Task> {
    return this.#client.request("POST", "/tasks", { body: input });
  }

  update(id: number, patch: UpdateTaskInput): Promise<Task> {
    return this.#client.request("PATCH", `/tasks/${segment(id)}`, { body: patch });
  }

  addBlocker(id: number, blockerId: number): Promise<Ok> {
    return this.#client.request("PUT", `/tasks/${segment(id)}/blockers/${segment(blockerId)}`);
  }

  addMember(id: number, userId: number): Promise<Ok> {
    return this.#client.request("PUT", `/tasks/${segment(id)}/members/${segment(userId)}`);
  }
}

export class ReportsResource {
  readonly #client: UserCue;

  constructor(client: UserCue) {
    this.#client = client;
  }

  create(input: CreateReportInput): Promise<Ok> {
    return this.#client.request("POST", "/reports", { body: input });
  }

  list(): Promise<ReportGroup[]> {
    return this.#client.request("GET", "/reports");
  }

  count(): Promise<{ open: number }> {
    return this.#client.request("GET", "/reports/count");
  }

  resolve(input: ResolveReportInput): Promise<{ ok: true; resolved?: number }> {
    return this.#client.request("POST", "/reports/resolve", { body: input });
  }
}
