# API, webhooks, and automation

Everything the app does goes through the same HTTP API. Create a key in **Settings → API keys**, choose the permissions it needs, and send it as a bearer token.

```sh
curl -H "Authorization: Bearer uc_..." https://feedback.example.com/api/v1/posts
```

Keys can be set to expire after 7 days, 30 days, 90 days, or a year, or to never expire. Once a key passes its expiry, requests with it return `401` with `API key expired`. Its owner can set a new expiry from **Edit** in Settings → API keys. A key can only do what its permissions allow. `GET /api/v1/me` returns the key's identity, which is handy for checking a connection.

A key can also be limited to IP addresses or CIDR ranges, IPv4 or IPv6 (for example `203.0.113.7`, `10.0.0.0/8`, or `2001:db8::/32`). Add them under **Allowed IP addresses** when you create or edit the key, or send `allowedIps` to `POST /api/settings/api-keys` or `PATCH /api/settings/api-keys/:id`. Requests from any other address return `403`. An empty list allows any address. Behind a reverse proxy, the address comes from `X-Forwarded-For` only when the proxy is listed in `TRUSTED_PROXY_IPS`, the same rule rate limits use.

Scoped and expiring keys can perform their assigned operations until expiry. Manage credentials from a staff session or with a non-expiring key that has all of its owner's permissions.

## Client libraries

Two small clients wrap this API. Both have helpers for the main endpoints below, walk `limit` and `offset` lists, retry safe requests after `429` and `5xx` replies, and verify webhook signatures.

