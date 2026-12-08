import { describe, expect, test } from "bun:test";
import { encodeQuery, type FetchLike, parseRetryAfter, UserCue } from "./client.js";
import { UserCueError } from "./errors.js";
import { paginate } from "./paginate.js";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

type Reply = Response | Error | ((signal: AbortSignal) => Promise<Response>);

function fakeFetch(...replies: Reply[]) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body as string | undefined,
    });
    const reply = replies.shift();
    if (!reply) throw new Error("No reply left in the fake fetch");
    if (reply instanceof Error) throw reply;
    if (typeof reply === "function") return reply(init.signal as AbortSignal);
    return reply;
  };
  return { fetch, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

function client(fetch: FetchLike, options: { retries?: number; timeoutMs?: number } = {}) {
  return new UserCue({
    baseUrl: "https://feedback.example.com",
    apiKey: "uc_test",
    fetch,
    retryDelayMs: 1,
    ...options,
  });
}

async function failure(promise: Promise<unknown>): Promise<UserCueError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof UserCueError) return error;
    throw error;
  }
  throw new Error("Expected the request to fail");
}

const neverAnswers = (signal: AbortSignal) =>
  new Promise<Response>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

describe("requests", () => {
  test("sends the key as a bearer token to /api/v1", async () => {
    const { fetch, calls } = fakeFetch(json({ id: 1, name: "Ana" }));
    const me = await client(fetch).me();
    expect(me).toEqual({ id: 1, name: "Ana" } as never);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://feedback.example.com/api/v1/me");
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.headers.Authorization).toBe("Bearer uc_test");
    expect(calls[0]?.headers.Accept).toBe("application/json");
    expect(calls[0]?.headers["Content-Type"]).toBeUndefined();
    expect(calls[0]?.body).toBeUndefined();
  });

  test("accepts a base URL that already ends in /api/v1", async () => {
    const { fetch, calls } = fakeFetch(json([]), json([]));
    const api = new UserCue({
      baseUrl: "https://feedback.example.com/api/v1/",
      apiKey: "uc_x",
      fetch,
    });
    expect(api.baseUrl).toBe("https://feedback.example.com");
    await api.boards.list();
    await api.request("GET", "/api/v1/tags");
    expect(calls.map((call) => call.url)).toEqual([
      "https://feedback.example.com/api/v1/boards",
      "https://feedback.example.com/api/v1/tags",
    ]);
  });

  test("encodes JSON bodies", async () => {
    const created = { id: 7, title: "Dark mode" };
    const { fetch, calls } = fakeFetch(json(created, 201));
    const input = { board: "ideas", title: "Dark mode", body: "Please", fields: { "3": true } };
    expect(await client(fetch).posts.create(input)).toEqual(created as never);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url).toBe("https://feedback.example.com/api/v1/posts");
    expect(calls[0]?.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(calls[0]?.body ?? "")).toEqual(input);
  });

  test("sends roadmap options for workflow statuses and the roadmap page", async () => {
    const page = { title: "What's next", intro: "", custom: true };
    const { fetch, calls } = fakeFetch(json({ id: "planned" }), json(page), json(page));
    const api = client(fetch);
    await api.workflow.update("planned", {
      name: "Planned",
      icon: "default",
      color: "#0ea5e9",
      roadmap: false,
      description: "Next up",
    });
    expect(await api.workflow.roadmap()).toEqual(page);
    await api.workflow.setRoadmap({ title: "What's next", intro: "" });
    expect(JSON.parse(calls[0]?.body ?? "")).toEqual({
      name: "Planned",
      icon: "default",
      color: "#0ea5e9",
      roadmap: false,
      description: "Next up",
    });
    expect(calls[1]?.url).toBe("https://feedback.example.com/api/v1/workflow/roadmap");
    expect(calls[2]?.method).toBe("PUT");
    expect(JSON.parse(calls[2]?.body ?? "")).toEqual({ title: "What's next", intro: "" });
  });

  test("encodes path segments", async () => {
    const { fetch, calls } = fakeFetch(json({}), json({ ok: true }));
    const api = client(fetch);
    await api.boards.form("feature requests/2");
    await api.tasks.addMember(4, 9);
    expect(calls[0]?.url).toBe(
      "https://feedback.example.com/api/v1/boards/feature%20requests%2F2/form",
    );
    expect(calls[1]?.url).toBe("https://feedback.example.com/api/v1/tasks/4/members/9");
    expect(calls[1]?.method).toBe("PUT");
  });

  test("sends a removal reason only when one is given", async () => {
    const { fetch, calls } = fakeFetch(json({ ok: true, messaged: true }), json({ ok: true }));
    const api = client(fetch);
    expect(await api.posts.delete(3, { reason: "Duplicate of #2" })).toEqual({
      ok: true,
      messaged: true,
    });
    await api.posts.delete(4);
    expect(calls[0]?.url).toBe(
      "https://feedback.example.com/api/v1/posts/3?reason=Duplicate+of+%232",
    );
    expect(calls[1]?.url).toBe("https://feedback.example.com/api/v1/posts/4");
  });

  test("encodes list filters", async () => {
    const { fetch, calls } = fakeFetch(json([]), json([]), json({ total: 0 }));
    const api = client(fetch);
    await api.posts.list({
      board: "ideas",
      q: "dark mode & more",
      tag: [3, 4],
      tagMode: "all",
      createdAfter: "2026-01-01",
      minVotes: 2,
      sort: "trending",
      archived: undefined,
    });
    await api.tasks.list({ person: "me", status: "open", subtasks: false, limit: 20 });
    await api.tasks.counts({ priority: "high" });
    const search = (index: number) => new URL(calls[index]?.url ?? "").searchParams;
    expect(Object.fromEntries(search(0))).toEqual({
      board: "ideas",
      q: "dark mode & more",
      tag: "3,4",
      tagMode: "all",
      createdAfter: "2026-01-01",
      minVotes: "2",
      sort: "trending",
    });
    expect(Object.fromEntries(search(1))).toEqual({
      person: "me",
      status: "open",
      subtasks: "false",
      limit: "20",
    });
    expect(calls[2]?.url).toBe("https://feedback.example.com/api/v1/tasks/counts?priority=high");
  });

  test("leaves out empty query values", () => {
    expect(encodeQuery({ a: undefined, b: null, c: [], d: "" })).toBe("?d=");
    expect(encodeQuery({})).toBe("");
    expect(encodeQuery(undefined)).toBe("");
  });

  test("returns undefined for an empty reply", async () => {
    const { fetch } = fakeFetch(new Response(null, { status: 204 }));
    expect(await client(fetch).request("DELETE", "/posts/1/follow")).toBeUndefined();
  });

  test("rejects a missing key or a relative base URL", () => {
    const { fetch } = fakeFetch();
    expect(() => new UserCue({ baseUrl: "https://x.example", apiKey: "", fetch })).toThrow(
      TypeError,
    );
    expect(() => new UserCue({ baseUrl: "/feedback", apiKey: "uc_x", fetch })).toThrow(TypeError);
  });
});

