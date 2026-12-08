<div align="center">

<img src="https://cdn.paddlewheel.org/brand/usercue/usercuesolobrand.svg" height="40" alt="UserCue" />

# UserCue

**A board for ideas, and a desk for the people who ship them.**

Collect suggestions, let people vote, publish a roadmap, and close the loop with a changelog.

<p>
  <a href="https://usercue.app">Website</a> &nbsp;|&nbsp;
  <a href="https://docs.usercue.app">Documentation</a> &nbsp;|&nbsp;
  <a href="https://discord.usercue.app">Discord</a> &nbsp;|&nbsp;
  <a href="https://docs.usercue.app/api">API</a> &nbsp;|&nbsp;
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p>
  <a href="https://discord.usercue.app"><img src="https://img.shields.io/badge/Discord-Get%20support-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Join the UserCue Discord" /></a>
  <img src="https://img.shields.io/badge/License-SLI--HR--1.0-ff2b87?style=flat-square" alt="SLI-HR-1.0 license" />
  <img src="https://img.shields.io/badge/Bun-React%20%2B%20Hono-black?style=flat-square&logo=bun&logoColor=white" alt="Built with Bun, React, and Hono" />
  <img src="https://img.shields.io/github/v/tag/Paddlewheel-Inc/usercue?style=flat-square&color=FF0099" />
  <img src="https://img.shields.io/github/last-commit/Paddlewheel-Inc/usercue?style=flat-square&color=FF0099" />
</p>

<br />

<img src="https://cdn.paddlewheel.org/brand/usercue/demo.png" alt="The UserCue workspace" width="900" />

</div>

<br />

## Overview

