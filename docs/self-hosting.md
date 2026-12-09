# Self-hosting UserCue

Everything you need to run UserCue on your own server. For a quick start, see the [README](../README.md#get-started).

## Install on a server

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

## Upgrade an existing workspace

**VPS installer.** Rerun the install command from the original installation, including `--dir` if you chose a custom directory. The installer reuses your saved address. If an older `.env` has no `PUBLIC_URL`, the installer can recover it from the single hostname in its generated Caddyfile. Keep the existing `.env` and data volumes. They hold your database credentials, uploads, and encryption key.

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