describe("errors", () => {
  test("maps { error } to UserCueError", async () => {
    const { fetch } = fakeFetch(json({ error: "Forbidden" }, 403));
    const error = await failure(client(fetch).posts.delete(3));
    expect(error).toBeInstanceOf(UserCueError);
    expect(error.name).toBe("UserCueError");
    expect(error.status).toBe(403);
    expect(error.message).toBe("Forbidden");
    expect(error.code).toBeNull();
    expect(error.body).toEqual({ error: "Forbidden" });
    expect(error.method).toBe("DELETE");
    expect(error.url).toBe("https://feedback.example.com/api/v1/posts/3");
  });

  test("keeps the error code", async () => {
    const body = { error: "You are out of votes.", code: "vote_limit" };
    const { fetch } = fakeFetch(json(body, 409));
    const error = await failure(client(fetch).request("POST", "/posts/1/vote"));
    expect(error.status).toBe(409);
    expect(error.code).toBe("vote_limit");
  });

  test("reads validation issues", async () => {
    const body = { success: false, issues: [{ message: "Invalid length" }, { message: "Bad" }] };
    const { fetch } = fakeFetch(json(body, 400));
    const error = await failure(client(fetch).posts.list({ limit: 500 }));
    expect(error.status).toBe(400);
    expect(error.message).toBe("Invalid length; Bad");
  });

  test("falls back to the status for HTML error pages", async () => {
    const page = new Response("<html>Bad gateway</html>", {
      status: 502,
      statusText: "Bad Gateway",
      headers: { "content-type": "text/html" },
    });
    const { fetch } = fakeFetch(page);
    const error = await failure(client(fetch, { retries: 0 }).me());
    expect(error.status).toBe(502);
    expect(error.message).toBe("HTTP 502 Bad Gateway");
  });

  test("reports network failures with status 0", async () => {
    const { fetch } = fakeFetch(new TypeError("fetch failed"));
    const error = await failure(client(fetch, { retries: 0 }).me());
    expect(error.status).toBe(0);
    expect(error.code).toBe("network_error");
    expect(error.cause).toBeInstanceOf(TypeError);
  });

  test("times out", async () => {
    const { fetch } = fakeFetch(neverAnswers);
    const error = await failure(client(fetch, { retries: 0, timeoutMs: 20 }).me());
    expect(error.status).toBe(0);
    expect(error.code).toBe("timeout");
  });

  test("passes a caller's abort through untouched", async () => {
    const { fetch, calls } = fakeFetch(neverAnswers, neverAnswers);
    const controller = new AbortController();
    const pending = client(fetch).request("GET", "/me", { signal: controller.signal });
    controller.abort(new Error("stopped"));
    await expect(pending).rejects.toThrow("stopped");
    expect(calls).toHaveLength(1);
  });
});

