# Self-hosting UserCue

Everything you need to run UserCue on your own server. For a quick start, see the [README](../README.md#get-started).

## Install on a server

The installer sets up Docker, generates your secrets, and can put automatic HTTPS in front of the app with Caddy. Point your domain at the server first. Allow inbound TCP on ports 80 and 443. UDP on port 443 enables HTTP/3. The installer checks the public hostname through Caddy before reporting success.

```sh
sudo bash -c "$(curl -fsSL https://usercue.app/install.sh)"
```

Run from a terminal, the installer asks a few questions. Use ↑ and ↓ (or j and k) to choose, Enter to confirm, and q to quit. In a menu opened from another one, such as Advanced, Esc goes back. Nothing is written until you choose Install.

1. It checks the server and offers to install Docker if it's missing.
2. It asks how people will reach UserCue: at a domain with HTTPS, at the server's address and a port, or behind a web server you already run. If the domain doesn't point at the server yet, you can check again, continue anyway, or change the domain. If nginx, Apache or another program already uses port 80 or 443, the installer says so and suggests running behind it.
3. It asks about automatic updates. They're on by default, between 02:00 and 03:00 in the server's time zone. To pick another time, use ← and → to change the hours and Tab to switch between the start and the end. The time zone is asked next.
4. It shows a summary. Choose Install, change an answer, or open Advanced to pick the install folder, the stricter HTTPS mode, an older release, or whether to upgrade the server's packages.

Each step then shows a spinner and a tick. Docker's output goes to `install.log` in the install folder, and a step that fails shows its last 20 lines.

On Debian and Ubuntu, the installer can also upgrade the server's packages with `apt-get update` and `apt-get upgrade`, just before it starts UserCue. This is off by default. Turn it on in Advanced, or pass `--upgrade`. It never runs when you update from the menu of an existing install. The upgrade doesn't ask any questions and keeps configuration files you've changed. If Docker is among the upgrades, every container on the server restarts. UserCue starts again on its own, but other containers only do if they have a restart policy. If the upgrade fails, the install carries on. If the server flags that it needs a restart, as Ubuntu does after a kernel update, the installer says so at the end but doesn't restart it.

With `--yes`, or without a terminal (for example in a provisioning script), nothing is asked and the flags below are used.

| Flag | Default | Purpose |
| --- | --- | --- |
| `--domain` | none | Public domain. Turns on HTTPS |
| `--behind-proxy` | off | With `--domain`, serve UserCue through a web server already on this machine instead of the installer's HTTPS. See [Behind your own web server](#behind-your-own-web-server) |
| `--tls-key-exchange` | `auto` | Pass `hybrid-only` to require TLS 1.3 and X25519MLKEM768 on the HTTPS domain |
| `--port` | `3000` | Port UserCue listens on. A fresh install moves to the next free port if `3000` is taken. A port you pass that's taken stops the install |
| `--dir` | `/opt/usercue` | Install directory. Letters, numbers, `.`, `_`, `-` and `/` only |
| `--branch` | newest stable release | Release tag or branch to deploy |
| `--auto-updates` | `on` for new installs | `on` or `off`. Installs from an older installer keep updates off until you turn them on |
| `--update-window` | `02:00-03:00` | When automatic updates may run, from 1 to 12 whole hours. The window can cross midnight |
| `--update-timezone` | the server's | Time zone of the window, such as `Europe/London` |
| `--yes` | off | Never prompt |
| `--force` | off | Continue even if the domain does not point at this server yet |
| `--upgrade` | off | Upgrade the server's packages with `apt-get` before starting UserCue, on Debian and Ubuntu |

Caddy negotiates hybrid post-quantum key exchange with compatible clients in `auto` mode. For a workspace where every client supports it, pass `--domain feedback.example.com --tls-key-exchange hybrid-only`. Older clients will lose access. The installer remembers the choice, including on upgrades. Use `--tls-key-exchange auto` to restore compatibility. The strict health check needs curl with X25519MLKEM768 support, such as a build using OpenSSL 3.5 or later.

This setting covers the connection to Caddy. A CDN or another proxy that terminates TLS needs its own policy. Certificate signatures are selected separately by the certificate authority and the client. Server-side integrations have their own `INTEGRATION_TLS_KEY_EXCHANGE` setting. Hybrid-only connections from the app require Bun 1.4.5 or later.

The bundled PostgreSQL service and the Caddy-to-app hop use the private Docker network. To require hybrid TLS for a remote database, set `DATABASE_TLS_KEY_EXCHANGE=hybrid-only` and use its certificate hostname in the connection string. For a private CA, make its PEM file available to the app and set `NODE_EXTRA_CA_CERTS` to that path. Stored integration secrets use AES-256-GCM with a fresh nonce per write. Ordinary feedback, uploads, and database backups need storage-level encryption if you want those encrypted at rest.

A fresh install uses the newest stable release, such as `v1.4.2`, and its published image. Pass `--branch v1.3.7` to install an older release, or `--branch main` to build the checked-out commit. The installer checks the running revision for both. A release install is never moved back to an older release. A plain rerun remembers the selected ref and keeps the database, uploads, and secrets. Set `USERCUE_IMAGE` to deploy your own image. An explicit image takes precedence over the ref. Installs that follow a branch or a custom image aren't updated automatically.

Before it downloads anything, the installer checks that the ports it needs are free. The installer's HTTPS needs ports 80 and 443. If another program has them, it stops and names the program.

### Behind your own web server

Use this when the server already runs nginx, Apache or Caddy for other sites. Choose **Behind a web server I already run**, or pass `--behind-proxy --domain feedback.example.com`.

- UserCue listens on `127.0.0.1` only, on its port, so it can't be reached from outside except through your web server.
- `PUBLIC_URL` is `https://` and your domain, and cookies are marked secure.
- UserCue and its database get their own Docker network, `172.31.241.0/28`. Your web server's requests arrive from its gateway, `172.31.241.1`, which is saved as `TRUSTED_PROXY_IPS` so rate limits apply to each visitor. Set `USERCUE_PROXY_SUBNET` and `USERCUE_PROXY_GATEWAY` before running the installer if that range is taken.
- The installer doesn't open any firewall ports. Your web server already has 80 and 443.

When nginx is installed and has no site for the domain yet, the installer offers to add one, reload nginx, and run `certbot --nginx` if certbot is installed. Otherwise it prints the nginx site to add. For another web server, forward the domain to `http://127.0.0.1:<port>`, pass the `Host` and `X-Forwarded-For` headers, and allow WebSocket upgrades for live updates.

A plain rerun keeps this mode. To switch to the installer's own HTTPS, run it again with `--domain` and no `--behind-proxy`, after freeing ports 80 and 443.

> [!IMPORTANT]
> The installer writes a `.env` with a generated `SECRET_KEY`. Back that file up. The key encrypts the secrets UserCue saves in your database, such as sign-in provider secrets, two-factor keys, email passwords, and webhook URLs. If you lose it, those values can no longer be read.

## Docker Compose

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

## Updates

Installs made with the installer follow stable releases, such as `v1.4.3`. Updates never install release candidates. Every update follows the same steps:

1. The new image is downloaded while the current version keeps running. If the download fails, nothing changes.
2. UserCue checks there is room for a backup: the database and uploads, plus a fifth, plus 500 MB. If there isn't, nothing changes.
3. UserCue stops for a couple of minutes while the database, uploads, `.env`, and the running image are backed up.
4. The new version starts. If it hasn't answered within 3 minutes, the backup is restored, the previous version starts again, and that release is skipped until a newer one comes out.

If the server restarts in the middle of an update, the update service finishes the job once Docker is running again: it starts UserCue as it was, or restores the backup if the new version had already been switched in.

The newest 3 backups are kept in `backups` in the install folder, readable only by root. The update log is `logs/update.log`.

### Automatic updates

When automatic updates are on, the server updates at a random moment inside the window, for example between 02:00 and 03:00. It checks for new releases once a day, so Settings shows when one is available even with automatic updates off. To check straight away, owners can press Check now in Settings › Updates. The page shows the result within a minute, or says so if the server couldn't reach GitHub. Updates stay within the running major version. When a new major version comes out, Settings › Updates links to its release notes, and you move to it by running the installer again.

Automatic updates need systemd. On servers without it, update from the installer.

### Update from the web

Owners can update from Settings › Updates. It shows the running version, the newest stable release with a What's new link, and Update now. After pressing Update now, keep the page open. A progress bar follows the download, the backup and install, and the restart, and the page reloads once the new version answers. UserCue is offline while it backs up and installs, so that part of the bar is an estimate. If the update was rolled back, the page says so. It also says so if the server turns the request down, for example because another owner has already installed that release. Owners can also turn automatic updates on or off and choose the window and time zone there. The server applies the change within a minute.

Members who can manage settings but aren't owners see the status but can't change it. Owners also see a notice on the dashboard when an update is available, or when the last one didn't finish.

The web app never controls Docker. It leaves a small request in the install folder, and the server's update service carries it out.

### From the installer

Run the install command again on a server that already has UserCue to open its menu:

- Update to v1.4.3, when a newer release of the running major version is out. When a new major version is out, it's offered as well and marked so you can read what's changed first.
- Automatic updates, to turn them on or off and change the window and time zone.
- Change address or port.
- Restore the backup from 1 December 2026 (v1.4.1). This puts back the database, uploads, and version from the newest backup, and anything that changed since is lost. Automatic updates then skip the version you left until a newer one comes out.
- Show recent logs, from the update log and the app.

The menu also shows how the last update went. A rerun with `--yes` updates to the newest stable release of the running major version, with a backup first. To move to a new major version without the menu, pass `--branch` with its tag, such as `--branch v2.0.0`. If the server can't reach GitHub, the menu still opens, without the update.

## Admin commands

If you can't sign in, fix it from the server. Installs made with the installer have a `usercue` command:

```sh
sudo usercue users                              # list accounts, or add a name or email to search
sudo usercue reset-password you@example.com     # print a one-time link to choose a new password
sudo usercue reset-password you@example.com --set   # type a new password instead
sudo usercue 2fa off you@example.com            # turn off two-factor, recovery codes and passkeys
sudo usercue sessions end you@example.com       # sign someone out everywhere
sudo usercue owner add you@example.com          # make someone an owner
sudo usercue suspend you@example.com            # suspend an account and sign it out
sudo usercue unsuspend you@example.com          # lift a suspension
```

Use an email address or the account number from `usercue users`. Accounts made with GitHub, Discord or another provider can have no email address, so use the number for those. Reset links last an hour and work once, even when only owners may reset staff passwords. A new password signs the person out everywhere and removes their passkeys. Two-factor stays on until you run `usercue 2fa off`. Every change shows in Settings › Audit log as Server console.

The installer links the command into `/usr/local/bin`. Installs from before the command existed get it with their next update, whether automatic, from Settings or from the installer. If `/usr/local/bin/usercue` is already taken by another program, run it from the install folder instead: `sudo /opt/usercue/usercue help`. With Docker Compose, run the same commands inside the app container: `docker compose exec app bun run admin help`.

## Upgrade an existing workspace

**VPS installer.** Rerun the install command from the original installation, including `--dir` if you chose a custom directory. The installer reuses your saved address. If an older `.env` has no `PUBLIC_URL`, the installer can recover it from the single hostname in its generated Caddyfile. Keep the existing `.env` and data volumes. They hold your database credentials, uploads, and encryption key.

An install made by an older installer, which followed `main` and the `latest` image, moves to the newest stable release the first time you rerun it, with a backup first. If that release doesn't start, the backup is restored and the installer stops. Automatic updates stay off until you turn them on in the installer or in Settings › Updates.

**Manually managed Docker Compose.** If your workspace uses OAuth-only sign-in, check its public address before you restart it. An existing `PUBLIC_URL` or `USERCUE_DOMAIN` covers this. If you manage your own proxy and neither value is set, add `PUBLIC_URL=https://feedback.example.com` to the app environment once, using your actual address. For a local-only Compose install, use `http://localhost:3000` or the port you publish.

From a checkout tracking `main` and using the published image, run the following in the existing project directory when the new image is available.

```sh
git pull --ff-only
docker compose pull app
docker compose up -d app
```

The public address is used for connected sign-in and emailed links. People who use password sign-in or visit the feedback board have nothing to configure. All three TLS settings default to `auto`. Keep your existing `SECRET_KEY` or, if UserCue generated the key, keep the same data volume.

## Configuration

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
| `USERCUE_SITE_URL` | empty | A second address people open the site on, such as a custom domain in front of `PUBLIC_URL`. A connected sign-in that started there comes back to `PUBLIC_URL` without its sign-in cookie, so UserCue sends it on to this address to finish. Leave it empty when people only use `PUBLIC_URL` |
| `COOKIE_SECURE` | `false` | Marks session cookies Secure for HTTPS sites |
| `LIVE_UPDATES` | `true` | Pushes changes to open pages over a WebSocket. Set to `false` if your server or proxy cannot handle WebSockets |
| `USERCUE_IMAGE` | published image | The image the production stack runs |
| `POSTBOUND_API_KEY`, `POSTBOUND_FROM` | empty | Email for staff invites, used when settings have no key |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | empty | SMTP fallback when Postbound is not configured. A message the server has not accepted within 60 seconds is cancelled |
| `USERCUE_PLAN_FILE` | empty | Path to a JSON plan file that limits staff seats. Only read when you run the server directly. Docker Compose does not pass it to the app |
| `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY` | empty | Public and server-side reCAPTCHA v2 keys. Both are needed before captchas can be turned on. Keys saved in Settings → Captchas take priority |
| `HCAPTCHA_SITE_KEY`, `HCAPTCHA_SECRET_KEY` | empty | Public and server-side hCaptcha keys. Both are needed before captchas can be turned on. Keys saved in Settings → Captchas take priority |
| `CAPTCHA_PROVIDER` | empty | `recaptcha`, `hcaptcha`, or `altcha`. Pins the provider and overrides the choice made in Settings; when empty, the provider chosen in Settings is used, otherwise reCAPTCHA is used if its keys are set, then hCaptcha, then ALTCHA |
| `CAPTCHA_ACTIONS` (or `RECAPTCHA_ACTIONS`) | empty | Comma-separated actions (`posts`, `comments`, `login`, `setup`, or `all`) to require a captcha for regardless of the settings toggles. Useful for protecting initial setup |

> [!TIP]
> The settings page is the better place for email credentials. Keys saved there are hashed and encrypted.
