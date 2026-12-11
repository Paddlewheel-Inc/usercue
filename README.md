<div align="center">

<img src="https://cdn.paddlewheel.org/brand/usercue/usercuesolobrand.svg" height="44" alt="UserCue" />

### Hear your users. Ship what they ask for. Tell them when you do.

Open-source feedback boards, a public roadmap, and a changelog that talks back to the people who asked.

<a href="https://usercue.app"><b>Try it hosted</b></a> &nbsp;·&nbsp;
<a href="#self-host-it"><b>Self-host it</b></a> &nbsp;·&nbsp;
<a href="https://docs.usercue.app"><b>Docs</b></a> &nbsp;·&nbsp;
<a href="https://discord.usercue.app"><b>Discord</b></a>

<br />

<a href="https://github.com/Paddlewheel-Inc/usercue/releases"><img src="https://img.shields.io/github/v/tag/Paddlewheel-Inc/usercue?style=for-the-badge&color=FF2B87&label=version" alt="Version" /></a>
<a href="https://github.com/Paddlewheel-Inc/usercue/stargazers"><img src="https://img.shields.io/github/stars/Paddlewheel-Inc/usercue?style=for-the-badge&color=AF2360" alt="Stars" /></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/licence-SLI--HR--1.0-4E0C29?style=for-the-badge" alt="Licence" /></a>

<br />
<br />

<a href="https://youtu.be/dQw4w9WgXcQ"><img src="https://img.shields.io/badge/watch_the_teaser-FF2B87?style=for-the-badge&logo=youtube&logoColor=white" alt="Watch the teaser on YouTube" /></a>

<br />

<img src="https://cdn.paddlewheel.org/brand/usercue/demo.png" alt="The UserCue workspace" width="100%" />

</div>

<br />

## The idea

Feedback usually lives in five places: a DM, an email, a Discord thread, a spreadsheet, and someone's memory. UserCue pulls it into one board your users can see, so they vote instead of repeating themselves, and you can see what matters most.

