#!/usr/bin/env bash
#
# UserCue VPS installer
#
#   curl -fsSL https://raw.githubusercontent.com/Paddlewheel-Inc/usercue/main/deploy.sh | sudo bash
#   curl -fsSL .../install.sh | sudo bash -s -- --domain feedback.example.com
#
# Re-running on an existing install upgrades it and keeps your .env.
#
# Options (flag / env var):
#   --domain  / USERCUE_DOMAIN   Public domain (enables HTTPS via Caddy)
#   --tls-key-exchange / USERCUE_TLS_KEY_EXCHANGE   auto or hybrid-only for Caddy HTTPS
#   --port    / USERCUE_PORT     Port for plain-HTTP mode (default 3000)
#   --dir     / USERCUE_DIR      Install directory (default /opt/usercue)
#   --branch  / USERCUE_BRANCH   Git branch/tag to deploy (default main)
#   --yes, -y                    Never prompt
#   --force, -f                  Continue even if the domain doesn't point at this server
#   NO_COLOR=1                   Disable colors

set -euo pipefail

REPO_URL="${USERCUE_REPO:-https://github.com/Paddlewheel-Inc/usercue.git}"
BRANCH="${USERCUE_BRANCH:-}"
INSTALL_DIR="${USERCUE_DIR:-/opt/usercue}"
DOMAIN="${USERCUE_DOMAIN:-}"
PORT="${USERCUE_PORT:-}"
TLS_KEY_EXCHANGE="${USERCUE_TLS_KEY_EXCHANGE:-}"
ASSUME_YES=0
FORCE=0

# ---------- output helpers ----------
if [ -t 1 ] && [ -t 2 ] && [ -z "${NO_COLOR:-}" ]; then
  B=$'\033[1m'; R=$'\033[31m'; G=$'\033[32m'; Y=$'\033[33m'; C=$'\033[36m'; D=$'\033[90m'; N=$'\033[0m'
else
  B=""; R=""; G=""; Y=""; C=""; D=""; N=""
fi

case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
  *UTF-8*|*utf-8*|*UTF8*|*utf8*)
    SYM_OK="✔"; SYM_ERR="✖"; SYM_WARN="⚠"; SYM_ARROW="➜"; SYM_POINTER="❯"; KEYS_MOVE="↑↓"
    SPINNER=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏) ;;
  *)
    SYM_OK="OK"; SYM_ERR="x"; SYM_WARN="!"; SYM_ARROW="==>"; SYM_POINTER=">"; KEYS_MOVE="Up/Down"
    SPINNER=('|' '/' '-' '\') ;;
esac

step() { printf '\n%s%s%s %s%s%s\n' "$G" "$SYM_ARROW" "$N" "$B" "$*" "$N"; }
info() { printf '    %s%s%s\n' "$D" "$*" "$N"; }
ok()   { printf '    %s%s%s %s\n' "$G" "$SYM_OK" "$N" "$*"; }
warn() { printf '%s%s warn%s  %s\n' "$Y" "$SYM_WARN" "$N" "$*" >&2; }
die()  { printf '%s%s error%s %s\n' "$R" "$SYM_ERR" "$N" "$*" >&2; exit 1; }

# ---------- arguments ----------
usage() {
  cat <<EOF
${B}UserCue Installer${N}

  --domain <host>   Public domain (enables automatic HTTPS)
  --tls-key-exchange <mode>  HTTPS key exchange: auto (default) or hybrid-only
  --port <number>   Port for plain-HTTP mode (default 3000)
  --dir <path>      Install directory (default /opt/usercue)
  --branch <name>   Git branch or tag (default main)
  --yes, -y         Don't prompt
  --force, -f       Continue even if the domain doesn't point at this server yet
  -h, --help        Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain)   DOMAIN="${2:-}";      shift 2 ;;
    --tls-key-exchange)
      [ "$#" -ge 2 ] || die "--tls-key-exchange needs a mode"
      TLS_KEY_EXCHANGE="$2"; shift 2 ;;
    --port)     PORT="${2:-}";        shift 2 ;;
    --dir)      INSTALL_DIR="${2:-}"; shift 2 ;;
    --branch)   BRANCH="${2:-}";      shift 2 ;;
    --yes|-y)   ASSUME_YES=1;         shift ;;
    --force|-f) FORCE=1;              shift ;;
    -h|--help)  usage; exit 0 ;;
    *) die "Unknown option: $1 (try --help)" ;;
  esac
