# AGENTS.md

Instructions for AI coding agents working on UserCue, and for the people who run them. Human contributors should follow the same rules.

UserCue is open source. Everything you write here is public: code, commit messages, PR text, review replies. People self-host it without reading the code, so a bug you ship ends up on servers we can't patch for them.

## What this repo is

UserCue is a feedback board. People post suggestions, vote, comment, and follow a public roadmap and changelog. Staff triage, assign tasks, and connect integrations.

One Bun process serves the Hono API and the built React app. It runs self-hosted (Docker Compose or `deploy.sh`) and as the image behind hosted instances on usercue.app.

| Path | What's there |
| --- | --- |
| `apps/server/src` | Hono API on Bun. `app.ts` mounts routes from `routes/*.ts`. `env.ts` lists every env var. |
| `apps/server/src/db.ts` | The whole schema, applied on startup. There is no separate migration tool. |
| `apps/web/src` | React 19, wouter, TanStack Query 5, Tailwind 4. Pages in `pages/`, components in `components/`. |
| `apps/web/src/lib/api.ts` | The typed client. Pages talk to the API only through this. |
| `packages/shared/src` | Types, limits, plan entitlements and the HTML sanitiser, shared by server and web. |
| `docs/` | `development.md`, `api.md`, `self-hosting.md`, `releases.md`. |