UserCue is built by [Paddlewheel](https://paddlewheel.org). Run it on our servers, or on yours. It is the same app both ways.

<br />

## Collect, decide, announce

<table>
<tr>
<td width="33%" valign="top">

### Collect

- Boards with votes, comments, and replies
- Guests can post, or require sign in
- Similar posts show up while typing
- Sign in with GitHub, Discord, Google, Roblox, or Microsoft
- Email in through Postbound
- Embeddable widget for your own site
- Import from Canny, Featurebase, Productboard, or CSV

</td>
<td width="33%" valign="top">

### Decide

- Merge duplicates into one request
- Score impact against effort
- Internal notes, saved views, and filters
- Auto-assign work by rules
- A public roadmap with your own statuses
- Drag cards between columns to update them
- Roles that sync from your Discord server

</td>
<td width="33%" valign="top">

### Announce

- Changelog in a rich editor or Markdown
- Link the suggestions an update ships
- Voters are told when their request lands
- RSS feed for every release
- Discord, Teams, and Slack alerts
- Signed webhooks
- Linear, Jira, and ClickUp cards

</td>
</tr>
</table>

<details>
<summary><b>And the rest</b></summary>

<br />

- **Writing:** mentions, images, videos, code blocks, strikethrough, and Markdown shortcuts as you type
- **Protection:** reCAPTCHA, hCaptcha, or the built-in ALTCHA, suggestion rules, vote limits, and an audit log
- **Your brand:** name, logo, palette, email templates, and custom CSS
- **AI, if you want it:** summarise threads, suggest tags, and draft changelog entries
- **Automation:** API keys with permissions and expiry, plus an [HTTP API](docs/api.md)

The [full feature list](docs/features.md) has the details.

</details>

<br />

## See it in action

<table>
<tr>
<td width="40%" valign="middle">

### Post a suggestion

Open the board, give the idea a title and add detail if you like. Similar posts show up while typing, so votes are not split.

</td>
<td width="60%" valign="middle">
<img src="docs/media/post.gif" alt="Post a suggestion" width="100%" />
</td>
</tr>
</table>

<table>
<tr>
<td width="60%" valign="middle">
<img src="docs/media/vote.gif" alt="Vote on ideas" width="100%" />
</td>
<td width="40%" valign="middle">

### Vote on ideas

One click backs a suggestion. The count tells the team what people want most.

</td>
</tr>
</table>

<table>
<tr>
<td width="40%" valign="middle">

### Join the discussion

Open a suggestion to add context, ask questions and reply to others.

</td>
<td width="60%" valign="middle">
<img src="docs/media/comment.gif" alt="Join the discussion" width="100%" />
</td>
</tr>
</table>

<table>
<tr>
<td width="60%" valign="middle">
<img src="docs/media/status.gif" alt="Move it along" width="100%" />
</td>
<td width="40%" valign="middle">

### Move it along

Staff change the status as the work moves, and the roadmap follows.

</td>
</tr>
</table>

<br />

## Pick your setup

| | **Hosted** | **Self-hosted** |
| :--- | :--- | :--- |
| **Best for** | Getting a board up today | Keeping data and infrastructure yours |
| **You run** | Nothing | A server with Docker and Postgres |
| **Cost** | Free for up to 5 users, Pro at 16.99 CAD$ per month | Free under the [licence](#licence) |
| **Start** | [usercue.app](https://usercue.app) | [Below](#self-host-it) |

On the hosted plans, your first instance is free. Once it reaches 5 users, new invitations are blocked until you move to Pro or to an additional instance. Pro has unlimited users and extra instances, and custom domains are an add-on at 3.99 CAD$ per month.

<br />

## Self-host it

Point a domain at your server, open ports 80 and 443, then run:

```sh
sudo bash -c "$(curl -fsSL https://usercue.app/install.sh)" _ --domain feedback.example.com
```

The installer sets up Docker, generates your secrets, and puts automatic HTTPS in front with Caddy. Open your domain and create the owner account. That's it.

Run without flags, it asks how people reach UserCue and when to update. By default, new stable releases install overnight. Each update takes a backup first and goes back to it if the new version doesn't start. Owners can also update from Settings › Updates, and running the install command again lets you update, change the schedule, or restore a backup.

> [!IMPORTANT]
> The installer writes a `.env` containing your `SECRET_KEY`. Back it up. It encrypts the secrets UserCue stores, such as sign-in provider secrets, two-factor keys, email passwords, and webhook URLs, and without it they can't be read.

<details>
<summary><b>Already have a server or proxy? Use Docker Compose</b></summary>

<br />

```sh
git clone https://github.com/Paddlewheel-Inc/usercue.git
cd usercue
cp .env.example .env
docker compose up -d
```

UserCue listens on port `3000`. Before exposing it to the internet, set these in `.env`:

| Variable | Why |
| :--- | :--- |
| `POSTGRES_PASSWORD` | The default password is `usercue` |
| `SECRET_KEY` | Generate one with `openssl rand -hex 32`, and back up the original key with the deployment |
| `PUBLIC_URL` or `USERCUE_DOMAIN` | The full address people open, or the hostname of an HTTPS site |
| `COOKIE_SECURE` | Set to `true` once the site is served over HTTPS. On plain HTTP it stops sign in from working |

</details>

Installer flags (including `--auto-updates`, `--update-window`, and `--update-timezone`), updates, and every environment variable are in the [self-hosting guide](docs/self-hosting.md).

<br />

## Build on it

Everything in the app goes through the same HTTP API. Make a key under **Settings, API keys**, pick its permissions, and send it as a bearer token:

```sh
curl -H "Authorization: Bearer uc_..." https://feedback.example.com/api/v1/posts
```

The [API guide](docs/api.md) covers endpoints, signed webhooks, and Zapier and Make recipes.

<br />

## Work on it

UserCue is a [Bun](https://bun.com) monorepo with a [Hono](https://hono.dev) server, a React app, and PostgreSQL 17.

```sh
bun install
bun run dev
```

The app opens at [localhost:5173](http://localhost:5173) and the API at [localhost:3000](http://localhost:3000). The [development guide](docs/development.md) has the scripts, Docker setup, and project layout. Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), and the [release guide](docs/releases.md) explains how changes ship.

Before your first pull request, read [CONTRIBUTING.md](CONTRIBUTING.md). Found a bug or want a feature? [Open an issue](https://github.com/Paddlewheel-Inc/usercue/issues). For a security problem, please follow the [security policy](SECURITY.md) instead of posting it publicly. Questions and setup help are best in [Discord](https://discord.usercue.app). Release notes are in the [changelog](CHANGELOG.md).

<br />

## The people behind UserCue

<a href="https://github.com/Paddlewheel-Inc/usercue/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Paddlewheel-Inc/usercue&max=100" alt="People who have committed to UserCue" />
</a>

<br />
<br />

## Licence

Copyright Paddlewheel Inc. UserCue is licensed under the [SLI-HR-1.0](LICENSE).

> [!IMPORTANT]
> Anyone who receives a copy has to keep that licence and the `Required Notice` line in `LICENSE`. You can run UserCue for your own organisation, including a business, but not host it as a service for other organisations without written permission (sections 2.4 and 8). If you change it, you have to publish the complete source of the changed version (section 4). The UserCue name and logo stay with Paddlewheel Inc and are not part of the licence. This is a summary; `LICENSE` is what applies.