done

DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%%/*}"

have_tty() { { true </dev/tty; } 2>/dev/null; }

# ---------- terminal interface ----------
TUI=0
LINES_DRAWN=0
COLS=80
INSTALL_LOG="$(mktemp)"

tui_start() {
  if [ "$ASSUME_YES" -eq 1 ] || [ ! -t 1 ] || [ "${TERM:-dumb}" = dumb ] || ! have_tty; then return 0; fi
  exec 3</dev/tty
  TTY_SETTINGS="$(stty -g <&3)"
  stty -echo -icanon min 1 time 0 <&3
  COLS="$(stty size <&3 2>/dev/null | awk '{print $2}')"
  [[ "$COLS" =~ ^[0-9]+$ ]] && [ "$COLS" -ge 40 ] || COLS=80
  TUI=1
  trap tui_restore EXIT
  trap 'tui_restore; printf "\n"; exit 130' INT TERM
}

tui_restore() {
  [ "$TUI" -eq 1 ] || return 0
  printf '\033[?25h'
  stty "$TTY_SETTINGS" <&3 2>/dev/null || stty sane <&3 2>/dev/null || true
}

tui_quit() {
  tui_clear
  printf '\n  Stopped.\n'
  exit 130
}

fit() {
  local text="$1" max=$(( COLS - 6 ))
  if [ "${#text}" -gt "$max" ]; then text="${text:0:max-1}…"; fi
  printf '%s' "$text"
}

tui_clear() {
  if [ "$LINES_DRAWN" -gt 0 ]; then printf '\033[%dA\r\033[J' "$LINES_DRAWN"; fi
  LINES_DRAWN=0
}

tui_line() {
  printf '%s\033[K\n' "$1"
  LINES_DRAWN=$(( LINES_DRAWN + 1 ))
}

tui_done() {
  tui_clear
  printf '  %s%s%s %s %s%s%s\n' "$G" "$SYM_OK" "$N" "$1" "$B" "$2" "$N"
}

read_key() {
  local key="" rest=""
  if ! IFS= read -rsn1 -u 3 key; then KEY=quit; return; fi
  case "$key" in
    $'\e')
      if IFS= read -rsn2 -t 0.1 -u 3 rest; then
        case "$rest" in
          '[A'|OA) KEY=up ;; '[B'|OB) KEY=down ;; '[C'|OC) KEY=right ;; '[D'|OD) KEY=left ;; *) KEY=esc ;;
        esac
      else
        KEY=esc
      fi ;;
    ""|$'\n'|$'\r') KEY=enter ;;
    $'\t') KEY=tab ;;
    $'\004'|q|Q) KEY=quit ;;
    k) KEY=up ;;
    j) KEY=down ;;
    *) KEY="$key" ;;
  esac
}

# tui_menu "title" "label|detail"... ; sets REPLY to the chosen index, returns 2 on Esc when MENU_BACK=1
tui_menu() {
  local title="$1" selected="${MENU_DEFAULT:-0}" i label detail
  shift
  local options=("$@")
  printf '\033[?25l'
  while true; do
    tui_clear
    tui_line ""
    tui_line "  $B$(fit "$title")$N"
    for i in "${!options[@]}"; do
      label="${options[$i]%%|*}"
      detail=""
      if [[ "${options[$i]}" == *"|"* ]]; then detail="  $D${options[$i]#*|}$N"; fi
      if [ "$i" -eq "$selected" ]; then
        tui_line "  $C$SYM_POINTER $B$(fit "$label")$N$detail"
      else
        tui_line "    $(fit "$label")$detail"
      fi
    done
    tui_line "  $D$KEYS_MOVE move · Enter choose${MENU_BACK:+ · Esc back} · q quit$N"
    read_key
    case "$KEY" in
      up) selected=$(( (selected - 1 + ${#options[@]}) % ${#options[@]} )) ;;
      down) selected=$(( (selected + 1) % ${#options[@]} )) ;;
      [1-9]) if [ "$KEY" -le "${#options[@]}" ]; then selected=$(( KEY - 1 )); fi ;;
      enter) break ;;
      esc) if [ -n "${MENU_BACK:-}" ]; then tui_clear; printf '\033[?25h'; return 2; fi ;;
      quit) tui_quit ;;
    esac
  done
  tui_done "$title" "${options[$selected]%%|*}"
  printf '\033[?25h'
  REPLY="$selected"
}

# tui_prompt "question" "default" validator ; the validator prints a reason and fails for a bad answer
tui_prompt() {
  local question="$1" default="${2:-}" validator="${3:-}" answer="" error=""
  while true; do
    tui_clear
    tui_line ""
    tui_line "  $B$(fit "$question")$N${default:+  $D(Enter for $default)$N}"
    if [ -n "$error" ]; then tui_line "  $R$error$N"; fi
    printf '  %s%s%s ' "$C" "$SYM_POINTER" "$N"
    printf '\033[?25h'
    stty echo icanon <&3
    if ! IFS= read -r -u 3 answer; then stty -echo -icanon min 1 time 0 <&3; tui_quit; fi
    stty -echo -icanon min 1 time 0 <&3
    LINES_DRAWN=$(( LINES_DRAWN + 1 ))
    answer="${answer:-$default}"
    if [ -z "$validator" ] || error="$("$validator" "$answer")"; then break; fi
  done
  tui_done "$question" "$answer"
  REPLY="$answer"
}

# run_step "Doing" "Done" command... ; spinner in the terminal interface, plain output otherwise
run_step() {
  local doing="$1" done_label="$2" status=0 frame=0 pid
  shift 2
  if [ "$TUI" -ne 1 ]; then
    "$@"
    return
  fi
  printf '\033[?25l'
  "$@" >> "$INSTALL_LOG" 2>&1 &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    printf '\r  %s%s%s %s\033[K' "$C" "${SPINNER[frame % ${#SPINNER[@]}]}" "$N" "$doing"
    frame=$(( frame + 1 ))
    sleep 0.1
  done
  wait "$pid" || status=$?
  if [ "$status" -eq 0 ]; then
    printf '\r  %s%s%s %s\033[K\n' "$G" "$SYM_OK" "$N" "$done_label"
  else
    printf '\r  %s%s%s %s\033[K\n' "$R" "$SYM_ERR" "$N" "$doing"
    tail -n 20 "$INSTALL_LOG" | sed "s/^/    $D/; s/\$/$N/"
  fi
  printf '\033[?25h'
  return "$status"
}

check_domain() {
  local host="${1#http://}"
  host="${host#https://}"
  host="${host%%/*}"
  if [[ "$host" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$ ]]; then
    return 0
  fi
  echo "Use a hostname, like feedback.example.com."
  return 1
}

tui_start

ask() {   # ask "question" "default"
  local q="$1" def="${2:-}" ans=""
  if [ "$ASSUME_YES" -eq 1 ] || ! have_tty; then echo "$def"; return; fi
  read -r -p "$q" ans </dev/tty || true
  echo "${ans:-$def}"
}

read_setting() {
  [ -f "$INSTALL_DIR/.env" ] || return 0
  awk -v key="$1" 'index($0, key "=") == 1 {value=substr($0, length(key)+2)}
    END {
      quote=substr(value,1,1)
      if ((quote=="\"" || quote=="\047") && substr(value,length(value),1)==quote) value=substr(value,2,length(value)-2)
      print value
    }' "$INSTALL_DIR/.env"
}

set_setting() {
  local key="$1" value="$2" replacement
  if grep -q "^${key}=" .env; then
    replacement="$(printf '%s' "$value" | sed 's/[\\&|]/\\&/g')"
    sed -i "s|^${key}=.*|${key}=${replacement}|" .env
  else
    printf '\n%s=%s\n' "$key" "$value" >> .env
  fi
}

# A bare rerun keeps the ref chosen on the previous install.
DEPLOY_REF="${BRANCH:-$(read_setting USERCUE_DEPLOY_REF)}"
BRANCH="${DEPLOY_REF:-main}"
requested_port="$PORT"
saved_port="$(read_setting PORT)"
PORT="${PORT:-$saved_port}"
PORT="${PORT:-3000}"
TLS_KEY_EXCHANGE="${TLS_KEY_EXCHANGE:-$(read_setting USERCUE_TLS_KEY_EXCHANGE)}"
TLS_KEY_EXCHANGE="${TLS_KEY_EXCHANGE:-auto}"
case "$TLS_KEY_EXCHANGE" in auto|hybrid-only) ;; *) die "--tls-key-exchange must be auto or hybrid-only" ;; esac

# ---------- preflight ----------
[ "$(id -u)" -eq 0 ] || die "Run as root, e.g.:  curl -fsSL <url> | sudo bash"
[ "$(uname -s)" = "Linux" ] || die "This installer only supports Linux."
case "$(uname -m)" in x86_64|aarch64|arm64) ;; *) warn "Untested CPU architecture: $(uname -m)" ;; esac
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && (( 10#$PORT >= 1 && 10#$PORT <= 65535 )) || die "--port must be between 1 and 65535"

pkg_install() {
  if   command -v apt-get >/dev/null; then DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
  elif command -v dnf     >/dev/null; then dnf install -y -q "$@"
  elif command -v yum     >/dev/null; then yum install -y -q "$@"
  else die "No supported package manager found. Install these manually and re-run: $*"
  fi
}

step "Checking prerequisites"
for bin in curl git; do
  command -v "$bin" >/dev/null || { info "Installing $bin..."; pkg_install "$bin" ca-certificates; }
done
ok "curl and git are installed"

# ---------- docker ----------
step "Checking Docker"
if ! command -v docker >/dev/null; then
  info "Docker not found, installing via get.docker.com..."
  curl -fsSL https://get.docker.com | sh
fi
if command -v systemctl >/dev/null; then systemctl enable --now docker >/dev/null 2>&1 || true; fi
docker info >/dev/null 2>&1 || die "Docker is installed but the daemon isn't running. Try: systemctl start docker"
docker compose version >/dev/null 2>&1 || die "The 'docker compose' plugin is missing. Install it (apt install docker-compose-plugin) and re-run."
COMPOSE_VER="$(docker compose version --short 2>/dev/null | sed 's/^v//')"
ok "Docker is ready (compose $COMPOSE_VER)"

# ---------- domain / mode ----------
saved_url="$(read_setting PUBLIC_URL)"
PUBLIC_URL="${PUBLIC_URL:-$saved_url}"
requested_domain="$DOMAIN"
saved_domain=""
hostname_pattern='^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$'
# Recover only the single site written by the installer. A separate reverse
# proxy may have its own Caddyfile in the same directory.
if [ -f "$INSTALL_DIR/Caddyfile" ] && grep -Fqx '# Generated by install.sh - adds automatic HTTPS in front of UserCue.' "$INSTALL_DIR/docker-compose.override.yml" 2>/dev/null; then
  saved_domain="$(awk '
    NF == 0 || $1 ~ /^#/ { next }
    !depth {
      if (NF != 2 || $2 != "{" || $1 !~ /^[a-zA-Z0-9.-]+$/) invalid=1
      sites++; host=$1
    }
    $NF == "{" { depth++ }
    $1 == "}" { depth-- }
    END { if (sites == 1 && !depth && !invalid) print host }
  ' "$INSTALL_DIR/Caddyfile")"
  if [[ "$saved_domain" =~ $hostname_pattern ]]; then DOMAIN="${DOMAIN:-$saved_domain}"; fi
fi

if [ -z "$PUBLIC_URL" ]; then
  configured_domain="$(read_setting USERCUE_DOMAIN)"
  if [ -n "$configured_domain" ]; then
    [[ "$configured_domain" =~ $hostname_pattern ]] || die "Use a hostname for USERCUE_DOMAIN in .env."
    PUBLIC_URL="https://$configured_domain"
  fi
fi

SERVER_IP=""
if [[ ( -n "$DOMAIN" && "$DOMAIN" != "$saved_domain" ) || ( ! -f "$INSTALL_DIR/.env" && -z "$DOMAIN" && -z "$PUBLIC_URL" ) ]]; then
  SERVER_IP="$(curl -4 -fsS --max-time 5 https://ifconfig.me 2>/dev/null || curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
fi
if [ -z "$DOMAIN" ] && [ -z "$PUBLIC_URL" ] && [ ! -f "$INSTALL_DIR/.env" ]; then
  if [ "$TUI" -eq 1 ]; then
    tui_menu "How will people reach UserCue?" \
      "At a domain, with HTTPS|for example feedback.example.com" \
      "At this server's address|http://${SERVER_IP:-<server-ip>}:${PORT}"
    if [ "$REPLY" -eq 0 ]; then
      tui_prompt "Domain name" "" check_domain
      DOMAIN="$REPLY"
    fi
  else
    DOMAIN="$(ask $'\n'"Domain for UserCue (e.g. feedback.example.com), or press Enter to use http://${SERVER_IP:-<server-ip>}:${PORT} : " "")"
  fi
  DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%%/*}"
fi

if [ "$TLS_KEY_EXCHANGE" = hybrid-only ] && [ -z "$DOMAIN" ]; then
  die "--tls-key-exchange hybrid-only requires an HTTPS domain"
fi

if [ -n "$DOMAIN" ]; then
  [[ "$DOMAIN" =~ $hostname_pattern ]] || die "Use a hostname for --domain."
  # !override in the compose file needs Compose >= 2.24.4
  if [ "$(printf '%s\n%s\n' "2.24.4" "$COMPOSE_VER" | sort -V | head -n1)" != "2.24.4" ]; then
    die "Docker Compose $COMPOSE_VER is too old for HTTPS mode (need >= 2.24.4). Update Docker and re-run."
  fi
  if [ "$DOMAIN" != "$saved_domain" ]; then
    resolved="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{print $1; exit}' || true)"
    if [ -z "$resolved" ] || { [ -n "$SERVER_IP" ] && [ "$resolved" != "$SERVER_IP" ]; }; then
      msg="$DOMAIN resolves to '${resolved:-nothing}' but this server is $SERVER_IP. Add an A record pointing to it (on Cloudflare use DNS-only, not proxied), or HTTPS certificate issuance will fail."
      if [ "$FORCE" -eq 1 ]; then
        warn "$msg Continuing because of --force. Caddy will keep retrying until DNS is correct."
      else
        die "$msg Re-run with --force to install anyway."
      fi
    else
      ok "$DOMAIN points at this server ($resolved)"
    fi
  fi
  if [ -n "$requested_domain" ] || [ -z "$PUBLIC_URL" ]; then PUBLIC_URL="https://$DOMAIN"; fi
  COOKIE_SECURE="true"
else
  if [ -z "$PUBLIC_URL" ] && [ ! -f "$INSTALL_DIR/.env" ]; then
    PUBLIC_URL="http://${SERVER_IP:-localhost}:$PORT"
  elif [ -n "$requested_port" ] && [ "$PUBLIC_URL" = "$saved_url" ]; then
    direct_http_url='^(http://(\[[a-fA-F0-9:]+\]|[a-zA-Z0-9.-]+)):([0-9]+)/?$'
    if [[ "$saved_url" =~ $direct_http_url ]] && [ "${BASH_REMATCH[3]}" = "${saved_port:-3000}" ]; then
      PUBLIC_URL="${BASH_REMATCH[1]}:$PORT"
    fi
  fi
  if [[ "$PUBLIC_URL" = https://* ]]; then COOKIE_SECURE="true"; else COOKIE_SECURE="false"; fi
fi

# ---------- fetch code ----------
step "Fetching UserCue into $INSTALL_DIR"
git check-ref-format --branch "$BRANCH" >/dev/null || die "Invalid branch or tag: $BRANCH"
release_tag='^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
if [ -d "$INSTALL_DIR/.git" ]; then
  refspec="$BRANCH"
  if [[ "$BRANCH" =~ $release_tag ]] && git -C "$INSTALL_DIR" ls-remote --exit-code --refs origin "refs/tags/$BRANCH" >/dev/null; then
    refspec="refs/tags/$BRANCH:refs/tags/$BRANCH"
  fi
  git -C "$INSTALL_DIR" fetch --depth 1 origin "$refspec"
  git -C "$INSTALL_DIR" checkout -q --detach --force FETCH_HEAD
  ok "Updated existing install"
else
  [ -e "$INSTALL_DIR" ] && [ -n "$(ls -A "$INSTALL_DIR" 2>/dev/null)" ] && die "$INSTALL_DIR exists and isn't a UserCue checkout. Use --dir to pick another location."
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
  ok "Cloned repository"
fi
cd "$INSTALL_DIR"
INSTALL_DIR="$PWD"
cat "$INSTALL_LOG" >> install.log 2>/dev/null || true
rm -f "$INSTALL_LOG"
INSTALL_LOG="$INSTALL_DIR/install.log"
touch "$INSTALL_LOG"
chmod 600 "$INSTALL_LOG"
revision="$(git rev-parse HEAD)"

# ---------- .env ----------
rand() { if command -v openssl >/dev/null; then openssl rand -hex 32; else head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; fi; }

step "Configuring"
if [ -f .env ]; then
  info "Existing .env found, keeping your secrets and settings."
  set_setting PORT "$PORT"
  if [ "$PUBLIC_URL" != "$saved_url" ]; then set_setting PUBLIC_URL "$PUBLIC_URL"; fi
  if [ -n "$DOMAIN" ]; then set_setting COOKIE_SECURE "$COOKIE_SECURE"; fi
else
  # A leftover Postgres volume has the old password baked in and breaks a fresh .env
  if docker volume ls -q | grep -qx 'usercue_postgres'; then
    warn "Found a Postgres volume from a previous install, but no .env to match it."
    wipe="$(ask "    Delete that old database and start fresh? [y/N] " "n")"
    case "$wipe" in
      y|Y|yes) docker compose down -v --remove-orphans >/dev/null 2>&1 || docker volume rm usercue_postgres usercue_uploads >/dev/null 2>&1 || true ;;
      *) die "Aborting so your old data isn't touched. Remove it with 'docker volume rm usercue_postgres usercue_uploads' (this DELETES it) and re-run." ;;
    esac
  fi
  umask 077
  cat > .env <<EOF
# Generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)
# BACK THIS FILE UP. SECRET_KEY encrypts the secrets saved in the database, such as
# sign-in provider secrets, two-factor keys, email passwords, and webhook URLs;
# if you lose it, those stored values become unreadable.
PORT=$PORT
PUBLIC_URL=$PUBLIC_URL
COOKIE_SECURE=$COOKIE_SECURE
POSTGRES_PASSWORD=$(rand)
SECRET_KEY=$(rand)

# Optional: email staff invites via Postbound (can also be configured in the settings page)
POSTBOUND_API_KEY=
POSTBOUND_FROM=UserCue <noreply@example.com>
EOF
  umask 022
  ok "Wrote .env with freshly generated secrets"
fi

registry=ghcr.io/paddlewheel-inc/usercue
previous_image="$(read_setting USERCUE_IMAGE)"
managed_image="$(read_setting USERCUE_MANAGED_IMAGE)"
image="${USERCUE_IMAGE:-}"
if [ -z "$image" ] && [ -n "$previous_image" ] && [ "$previous_image" != "$managed_image" ]; then
  # Older installers wrote :latest even when a branch was requested.
  if grep -q '^USERCUE_MANAGED_IMAGE=' .env || [ "$previous_image" != "$registry:latest" ]; then image="$previous_image"; fi
fi

pull_policy=always
expected_revision=""
managed_image=""
if [ -z "$image" ]; then
  image="$registry:latest"
  if [ -n "$DEPLOY_REF" ]; then
    expected_revision="$revision"
    tag_commit="$(git rev-parse --verify --quiet "refs/tags/$BRANCH^{commit}" || true)"
    if [[ "$BRANCH" =~ $release_tag ]] &&
       [ "$tag_commit" = "$revision" ] && [ "$(git config --get remote.origin.url)" = "https://github.com/Paddlewheel-Inc/usercue.git" ]; then
      image="$registry:$BRANCH"
    else
      image="usercue-local:$revision"
      pull_policy=never
    fi
  fi
  managed_image="$image"
fi
[[ "$image" =~ ^[a-zA-Z0-9][a-zA-Z0-9._/@:-]*$ ]] || die "Invalid USERCUE_IMAGE"
set_setting USERCUE_IMAGE "$image"
set_setting USERCUE_MANAGED_IMAGE "$managed_image"
set_setting USERCUE_DEPLOY_REF "$DEPLOY_REF"
set_setting USERCUE_TLS_KEY_EXCHANGE "$TLS_KEY_EXCHANGE"
set_setting USERCUE_PULL_POLICY "$pull_policy"
export USERCUE_IMAGE="$image" USERCUE_PULL_POLICY="$pull_policy"

# ---------- HTTPS via Caddy ----------
CADDY_SUBNET="${USERCUE_EDGE_SUBNET:-172.31.240.0/28}"
CADDY_IP="${USERCUE_CADDY_IP:-172.31.240.2}"
APP_EDGE_IP="${USERCUE_APP_EDGE_IP:-172.31.240.3}"
if [ -n "$DOMAIN" ]; then
  info "Setting up Caddy for automatic HTTPS on $DOMAIN"
  {
    printf '%s {\n' "$DOMAIN"
    if [ "$TLS_KEY_EXCHANGE" = hybrid-only ]; then
      printf '\ttls {\n\t\tprotocols tls1.3\n\t\tcurves x25519mlkem768\n\t}\n'
    fi
    printf '\tencode gzip\n\treverse_proxy app:%s\n}\n' "$PORT"
  } > Caddyfile
  set_setting TRUSTED_PROXY_IPS "$CADDY_IP"
  cat > docker-compose.override.yml <<EOF
# Generated by install.sh - adds automatic HTTPS in front of UserCue.
services:
  app:
    ports: !override
      - "127.0.0.1:\${PORT:-3000}:\${PORT:-3000}"
    networks:
      default: {}
      edge:
        ipv4_address: $APP_EDGE_IP
  caddy:
    networks:
      edge:
        ipv4_address: $CADDY_IP
    image: caddy:2-alpine
    restart: unless-stopped
    dns:
      - 1.1.1.1
      - 8.8.8.8
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - app
networks:
  edge:
    ipam:
      config:
        - subnet: $CADDY_SUBNET
volumes:
  caddy_data:
  caddy_config:
EOF
fi

# ---------- firewall (ufw, only if already active) ----------
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active'; then
  step "Opening firewall ports (ufw)"
  if [ -n "$DOMAIN" ]; then ufw allow 80/tcp >/dev/null; ufw allow 443 >/dev/null; else ufw allow "$PORT"/tcp >/dev/null; fi
  ok "Firewall updated"
fi

# ---------- build & start ----------
step "Starting UserCue with $image"
services=(postgres)
if [ -n "$DOMAIN" ]; then services+=(caddy); fi
if [ "$pull_policy" = never ]; then
  run_step "Building UserCue" "Built UserCue" \
    docker build --build-arg "SOURCE_REVISION=$revision" --tag "$image" . || die "The build failed. The log is in $INSTALL_LOG."
else
  services+=(app)
fi
run_step "Downloading UserCue" "Downloaded UserCue" docker compose pull "${services[@]}" ||
  die "The download failed. The log is in $INSTALL_LOG."
run_step "Starting UserCue" "Started UserCue" docker compose up -d --pull never --remove-orphans ||
  die "UserCue didn't start. The log is in $INSTALL_LOG."

step "Waiting for UserCue to come up"
probe=("http://127.0.0.1:$PORT/api/version")
if [ -n "$DOMAIN" ]; then
  probe=(--resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/version")
  if [ "$TLS_KEY_EXCHANGE" = hybrid-only ]; then
    probe=(--tlsv1.3 --curves X25519MLKEM768 "${probe[@]}")
  fi
fi
ready=0
for _ in $(seq 1 90); do
  if version_info="$(curl -fsS --noproxy '*' --max-time 3 "${probe[@]}" 2>/dev/null)"; then
    if [[ "$version_info" =~ \"version\"[[:space:]]*:[[:space:]]*\"[^\"]+\" ]] &&
       { [ -z "$expected_revision" ] || [[ "$version_info" =~ \"revision\"[[:space:]]*:[[:space:]]*\"$expected_revision\" ]]; }; then
      ready=1
      break
    fi
  else
    curl_status=$?
    if [ "$TLS_KEY_EXCHANGE" = hybrid-only ]; then
      case "$curl_status" in
        2|4|59) die "The HTTPS check needs curl with X25519MLKEM768 support (for example, curl built with OpenSSL 3.5 or later)." ;;
      esac
    fi
  fi
  sleep 2
done

if [ "$ready" -ne 1 ]; then
  warn "The version endpoint did not become ready. Last service logs:"
  docker compose logs --tail 60 app || true
  if [ -n "$DOMAIN" ]; then docker compose logs --tail 60 caddy || true; fi
  die "Install did not finish cleanly. Fix the error above and re-run this script (it's safe to re-run)."
fi

cat <<EOF

${G}${B}${SYM_OK} UserCue is running.${N}

  URL:        ${C}${B}${PUBLIC_URL:-http://127.0.0.1:$PORT}${N}
  Install:    $INSTALL_DIR
  Config:     $INSTALL_DIR/.env   ${Y}${B}(back this up!)${N}${N}

Useful commands (run from $INSTALL_DIR):
  docker compose logs -f app      ${D}# view logs${N}
  docker compose restart          ${D}# restart${N}
  docker compose down             ${D}# stop${N}

To upgrade: re-run the install command. Your .env and data are kept.
EOF

if [ -n "$DOMAIN" ]; then
  info "Caddy answered the HTTPS check for $DOMAIN."
elif [ -z "$PUBLIC_URL" ]; then
  info "Set PUBLIC_URL in $INSTALL_DIR/.env to enable connected sign-in and emailed links, then run docker compose up -d app."
elif [[ "$PUBLIC_URL" != https://* ]]; then
  warn "Running over plain HTTP. Re-run with --domain <your-domain> to enable HTTPS."
fi
