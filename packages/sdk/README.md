# @usercue/sdk

A small TypeScript client for the [UserCue API](../../docs/api.md). It has no dependencies and uses the global `fetch`, so it runs on Node.js 18 or later, Bun, Deno, and Cloudflare Workers. Each helper sends the request the API guide describes and returns the JSON the API sends back, with types.

> [!WARNING]
> An API key can do everything its permissions allow. Keep it on a server and out of browser code. The API sends no CORS headers, so pages on other sites cannot call it from a browser anyway.

## Install

The package is not on npm yet. Install it from a checkout of this repository. Build it first, since the package points at the compiled files in `dist`:

```sh
cd usercue
bun install
cd packages/sdk
bun run build
cd ~/my-app
npm install ../usercue/packages/sdk
```

Inside this workspace, build it the same way and add `"@usercue/sdk": "workspace:*"` to a package's dependencies.

## Quick start

```ts
import { UserCue } from "@usercue/sdk";

const usercue = new UserCue({
  baseUrl: "https://feedback.example.com",
  apiKey: process.env.USERCUE_API_KEY ?? "",
});

const me = await usercue.me();
const top = await usercue.posts.list({ board: "feature-requests", sort: "top", limit: 20 });
const post = await usercue.posts.create({
  board: "feature-requests",
  title: "Dark mode",
  body: "Please add a dark theme.",
});
await usercue.posts.update(post.id, { status: "planned" });
```

| Option | Default | What it does |
| --- | --- | --- |
| `baseUrl` | | Your workspace address. A trailing `/api/v1` is fine |
| `apiKey` | | A key from **Settings → API keys**, starting with `uc_` |
| `fetch` | global `fetch` | Any `fetch`-compatible function, for tests or proxies |
| `timeoutMs` | `30000` | Time allowed for each attempt, including reading the reply |
| `retries` | `2` | Extra attempts for requests that are safe to repeat |
| `retryDelayMs` | `500` | First wait between attempts when the reply has no `Retry-After`. It doubles each time |

## Helpers

Every path is under `/api/v1`. The permission column is what the key needs, as listed in the [API guide](../../docs/api.md).

| Helper | Request | Permission |
| --- | --- | --- |
| `me()` | `GET /me` | none |
| `posts.list(params)` | `GET /posts` | none |
| `posts.iterate(params, options)` | `GET /posts`, page by page | none |
| `posts.get(id)` | `GET /posts/:id` | none |
| `posts.create(input)` | `POST /posts` | none, or `manage_posts` for a `visibility` other than `public` |
| `posts.update(id, patch)` | `PATCH /posts/:id` | `change_post_status` or `manage_posts` |
| `posts.delete(id, { reason? })` | `DELETE /posts/:id` | `delete_posts`. A reason is sent to the author as a private message |
| `posts.deleteComment(id, commentId)` | `DELETE /posts/:id/comments/:commentId` | `delete_posts` |
| `posts.pin(id, pinned = true)` | `POST /posts/:id/pin` | `manage_posts` |
| `posts.archive(id, archived = true)` | `POST /posts/:id/archive` | `manage_posts` |
| `posts.merge(id, targetId)` | `POST /posts/:id/merge` | `manage_posts` |
| `posts.getFollow(id)` | `GET /posts/:id/follow` | none |
| `posts.follow(id)`, `posts.unfollow(id)` | `POST`, `DELETE /posts/:id/follow` | none |
| `posts.similar(q)` | `GET /posts/similar?q=` | none |
| `posts.authors({ board })` | `GET /posts/authors` | none |
| `posts.getVisibility(id)` | `GET /posts/:id/visibility` | `manage_posts` |
| `posts.setVisibility(id, { visibility, roleIds })` | `PUT /posts/:id/visibility` | `manage_posts` |
| `posts.progress(id)` | `GET /posts/:id/progress` | none |
| `boards.list()` | `GET /boards` | none |
| `boards.form(slug)` | `GET /boards/:slug/form` | none |
| `boards.roles()` | `GET /boards/roles` | `dashboard` |
| `boards.setGuidelines(slug, guidelines)` | `PUT /boards/:slug/guidelines` | `manage_boards` |
| `boards.setVisibility(slug, { visibility, roleIds })` | `PUT /boards/:slug/visibility` | `manage_boards` |
| `tags.list()` | `GET /tags` | none |
| `workflow.list()` | `GET /workflow` | none |
| `workflow.create(input)` | `POST /workflow` | `manage_settings` |
| `workflow.update(id, input)` | `PATCH /workflow/:id` | `manage_settings` |
| `workflow.roadmap()` | `GET /workflow/roadmap` | none |
| `workflow.setRoadmap({ title, intro })` | `PUT /workflow/roadmap` | `manage_settings` |
| `changelog.list()` | `GET /changelog` | none |
| `tasks.list(params)` | `GET /tasks` | `dashboard` |
| `tasks.iterate(params, options)` | `GET /tasks`, page by page | `dashboard` |
| `tasks.counts(params)` | `GET /tasks/counts` | `dashboard` |
| `tasks.create(input)` | `POST /tasks` | `dashboard` |
| `tasks.update(id, patch)` | `PATCH /tasks/:id` | `dashboard` |
| `tasks.addBlocker(id, blockerId)` | `PUT /tasks/:id/blockers/:blockerId` | `dashboard` |
| `tasks.addMember(id, userId)` | `PUT /tasks/:id/members/:userId` | `dashboard` |
| `reports.create(input)` | `POST /reports` | none |
| `reports.list()` | `GET /reports` | `dashboard` and `manage_posts` |
| `reports.count()` | `GET /reports/count` | `dashboard` and `manage_posts` |
| `reports.resolve(input)` | `POST /reports/resolve` | `dashboard` and `manage_posts`. `delete` also needs `delete_posts`, and `suspend` needs `manage_users` |