describe("retries", () => {
  test("retries a GET after a server error", async () => {
    const { fetch, calls } = fakeFetch(json({ error: "Down" }, 503), json([{ id: 1 }]));
    expect(await client(fetch).tags.list()).toEqual([{ id: 1 }] as never);
    expect(calls).toHaveLength(2);
  });

  test("waits for Retry-After on 429", async () => {
    const { fetch, calls } = fakeFetch(
      json({ error: "Too many requests" }, 429, { "Retry-After": "0" }),
      json({ open: 2 }),
    );
    expect(await client(fetch).reports.count()).toEqual({ open: 2 });
    expect(calls).toHaveLength(2);
  });

  test("gives up when Retry-After is too long", async () => {
    const { fetch, calls } = fakeFetch(
      json({ error: "Too many requests" }, 429, { "Retry-After": "3600" }),
    );
    const error = await failure(client(fetch).me());
    expect(error.status).toBe(429);
    expect(error.retryAfter).toBe(3600);
    expect(calls).toHaveLength(1);
  });

  test("stops after the retry budget", async () => {
    const down = () => json({ error: "Internal server error" }, 500);
    const { fetch, calls } = fakeFetch(down(), down(), down(), down());
    const error = await failure(client(fetch, { retries: 2 }).me());
    expect(error.status).toBe(500);
    expect(calls).toHaveLength(3);
  });

  test("retries network failures and timeouts on idempotent requests", async () => {
    const { fetch, calls } = fakeFetch(
      new TypeError("fetch failed"),
      neverAnswers,
      json({ ok: true }),
    );
    const api = client(fetch, { timeoutMs: 20 });
    expect(await api.boards.setGuidelines("ideas", "Be kind")).toEqual({ ok: true } as never);
    expect(calls.map((call) => call.method)).toEqual(["PUT", "PUT", "PUT"]);
  });

  test("does not retry client errors", async () => {
    const { fetch, calls } = fakeFetch(json({ error: "Not found" }, 404));
    expect((await failure(client(fetch).posts.get(99))).status).toBe(404);
    expect(calls).toHaveLength(1);
  });

  test("never retries a POST or PATCH by default", async () => {
    const { fetch, calls } = fakeFetch(
      json({ error: "Down" }, 503),
      json({ error: "Too many requests" }, 429, { "Retry-After": "0" }),
      new TypeError("fetch failed"),
    );
    const api = client(fetch);
    expect((await failure(api.posts.create({ board: "ideas", title: "Hi" }))).status).toBe(503);
    expect((await failure(api.reports.create({ postId: 1, reason: "spam" }))).status).toBe(429);
    expect((await failure(api.posts.update(1, { status: "planned" }))).code).toBe("network_error");
    expect(calls).toHaveLength(3);
  });

  test("retries a POST when the caller says it is safe", async () => {
    const { fetch, calls } = fakeFetch(json({ error: "Down" }, 503), json({ imported: 2 }));
    const body = { importId: "batch-1", offset: 0, rows: [] };
    const result = await client(fetch).request("POST", "/integrations/import/posts", {
      body,
      retry: true,
    });
    expect(result).toEqual({ imported: 2 });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toBe(calls[0]?.body);
  });

  test("parses Retry-After as seconds or a date", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(parseRetryAfter("120", now)).toBe(120);
    expect(parseRetryAfter("Tue, 08 Dec 2026 12:00:30 GMT", now)).toBe(30);
    expect(parseRetryAfter("Tue, 08 Dec 2026 11:00:00 GMT", now)).toBe(0);
    expect(parseRetryAfter("soon", now)).toBeNull();
    expect(parseRetryAfter(null, now)).toBeNull();
  });
});