- TypeScript and JavaScript: [`@usercue/sdk`](https://github.com/Paddlewheel-Inc/usercue/tree/main/packages/sdk) in `packages/sdk`. It has no dependencies and runs anywhere with `fetch`, such as Node.js 18 or later, Bun, and Deno.
- Python: [`usercue`](https://github.com/Paddlewheel-Inc/usercue/tree/main/sdks/python) in `sdks/python`, for Python 3.9 or later with only the standard library.

Neither is on npm or PyPI yet, so install them from this repository. Each has a `request` method for endpoints without a helper.

## Useful endpoints

| Endpoint | Permission | What it does |
| --- | --- | --- |
| `GET /api/v1/posts` | none | List posts. Use `limit` (default 50, maximum 100) and `offset` for later pages. Filters: `board`, `status`, `q`, `tag` (up to eight comma-separated tag ids), `tagMode` (`any`, `all`), `assignee` (staff keys only), `author` (user id, `none` for guests, or an author name), `createdAfter`, `createdBefore` (`YYYY-MM-DD`, inclusive), `minVotes`, `sort` (`top`, `new`, `discussed`, `trending` for the most votes in the last 14 days, plus `priority` for staff keys). Archived posts are left out unless a staff key passes `archived` (`include` or `only`). With `board`, pinned posts come first. Each post has `pinned`, `archived`, and `authorId` (`null` for guests). |
| `GET /api/v1/posts/authors` | none | Authors with posts, optionally scoped by `board`, for building author filters. |
| `POST /api/v1/posts` | none | Create a post with `board`, `title`, and `body`. Send answers to a board's fields in `fields`, keyed by field id, for example `{ "fields": { "3": "1.2", "4": true } }`. Posts include their answers in `fields`, and staff searches with `q` also look in them. |
| `PATCH /api/v1/posts/:id` | `change_post_status` or `manage_posts` | `change_post_status` covers status and assignee. `manage_posts` covers title, body, board, tags, `impact`, and `effort` (1 to 5). |
| `DELETE /api/v1/posts/:id` | `delete_posts` | Delete a post and its comments. Add `?reason=` (up to 500 characters) to send the author a private message explaining why, unless you wrote the post. The response has `messaged: true` when a message was sent. `DELETE /api/v1/posts/:id/comments/:commentId` deletes one comment. |
| `POST /api/v1/posts/:id/pin` | `manage_posts` | Pin or unpin with `{ "pinned": true }`. A board holds up to five pinned posts. |
| `POST /api/v1/posts/:id/archive` | `manage_posts` | Archive or restore with `{ "archived": true }`. Archived posts keep their links. |
| `PUT /api/v1/boards/:slug/guidelines` | `manage_boards` | Set the board's posting guidelines with `{ "guidelines": "Markdown" }`. `GET /api/v1/boards` returns them. |
| `GET /api/v1/posts/:id/follow` | none | Whether the key's owner follows the post. |
| `POST /api/v1/posts/:id/follow` | none | Follow a post as the key's owner. `DELETE` unfollows it. Followers get status changes, team replies, and shipped notices. |
| `POST /api/v1/posts/:id/merge` | `manage_posts` | Merge into `{ "targetId": 12 }`. Votes, comments, tags, and linked tasks move over. |
| `GET /api/v1/posts/similar?q=` | none | Posts that look like the text you pass. |
| `GET /api/v1/changelog` | none | Published changelog entries. |
| `GET /api/v1/tasks` | `dashboard` | Staff-only tasks. Filters: `person` (`me`, `none`, or an ID), `status` (including `open`), `priority`, `q` (task or parent title), `title` (the task's own title, exact matches first), and `subtasks=false` (top-level only). `limit` defaults to 200 and accepts 1–200. `offset` starts at zero. `/tasks/counts` returns total, open, overdue, and blocked counts for the same filters. |
| `POST /api/v1/tasks` | `dashboard` | Create a task. `PATCH /api/v1/tasks/:id` changes status, priority, manager, due date, or blocked reason. `PUT /api/v1/tasks/:id/blockers/:blockerId` marks a task as waiting on another. `PUT /api/v1/tasks/:id/members/:userId` adds a member. |
| `GET/POST /api/v1/integrations/webhooks` | `manage_settings` | List or create webhooks. |
| `GET /api/v1/backup` | Owner key with `manage_settings` | Download a full workspace backup as JSON. Add `?uploads=true` for a zip that also holds uploaded files. |
| `POST /api/v1/backup/restore` | Owner key with `manage_settings` | Restore a backup sent as the raw request body (JSON or zip). A workspace that already has content needs `?replace=true`. |
| `POST /api/v1/backup/password-setup/email` | Owner key with `manage_settings` | Email a one-time link to set a password to each restored account that has none. Returns `sent`, `limited` (held back by the email limit), `failed`, and the remaining `pending` count. Needs email set up and Staff invites emails on. |
| `POST /api/v1/backup/password-setup/links` | Owner key with `manage_settings` | Create the same links without sending them. Returns `links` as `{ "name", "email", "url" }` and `expiresIn` in seconds. Creating links replaces any sent before. |
| `GET /api/v1/posts/:id/github` | none | GitHub issues, pull requests, and releases linked to a post, with their title and state. Keys without both `dashboard` and `view_development` only see public links. Staff with `manage_posts` also get the validation tally. |
| `POST /api/v1/posts/:id/github` | `manage_posts` and `view_development` | Link `{ "url": "https://github.com/org/repo/pull/12", "public": false }`. `PATCH /api/v1/posts/:id/github/:linkId` changes `public`, `DELETE` removes the link, and `POST /api/v1/posts/:id/github/refresh` checks GitHub again. |
| `POST /api/v1/reports` | none | Report a post, or one of its comments, as the key's owner: `{ "postId": 12, "commentId": null, "reason": "spam", "details": "" }`. `reason` is `spam`, `abuse`, `off_topic`, `inappropriate`, or `other`. Returns 409 if the key's owner already reported it, and 400 for their own content. |
| `GET /api/v1/reports` | `dashboard` and `manage_posts` | Open reports grouped by post or comment, most reported first, with reasons, recent entries, and the author. `GET /api/v1/reports/count` returns `{ "open": 3 }`. |
| `POST /api/v1/reports/resolve` | `dashboard` and `manage_posts` | Resolve the reports on `{ "postId": 12, "commentId": null, "action": "dismiss" }`. `delete` also needs `delete_posts` and deletes the post or comment. `suspend` also needs `manage_users`, suspends the author, and signs them out. Owners and the primary owner are protected the same way as in Settings, Users. |
| `GET /api/v1/posts/:id/previews` | none | Preview and test links on a post. Links shared with followers and voters only show to the post's author, followers, voters, and keys with both `dashboard` and `view_previews`. Keys with `manage_posts` also get `invite`, with the last test invite and how many people it would reach. |
| `POST /api/v1/posts/:id/previews` | `manage_posts` and `view_previews` | Add `{ "label": "Beta build", "url": "https://beta.example.com", "public": false }`. Only `http` and `https` links are accepted, up to ten per post. `PATCH /api/v1/posts/:id/previews/:previewId` changes `label`, `url`, or `public`, and `DELETE` removes it. |
| `POST /api/v1/posts/:id/previews/invite` | `manage_posts` and `view_previews` | Ask followers and voters to try the previews and answer **Does this solve your problem?**. Sends an in-app notification and, for people who get update emails, an email. Once per post per hour. Returns `{ "notified": 3, "emailed": true }`. |
| `GET /api/v1/posts/:id/progress` | none | The post's progress timeline, oldest first: created, status changes, shipped, linked GitHub work (linked, merged, released), previews, test invites, and for `manage_posts` keys a summary of validation answers. Each item has `kind`, `at`, `title`, `detail`, `url`, and `staffOnly`. |

Workflow statuses (`POST /api/v1/workflow` and `PATCH /api/v1/workflow/:id`) take a built-in icon name, or the URL of an icon from the workspace's icon library (Settings → Icons), such as `/api/uploads/abc123.png`. `GET /api/v1/boards` includes each board's `icon`, which is a built-in icon name, a library icon URL, or an empty string.

Statuses also take `roadmap` (`true` or `false`), which shows the status as a column on the public roadmap, and `description`, up to 80 characters shown under its name there. An empty description uses the default for its stage. Statuses in the planned, in progress, and complete stages are on the roadmap until you change that, and private statuses never are. `GET /api/v1/workflow/roadmap` returns the roadmap page's `title`, `intro`, and whether either was changed (`custom`). `PUT /api/v1/workflow/roadmap` with `manage_settings` sets `{ "title": "What's next", "intro": "" }`; empty values go back to the defaults.

## Releases

Releases group posts into versions for a public timeline at `/releases`.

| Endpoint | Permission | What it does |
| --- | --- | --- |
| `GET /api/v1/releases` | none | Every release with `name`, `description`, `targetDate` (`YYYY-MM-DD` or `null`), `releasedAt` (Unix seconds or `null`), `changelog` (`{ id, title }` once a published update is linked), up to 50 visible `posts`, and `postCount`. Unreleased versions come first by target date. Returns `404` until the timeline is on, except for keys with `manage_posts` or `change_post_status`. |
| `POST /api/v1/releases` | `manage_posts` | Create a release with `name`, and optionally `description`, `targetDate`, `released` (`true` sets the release time), and `changelogId`. Up to 100 releases. |
| `PATCH /api/v1/releases/:id` | `manage_posts` | Replace a release. Send every field; ones left out go back to their defaults. `DELETE` removes it, and its posts stay without a release. |
| `PUT /api/v1/releases/settings` | `manage_posts` | Turn the public timeline on or off with `{ "enabled": true }`. |
| `GET /api/v1/posts/:id/release` | none | The post's release, or `null`. |
| `PUT /api/v1/posts/:id/release` | `change_post_status` | Plan a post for a release with `{ "releaseId": 4 }`, or `null` to clear it. |

## Post forms

Each board can ask for extra fields, start new posts from a template, show as a form, and set length limits. Staff set this up in **Settings → Post forms**.

| Endpoint | Permission | What it does |
| --- | --- | --- |
| `GET /api/v1/boards/:slug/form` | none | The board's `fields`, `template` (Markdown), `form` (on or off), `titlePattern`, and `requirements` (`titleMin`, `titleMax`, `bodyMin`, `bodyMax`, where `0` means no limit). |
| `PUT /api/v1/boards/:slug/form` | `manage_boards` | Replace the whole setup. Each field has `kind` (`short_text`, `long_text`, `number`, `select`, `checkbox`, `url`), `label`, `help`, `required`, `staffOnly`, and `options` for `select`. Keep a field's `id` to update it. Fields left out are removed with their answers. |

Answers come back typed: numbers as numbers, checkboxes as `true`, and everything else as text. When a board shows as a form, `{Field name}` in `titlePattern` and `template` is replaced with the answer, and the result becomes the post's title and body. Required fields and length limits apply to people posting from the board. Team members and API keys skip them, but answers still have to match their field type.

## Visibility

Boards, posts, and statuses can be hidden. Everything stays public until staff change it.

| Endpoint | Permission | What it does |
| --- | --- | --- |
| `PUT /api/v1/boards/:slug/visibility` | `manage_boards` | Set who can see a board with `{ "visibility": "public" }`, `"members"` (anyone signed in), or `"roles"` with `"roleIds": [3, 4]`. `GET /api/v1/boards` returns each board's `visibility`, and `roleIds` for staff keys. |
| `GET /api/v1/boards/roles` | `dashboard` | Role ids and names to choose from. |
| `PUT /api/v1/posts/:id/visibility` | `manage_posts` | Set who can see a post with `{ "visibility": "public" }`, `"staff"`, or `"roles"` with `"roleIds": [3]`. `GET` returns the current setting. |
| `POST /api/v1/posts` | `manage_posts` for anything but public | Send `visibility` and `roleIds` to create a post that is private from the start. |
| `PATCH /api/v1/posts/:id` | `change_post_status` | Set a private status with `{ "privateStatus": "custom_..." }`, or `null` to clear it. The public `status` is unchanged. |
| `GET /api/v1/posts` | `dashboard` for these filters | `privateStatus` lists posts with that private status. `visibility=private` lists hidden posts, including posts on hidden boards, and `visibility=public` the rest. |

A post can be seen by someone who can see its board and the post. Staff with `dashboard` see everything. Members see `members` boards. Someone with one of the chosen roles sees a `roles` board or post. An API key sees what its owner's roles allow, and counts as staff only when the key itself has `dashboard`.

Hidden boards and posts are left out of every list, count, search, similar-post suggestion, roadmap lane, profile, changelog entry link, and notification for people who can't see them, and every `/posts/:id` route returns `404` for them. Link previews and `/api/og/post/:id.png` only cover posts that everyone can see. Posts include `visibility` and `boardVisibility`. Staff also get `visibleRoles` and `privateStatus`, which are empty or `null` for everyone else.

Workflow statuses take `private` (`true` or `false`) on `POST /api/v1/workflow` and `PATCH /api/v1/workflow/:id`. A private status can only be set as a post's `privateStatus`, never as its `status`, and `GET /api/v1/workflow` leaves private statuses out for keys without `dashboard`. Open stays public because new posts start there. A status can't turn private while posts use it as their status, or public while posts use it as their private status.

A post can only be merged into a post that is seen by the same people or fewer, so comments and votes never move somewhere more public.

Answers to a field with `staffOnly` set are only returned to staff, to API keys with dashboard access, and to the signed-in person who wrote the post. Everyone else gets the post without them, and they are left out of a form's built title and body. Each answer also has `staffOnly`, and `shownInPost` is `true` when a form board already put that answer into the post's title or body, so a client can skip it when listing answers.

## Importing feedback

`POST /api/v1/integrations/import/posts` accepts a batch of `rows` and requires `manage_settings`. To make a retry safe, send the same `importId` for the whole import and a zero-based `offset` for the first row in each batch. A repeated row counts towards `skipped`. This also works after a timeout or a server restart. Clients that omit `importId` keep the existing title, board, and timestamp check for dated rows.

Send `board` with a board slug to put rows with an empty `board` on that board. Each row can carry `fields`, keyed by field id like posts do, with the answers as text. Answers are saved only for fields of the board the row lands on. Each one is checked against its field type: checkboxes take values like `yes`, `true`, `1`, or `no`, and single selects match their options without regard to case. Required fields are not enforced. An answer that does not fit is left empty and counted in `invalidAnswers` in the reply.

## Connected sign-in

Production callbacks and staff invitations use the configured workspace address. The installer supplies it. If you run UserCue directly, set `PUBLIC_URL` or provide an HTTPS hostname in `USERCUE_DOMAIN`. Use `PUBLIC_URL` for an HTTP origin or a nonstandard port.

UserCue recognises a returning account by the provider and its account ID. A first sign-in can match an existing email when GitHub or Discord confirms it, or when Google verifies a Gmail or Workspace address it controls. Other provider profiles can create a member account without an email. To connect Microsoft, Roblox, or a Google account with a third-party address to an existing UserCue account, sign in to UserCue first and link the provider from **Account**. Connect the owner's sign-in method before enabling OAuth-only sign-in.

## Staff page

| Endpoint | Permission | What it does |
| --- | --- | --- |
| `GET /api/v1/staff-page` | none | The page's groups and people. Returns `404` while the page is off, unless the key can edit it or its owner is listed. |
| `GET /api/v1/staff-page/manage` | `dashboard` and `manage_staff_page` | Everything in settings, including hidden people and the team members who can be listed. |
| `PUT /api/v1/staff-page/settings` | `dashboard` and `manage_staff_page` | Turn the page on or off with `{ "enabled": true }`. |
| `POST /api/v1/staff-page/groups` | `dashboard` and `manage_staff_page` | Add a group with `{ "name": "Developers" }`. `PATCH` or `DELETE /api/v1/staff-page/groups/:id` renames or removes one. |
| `PATCH /api/v1/staff-page/groups/order` | `dashboard` and `manage_staff_page` | Reorder groups with every group id in `ids`. |
| `POST /api/v1/staff-page/entries` | `dashboard` and `manage_staff_page` | List a team member with `userId` and optional `groupId`, `title`, `bio`, and `photoUrl`. `PATCH` or `DELETE /api/v1/staff-page/entries/:id` edits or removes them. |
| `PATCH /api/v1/staff-page/entries/order` | `dashboard` and `manage_staff_page` | Reorder one group with `groupId` (`null` for no group) and every entry id in `ids`. |
| `PATCH /api/v1/staff-page/entries/:id/bio` | `dashboard` | Change the bio of the key owner's own entry with `{ "bio": "<p>Hello</p>" }`. |

## Year in review

`GET /api/recap?year=2026` returns the signed-in person's recap for a calendar year (UTC). It needs a session, not an API key. It includes `years`, every year from the person's first activity to this one (at most 10, and last year too during January), counts (`posts`, `votesCast`, `votesReceived`, `comments`, `shipped`), `shippedPosts`, `topPost`, `topBoard`, `busiestMonth` (1 to 12), and `community` totals. Posts the person can no longer see are counted but never named. It returns `404` for a year not in `years`, or when recaps are turned off in Settings → Community.

## Status

`GET /api/status` reports whether the instance is up, for uptime monitors, chat bots, and status pages. It needs no key or session, and any site can read it (`Access-Control-Allow-Origin: *`). Replies are sent with `Cache-Control: no-store`, and the server reuses its result for up to five seconds.

```json
{
  "status": "operational",
  "version": "1.4.0",
  "startedAt": "2026-12-08T09:14:03.000Z",
  "uptime": 11520,
  "checkedAt": "2026-12-08T12:26:03.000Z",
  "checks": {
    "database": { "status": "ok", "latencyMs": 2 },
    "jobs": { "status": "ok", "lastRunAt": "2026-12-08T12:25:41.000Z" }
  }
}
```

| `status` | HTTP | Meaning |
| --- | --- | --- |
| `operational` | `200` | The database answers and background jobs are running. |
| `degraded` | `200` | Pages work, but background jobs (emails, digests, announcements, email in) have not finished a run in over three minutes. |
| `down` | `503` | The database doesn't answer within two seconds. |

If the request fails or times out, the server is unreachable or restarting. `uptime` is the number of seconds since the process started, so a low value after a gap means it restarted.

The optional status page has its own endpoint. `GET /api/status-page` returns the page's `title`, `intro`, and `monitors`, each with `name`, `state` (`up`, `down`, or `unknown`), `latencyMs`, `checkedAt` and `changedAt` (Unix seconds), `uptime` over the last 90 days as a percentage, and `days`, a list of `{ "day": "2026-12-08", "checks": 288, "up": 287 }`. It returns `404` until the page is turned on in Settings → Status page, and it never includes the addresses being checked. Services are checked from the server every five minutes. An HTTP status below `400` counts as up, and redirects aren't followed. Private, loopback, and link-local addresses are refused unless the server sets `STATUS_MONITOR_PRIVATE=true`.

## Live updates

`/api/live` is a WebSocket the web app uses to stay current. It needs no key. After a successful change it sends the area that changed, such as `{ "area": "posts" }`, and nothing else, so read the new data through the API as usual. Changes to posts that not everyone can see are only announced to staff sockets. Areas are `posts`, `changelog`, `tags`, `boards`, `workflow`, `tasks`, `staff-page`, and `reports`. Changes to `tasks`, team notes, and `reports` only go to sockets signed in as staff. A reverse proxy has to allow WebSocket upgrades on this path, or you can turn the socket off with `LIVE_UPDATES=false`.

## Captchas

When captchas are turned on under **Settings → Captchas**, public submissions have to include a captcha token from the configured provider (reCAPTCHA v2, hCaptcha, or ALTCHA). Send `captchaToken` in the JSON body of `POST /api/posts`, `POST /api/posts/:id/comments`, `POST /api/reports`, `POST /api/auth/login`, `POST /api/auth/password/forgot`, `POST /api/auth/setup`, and `POST /api/auth/invite/:token`, or `captcha` in the query string of `GET /api/auth/oauth/:provider`. The server verifies the token before running the action. With ALTCHA, the token is the base64 payload the widget produces after solving a challenge from `GET /api/captcha/altcha`, and each one can only be used once. UserCue's forms handle this automatically; requests authenticated with an API key are not challenged.

## Webhooks

Add one in **Settings → Integrations**, or with `POST /api/v1/integrations/webhooks`. The signing secret is shown once.

Events:

- `post.created`
- `post.status_changed`
- `post.merged`
- `comment.created`
- `changelog.published`
- `ping`, sent by the **Send test** button

Each delivery is a `POST` with a JSON body:

```json
{
  "id": "6f1c...",
  "event": "post.status_changed",
  "createdAt": "2026-11-09T18:20:00.000Z",
  "data": { "id": 12, "title": "Dark mode", "status": "planned", "url": "https://feedback.example.com/post/12" }
}
```

Headers:

| Header | Value |
| --- | --- |
| `X-UserCue-Event` | The event name |
| `X-UserCue-Timestamp` | Unix seconds |
| `X-UserCue-Signature` | `sha256=` and the hex HMAC-SHA256 of `${timestamp}.${rawBody}` with your secret |

`post.created` and `post.status_changed` include the post's field answers in `data.fields` as `{ "id", "label", "value" }`, and the post's `visibility` and `boardVisibility`.

Webhooks fire for hidden posts too, because they go to endpoints staff set up. Check `visibility` and `boardVisibility` if the receiver shows posts to other people. Discord, Slack, and Teams messages are not sent for hidden posts, since those channels are often open to the community.

Webhooks also include answers to staff-only fields. Point them only at systems your team controls.

Reply with any `2xx` within 8 seconds. A timeout, network error, or `5xx` is retried once after 1.5 seconds. For `changelog.published`, the server also keeps a delivery per subscribed webhook. It retries network failures, `408`, `425`, `429`, and `5xx` after a minute, doubling the delay up to an hour, and gives up after 30 attempts. A restart can repeat a request the receiver has already accepted. Use the event `id` to deduplicate it. Disabling the webhook or removing the event subscription deletes its pending deliveries, so they are not sent if you turn it back on.

Verify the signature before you trust a request:

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret: string, headers: Headers, rawBody: string) {
  const timestamp = headers.get("x-usercue-timestamp") ?? "";
  const given = headers.get("x-usercue-signature") ?? "";
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
```

## Backups

Owners can download everything in the workspace from **Settings → Backups**, or with `GET /api/v1/backup`. The file holds boards, posts, comments, votes, tags, the workflow, changelog, tasks, roles, people, staff page, saved views, GitHub links, validation answers, releases, status page services, the audit log, and settings. Uploaded files are optional because they can be large; with them the download is a zip with `backup.json` and an `uploads/` folder.

Backups never include password hashes, sessions, API keys, invitations, webhooks, or integration secrets such as email, captcha, AI, and GitHub keys. Integration settings stay as they are on the server you restore into. Connected sign-in links (provider and account ID) are included, so people who sign in with a provider keep doing so. Everyone else restored from a backup needs a new password: after a restore, `GET /api/backup/status` reports them in `passwords.pending`, and Settings → Backups offers to email each of them a link that works once, for 7 days, or to download the links when email is not set up. The owner who restores keeps their own sign-in, sessions, and API keys.

The format is versioned (`"format": "usercue-backup"`, `"version": 1`). A server refuses backups from a newer format version. Restoring keeps every ID, so links between posts, comments, tasks, and changelog entries still match. When the workspace already has posts, comments, changelog entries, tasks, or other accounts, restoring replaces all of it and needs `?replace=true` (in Settings you type `replace` to confirm). A restore can be up to 2 GB by default, set with `RESTORE_MAX_MB`. It is written to a temporary file in `DATA_DIR` while it loads, and every other request keeps the normal size limit. Downloads with uploads stream the zip as it is built.

```sh
curl -H "Authorization: Bearer uc_..." -o backup.json https://feedback.example.com/api/v1/backup
curl -X POST -H "Authorization: Bearer uc_..." --data-binary @backup.json \
  "https://feedback.example.com/api/v1/backup/restore?replace=true"
```

## GitHub

Staff can link a suggestion to GitHub issues, pull requests, and releases by pasting their URL. Each link is staff only unless you make it public. UserCue reads the title and state from GitHub's REST API and keeps them for ten minutes. If GitHub is slow or down, the post still loads with the last known state.

Public repositories work without setup. For private repositories or higher rate limits, add a read-only token in **Settings → Integrations → GitHub**. It is stored encrypted, like other integration secrets.

When a linked pull request is merged or a linked release is published, staff see **Mark as shipped** on the post. Nothing ships on its own. After a post is shipped, people who voted for it, and its author, are asked **Does this solve your problem?** with Yes, Partly, or Not yet and an optional comment. Staff see the answers next to the post, apart from its status.

Staff can also add preview links, such as a staging site or a beta build, under **Try it** on a post. Each preview is shown to followers and voters, or to everyone. **Invite to test** notifies the post's followers and voters in the app and by email, and opens the validation question before the post ships. Emails follow the **Test invites** switch and the limits in Settings, Notifications, and each person's update email preference.

The **Progress** section on a post lists its history in order: when it was suggested, status changes, linked GitHub work, previews, test invites, and when it shipped. Staff also see staff-only links and a summary of validation answers.

To update links as soon as they change, create a webhook secret in the same settings card and add a GitHub webhook pointing at `/api/github/webhook` with content type `application/json`. Choose the Issues, Pull requests, and Releases events. Requests without a valid `X-Hub-Signature-256` signature are refused.

## Zapier and Make

Neither needs a special app. Both can receive webhooks and call the API.

**Trigger a Zap or scenario from UserCue.** Create a **Webhooks by Zapier** (Catch Hook) or **Make** (Custom webhook) trigger, copy its URL, and add it under **Settings → Integrations → Webhooks**. Press **Send test** so the tool sees a sample, then map the fields from `data`.

**Act on UserCue from a Zap or scenario.** Use the HTTP module with:

- URL: `https://feedback.example.com/api/v1/posts`
- Header: `Authorization: Bearer uc_...`
- Body: JSON, for example `{ "board": "feature-requests", "title": "From Zapier" }`

Common recipes:

- New post → create a Linear or Jira issue. UserCue can also do this without Zapier: connect Linear, Jira, or ClickUp under **Settings → Integrations → Project management**.
- Status changed to `complete` → post to a customer success channel.
- New row in a spreadsheet → `POST /api/v1/posts` to turn it into a request.

## Email in

Turn emails into posts with Postbound. Details live in **Settings → Integrations → Email in**.

1. In Postbound, add and verify a domain, enable receiving, and publish the inbound MX records it shows.
2. Add a webhook pointing at `https://feedback.example.com/api/inbound/postbound` for the `email.received` event.
3. Paste the endpoint's signing secret into UserCue and switch the feature on.

Email submissions appear under the sender’s display name as guest feedback. The Postbound signature authenticates the webhook delivery. A matching From address does not sign the sender in to a UserCue account.

Mail to `board-slug@your-domain` goes to that board. Anything else goes to your first board. To accept only some addresses, list them under **Accepted addresses**, as full addresses or just the part before the @. Mail to other addresses is ignored. An empty list accepts every address. Your Postbound API key (under **Notifications**) is used to read the message body, so it needs full access.

### Email in with IMAP

Instead of Postbound, UserCue can read an existing mailbox over IMAP. Under **Settings → Integrations → Email in with IMAP**, add the server, port, encryption (TLS or STARTTLS), user name, password, and folder. UserCue checks the folder for unread mail on the interval you pick, turns each message into a post the same way as the webhook (including the accepted addresses list), and marks it as read. The password is encrypted with the same key as other saved secrets. With `INTEGRATION_TLS_KEY_EXCHANGE=hybrid-only`, IMAP connections use the same hybrid TLS settings as other integrations.

## Embeds

```html
<script src="https://feedback.example.com/api/embed.js" defer></script>
```

That adds a floating feedback button. Options on the script tag: `data-board`, `data-label`, `data-position` (`left` or `right`), `data-color` (a hex colour), and `data-widget="off"` to skip the button.

Place the board, roadmap, or changelog inline:

```html
<div data-usercue-embed="feedback" data-board="feature-requests"></div>
<div data-usercue-embed="roadmap"></div>
<div data-usercue-embed="changelog"></div>
<script src="https://feedback.example.com/api/embed.js" data-widget="off" defer></script>
```

Visitors on your site vote without signing in. Each browser gets an anonymous id that is kept in local storage.