`posts.list` takes every filter in the API guide: `board`, `status`, `q`, `tag` (one id or an array of up to eight), `tagMode`, `assignee`, `author`, `createdAfter`, `createdBefore`, `minVotes`, `sort`, `archived`, `privateStatus`, `visibility`, `limit`, and `offset`. `tasks.list` takes `person`, `status`, `priority`, `q`, `title`, `subtasks` (`false` for top-level tasks only), `limit`, and `offset`. Field names match the API exactly, so a post has `voteCount`, `boardName`, and so on.

For anything else, call `request`. It adds `/api/v1`, the key, and JSON handling:

```ts
const links = await usercue.request("GET", `/posts/${post.id}/github`);
await usercue.request("PUT", "/staff-page/settings", { body: { enabled: true } });
```

`request(method, path, { query, body, signal, retry })` returns the parsed JSON, the text for other content types, or `undefined` for an empty reply.

## Pagination

`posts.iterate` and `tasks.iterate` walk `limit` and `offset` for you and stop at the first short page. Posts use pages of 100 and tasks pages of 200, the most each list allows.

```ts
for await (const post of usercue.posts.iterate({ board: "feature-requests", status: "planned" })) {
  console.log(post.id, post.title);
}
```

`paginate` does the same for any list that takes `limit` and `offset`:

```ts
import { paginate } from "@usercue/sdk";

const pages = paginate((page) => usercue.posts.list({ sort: "new", ...page }), { pageSize: 50 });
for await (const post of pages) console.log(post.title);
```

## Errors

A reply outside `2xx` throws a `UserCueError`.

| Field | Contents |
| --- | --- |
| `status` | The HTTP status, or `0` when no reply arrived |
| `message` | The API's `error` text, or the status when there is none |
| `code` | The API's `code` when it sends one, such as `vote_limit`. `timeout` or `network_error` when no reply arrived |
| `body` | The parsed reply |
| `retryAfter` | Seconds from the `Retry-After` header, or `null` |
| `method`, `url` | The request that failed |

```ts
import { UserCueError } from "@usercue/sdk";

try {
  await usercue.posts.delete(12);
} catch (error) {
  if (error instanceof UserCueError && error.status === 403) {
    console.error("This key needs the delete_posts permission.");
  } else {
    throw error;
  }
}
```

## Retries and timeouts

`GET`, `PUT`, and `DELETE` requests are repeated up to `retries` times after a network failure, a timeout, or a `408`, `425`, `429`, or `5xx` reply. That is the same list UserCue uses when it retries webhook deliveries. The client waits as long as `Retry-After` says, or `retryDelayMs` doubled on each attempt when there is no header. When `Retry-After` asks for more than a minute, the error is thrown at once with `retryAfter` set, so you can decide what to do.

`POST` and `PATCH` requests are never repeated, because the first one may have gone through. Pass `retry: true` to `request` when you know a repeat is safe, such as an import batch that sends the same `importId` and `offset` (see Importing feedback in the API guide).

To cancel a request, pass an `AbortSignal` as `signal`. The client rethrows the abort as it is, without wrapping it.

## Webhooks

`verifyWebhook(secret, headers, rawBody, options?)` checks the `X-UserCue-Signature` header the way the server signs it: an HMAC-SHA256 of `${timestamp}.${rawBody}` with the whole signing secret, `whsec_` included. It also refuses an `X-UserCue-Timestamp` more than five minutes away from the current time. Change that with `toleranceSeconds`.

It uses Web Crypto and compares in constant time. `headers` can be a `Headers` object or a plain object such as Node's `req.headers`. Pass the body exactly as it arrived, as a string or bytes. JSON that has been parsed and turned back into text will not match.

```ts
import { verifyWebhook, type WebhookDelivery } from "@usercue/sdk";

export default {
  async fetch(request: Request) {
    const body = await request.text();
    const secret = process.env.USERCUE_WEBHOOK_SECRET ?? "";
    if (!(await verifyWebhook(secret, request.headers, body))) {
      return new Response("Invalid signature", { status: 401 });
    }
    const delivery = JSON.parse(body) as WebhookDelivery;
    console.log(delivery.event, delivery.data);
    return new Response(null, { status: 204 });
  },
};
```

With Express, read the raw body with `express.raw({ type: "application/json" })` and pass `req.headers` and `req.body`. A delivery can arrive twice, so use its `id` to skip repeats. Node.js 18 needs the `--experimental-global-webcrypto` flag for this helper. Later versions do not.

## Develop

```sh
bun test packages/sdk
bun run --filter @usercue/sdk typecheck
bun run --filter @usercue/sdk build
```

`src/types.test.ts` compares the SDK's unions, such as permissions and task statuses, with `packages/shared`, so `bun run typecheck` fails when the API gains a value the SDK does not know yet.

## Publishing

Nothing is published yet, and `"private": true` in `package.json` stops an accidental `npm publish`. To publish a release:

1. Choose the licence the package ships under and add a `LICENSE` file to this folder. The repository uses SLI-HR-1.0.
2. Set `version` in `package.json` and remove `"private": true`.
3. Run `bun run build`. `files` limits the package to `dist` and this README.
4. Check the contents with `npm pack --dry-run`, then run `npm publish --access public`.