User docs live in a separate repo, [Paddlewheel-Inc/usercue-docs](https://github.com/Paddlewheel-Inc/usercue-docs).

## Setup

You need Bun and PostgreSQL 17. The first boot creates the `usercue` role and database.

```sh
bun install
bun run dev          # web on http://localhost:5173, API on http://localhost:3000
bun run seed         # optional demo data
```

`bun run docker:dev` starts the same stack in Docker, with Postgres on port 5433. The web dev script needs Node 22.18 or newer. On older Node, run `NODE_OPTIONS=--experimental-strip-types bun run dev`.

Local development works without a `.env`. Never commit a real one.

## Before you write code

1. Check there is an issue or a post on the feedback board for the change. If the request is vague, ask in the issue rather than guess what was meant.
2. Ask first, in an issue or on [Discord](https://discord.usercue.app), before you start on any of these. They need a decision from Paddlewheel, and PRs that include them unasked get them removed:
   - plan limits or which features are Pro (`packages/shared/src/entitlements.ts`)
   - the licence, `SECURITY.md`, or the release workflows
   - new packages such as SDKs, new external services, or telemetry
   - large features that touch many areas at once
3. Start from an up-to-date `main`.

## Code style

Read the code around your change and match it. If a pattern already exists, use it instead of adding a second one.

**Formatting.** Biome formats and lints everything: 2 spaces, 100 columns, double quotes. Run `bun run format` before you commit. Don't run Prettier or an editor formatter over files: it rewrites whole files and buries the real change. On Windows, call `./node_modules/.bin/biome` so you get the repo's Biome version.

**TypeScript.** Strict mode with `noUncheckedIndexedAccess`. Don't silence the compiler with `any`, `as` casts or `@ts-ignore` to make an error go away. Fix the type.

**Comments.** Write almost none. Names and small functions should explain what the code does. Add a comment only when the reason can't be seen from the code, such as a workaround for a library bug or a security constraint that looks like a mistake. Keep it to one line.

Don't write:

- comments that repeat the code (`// increment the count`)
- section banners or JSDoc on functions whose name already says it
- commented-out code
- notes to the reviewer (`// changed this`, `// new logic`). Put those in the PR description.

The codebase has about 80 comments in 72,000 lines. PRs that add dozens get asked to remove them. Keep existing `biome-ignore` and `@ts-expect-error` lines.

**Server.**

- Each route file exports one `new Hono<AppEnv>()` chain. See `apps/server/src/routes/tags.ts` for a small example.
- Validate every input with valibot through `vValidator("json", ...)` or `vValidator("param", ...)`.
- Return errors as `c.json({ error: "A full sentence." }, status)`. Don't throw HTTP errors from routes.
- Write SQL by hand through `db.query(...)` with `?` or `$name` placeholders. Never put user input into a SQL string with template literals. Keywords are uppercase, and timestamps are epoch seconds in `BIGINT` columns.
- Check permissions with `requirePermission(...)` from `middleware.ts`.

**Web.**

- Fetch data through `lib/api.ts` and TanStack Query hooks in `lib/queries.ts` or a `lib/*Queries.ts` file. Invalidate by query key after a mutation.
- Reuse the shared components in `components/ui.tsx` (`Checkbox`, `Empty`, `ErrorText`, `Avatar`, `useToast` and others) and the utilities in `styles.css` (`btn`, `btn-primary`, `input`, `chip`, `card`, `menu`).
- Use theme colours (`bg-surface`, `text-muted`, `bg-accent`). Don't hard-code hex values. The app has a dark and a light theme and several accent colours, and your change has to work in all of them.
- Check new screens at phone width (390px) as well as desktop.
- If a background refetch fails, keep showing the data you already have. Don't swap a loaded page for an error line.
- Show mutation errors to the user. Don't swallow them.

**Copy.**

- UI text is sentence case and British spelling: colour, cancelled, licence. Code identifiers stay American (`color`, `customize`) to match what exists.
- The product is "UserCue", with a capital C.
- Error messages are full sentences that tell the person what to do next.
- No emojis in UI text, emails or changelog entries.

**Dependencies.** Avoid new ones. If you need one, say why in the PR. Commit `bun.lock`. CI runs `bun audit` and fails on high or critical advisories.

## Security

Most serious bugs in this repo's history came from the same few mistakes. Check each of these when your change touches the area.

1. **Who can see it.** Boards and posts can be public, members only, limited to roles, or staff only.
   - Every `/api/posts/*` route sits behind `guardPostPaths` in `app.ts`.
   - Any query that lists or counts posts uses the helpers in `apps/server/src/visibility.ts` (`postVisibleSql`, `postIdVisibleSql`, `canViewPost`).
   - That applies everywhere a post shows up: search, profiles, notifications, emails, link previews, Open Graph images, live updates, messages, recaps, exports and caches.
   - Caches of anything private must be keyed to the viewer.
   - Staff-only events go to the staff topic in `live.ts`, never the public one.
2. **Who can do it.**
   - Check permissions on the server. Hiding a button is not a check.
   - Someone can only grant, remove, or act on roles and permissions they hold themselves. See `protectOwner` and the role checks in `routes/settings.ts`.
   - Guest settings apply to every guest write: posting, commenting and voting.
3. **HTML.**
   - User content goes through `sanitizeHtml` in `packages/shared/src/html.ts` and nothing else.
   - Escape every value you write into HTML, attributes included.
   - Only pass sanitised content to `dangerouslySetInnerHTML`.
   - A change to the sanitiser needs tests with hostile input: quotes inside attribute values, entity-encoded `javascript:` URLs, nested and repeated tags. A stored XSS through unescaped `mailto:` links was a critical advisory (GHSA-6rg9-8hmr-658h).
4. **Request headers.**
   - Don't trust `Host`, `X-Forwarded-For`, `X-Visitor-Id` or any other client header for links, identity or rate limits.
   - Build public links with `publicOrigin()`.
   - Only proxies listed in `TRUSTED_PROXY_IPS` are trusted.
   - Cookie-authenticated writes are protected by `sameOriginWrites`. Don't route around it.
5. **Secrets.**
   - Encrypted columns end in `_cipher` and must be listed in `CIPHER_COLUMNS` in `savedSecrets.ts`, or key rotation skips them. `savedSecrets.test.ts` fails if you forget.
   - Never send a secret back to the browser or write one to a log.
   - Backups leave out columns matching `cipher|hash|secret|token|password|totp`. Keep it that way.
6. **Outbound requests.** URLs from settings can point at a private network. Limit hosts where you can (Jira issue links only accept `*.atlassian.net`), set timeouts, and cap retries.
7. **Personal data.** `users.email` can be empty, for example after a GitHub or Discord sign-up or a restore. Never show an email address as someone's display name.

For any change to access rules, add a test that a guest or a lower-permission user gets refused.

Never commit `.env` files, API keys, tokens, real user data, or screenshots that show any of them. If you paste a key into a chat or a PR by mistake, rotate it.

## Reporting a security problem

Don't open an issue or a PR that describes a vulnerability, and don't post details in a public Discord channel. Follow [SECURITY.md](SECURITY.md): open a [private vulnerability report](https://github.com/Paddlewheel-Inc/usercue/security/advisories/new), or message someone with the **Paddlewheel Inc.** role on Discord.

If you are an agent and you find one while working on something else, stop. Keep the details out of commits, branches and PR text, and tell the person you are working for so they can report it privately.

Test only against your own local instance. Don't probe usercue.app or anyone else's install.

## Database, backups and data

- **Schema changes.**
  - Put them in `apps/server/src/db.ts`. Only add things: `ADD COLUMN IF NOT EXISTS`, new tables, new indexes. Never drop or rename what an existing install depends on.
  - The schema has to work on a brand new database and on one upgraded from an older release. An index on a column that a later migration adds breaks fresh installs.
  - `db.test.ts` checks this in CI.
- **Backups.** A new table goes in `BACKUP_TABLES` in `backup.ts`, in foreign key order, unless it only holds secrets. Test that a restore brings it back.
- **Bun Postgres client.** Check that `bigint` and `jsonb` values make the round trip correctly. Both have caught us out before.
- **Background work.** Queues and retries need a cap. A job that retries forever will eventually be the bug report.

## Web gotchas

- The PWA service worker answers every navigation with the cached app. A new route outside `/api`, `/uploads` and `/embed` that returns something other than the app (like `/post/:id.json`) must be added to `navigateFallbackDenylist` in `apps/web/vite.config.ts`. curl won't show this bug. Only a browser that visited before will.
- `navigator.clipboard` doesn't exist on plain HTTP, and plenty of self-hosters run plain HTTP. Copy buttons need a fallback.
- Code in `apps/web/src/lib` also runs in tests. Guard any use of `window` or `document`.
- Custom CSS only supports the classes in `apps/web/src/lib/supportedCss.ts`. If you rename `.uc-public`, `.uc-header`, `.uc-main`, `.uc-footer` or `.uc-embed`, you break people's themes, and `supportedCss.test.ts` fails.

## Check your work before you say it works

Don't call something done, fixed or passing until you've run the check and read the output.

```sh
bun run typecheck
bun run lint
TEST_DATABASE_URL=postgres://usercue:usercue@localhost:5432/usercue_test bun test --timeout 30000
bun run build
```

- Run the whole test suite, not only the file you changed. Use a disposable test database: the tests create and drop schemas. Without `TEST_DATABASE_URL`, the database tests skip and you've tested much less than you think.
- Tests sit next to the code as `*.test.ts` and use `bun:test`. Database tests wrap themselves in `withDatabase()` from `apps/server/test/database.ts` and call `app.request(...)`.
- **Fixing a bug.** First write a test or a short script that fails because of it. Then fix the bug, run it again, and run the tests around it.
- **Changing the UI.** Open it in a browser. Check it as a guest, a member and staff, in light and dark themes, at desktop and phone width. You don't need a screenshot of each: see Screenshots under Pull requests.
- **Your machine.** Some installer tests only pass on Linux. If a test fails on macOS or Windows and you think that's why, say so in the PR. CI on Linux is the reference.
- **Windows.** Git checks files out with CRLF line endings, which breaks `scripts/version.ts` and makes Biome flag every file. Run `git config --global core.autocrlf input` before you clone.
- **Anything you couldn't run.** Say what you couldn't check and why.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/):

```
<type>(<optional scope>): <summary in lowercase, imperative, no full stop>

<optional body: what changed and why, wrapped at about 72 characters>
```

- **Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Mark breaking changes with `!` (`feat!: ...`) or a `BREAKING CHANGE:` footer.
- **Scopes** used in this repo include `server`, `web`, `security`, `auth`, `email`, `backups`, `db`, `editor`, `deploy` and `deps`.
- **Summary.** Describe the result for the user, not the code you moved. `fix(web): keep loaded settings visible when a refresh fails` is better than `fix: update Settings.tsx`.
- **One logical change per commit.** Formatting-only changes get their own `style:` commit.
- **AI tools.** Don't add `Co-Authored-By:` trailers or "Generated with" lines for them.

Examples from this repo:

```
fix(server): include newer saved secrets in the key check and rotation
feat(api): let api keys upload images and videos
fix(web): skip the embed sign-in token when rendering without a browser
```

## Pull requests

**Scope.**

- Everyone opens a PR for changes to `main`, maintainers included. Nobody pushes straight to `main`.
- One feature per PR. A 100-file PR that mixes features takes weeks to review, and parts get cut anyway.
- Bug fixes and small tidy-ups can share one PR. Split them out only when one of them needs its own discussion.
- If one part of your work is still undecided, send it as its own PR.
- Rebase on `main` before you open the PR. Keep only your change: no drive-by reformatting, no unrelated renames.
- Don't bump the version, edit the version in `package.json`, or move changelog entries into a release. Maintainers do that with `bun run version:prepare` when they cut a release.

**Title.** Use Conventional Commits, like the commit format above.

**Description.** Plain English. Use these sections and skip any that don't apply:

```md
What this changes and why, in two or three sentences. Closes #123.

## Changes
- ...

## Database and backups
New tables or columns, and whether they are in backups.

## Testing
- bun test (with TEST_DATABASE_URL): 512 pass, 0 fail
- bun run typecheck, bun run lint, bun run build: pass
- Checked in the browser as guest and staff, light and dark, desktop and phone

## Screenshots
One screenshot of what changed, or a short recording if it moves. Skip this for changes you can't see.

## Docs
Link to the matching PR in usercue-docs, if users need to know about this.
```

**Screenshots.**

- For a visible change, attach one screenshot of what changed, before and after if it changes something that exists. If it moves or animates, a short recording works better.
- Add a phone or dark theme shot only when the change looks different there.
- Not needed for copy-only changes, server changes or fixes you can't see.
- A missing screenshot gets asked for in a comment. It isn't a reason on its own to block a PR.

**Changelog.**

- Add a line under `## [Unreleased]` in `CHANGELOG.md` for anything a user or self-hoster would notice.
- Write it for them: what they can now do, and where to find it. Mention any new setting or env var they have to set.
- No emojis.

**Docs.** If the change needs explaining, open a matching PR in [usercue-docs](https://github.com/Paddlewheel-Inc/usercue-docs) so both can merge together.

**Review.**

- Reply to every review comment, including automated ones such as Copilot's.
- Either fix the point and name the commit that fixed it, or explain why you didn't.
- Add a regression test for each bug a reviewer finds.

**Dependabot.** Dependency bumps are often folded into a larger PR and the bot PRs closed. Don't open your own PR just to bump versions unless a security advisory calls for it.

**Using AI.** AI is fine to use, but you're responsible for every line you submit. Read the diff before you open the PR and run the checks above. Remove leftover comments, unused helpers, dead branches and debug output. Reviewers judge whether the change works and fits the codebase, and a PR that clearly hasn't been read or run gets closed.

## Writing

This applies to the changelog, docs, PR text, commit messages, UI copy and review replies.

- No em dashes or en dashes. Use a full stop, a comma or a colon.
- Plain words. Avoid "leverage", "utilize", "robust", "seamless", "enhance", "comprehensive", "delve" and "crucial".
- Avoid "not just X, but Y" sentences.
- Say what changed and give the number. "Cuts the board load from 40 queries to 3" says more than "improves performance".
- Short sentences, active voice, sentence case headings.
- No emojis, praise or sign-offs.
- Don't bold every other phrase.

## Rules for agents

- Do only what you were asked. If you spot a second problem, mention it, but don't fix it in the same change.
- Don't push, open PRs, comment on issues, or merge unless the person running you asked you to.
- Never touch usercue.app or any real instance, its data, or anyone's credentials.
- Don't edit `LICENSE`, `SECURITY.md`, `.github/workflows/` or the version unless asked.
- When something needs a product, pricing or licensing decision, stop and ask. Don't pick an answer.
- When you finish, report what you changed, what you checked with the actual results, and what you couldn't check.