UserCue is a feedback home from [Paddlewheel](https://paddlewheel.org). People leave suggestions, vote, and follow a public roadmap. Your team triages that pile, writes a changelog, and tells Discord, Teams, or Slack when something moves.

The product stays out of the way. You can run it yourself or let us host it.

| | |
| --- | --- |
| **Hosted** | Create an instance at [usercue.app](https://usercue.app) and you are live in a minute |
| **Self hosted** | Run it on your own server with Docker, or locally with Bun and Postgres |
| **Support** | Join the [Discord](https://discord.usercue.app) or open an [issue](https://github.com/Paddlewheel-Inc/usercue/issues) |

## Features

| Area | What you get |
| --- | --- |
| **Boards** | Suggestions land on a board. People vote, comment, and reply. Guests can post, or you can ask them to sign in first |
| **Roadmap** | Status is public: open, planned, in progress, complete, closed. The roadmap is the same work shown as a path. Choose which statuses get a column, what each column says, and the page's heading in Settings → Workflow |
| **Releases** | Plan suggestions into versions with target dates. A public timeline at `/releases` shows what's coming and what shipped in each version, links each one to its changelog update, and each suggestion shows the release it's planned for |
| **Writing** | Suggestions, comments, and the changelog use a rich editor with lists, links, highlights, mentions, images, videos, quotes, subtext, inline code, and code blocks. Markdown shortcuts work as you type, and pasted Markdown keeps its formatting |
| **Changelog** | Write in the rich editor or in markdown. Headings such as `## New`, `## Changed`, `## Fixed`, and `## Removed` become section chips. Readers can follow the RSS feed |
| **Triage** | Similar posts appear while someone types, so people vote instead of duplicating. Merge duplicates, score impact against effort, keep internal notes, filter by status, tag, author, date, or assignee, and save views |
| **Closing the loop** | Voters hear when their request ships. Changelog entries link to the posts they close, and posts show a shipped badge. A weekly digest keeps the team current |
| **Email templates** | Change the sender name, subject, heading, message, and button of status, reply, shipped, mention, and invite emails in Settings → Notifications, with placeholders such as `{post}`, `{status}`, and `{actor}` and a live preview. A sender name like `{actor} from {site}` shows who acted. Customised emails end with a small "Sent with UserCue" line unless UserCue branding is hidden |
| **Branding** | Set the site name, logo, browser and app icons, link preview image, and palette in Settings → Branding. A custom Not found page can replace the redirect to the board for broken links, and the text shown when a page fails to load can be changed. Pro and self-hosted instances can add custom CSS to the public pages and embeds, using stable hooks such as `.uc-header` and the colour variables. Admin and account pages never load it. A seasonal theme adds Santa hats, witch hats, or bunny ears to role icons and falling snow, leaves, or petals, set to a season or to change by date. It is off until you turn it on, and visitors can hide it |
| **Year in review** | Signed-in people get a private recap of each year: suggestions shared, votes received and cast, comments, what shipped from their ideas, and their busiest month. A link shows in the account menu in December and January. Turn it off in Settings → Community |
| **Workspace** | Tags, roles, and assignment live with the team. Automatic assignment hands the next planned suggestion to the next person in line. A team board on the dashboard holds notes for everyone with dashboard access. Pin up to five that matter most |
| **Messages** | Team members who can manage users or delete posts can message someone privately from a post or their profile. People read messages at `/messages` and get a notification. Deleting a post can include a reason, which is sent to its author |
| **Online indicators** | People can choose to show a green dot on their picture while they use the site, on their profile, posts, and comments. It's off for each person until they turn it on, never shows for hidden profiles, and the whole feature can be turned off in Settings → Community |
| **Sign in** | GitHub, Discord, Google, Roblox, and Microsoft. Turn on the ones you use. With a Discord bot, people who sign in with Discord get UserCue roles that match their roles in your server, synced at sign-in and every hour |
| **Getting started** | After the owner account is created, a short welcome walks through the workspace name, guest posting, a visitor guide, and the changelog, then points to team invites, sign-in, and email. Every step can be skipped. The visitor guide is a dismissible card on the board that shows first-time visitors how to post, vote, and follow. Turn it off in Settings → Community |
| **Out the door** | New suggestions, status changes, and comments can post to Discord, Teams, or Slack. Change the title, description, author line, footer, colour, and fields of the Discord embeds with placeholders such as `{title}`, `{status}`, and `{votes}`. Signed webhooks work with Zapier and Make |
| **Project management** | Connect Linear, Jira, or ClickUp in Settings → Integrations. Cards are made for every new suggestion, when a suggestion reaches a status you choose, or by hand from the suggestion, and they move to the matching column when the suggestion's status changes. The suggestion links to its card |
| **In the door** | Feedback can arrive by email through Postbound, from an embeddable widget or inline board, or from an import of Canny, Featurebase, Productboard, or any CSV |
| **Optional AI** | Bring any OpenAI-compatible key to summarize long threads, suggest tags, and draft changelog entries. It stays off until you add a key |
| **Status** | An optional public status page at `/status` checks your own services every five minutes and shows 90 days of daily uptime. Set it up in Settings → Status page. `GET /api/status` tells uptime monitors and chat bots whether the instance itself is operational, degraded, or down. See the [API guide](docs/api.md#status) |
| **Control** | Limit votes per person, manage API keys with optional expiration, and review an audit log of who changed what |
| **Captchas** | Require reCAPTCHA v2, hCaptcha, or the built-in ALTCHA before posting, commenting, signing in, or setting up a workspace. ALTCHA needs no keys; reCAPTCHA and hCaptcha keys can be entered in Settings → Captchas or set in `.env`. Admins turn each action on there too |
| **Suggestion rules** | Owners write rules people must agree to before posting, either for every suggestion or only when a specific tag is chosen. Team members and API keys skip them. Manage them in Settings → Rules |
| **Google Analytics** | Add a GA4 measurement ID in Settings → Analytics. The script only loads after a visitor accepts the cookie banner. Team members, the admin area and embedded widgets are not tracked |

> [!CAUTION]
> Wiping a board in **Settings, Danger zone** permanently deletes every request on it, along with its votes, comments, notes, and tags. There is no undo.

## Hosted

Do not want to run it yourself? Go to [usercue.app](https://usercue.app), create your instance, and skip the servers, Postgres, and upgrades.

| | Free | Pro |
| --- | --- | --- |
| **Price** | Free | 16.99 CAD$ per month |
| **Users per instance** | Up to 5 | Unlimited |
| **Extra instances** | No | Yes |

Custom domains are an add-on at 3.99 CAD$ per month and apply to any instance.

> [!WARNING]
> Only your first instance is free. Free instances are capped at 5 users, and once that limit is reached, new invitations are blocked until you upgrade to Pro or move to an additional instance. Upgrading removes the limit immediately.
>
> Pro costs 16.99 CAD$ per month. Custom domains are charged separately at 3.99 CAD$ per month.

## Self host

### Install on a server

The installer sets up Docker, generates your secrets, and can put automatic HTTPS in front of the app with Caddy. Point your domain at the server first. Allow inbound TCP on ports 80 and 443. UDP on port 443 enables HTTP/3. The installer checks the public hostname through Caddy before reporting success.

```sh
curl -fsSL https://usercue.app/install.sh | sudo bash
```

| Flag | Default | Purpose |
| --- | --- | --- |
| `--domain` | none | Public domain. Turns on HTTPS |
| `--tls-key-exchange` | `auto` | Pass `hybrid-only` to require TLS 1.3 and X25519MLKEM768 on the HTTPS domain |
| `--port` | `3000` | Port for plain HTTP mode |
| `--dir` | `/opt/usercue` | Install directory |
| `--branch` | `main` | Git branch or tag to deploy |
| `--yes` | off | Never prompt |
| `--force` | off | Continue even if the domain does not point at this server yet |

Caddy negotiates hybrid post-quantum key exchange with compatible clients in `auto` mode. For a workspace where every client supports it, pass `--domain feedback.example.com --tls-key-exchange hybrid-only`. Older clients will lose access. The installer remembers the choice, including on upgrades. Use `--tls-key-exchange auto` to restore compatibility. The strict health check needs curl with X25519MLKEM768 support, such as a build using OpenSSL 3.5 or later.

This setting covers the connection to Caddy. A CDN or another proxy that terminates TLS needs its own policy. Certificate signatures are selected separately by the certificate authority and the client. Server-side integrations have their own `INTEGRATION_TLS_KEY_EXCHANGE` setting. Hybrid-only connections from the app require Bun 1.4.5 or later.

The bundled PostgreSQL service and the Caddy-to-app hop use the private Docker network. To require hybrid TLS for a remote database, set `DATABASE_TLS_KEY_EXCHANGE=hybrid-only` and use its certificate hostname in the connection string. For a private CA, make its PEM file available to the app and set `NODE_EXTRA_CA_CERTS` to that path. Stored integration secrets use AES-256-GCM with a fresh nonce per write. Ordinary feedback, uploads, and database backups need storage-level encryption if you want those encrypted at rest.

A fresh install uses the published `latest` image. Pass `--branch v1.3.7` to install that release image, or `--branch main` to build the checked-out commit. The installer checks the running revision for both. A plain rerun remembers the selected ref and keeps the database, uploads, and secrets. Set `USERCUE_IMAGE` to deploy your own image. An explicit image takes precedence over the ref.

> [!IMPORTANT]
> The installer writes a `.env` with a generated `SECRET_KEY`. Back that file up. The key encrypts the secrets UserCue saves in your database, such as sign-in provider secrets, two-factor keys, email passwords, and webhook URLs. If you lose it, those values can no longer be read.

### Docker Compose

Use this when you already manage your own server or reverse proxy.

```sh
git clone https://github.com/Paddlewheel-Inc/usercue.git
cd usercue
cp .env.example .env
docker compose up -d
```

The app listens on port `3000`. The first visit asks you to create the owner account, because a new database has no staff yet.

> [!WARNING]
> Before you expose an instance to the internet, set these in `.env`:
>
> | Variable | Why |
> | --- | --- |
> | `POSTGRES_PASSWORD` | The default password is `usercue` |
> | `SECRET_KEY` | Generate a new installation key with `openssl rand -hex 32`. Back up the original key with the deployment |
> | `PUBLIC_URL` or `USERCUE_DOMAIN` | The full address people open, or the hostname of an HTTPS site |
> | `COOKIE_SECURE` | Set to `true` once the site is served over HTTPS |

> [!NOTE]
> Setting `COOKIE_SECURE=true` on a site served over plain HTTP stops sign in from working, because browsers will not send Secure cookies over HTTP.

### Upgrade an existing workspace

**VPS installer.** Rerun the install command from the original installation, including `--dir` if you chose a custom directory. The installer reuses your saved address. If an older `.env` has no `PUBLIC_URL`, the installer can recover it from the single hostname in its generated Caddyfile. Keep the existing `.env` and data volumes. They hold your database credentials, uploads, and encryption key.

**Manually managed Docker Compose.** If your workspace uses OAuth-only sign-in, check its public address before you restart it. An existing `PUBLIC_URL` or `USERCUE_DOMAIN` covers this. If you manage your own proxy and neither value is set, add `PUBLIC_URL=https://feedback.example.com` to the app environment once, using your actual address. For a local-only Compose install, use `http://localhost:3000` or the port you publish.

From a checkout tracking `main` and using the published image, run the following in the existing project directory when the new image is available.

```sh
git pull --ff-only
docker compose pull app
docker compose up -d app
```

The public address is used for connected sign-in and emailed links. People who use password sign-in or visit the feedback board have nothing to configure. All three TLS settings default to `auto`. Keep your existing `SECRET_KEY` or, if UserCue generated the key, keep the same data volume.

### Configuration

Copy `.env.example` and change only what you need. Email, sign in providers, and chat channels can all be set later in the workspace settings.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port the API listens on |
| `DATABASE_URL` | local Postgres | Postgres connection string when running the app directly. Set `USERCUE_DATABASE_URL` to override the bundled database in Docker Compose |
| `DATABASE_TLS_KEY_EXCHANGE` | `auto` | `hybrid-only` requires a TLS-enabled PostgreSQL endpoint with a trusted certificate and X25519MLKEM768. The client verifies the hostname and refuses plaintext |
| `DATA_DIR` | `data` | Uploaded images, and the generated key file when `SECRET_KEY` is empty |
| `RESTORE_MAX_MB` | `2048` | Largest backup file an owner can restore, in MB, up to `4000`. Restores are written to `DATA_DIR/tmp` while they load, so leave that much free space. Other requests keep their normal limit |
| `INTEGRATION_TLS_KEY_EXCHANGE` | `auto` | `hybrid-only` requires TLS 1.3 and X25519MLKEM768 for outgoing OAuth, CAPTCHA, AI, email, and webhook requests. SMTP must offer implicit TLS or STARTTLS. Endpoints with incompatible settings fail to connect |
| `TRUSTED_PROXY_IPS` | empty | Comma-separated addresses of trusted reverse proxies. Other peers are rate-limited using their socket address. |
| `SECRET_KEY` | empty | Encrypts saved secrets: sign-in provider secrets, two-factor keys, email and integration passwords and keys, and webhook URLs |
| `PUBLIC_URL` | empty | Public address for connected sign-in, staff invitations, shipped notices, the weekly digest, and incoming email. Defaults to `https://` plus `USERCUE_DOMAIN` when that hostname is set |
| `COOKIE_SECURE` | `false` | Marks session cookies Secure for HTTPS sites |
| `LIVE_UPDATES` | `true` | Pushes changes to open pages over a WebSocket. Set to `false` if your server or proxy cannot handle WebSockets |
| `STATUS_MONITOR_PRIVATE` | `false` | Lets status page services point at private, loopback, and link-local addresses, such as other containers on the same network |
| `USERCUE_IMAGE` | published image | The image the production stack runs |
| `POSTBOUND_API_KEY`, `POSTBOUND_FROM` | empty | Email for staff invites, used when settings have no key |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | empty | SMTP fallback when Postbound is not configured. A message the server has not accepted within 60 seconds is cancelled |
| `USERCUE_PLAN_FILE` | empty | Path to a JSON plan file that limits staff seats |
| `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY` | empty | Public and server-side reCAPTCHA v2 keys. Both are needed before captchas can be turned on. Keys saved in Settings → Captchas take priority |
| `HCAPTCHA_SITE_KEY`, `HCAPTCHA_SECRET_KEY` | empty | Public and server-side hCaptcha keys. Both are needed before captchas can be turned on. Keys saved in Settings → Captchas take priority |
| `CAPTCHA_PROVIDER` | empty | `recaptcha`, `hcaptcha`, or `altcha`. Pins the provider and overrides the choice made in Settings; when empty, the provider chosen in Settings is used, otherwise reCAPTCHA is used if its keys are set, then hCaptcha, then ALTCHA |
| `CAPTCHA_ACTIONS` (or `RECAPTCHA_ACTIONS`) | empty | Comma-separated actions (`posts`, `comments`, `login`, `setup`, or `all`) to require a captcha for regardless of the settings toggles. Useful for protecting initial setup |

> [!TIP]
> The settings page is the better place for email credentials. Keys saved there are hashed and encrypted.

## Develop

You need [Bun](https://bun.com) and [PostgreSQL](https://www.postgresql.org) 17. The first boot creates the local `usercue` role and database if they are missing.

```sh
bun install
bun run dev
```

| Service | Address |
| --- | --- |
| App | [http://localhost:5173](http://localhost:5173) |
| API | [http://localhost:3000](http://localhost:3000) |

Prefer Docker? One command starts Postgres, the API, and Vite together with the source mounted, so edits reload.

```sh
bun run docker:dev
bun run docker:dev:down
```

> [!NOTE]
> Dev Postgres is published on port `5433` of this machine only, so it does not collide with a Postgres you already run on `5432`. `docker-compose.yml` is the production stack and `docker-compose.dev.yml` is the one above.

> [!WARNING]
> Never commit a real `.env`. Local development works without one.

### Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | App and API with reload |
| `bun run docker:dev` | The same stack in Docker |
| `bun run build` | Production web build |
| `bun run start` | App and API from one process |
| `bun test` | Run the test suite. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to include integration tests |
| `bun audit` | Check the lockfile for known dependency advisories. CI checks high and critical advisories |
| `bun run typecheck` | TypeScript across the workspace |
| `bun run lint` | Biome |
| `bun run format` | Biome, with fixes applied |

### Project layout

| Path | Contents |
| --- | --- |
| `apps/web` | React 19 app with wouter, TanStack Query, and Tailwind 4 |
| `apps/server` | Hono API. The schema is applied from `src/db.ts` on startup |
| `packages/shared` | Types and limits shared by both |
| `packages/sdk` | [`@usercue/sdk`](packages/sdk/README.md), the TypeScript client for the public API |
| `sdks/python` | [`usercue`](sdks/python/README.md), the Python client for the public API |
| `docs` | The [API guide](docs/api.md) and [release process](docs/releases.md) |

Pages talk to the API through the typed client in `apps/web/src/lib/api.ts`. They never talk to Postgres directly.

## API and integrations

Everything the app does goes through the same HTTP API. Create a key in **Settings, API keys**, choose its permissions, and send it as a bearer token.

```sh
curl -H "Authorization: Bearer uc_..." https://feedback.example.com/api/v1/posts
```

The [API guide](docs/api.md) covers endpoints, signed webhooks, and recipes for Zapier and Make.

## Support

Stuck, or want a board to behave differently? We would like to hear from you.

| Where | Best for |
| --- | --- |
| [Discord](https://discord.usercue.app) | Questions, setup help, and talking to the team |
| [GitHub issues](https://github.com/Paddlewheel-Inc/usercue/issues) | Bugs and feature requests |
| [Security policy](SECURITY.md) | Reporting a security issue privately |
| [Documentation](https://docs.usercue.app) | Product setup, OAuth, and settings |

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). To merge changes and publish an update, see [the release guide](docs/releases.md).

## Thank you

<a href="https://github.com/Paddlewheel-Inc/usercue/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Paddlewheel-Inc/usercue&max=100" alt="People who have committed to UserCue" />
</a>

## License

Copyright Paddlewheel Inc. UserCue is licensed under the [SLI-HR-1.0](LICENSE).

> [!IMPORTANT]
> Anyone who receives a copy has to keep that licence and the `Required Notice` line in `LICENSE`. You can run UserCue for your own organisation, including a business, but not host it as a service for other organisations without written permission (sections 2.4 and 8). If you change it, you have to publish the complete source of the changed version (section 4). The UserCue name and logo stay with Paddlewheel Inc and are not part of the license. This is a summary; `LICENSE` is what applies.