describe("pagination", () => {
  test("walks limit and offset until a short page", async () => {
    const { fetch, calls } = fakeFetch(
      json([{ id: 1 }, { id: 2 }]),
      json([{ id: 3 }, { id: 4 }]),
      json([{ id: 5 }]),
    );
    const ids: number[] = [];
    for await (const post of client(fetch).posts.iterate({ board: "ideas" }, { pageSize: 2 })) {
      ids.push(post.id);
    }
    expect(ids).toEqual([1, 2, 3, 4, 5]);
    expect(calls.map((call) => new URL(call.url).search)).toEqual([
      "?board=ideas&limit=2&offset=0",
      "?board=ideas&limit=2&offset=2",
      "?board=ideas&limit=2&offset=4",
    ]);
  });

  test("stops on an empty page", async () => {
    const { fetch, calls } = fakeFetch(json([{ id: 1 }, { id: 2 }]), json([]));
    const ids: number[] = [];
    for await (const task of client(fetch).tasks.iterate({}, { pageSize: 2, offset: 10 })) {
      ids.push(task.id);
    }
    expect(ids).toEqual([1, 2]);
    expect(calls.map((call) => new URL(call.url).searchParams.get("offset"))).toEqual(["10", "12"]);
  });

  test("uses the largest page each list allows by default", async () => {
    const { fetch, calls } = fakeFetch(json([]), json([]));
    const api = client(fetch);
    for await (const _ of api.posts.iterate()) break;
    for await (const _ of api.tasks.iterate()) break;
    expect(calls.map((call) => new URL(call.url).searchParams.get("limit"))).toEqual([
      "100",
      "200",
    ]);
  });

  test("works with any page function", async () => {
    const pages = [["a", "b"], ["c"]];
    const seen: { limit: number; offset: number }[] = [];
    const items: string[] = [];
    for await (const item of paginate(
      async (page) => {
        seen.push(page);
        return pages.shift() ?? [];
      },
      { pageSize: 2 },
    )) {
      items.push(item);
    }
    expect(items).toEqual(["a", "b", "c"]);
    expect(seen).toEqual([
      { limit: 2, offset: 0 },
      { limit: 2, offset: 2 },
    ]);
  });

  test("rejects a page size below one", async () => {
    const pages = paginate(async () => [], { pageSize: 0 });
    await expect(pages.next()).rejects.toThrow(RangeError);
  });
});
