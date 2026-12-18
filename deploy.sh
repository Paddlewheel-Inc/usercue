#!/usr/bin/env bash
#
# UserCue VPS installer
#
#   sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/Paddlewheel-Inc/usercue/main/deploy.sh)"
#   sudo bash -c "$(curl -fsSL .../install.sh)" _ --domain feedback.example.com
#
# In a terminal it asks a few questions with arrow-key menus. With --yes, or
# without a terminal, it uses the options below and sensible defaults.
# Re-running on an existing install opens a menu to update, change settings or
# restore a backup; with --yes it updates to the newest stable release of the
# same major version, taking a backup first. Your .env and data are kept.
#
# Options (flag / env var):
#   --domain  / USERCUE_DOMAIN   Public domain (enables HTTPS via Caddy)
#   --tls-key-exchange / USERCUE_TLS_KEY_EXCHANGE   auto or hybrid-only for Caddy HTTPS
#   --behind-proxy / USERCUE_BEHIND_PROXY=1   Serve --domain through a web server already on this machine
#   --port    / USERCUE_PORT     Port for plain-HTTP mode (default 3000)
#   --dir     / USERCUE_DIR      Install directory (default /opt/usercue)
#   --branch  / USERCUE_BRANCH   Release tag or branch (default: the newest stable release)
#   --auto-updates on|off        Install new stable releases automatically (default on for new installs)
#   --update-window HH:00-HH:00  When automatic updates may run (default 02:00-03:00)
#   --update-timezone <name>     Time zone of that window (default: the server's)
#   --yes, -y                    Never prompt
#   --force, -f                  Continue even if the domain doesn't point at this server
#   --upgrade                    Upgrade the server's packages with apt-get before starting (default off)
#   USERCUE_REGISTRY             Registry of the release images (default ghcr.io/paddlewheel-inc/usercue)
#   NO_COLOR=1                   Disable colors

set -euo pipefail

REPO_URL="${USERCUE_REPO:-https://github.com/Paddlewheel-Inc/usercue.git}"
BRANCH="${USERCUE_BRANCH:-}"
INSTALL_DIR="${USERCUE_DIR:-/opt/usercue}"
BIN_DIR="${USERCUE_BIN_DIR:-/usr/local/bin}"
DOMAIN="${USERCUE_DOMAIN:-}"
PORT="${USERCUE_PORT:-}"
TLS_KEY_EXCHANGE="${USERCUE_TLS_KEY_EXCHANGE:-}"
BEHIND_PROXY="${USERCUE_BEHIND_PROXY:-0}"
PROXY_HOST=""
AUTO_UPDATES_FLAG=""
WINDOW_FLAG=""
ZONE_FLAG=""
ASSUME_YES=0
FORCE=0
UPGRADE=0

if [ -t 1 ] && [ -t 2 ] && [ -z "${NO_COLOR:-}" ]; then
  B=$'\033[1m'; R=$'\033[31m'; G=$'\033[32m'; Y=$'\033[33m'; D=$'\033[90m'; N=$'\033[0m'
  if [[ "${COLORTERM:-}" =~ ^(truecolor|24bit)$ ]]; then
    SHADES=($'\033[38;2;255;122;179m' $'\033[38;2;255;77;155m' $'\033[38;2;255;43;135m' $'\033[38;2;215;15;104m')
  elif [[ "${TERM:-}" == *256color* ]]; then
    SHADES=($'\033[38;5;211m' $'\033[38;5;205m' $'\033[38;5;198m' $'\033[38;5;161m')
  else
    SHADES=($'\033[35m' $'\033[35m' $'\033[35m' $'\033[35m')
  fi
  A="${SHADES[2]}"
else
  B=""; R=""; G=""; Y=""; A=""; D=""; N=""
  SHADES=("" "" "" "")
fi

case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
  *UTF-8*|*utf-8*|*UTF8*|*utf8*)
    SYM_OK="✔"; SYM_ERR="✖"; SYM_WARN="▲"; SYM_STEP="◆"; SYM_POINTER="❯"; KEYS_MOVE="↑↓"
    KEYS_SIDE="←→"; LEFT="‹"; RIGHT="›"; ELLIPSIS="…"; DOT="·"; RAIL="│"; RAIL_END="└"
    BOX_TL="╭"; BOX_TR="╮"; BOX_BL="╰"; BOX_BR="╯"; BOX_H="─"; BOX_V="│"
    SPINNER=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏) ;;
  *)
    SYM_OK="OK"; SYM_ERR="x"; SYM_WARN="!"; SYM_STEP="*"; SYM_POINTER=">"; KEYS_MOVE="Up/Down"
    KEYS_SIDE="Left/Right"; LEFT="<"; RIGHT=">"; ELLIPSIS="..."; DOT="-"; RAIL="|"; RAIL_END="+"
    BOX_TL="+"; BOX_TR="+"; BOX_BL="+"; BOX_BR="+"; BOX_H="-"; BOX_V="|"
    SPINNER=('|' '/' '-' '\') ;;
esac

PAD="  "

step() {
  if [ "$PAD" = "  " ]; then printf '\n'; else printf '%s\n' "${PAD% }"; fi
  PAD="  $D$RAIL$N "
  printf '  %s%s%s %s%s%s\n' "$A" "$SYM_STEP" "$N" "$B" "$*" "$N"
}

rail_end() {
  if [ "$PAD" != "  " ]; then printf '%s\n  %s%s%s ' "${PAD% }" "$D" "$RAIL_END" "$N"; else printf '  '; fi
  printf '%s\n' "$1"
  PAD="  "
}

info() { printf '%s%s%s%s\n' "$PAD" "$D" "$*" "$N"; }
ok()   { printf '%s%s%s%s %s\n' "$PAD" "$G" "$SYM_OK" "$N" "$*"; }
warn() { printf '%s%s%s%s %s\n' "$PAD" "$Y" "$SYM_WARN" "$N" "$*" >&2; }
die()  { rail_end "$R$SYM_ERR$N $*" >&2; exit 1; }

duration() {
  if [ "$1" -ge 60 ]; then printf '%dm %02ds' $(( $1 / 60 )) $(( $1 % 60 )); else printf '%ds' "$1"; fi
}

took() {
  local seconds=$(( SECONDS - $1 ))
  if [ "$seconds" -ge 3 ]; then printf '  %s%s%s' "$D" "$(duration "$seconds")" "$N"; fi
}

banner() {
  local line shade=0
  if [ ! -t 1 ]; then printf 'UserCue installer\n'; return 0; fi
  printf '\n'
  while IFS= read -r line; do
    printf '  %s%s%s%s\n' "$B" "${SHADES[shade]}" "$line" "$N"
    shade=$(( shade + 1 ))
  done <<'EOF'
 _   _              ___
| | | |___ ___ _ _ / __|  _ ___
| |_| (_-</ -_) '_| (_| || / -_)
 \___//__/\___|_|  \___\_,_\___|
EOF
  printf '  %sInstaller%s\n' "$D" "$N"
}

card() {
  local title="$1" url="$2" width bar
  width=$(( ${#title} > ${#url} ? ${#title} : ${#url} ))
  if [ $(( width + 12 )) -gt "$COLS" ]; then
    printf '\n  %s%s%s\n  %s%s%s\n' "$G$B" "$title" "$N" "$A$B" "$url" "$N"
    return 0
  fi
  printf -v bar '%*s' $(( width + 6 )) ''
  printf '\n  %s%s%s%s%s\n' "$A" "$BOX_TL" "${bar// /$BOX_H}" "$BOX_TR" "$N"
  printf '  %s%s%s%s%s\n' "$A" "$BOX_V" "$bar" "$BOX_V" "$N"
  printf '  %s%s%s   %s%-*s%s   %s%s%s\n' "$A" "$BOX_V" "$N" "$G$B" "$width" "$title" "$N" "$A" "$BOX_V" "$N"
  printf '  %s%s%s   %s%-*s%s   %s%s%s\n' "$A" "$BOX_V" "$N" "$A$B" "$width" "$url" "$N" "$A" "$BOX_V" "$N"
  printf '  %s%s%s%s%s\n' "$A" "$BOX_V" "$bar" "$BOX_V" "$N"
  printf '  %s%s%s%s%s\n' "$A" "$BOX_BL" "${bar// /$BOX_H}" "$BOX_BR" "$N"
}

usage() {
  cat <<EOF
${B}UserCue Installer${N}

  --domain <host>   Public domain (enables automatic HTTPS)
  --tls-key-exchange <mode>  HTTPS key exchange: auto (default) or hybrid-only
  --behind-proxy    Serve --domain through nginx, Apache or another web server on this machine
  --port <number>   Port for plain-HTTP mode (default 3000)
  --dir <path>      Install directory (default /opt/usercue)
  --branch <name>   Release tag or branch (default: the newest stable release)
  --auto-updates on|off         Install new stable releases automatically
  --update-window HH:00-HH:00   When automatic updates may run (default 02:00-03:00)
  --update-timezone <name>      Time zone of that window (default: the server's)
  --yes, -y         Don't prompt
  --force, -f       Continue even if the domain doesn't point at this server yet
  --upgrade         Upgrade the server's packages with apt-get before starting
  -h, --help        Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain)   DOMAIN="${2:-}";      shift 2 ;;
    --tls-key-exchange)
      [ "$#" -ge 2 ] || die "--tls-key-exchange needs a mode"
      TLS_KEY_EXCHANGE="$2"; shift 2 ;;
    --behind-proxy) BEHIND_PROXY=1;   shift ;;
    --port)     PORT="${2:-}";        shift 2 ;;
    --dir)      INSTALL_DIR="${2:-}"; shift 2 ;;
    --branch)   BRANCH="${2:-}";      shift 2 ;;
    --auto-updates)
      [ "$#" -ge 2 ] || die "--auto-updates needs on or off"
      AUTO_UPDATES_FLAG="$2"; shift 2 ;;
    --update-window)
      [ "$#" -ge 2 ] || die "--update-window needs a window, like 02:00-03:00"
      WINDOW_FLAG="$2"; shift 2 ;;
    --update-timezone)
      [ "$#" -ge 2 ] || die "--update-timezone needs a time zone, like Europe/London"
      ZONE_FLAG="$2"; shift 2 ;;
    --yes|-y)   ASSUME_YES=1;         shift ;;
    --force|-f) FORCE=1;              shift ;;
    --upgrade)  UPGRADE=1;            shift ;;
    -h|--help)  usage; exit 0 ;;
    *) die "Unknown option: $1 (try --help)" ;;
  esac
done

default_registry=ghcr.io/paddlewheel-inc/usercue
official_repo=https://github.com/Paddlewheel-Inc/usercue.git
stable_tag='^v[0-9]+\.[0-9]+\.[0-9]+$'
release_tag='^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
hostname_pattern='^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$'
caddy_marker='# Generated by install.sh - adds automatic HTTPS in front of UserCue.'
proxy_marker='# Generated by install.sh - UserCue answers on this machine only, behind your own web server.'
proxy_owner_pattern='users:\(\("([^"]+)"'
ZONEINFO="${USERCUE_ZONEINFO:-/usr/share/zoneinfo}"
REBOOT_FLAG="${USERCUE_REBOOT_FLAG:-/var/run/reboot-required}"

clean_domain() {
  local host="${1#http://}"
  host="${host#https://}"
  printf '%s' "${host%%/*}"
}

check_domain() {
  if [[ "$(clean_domain "$1")" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$ ]]; then
    return 0
  fi
  echo "Use a hostname, like feedback.example.com."
  return 1
}

check_port() {
  if [[ "$1" =~ ^[0-9]{1,5}$ ]] && (( 10#$1 >= 1 && 10#$1 <= 65535 )); then return 0; fi
  echo "Use a port between 1 and 65535."
  return 1
}

port_owner() {
  local line
  command -v ss >/dev/null || return 1
  line="$(ss -Hltnp "sport = :$1" 2>/dev/null | head -n 1)"
  [ -n "$line" ] || return 1
  if [[ "$line" =~ $proxy_owner_pattern ]]; then printf '%s' "${BASH_REMATCH[1]}"; else printf 'Another program'; fi
}

port_in_use() {
  local owner
  owner="$(port_owner "$1")" || return 1
  if [ "$owner" = docker-proxy ]; then
    if [ "$EXISTING" -eq 1 ]; then return 1; fi
    owner="A Docker container"
  fi
  printf '%s' "$owner"
}

check_free_port() {
  local owner
  check_port "$1" || return 1
  if owner="$(port_in_use "$1")"; then
    echo "$owner is already using port $1. Pick another."
    return 1
  fi
}

web_server() {
  port_in_use 80 || port_in_use 443
}

check_dir() {
  if [[ "$1" =~ ^/[A-Za-z0-9._/-]+$ ]]; then return 0; fi
  echo "Use a full path made of letters, numbers, dots, dashes, underscores and slashes, like /opt/usercue."
  return 1
}

check_new_dir() {
  check_dir "$1" || return 1
  if [ -e "$1" ] && [ -n "$(ls -A "$1" 2>/dev/null)" ]; then
    echo "$1 isn't empty. Choose a new or empty folder."
    return 1
  fi
}

window_minutes() {
  local start="${1%%-*}" end="${1#*-}"
  echo $(( (10#${end%%:*} * 60 + 10#${end#*:} - 10#${start%%:*} * 60 - 10#${start#*:} + 1440) % 1440 ))
}

check_window() {
  local minutes
  if [[ "$1" =~ ^([01][0-9]|2[0-3]):00-([01][0-9]|2[0-3]):00$ ]]; then
    minutes="$(window_minutes "$1")"
    if [ "$minutes" -ge 60 ] && [ "$minutes" -le 720 ]; then return 0; fi
  fi
  echo "Choose a window of 1 to 12 whole hours, like 02:00-03:00."
  return 1
}

check_zone() {
  if [[ "$1" =~ ^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$ ]] && { [ "$1" = UTC ] || [ -f "$ZONEINFO/$1" ]; }; then
    return 0
  fi
  echo "Use a time zone name, like Europe/London."
  return 1
}

version_newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]
}

server_zone() {
  local zone=""
  if command -v timedatectl >/dev/null; then zone="$(timedatectl show -p Timezone --value 2>/dev/null || true)"; fi
  if [ -z "$zone" ] && [ -f /etc/timezone ]; then zone="$(head -n 1 /etc/timezone)"; fi
  if [ -z "$zone" ] && [ -L /etc/localtime ]; then zone="$(readlink /etc/localtime)"; zone="${zone##*/zoneinfo/}"; fi
  if check_zone "$zone" >/dev/null; then echo "$zone"; else echo UTC; fi
}

DOMAIN="$(clean_domain "$DOMAIN")"
reason=""
if ! reason="$(check_dir "$INSTALL_DIR")"; then
  if ! [ -d "$INSTALL_DIR/.git" ] || ! [ -f "$INSTALL_DIR/.env" ] || [[ "$INSTALL_DIR" != /* ]] ||
     [[ "$INSTALL_DIR" == *[[:cntrl:]]* ]]; then
    die "--dir: $reason"
  fi
fi
case "$AUTO_UPDATES_FLAG" in ""|on|off) ;; *) die "--auto-updates must be on or off" ;; esac
if [ -n "$WINDOW_FLAG" ]; then reason="$(check_window "$WINDOW_FLAG")" || die "--update-window: $reason"; fi
if [ -n "$ZONE_FLAG" ]; then reason="$(check_zone "$ZONE_FLAG")" || die "--update-timezone: $reason"; fi

have_tty() { { true </dev/tty; } 2>/dev/null; }

TUI=0
LINES_DRAWN=0
COLS=80
TEMP_LOG="$(mktemp)"
INSTALL_LOG="$TEMP_LOG"

cleanup() {
  tui_restore
  if [ ! -s "$TEMP_LOG" ]; then rm -f "$TEMP_LOG"; fi
}
trap cleanup EXIT

tui_start() {
  if [ "$ASSUME_YES" -eq 1 ] || [ ! -t 1 ] || [ "${TERM:-dumb}" = dumb ] || ! have_tty; then return 0; fi
  exec 3</dev/tty
  TTY_SETTINGS="$(stty -g <&3)"
  stty -echo -icanon min 1 time 0 <&3
  COLS="$(stty size <&3 2>/dev/null | awk '{print $2}')"
  [[ "$COLS" =~ ^[0-9]+$ ]] && [ "$COLS" -ge 40 ] || COLS=80
  TUI=1
  trap 'tui_restore; printf "\n"; exit 130' INT TERM
}

tui_restore() {
  [ "$TUI" -eq 1 ] || return 0
  printf '\033[?25h'
  stty "$TTY_SETTINGS" <&3 2>/dev/null || stty sane <&3 2>/dev/null || true
}

tui_quit() {
  tui_clear
  rail_end "${1:-Stopped. Nothing was changed.}"
  exit "${2:-130}"
}

fit() {
  local text="$1" max="${2:-$(( COLS - 8 ))}"
  if [ "$max" -lt 1 ]; then return 0; fi
  if [ "${#text}" -gt "$max" ]; then text="${text:0:max-1}$ELLIPSIS"; fi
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
  printf '%s%s%s%s %s %s%s%s\n' "$PAD" "$G" "$SYM_OK" "$N" "$1" "$B" "$2" "$N"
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

tui_menu() {
  local title="$1" selected="${MENU_DEFAULT:-0}" i label detail line
  shift
  local options=("$@")
  printf '\033[?25l'
  while true; do
    tui_clear
    tui_line "$PAD"
    tui_line "$PAD$B$(fit "$title")$N"
    if [ -n "${MENU_NOTE:-}" ]; then
      while IFS= read -r line; do tui_line "$PAD$D$line$N"; done < <(printf '%s\n' "$MENU_NOTE" | fold -s -w $(( COLS - 6 )))
    fi
    if [ -n "${MENU_BODY:-}" ]; then
      tui_line "$PAD"
      while IFS= read -r line; do tui_line "$PAD  $(fit "$line")"; done <<< "$MENU_BODY"
      tui_line "$PAD"
    fi
    for i in "${!options[@]}"; do
      label="$(fit "${options[$i]%%|*}")"
      detail=""
      if [[ "${options[$i]}" == *"|"* ]]; then
        detail="$(fit "${options[$i]#*|}" $(( COLS - 12 - ${#label} )))"
        if [ -n "$detail" ]; then detail="  $D$detail$N"; fi
      fi
      if [ "$i" -eq "$selected" ]; then
        tui_line "$PAD$A$SYM_POINTER $B$label$N$detail"
      else
        tui_line "$PAD  $label$detail"
      fi
    done
    tui_line "$PAD$D$(fit "$KEYS_MOVE move $DOT Enter choose${MENU_BACK:+ $DOT Esc back} $DOT q quit")$N"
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

tui_prompt() {
  local question="$1" default="${2:-}" validator="${3:-}" answer="" error=""
  while true; do
    tui_clear
    tui_line "$PAD"
    tui_line "$PAD$B$(fit "$question")$N${default:+  $D(Enter for $default)$N}"
    if [ -n "$error" ]; then tui_line "$PAD$R$error$N"; fi
    printf '%s%s%s%s ' "$PAD" "$A" "$SYM_POINTER" "$N"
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

tui_window() {
  local start=$(( 10#${1%%:*} )) end=$(( 10#${2%%:*} )) focus=0 error="" hours from until
  printf '\033[?25l'
  while true; do
    from="$(printf '%02d:00' "$start")"
    until="$(printf '%02d:00' "$end")"
    if [ "$focus" -eq 0 ]; then
      from="$A$B$LEFT $from $RIGHT$N"; until="  $until  "
    else
      from="  $from  "; until="$A$B$LEFT $until $RIGHT$N"
    fi
    tui_clear
    tui_line "$PAD"
    tui_line "$PAD${B}When should updates run?$N"
    tui_line "$PAD$D$(fit "Times are in $UPDATE_ZONE. Each update starts at a random moment in the window.")$N"
    tui_line "$PAD"
    tui_line "$PAD  From $from    Until $until"
    if [ -n "$error" ]; then tui_line "$PAD$R$error$N"; fi
    tui_line "$PAD$D$(fit "$KEYS_SIDE change hour $DOT Tab switch $DOT Enter save $DOT q quit")$N"
    read_key
    case "$KEY" in
      left)
        if [ "$focus" -eq 0 ]; then start=$(( (start + 23) % 24 )); else end=$(( (end + 23) % 24 )); fi
        error="" ;;
      right)
        if [ "$focus" -eq 0 ]; then start=$(( (start + 1) % 24 )); else end=$(( (end + 1) % 24 )); fi
        error="" ;;
      tab|up|down) focus=$(( 1 - focus )) ;;
      enter)
        hours=$(( (end - start + 24) % 24 ))
        if [ "$hours" -ge 1 ] && [ "$hours" -le 12 ]; then break; fi
        error="Choose a window of 1 to 12 hours." ;;
      quit) tui_quit ;;
    esac
  done
  tui_done "When should updates run?" "$(printf '%02d:00 to %02d:00' "$start" "$end")"
  printf '\033[?25h'
  REPLY="$(printf '%02d:00-%02d:00' "$start" "$end")"
}

run_step() {
  local doing="$1" done_label="$2" status=0 frame=0 pid started="$SECONDS"
  shift 2
  if [ "$TUI" -ne 1 ]; then
    "$@" < /dev/null || return
    ok "$done_label$(took "$started")"
    return 0
  fi
  printf '\033[?25l'
  "$@" < /dev/null >> "$INSTALL_LOG" 2>&1 &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    printf '\r%s%s%s%s %s%s\033[K' "$PAD" "$A" "${SPINNER[frame % ${#SPINNER[@]}]}" "$N" "$doing" "$(took "$started")"
    frame=$(( frame + 1 ))
    sleep 0.1
  done
  wait "$pid" || status=$?
  if [ "$status" -eq 0 ]; then
    printf '\r%s%s%s%s %s%s\033[K\n' "$PAD" "$G" "$SYM_OK" "$N" "$done_label" "$(took "$started")"
  else
    printf '\r%s%s%s%s %s\033[K\n' "$PAD" "$R" "$SYM_ERR" "$N" "$doing"
    tail -n 20 "$INSTALL_LOG" | sed "s/^/$PAD  $D/; s/\$/$N/"
  fi
  printf '\033[?25h'
  return "$status"
}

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
  local key="$1" value="$2" file="$INSTALL_DIR/.env" replacement
  if grep -q "^${key}=" "$file"; then
    replacement="$(printf '%s' "$value" | sed 's/[\\&|]/\\&/g')"
    sed -i "s|^${key}=.*|${key}=${replacement}|" "$file"
  else
    printf '\n%s=%s\n' "$key" "$value" >> "$file"
  fi
}

state_value() {
  if [ -f "$INSTALL_DIR/.update-state" ]; then
    sed -n "s/^$1=//p" "$INSTALL_DIR/.update-state" | tail -n 1
  fi
}

EXISTING=0
if [ -d "$INSTALL_DIR/.git" ] && [ -f "$INSTALL_DIR/.env" ]; then EXISTING=1; fi
saved_ref="$(read_setting USERCUE_DEPLOY_REF)"
saved_version="$(read_setting USERCUE_VERSION)"
registry="${USERCUE_REGISTRY:-$(read_setting USERCUE_REGISTRY)}"
registry="${registry:-$default_registry}"
[[ "$registry" =~ ^[a-z0-9][a-z0-9._/:-]*$ ]] || die "USERCUE_REGISTRY must be an image name, like $default_registry."
requested_port="$PORT"
saved_port="$(read_setting PORT)"
PORT="${PORT:-$saved_port}"
PORT="${PORT:-3000}"
TLS_KEY_EXCHANGE="${TLS_KEY_EXCHANGE:-$(read_setting USERCUE_TLS_KEY_EXCHANGE)}"
TLS_KEY_EXCHANGE="${TLS_KEY_EXCHANGE:-auto}"
case "$TLS_KEY_EXCHANGE" in auto|hybrid-only) ;; *) die "--tls-key-exchange must be auto or hybrid-only" ;; esac

previous_image="$(read_setting USERCUE_IMAGE)"
custom_image="${USERCUE_IMAGE:-}"
if [ -z "$custom_image" ] && [ -n "$previous_image" ] && [ "$previous_image" != "$(read_setting USERCUE_MANAGED_IMAGE)" ]; then
  # Older installers wrote :latest even when a branch was requested.
  if grep -q '^USERCUE_MANAGED_IMAGE=' "$INSTALL_DIR/.env" || [ "$previous_image" != "$registry:latest" ]; then
    custom_image="$previous_image"
  fi
fi

AUTO_UPDATES="${AUTO_UPDATES_FLAG:-$(read_setting USERCUE_AUTO_UPDATES)}"
case "$AUTO_UPDATES" in
  on|off) ;;
  *) if [ -f "$INSTALL_DIR/.env" ]; then AUTO_UPDATES=off; else AUTO_UPDATES=on; fi ;;
esac
UPDATE_WINDOW="${WINDOW_FLAG:-$(read_setting USERCUE_UPDATE_WINDOW)}"
check_window "$UPDATE_WINDOW" >/dev/null || UPDATE_WINDOW=02:00-03:00
UPDATE_ZONE="${ZONE_FLAG:-$(read_setting USERCUE_UPDATE_TIMEZONE)}"
check_zone "$UPDATE_ZONE" >/dev/null || UPDATE_ZONE="$(server_zone)"

installed_domain() {
  local host
  if [ -f "$INSTALL_DIR/Caddyfile" ] && grep -Fqx "$caddy_marker" "$INSTALL_DIR/docker-compose.override.yml" 2>/dev/null; then
    # Recover only the single site written by the installer. A separate reverse
    # proxy may have its own Caddyfile in the same directory.
    host="$(awk '
      NF == 0 || $1 ~ /^#/ { next }
      !depth {
        if (NF != 2 || $2 != "{" || $1 !~ /^[a-zA-Z0-9.-]+$/) invalid=1
        sites++; host=$1
      }
      $NF == "{" { depth++ }
      $1 == "}" { depth-- }
      END { if (sites == 1 && !depth && !invalid) print host }
    ' "$INSTALL_DIR/Caddyfile")"
    if [[ "$host" =~ $hostname_pattern ]]; then echo "$host"; fi
  fi
}

saved_url="$(read_setting PUBLIC_URL)"
PUBLIC_URL="${PUBLIC_URL:-$saved_url}"
saved_domain="$(installed_domain)"
saved_proxy=""
if grep -Fqx "$proxy_marker" "$INSTALL_DIR/docker-compose.override.yml" 2>/dev/null; then
  saved_proxy="$(read_setting USERCUE_PROXY_HOST)"
  [[ "$saved_proxy" =~ $hostname_pattern ]] || saved_proxy=""
fi
case "$BEHIND_PROXY" in
  1|on|true|yes)
    [ -n "$DOMAIN" ] || die "--behind-proxy needs --domain, the address people will use."
    PROXY_HOST="$(clean_domain "$DOMAIN")"
    DOMAIN="" ;;
  *) if [ -z "$DOMAIN" ]; then PROXY_HOST="$saved_proxy"; fi ;;
esac
PROXY_SUBNET="${USERCUE_PROXY_SUBNET:-172.31.241.0/28}"
PROXY_GATEWAY="${USERCUE_PROXY_GATEWAY:-172.31.241.1}"
NGINX_DIR="${USERCUE_NGINX_DIR:-/etc/nginx}"

ACTION=install
if [ "$EXISTING" -eq 1 ]; then ACTION=update; fi
SKIP_FETCH=0
KEEP_IMAGE=0
DNS_CHECKED=0
DROP_HTTPS=0
UPDATE_VIA_SCRIPT=0
UPDATES_NOTE=""
SERVER_IP=""
RELEASES=""
TARGET_RELEASE=""
NEXT_MAJOR=""
DEPLOY_REF=""
resolved=""
DNS_MESSAGE=""
REBOOT_NEEDED=0

pkg_install() {
  if   command -v apt-get >/dev/null; then DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
  elif command -v dnf     >/dev/null; then dnf install -y -q "$@"
  elif command -v yum     >/dev/null; then yum install -y -q "$@"
  else die "No supported package manager found. Install these manually and re-run: $*"
  fi
}

install_docker() { curl -fsSL https://get.docker.com | sh; }

apt_get() {
  DEBIAN_FRONTEND=noninteractive APT_LISTCHANGES_FRONTEND=none apt-get -q -y -o DPkg::Lock::Timeout=300 \
    -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold "$@"
}

describe_upgrade() {
  if [ "$UPGRADE" -eq 1 ]; then printf 'Upgrade with apt-get'; else printf 'Leave as they are'; fi
}

apt_log() {
  if [ "$TUI" -eq 1 ]; then printf 'The log is in %s.' "$INSTALL_LOG"; else printf "apt-get's output is above."; fi
}

install_upgrades() {
  local plan count packages=packages
  if ! run_step "Checking for package updates" "Checked for package updates" apt_get update; then
    warn "Couldn't check for package updates, so the install carries on without them. $(apt_log)"
    return 0
  fi
  if ! plan="$(apt_get --simulate upgrade --with-new-pkgs 2>>"$INSTALL_LOG")"; then
    warn "apt-get can't plan the upgrade, so the install carries on without it. Run apt-get upgrade to see why."
    return 0
  fi
  count="$(printf '%s\n' "$plan" | grep -c '^Inst ' || true)"
  if [ "${count:-0}" -eq 0 ]; then
    ok "Packages are up to date"
    return 0
  fi
  if [ "$count" -eq 1 ]; then packages=package; fi
  run_step "Upgrading $count $packages" "Upgraded $count $packages" apt_get upgrade --with-new-pkgs ||
    warn "Couldn't upgrade the server's packages, so the install carries on without them. $(apt_log)"
}

upgrade_packages() {
  if [ "$UPGRADE" -eq 0 ] || ! command -v apt-get >/dev/null; then return 0; fi
  step "Updating the server's packages"
  install_upgrades
  if [ -f "$REBOOT_FLAG" ]; then REBOOT_NEEDED=1; fi
}

preflight() {
  [ "$(id -u)" -eq 0 ] || die "Run as root, e.g.:  sudo bash -c \"\$(curl -fsSL <url>)\""
  [ "$(uname -s)" = "Linux" ] || die "This installer only supports Linux."
  case "$(uname -m)" in x86_64|aarch64|arm64) ;; *) warn "Untested CPU architecture: $(uname -m)" ;; esac
  check_port "$PORT" >/dev/null || die "--port must be between 1 and 65535"

  step "Checking prerequisites"
  for bin in curl git; do
    if ! command -v "$bin" >/dev/null; then
      run_step "Installing $bin" "Installed $bin" pkg_install "$bin" ca-certificates ||
        die "Couldn't install $bin. Install it and run this again."
    fi
  done
  ok "curl and git are installed"

  step "Checking Docker"
  if ! command -v docker >/dev/null; then
    if [ "$TUI" -eq 1 ]; then
      MENU_NOTE="UserCue runs in Docker. The installer can set it up with the official script from get.docker.com." \
        tui_menu "Docker isn't installed" "Install Docker" "Quit"
      if [ "$REPLY" -ne 0 ]; then tui_quit; fi
    else
      info "Docker not found, installing via get.docker.com..."
    fi
    run_step "Installing Docker" "Installed Docker" install_docker ||
      die "Docker didn't install. The log is in $INSTALL_LOG."
  fi
  if command -v systemctl >/dev/null; then systemctl enable --now docker >/dev/null 2>&1 || true; fi
  docker info >/dev/null 2>&1 || die "Docker is installed but the daemon isn't running. Try: systemctl start docker"
  docker compose version >/dev/null 2>&1 || die "The 'docker compose' plugin is missing. Install it (apt install docker-compose-plugin) and re-run."
  COMPOSE_VER="$(docker compose version --short 2>/dev/null | sed 's/^v//')"
  ok "Docker is ready (compose $COMPOSE_VER)"
}

load_releases() {
  local output
  if [ -d "$INSTALL_DIR/.git" ]; then
    output="$(git -C "$INSTALL_DIR" ls-remote --tags --refs origin 2>>"$INSTALL_LOG")" || return 1
  else
    output="$(git ls-remote --tags --refs "$REPO_URL" 2>>"$INSTALL_LOG")" || return 1
  fi
  RELEASES="$(printf '%s\n' "$output" | awk '{ sub("^refs/tags/", "", $2); print $2 }' | grep -E "$stable_tag" | sort -V || true)"
}

choose_target() {
  if [ -n "$BRANCH" ]; then
    if [[ "$BRANCH" =~ $stable_tag ]]; then TARGET_RELEASE="$BRANCH"; else DEPLOY_REF="$BRANCH"; fi
  elif [ -n "$saved_ref" ] && ! [[ "$saved_ref" =~ $stable_tag ]]; then
    DEPLOY_REF="$saved_ref"
  fi
  if [ -z "$DEPLOY_REF" ]; then
    if ! load_releases; then
      if [ "$EXISTING" -ne 1 ] || [ -n "$TARGET_RELEASE" ]; then
        die "Couldn't list UserCue releases. Check that this server can reach GitHub, then run the installer again."
      fi
      warn "Couldn't reach GitHub to check for new releases."
      TARGET_RELEASE="$saved_version"
      SKIP_FETCH=1
      if [ -z "$saved_version" ]; then KEEP_IMAGE=1; fi
    elif [ -z "$TARGET_RELEASE" ]; then
      default_release
    fi
  fi
  BRANCH="${TARGET_RELEASE:-${DEPLOY_REF:-main}}"
}

default_release() {
  local newest major skipped=/dev/null
  newest="$(printf '%s\n' "$RELEASES" | tail -n 1)"
  TARGET_RELEASE="$newest"
  if [ "$EXISTING" -ne 1 ] || ! follows_releases; then return 0; fi
  if [ -f "$INSTALL_DIR/.update-skip" ]; then skipped="$INSTALL_DIR/.update-skip"; fi
  if [ -z "$saved_version" ]; then
    if [ -n "$newest" ] && grep -qxF "$newest" "$skipped"; then
      warn "UserCue $newest was rolled back on this server, so it isn't installed again. To try it again, run the installer with --branch $newest."
      TARGET_RELEASE=""
      SKIP_FETCH=1
    fi
    return 0
  fi
  major="${saved_version%%.*}"
  if [ -n "$newest" ] && [ "${newest%%.*}" != "$major" ] && version_newer "$newest" "$saved_version"; then
    NEXT_MAJOR="$newest"
  fi
  TARGET_RELEASE="$(printf '%s\n' "$RELEASES" | grep "^$major\." | grep -vxF -f "$skipped" | tail -n 1 || true)"
  if [ -z "$TARGET_RELEASE" ] || ! version_newer "$TARGET_RELEASE" "$saved_version"; then
    TARGET_RELEASE="$saved_version"
  fi
}

follows_releases() {
  [ -z "$custom_image" ] && { [ -z "$saved_ref" ] || [[ "$saved_ref" =~ $stable_tag ]]; }
}

update_available() {
  [ "$EXISTING" -eq 1 ] && [ -n "$TARGET_RELEASE" ] && follows_releases && [ "$TARGET_RELEASE" != "$saved_version" ] &&
    { [ -z "$saved_version" ] || version_newer "$TARGET_RELEASE" "$saved_version"; }
}

plan_update() {
  if [ "$ACTION" = reconfigure ]; then
    SKIP_FETCH=1
    TARGET_RELEASE="$saved_version"
    return 0
  fi
  if [ "$EXISTING" -ne 1 ] || [ -z "$TARGET_RELEASE" ] || ! follows_releases || [ "$TARGET_RELEASE" = "$saved_version" ]; then
    return 0
  fi
  if [ -n "$saved_version" ] && version_newer "$saved_version" "$TARGET_RELEASE"; then
    die "UserCue $saved_version is installed, which is newer than $TARGET_RELEASE. To go back, restore a backup from the installer's menu."
  fi
  run_step "Fetching $TARGET_RELEASE" "Fetched $TARGET_RELEASE" \
    git -C "$INSTALL_DIR" fetch -q --depth 1 origin "refs/tags/$TARGET_RELEASE:refs/tags/$TARGET_RELEASE" ||
    die "Couldn't fetch $TARGET_RELEASE. The log is in $INSTALL_LOG."
  if git -C "$INSTALL_DIR" cat-file -e "$TARGET_RELEASE:scripts/usercue-update.sh" 2>/dev/null; then
    UPDATE_VIA_SCRIPT=1
  fi
}

find_server_ip() {
  if [ -z "$SERVER_IP" ]; then
    SERVER_IP="$(curl -4 -fsS --max-time 5 https://ifconfig.me 2>/dev/null || curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
  fi
}

dns_points_here() {
  resolved="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{print $1; exit}' || true)"
  if [ -n "$resolved" ] && { [ -z "$SERVER_IP" ] || [ "$resolved" = "$SERVER_IP" ]; }; then return 0; fi
  DNS_MESSAGE="$DOMAIN resolves to '${resolved:-nothing}' but this server is $SERVER_IP. Add an A record pointing to it (on Cloudflare use DNS-only, not proxied), or HTTPS certificate issuance will fail."
  return 1
}

resolve_address() {
  local requested_domain="$DOMAIN" configured_domain direct_http_url
  if [ -n "$PROXY_HOST" ]; then
    [[ "$PROXY_HOST" =~ $hostname_pattern ]] || die "Use a hostname for --domain."
    [ "$TLS_KEY_EXCHANGE" = auto ] || die "--tls-key-exchange hybrid-only only applies to the installer's own HTTPS. Set it in your web server instead."
    if [ "$(printf '%s\n%s\n' "2.24.4" "$COMPOSE_VER" | sort -V | head -n1)" != "2.24.4" ]; then
      die "Docker Compose $COMPOSE_VER is too old to run behind your web server (need >= 2.24.4). Update Docker and re-run."
    fi
    if [ -n "$saved_domain" ]; then DROP_HTTPS=1; fi
    DOMAIN=""
    if [ "$PROXY_HOST" != "$saved_proxy" ] || [ -z "$PUBLIC_URL" ]; then PUBLIC_URL="https://$PROXY_HOST"; fi
    COOKIE_SECURE="true"
    return 0
  fi
  if [ "$DROP_HTTPS" -eq 0 ] && [ -n "$saved_domain" ]; then DOMAIN="${DOMAIN:-$saved_domain}"; fi

  if [ -z "$PUBLIC_URL" ]; then
    configured_domain="$(read_setting USERCUE_DOMAIN)"
    if [ -n "$configured_domain" ]; then
      [[ "$configured_domain" =~ $hostname_pattern ]] || die "Use a hostname for USERCUE_DOMAIN in .env."
      PUBLIC_URL="https://$configured_domain"
    fi
  fi

  if [[ ( -n "$DOMAIN" && "$DOMAIN" != "$saved_domain" ) || ( ! -f "$INSTALL_DIR/.env" && -z "$DOMAIN" && -z "$PUBLIC_URL" ) ]] ||
     [ "$DROP_HTTPS" -eq 1 ]; then
    find_server_ip
  fi
  if [ "$TUI" -ne 1 ] && [ -z "$DOMAIN" ] && [ -z "$PUBLIC_URL" ] && [ ! -f "$INSTALL_DIR/.env" ]; then
    DOMAIN="$(ask $'\n'"Domain for UserCue (e.g. feedback.example.com), or press Enter to use http://${SERVER_IP:-<server-ip>}:${PORT} : " "")"
    DOMAIN="$(clean_domain "$DOMAIN")"
    requested_domain="$DOMAIN"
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
    if [ "$DOMAIN" != "$saved_domain" ] && [ "$DNS_CHECKED" -eq 0 ]; then
      if dns_points_here; then
        ok "$DOMAIN points at this server ($resolved)"
      elif [ "$FORCE" -eq 1 ]; then
        warn "$DNS_MESSAGE Continuing because of --force. Caddy will keep retrying until DNS is correct."
      else
        die "$DNS_MESSAGE Re-run with --force to install anyway."
      fi
    fi
    if [ -n "$requested_domain" ] || [ -z "$PUBLIC_URL" ]; then PUBLIC_URL="https://$DOMAIN"; fi
    COOKIE_SECURE="true"
  else
    if [ "$DROP_HTTPS" -eq 1 ] || { [ -z "$PUBLIC_URL" ] && [ ! -f "$INSTALL_DIR/.env" ]; }; then
      PUBLIC_URL="http://${SERVER_IP:-localhost}:$PORT"
    elif [ -n "$requested_port" ] && [ "$PUBLIC_URL" = "$saved_url" ]; then
      direct_http_url='^(http://(\[[a-fA-F0-9:]+\]|[a-zA-Z0-9.-]+)):([0-9]+)/?$'
      if [[ "$saved_url" =~ $direct_http_url ]] && [ "${BASH_REMATCH[3]}" = "${saved_port:-3000}" ]; then
        PUBLIC_URL="${BASH_REMATCH[1]}:$PORT"
      fi
    fi
    if [[ "$PUBLIC_URL" = https://* ]]; then COOKIE_SECURE="true"; else COOKIE_SECURE="false"; fi
  fi
}

describe_window() { printf '%s to %s' "${UPDATE_WINDOW%%-*}" "${UPDATE_WINDOW#*-}"; }

describe_updates() {
  if [ "$AUTO_UPDATES" = on ]; then printf 'On, %s %s' "$(describe_window)" "$UPDATE_ZONE"; else printf 'Off'; fi
}

describe_address() {
  if [ -n "$PROXY_HOST" ]; then printf 'https://%s, through your web server' "$PROXY_HOST"; return 0; fi
  if [ -n "$DOMAIN" ]; then printf 'https://%s' "$DOMAIN"; else printf 'http://%s:%s' "${SERVER_IP:-<server-ip>}" "$PORT"; fi
}

check_dns_menu() {
  if [ "$DOMAIN" = "$saved_domain" ]; then DNS_CHECKED=1; return 0; fi
  find_server_ip
  while true; do
    if dns_points_here; then
      ok "$DOMAIN points at this server ($resolved)"
      DNS_CHECKED=1
      return 0
    fi
    MENU_NOTE="It points at ${resolved:-nothing}, but this server is ${SERVER_IP:-unknown}. Add an A record for $DOMAIN that points here (on Cloudflare, use DNS only, not proxied)." \
      tui_menu "$DOMAIN doesn't point at this server yet" \
        "Check again" "Continue anyway|HTTPS starts once DNS is right" "Change domain"
    case "$REPLY" in
      1) DNS_CHECKED=1; FORCE=1; return 0 ;;
      2) return 1 ;;
    esac
  done
}

ask_domain() {
  while true; do
    tui_prompt "Domain name" "${DOMAIN:-$saved_domain}" check_domain
    DOMAIN="$(clean_domain "$REPLY")"
    if check_dns_menu; then return 0; fi
  done
}

ask_port() {
  if [ -n "$requested_port" ] && [ "$EXISTING" -eq 0 ]; then return 0; fi
  tui_prompt "Which port should UserCue use?" "$PORT" check_free_port
  PORT="$REPLY"
  requested_port="$PORT"
}

pick_free_port() {
  local owner start="$PORT" tries=0
  owner="$(port_in_use "$PORT")" || return 0
  if [ -n "$requested_port" ] || [ "$EXISTING" -eq 1 ]; then
    die "$owner is already using port $PORT. Pick another with --port."
  fi
  while port_in_use "$PORT" >/dev/null; do
    PORT=$(( PORT + 1 ))
    tries=$(( tries + 1 ))
    [ "$tries" -lt 100 ] || die "Ports $start to $PORT are all in use. Pick a free one with --port."
  done
  info "$owner is already using port $start, so UserCue will use port $PORT."
}

ask_proxy_host() {
  tui_prompt "Domain name" "${PROXY_HOST:-${saved_proxy:-$DOMAIN}}" check_domain
  PROXY_HOST="$(clean_domain "$REPLY")"
}

ask_address() {
  local current=0 owner note=""
  owner="$(web_server || true)"
  if [ -n "$saved_proxy" ] || { [ -n "$owner" ] && [ -z "$saved_domain" ]; }; then
    current=2
  elif [ -z "$saved_domain" ] && [ -f "$INSTALL_DIR/.env" ]; then
    current=1
  fi
  if [ -n "$owner" ]; then
    note="$owner is already using port 80 or 443 on this server, so the installer can't add its own HTTPS. Put UserCue behind $owner instead, or stop $owner first."
  fi
  while true; do
    MENU_DEFAULT="$current" MENU_NOTE="$note" tui_menu "How will people reach UserCue?" \
      "At a domain, with HTTPS|for example feedback.example.com" \
      "At this server's address|http://${SERVER_IP:-<server-ip>}:${PORT}" \
      "Behind a web server I already run|${owner:-nginx, Apache or Caddy} forwards a domain to UserCue"
    case "$REPLY" in
      0)
        if [ -n "$owner" ]; then
          MENU_NOTE="HTTPS needs ports 80 and 443, and $owner is using them." \
            tui_menu "$owner is in the way" "Put UserCue behind $owner" "Go back"
          if [ "$REPLY" -ne 0 ]; then continue; fi
          REPLY=2
        else
          PROXY_HOST=""
          DROP_HTTPS=0
          ask_domain
          return 0
        fi ;;
    esac
    if [ "$REPLY" -eq 1 ]; then
      if [ -n "$saved_domain" ] || [ -n "$saved_proxy" ]; then DROP_HTTPS=1; fi
      DOMAIN=""
      PROXY_HOST=""
      ask_port
      return 0
    fi
    if [ -n "$saved_domain" ]; then DROP_HTTPS=1; fi
    DOMAIN=""
    TLS_KEY_EXCHANGE=auto
    ask_proxy_host
    return 0
  done
}

ask_updates() {
  local current=0
  if [ "$AUTO_UPDATES" = off ]; then current=2; fi
  MENU_DEFAULT="$current" \
  MENU_NOTE="Only stable releases are installed, never a new major version, and a backup is taken first. If the new version doesn't start, the backup is restored." \
    tui_menu "Update UserCue automatically?" \
      "Yes, from $(describe_window)|$UPDATE_ZONE" \
      "Yes, at another time" \
      "No, I'll update it myself|from Settings or this installer"
  case "$REPLY" in
    0) AUTO_UPDATES=on ;;
    1)
      AUTO_UPDATES=on
      tui_window "${UPDATE_WINDOW%%-*}" "${UPDATE_WINDOW#*-}"
      UPDATE_WINDOW="$REPLY"
      tui_prompt "Time zone for automatic updates" "$UPDATE_ZONE" check_zone
      UPDATE_ZONE="$REPLY" ;;
    *) AUTO_UPDATES=off ;;
  esac
}

pick_release() {
  local recent=() tag
  while IFS= read -r tag; do
    if [ -n "$tag" ]; then recent+=("$tag"); fi
  done < <(printf '%s\n' "$RELEASES" | tail -n 6 | sort -rV)
  if ! MENU_BACK=1 tui_menu "Which release?" "${recent[@]}"; then return 0; fi
  TARGET_RELEASE="${recent[$REPLY]}"
  BRANCH="$TARGET_RELEASE"
}

change_answer() {
  local options=("How people reach UserCue|$(describe_address)")
  if [ -z "$DOMAIN" ]; then options+=("Port|$PORT"); fi
  options+=("Automatic updates|$(describe_updates)" "Time zone|$UPDATE_ZONE" "Back")
  if ! MENU_BACK=1 tui_menu "Which answer?" "${options[@]}"; then return 0; fi
  case "${options[$REPLY]%%|*}" in
    "How people reach UserCue") ask_address ;;
    Port) requested_port=""; EXISTING=1 ask_port ;;
    "Automatic updates") ask_updates ;;
    "Time zone")
      tui_prompt "Time zone for automatic updates" "$UPDATE_ZONE" check_zone
      UPDATE_ZONE="$REPLY" ;;
  esac
}

advanced() {
  local options=("Install folder|$INSTALL_DIR")
  if [ -n "$DOMAIN" ]; then
    if [ "$TLS_KEY_EXCHANGE" = hybrid-only ]; then
      options+=("Stricter HTTPS|on: post-quantum key exchange only")
    else
      options+=("Stricter HTTPS|off")
    fi
  fi
  if command -v apt-get >/dev/null; then options+=("Server packages|$(describe_upgrade)"); fi
  if [ -n "$RELEASES" ]; then options+=("An older release|${TARGET_RELEASE:-main}"); fi
  options+=("Back")
  if ! MENU_BACK=1 tui_menu "Advanced" "${options[@]}"; then return 0; fi
  case "${options[$REPLY]%%|*}" in
    "Install folder")
      tui_prompt "Install folder" "$INSTALL_DIR" check_new_dir
      INSTALL_DIR="$REPLY" ;;
    "Stricter HTTPS")
      MENU_NOTE="When on, only browsers with post-quantum key exchange (X25519MLKEM768) can connect. Current browsers can; some older devices can't." \
        tui_menu "Stricter HTTPS" "Off|any browser with TLS 1.2 or later" "On|post-quantum key exchange only"
      if [ "$REPLY" -eq 1 ]; then TLS_KEY_EXCHANGE=hybrid-only; else TLS_KEY_EXCHANGE=auto; fi ;;
    "Server packages")
      MENU_DEFAULT=$(( 1 - UPGRADE )) \
      MENU_NOTE="apt-get update and upgrade run just before UserCue starts. If Docker is upgraded, it restarts every container on this server, and UserCue starts again on its own." \
        tui_menu "Server packages" "Upgrade them|apt-get update and upgrade" "Leave them as they are"
      if [ "$REPLY" -eq 0 ]; then UPGRADE=1; else UPGRADE=0; fi ;;
    "An older release") pick_release ;;
  esac
}

summary() {
  local rows release details
  while true; do
    release="${TARGET_RELEASE:-${DEPLOY_REF:-main}}"
    if [ -n "$TARGET_RELEASE" ] && [ "$TARGET_RELEASE" = "$(printf '%s\n' "$RELEASES" | tail -n 1)" ]; then
      release="$release (newest stable)"
    fi
    details=("Address" "$(describe_address)" "Install folder" "$INSTALL_DIR" "Release" "$release"
      "Automatic updates" "$(describe_updates)")
    if command -v apt-get >/dev/null; then details+=("Server packages" "$(describe_upgrade)"); fi
    rows="$(printf '%-19s %s\n' "${details[@]}")"
    MENU_BODY="$rows" tui_menu "Ready to install UserCue" "Install" "Change an answer" "Advanced" "Quit"
    case "$REPLY" in
      0) printf '%s\n' "$rows" | sed "s/^/$PAD  /"; return 0 ;;
      1) change_answer ;;
      2) advanced ;;
      *) tui_quit "Stopped. Nothing was installed." ;;
    esac
  done
}

fresh_questions() {
  step "Choosing your settings"
  find_server_ip
  pick_free_port
  if [ -n "$DOMAIN" ]; then
    check_domain "$DOMAIN" >/dev/null || die "Use a hostname for --domain."
    if [ "$FORCE" -eq 0 ] && ! check_dns_menu; then ask_domain; fi
  elif [ -z "$PUBLIC_URL" ] && [ -z "$PROXY_HOST" ]; then
    ask_address
  fi
  if [ -z "$AUTO_UPDATES_FLAG" ]; then ask_updates; fi
  summary
}

newest_backup() {
  find "$INSTALL_DIR/backups" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null |
    grep -E '^[0-9]{8}T[0-9]{6}Z-[A-Za-z0-9.]+$' | sort | tail -n 1
}

backup_date() {
  local stamp="${1%%-*}"
  date -u -d "${stamp:0:4}-${stamp:4:2}-${stamp:6:2}T${stamp:9:2}:${stamp:11:2}:00Z" '+%-d %B %Y' 2>/dev/null || echo "$stamp"
}

last_update_line() {
  local result from to at when
  result="$(state_value LAST_RESULT)"
  [ -n "$result" ] || return 0
  from="$(state_value LAST_FROM)"
  to="$(state_value LAST_TO)"
  at="$(state_value LAST_AT)"
  when="$(date -u -d "$at" '+%-d %B %Y' 2>/dev/null || echo "$at")"
  from="${from:-the previous version}"
  to="${to:-the new version}"
  case "$result" in
    ok) echo "Last update: $from to $to on $when." ;;
    rolled_back) echo "Last update: $to didn't start on $when, so $from was restored from the backup." ;;
    restore_failed) echo "Last update: $to didn't start on $when, and the backup didn't start either. See logs/update.log." ;;
    image_unavailable) echo "Last update: $to couldn't be downloaded on $when, so nothing changed." ;;
    no_space) echo "Last update: there wasn't enough disk space for a backup on $when, so $to wasn't installed." ;;
    backup_failed) echo "Last update: the backup failed on $when, so $to wasn't installed." ;;
    restored) echo "Last change: $to was restored from a backup on $when." ;;
    interrupted) echo "Last update: interrupted on $when before $to was installed, so nothing changed." ;;
  esac
}

save_updates() {
  set_setting USERCUE_AUTO_UPDATES "$AUTO_UPDATES"
  set_setting USERCUE_UPDATE_WINDOW "$UPDATE_WINDOW"
  set_setting USERCUE_UPDATE_TIMEZONE "$UPDATE_ZONE"
  if env USERCUE_DIR="$INSTALL_DIR" bash "$INSTALL_DIR/scripts/usercue-update.sh" units < /dev/null >> "$INSTALL_LOG" 2>&1; then
    UPDATE_ZONE="$(read_setting USERCUE_UPDATE_TIMEZONE)"
    ok "Automatic updates: $(describe_updates)"
  else
    warn "Saved, but the update timer couldn't be changed. Details are in $INSTALL_DIR/logs/update.log."
  fi
}

restore_backup() {
  local name="$1" when status=0 before
  when="$(backup_date "$name")"
  MENU_NOTE="UserCue stops for a few minutes while ${name#*-} is restored. Anything that changed after $when is lost." \
    tui_menu "Restore the backup from $when?" "Restore it" "Back"
  if [ "$REPLY" -ne 0 ]; then return 0; fi
  before="$(state_value LAST_AT)"
  run_step "Restoring the backup" "Restored the backup" \
    env USERCUE_DIR="$INSTALL_DIR" bash "$INSTALL_DIR/scripts/usercue-update.sh" restore "$name" || status=$?
  case "$status" in
    0) ;;
    4) die "Another update task is running. Try again in a few minutes." ;;
    11) die "UserCue didn't start from the backup. Details are in $INSTALL_DIR/logs/update.log." ;;
    *)
      if [ "$(state_value LAST_RESULT)" = restored ] && [ "$(state_value LAST_AT)" != "$before" ]; then
        warn "The backup was restored, but the restore stopped with an error afterwards. Details are in $INSTALL_DIR/logs/update.log."
      else
        die "The restore stopped with an error. Details are in $INSTALL_DIR/logs/update.log."
      fi ;;
  esac
  rail_end "$G$B$SYM_OK UserCue ${name#*-} is running from the backup.$N"
  printf '\n'
  exit 0
}

show_logs() {
  printf '%s\n%s%sUpdate log%s\n' "$PAD" "$PAD" "$B" "$N"
  if [ -f "$INSTALL_DIR/logs/update.log" ]; then
    tail -n 40 "$INSTALL_DIR/logs/update.log" | sed "s/^/$PAD  /"
  else
    printf '%s  No updates yet.\n' "$PAD"
  fi
  printf '%s\n%s%sUserCue%s\n' "$PAD" "$PAD" "$B" "$N"
  (cd "$INSTALL_DIR" && docker compose logs --no-color --tail 40 app 2>&1 | sed "s/^/$PAD  /") || true
  printf '%s\n%s%sPress any key to go back.%s' "$PAD" "$PAD" "$D" "$N"
  read_key
  printf '\n'
  if [ "$KEY" = quit ]; then tui_quit "Nothing was changed." 0; fi
}

existing_menu() {
  local options backup title choice script="$INSTALL_DIR/scripts/usercue-update.sh"
  step "Existing install"
  while true; do
    options=()
    backup="$(newest_backup || true)"
    if update_available; then
      options+=("Update to $TARGET_RELEASE|a backup is taken first")
    elif [ -n "$DEPLOY_REF" ]; then
      options+=("Update from $DEPLOY_REF|fetches and builds the newest code")
    fi
    if [ -n "$NEXT_MAJOR" ]; then
      options+=("Update to $NEXT_MAJOR|a new major version: read what's changed first")
    fi
    if [ -f "$script" ] && check_dir "$INSTALL_DIR" > /dev/null; then
      options+=("Automatic updates|$(describe_updates)")
    fi
    options+=("Change address or port|${saved_url:-not set}")
    if [ -n "$backup" ] && [ -f "$script" ]; then
      options+=("Restore the backup from $(backup_date "$backup") (${backup#*-})")
    fi
    options+=("Show recent logs" "Quit")
    title="UserCue${saved_version:+ $saved_version} is installed in $INSTALL_DIR"
    MENU_NOTE="$(last_update_line)" tui_menu "$title" "${options[@]}"
    choice="${options[$REPLY]%%|*}"
    case "$choice" in
      "Update to "*)
        TARGET_RELEASE="${choice#Update to }"
        BRANCH="$TARGET_RELEASE"
        ACTION=update
        return 0 ;;
      "Update from "*) ACTION=update; return 0 ;;
      "Automatic updates") ask_updates; save_updates ;;
      "Change address or port") find_server_ip; ask_address; ACTION=reconfigure; return 0 ;;
      "Restore the backup from "*) restore_backup "$backup" ;;
      "Show recent logs") show_logs ;;
      *) tui_quit "Nothing was changed." 0 ;;
    esac
  done
}

fetch_code() {
  local refspec
  if [ "$UPDATE_VIA_SCRIPT" -eq 0 ] && [ "$SKIP_FETCH" -eq 0 ]; then
    step "Fetching UserCue into $INSTALL_DIR"
    git check-ref-format --branch "$BRANCH" >/dev/null || die "Invalid branch or tag: $BRANCH"
    if [ -d "$INSTALL_DIR/.git" ]; then
      refspec="$BRANCH"
      if [[ "$BRANCH" =~ $release_tag ]] && git -C "$INSTALL_DIR" ls-remote --exit-code --refs origin "refs/tags/$BRANCH" >/dev/null; then
        refspec="refs/tags/$BRANCH:refs/tags/$BRANCH"
      fi
      run_step "Fetching $BRANCH" "Updated existing install" git -C "$INSTALL_DIR" fetch --depth 1 origin "$refspec" ||
        die "Couldn't fetch $BRANCH. The log is in $INSTALL_LOG."
      git -C "$INSTALL_DIR" checkout -q --detach --force FETCH_HEAD
    else
      if [ -e "$INSTALL_DIR" ] && [ -n "$(ls -A "$INSTALL_DIR" 2>/dev/null)" ]; then
        die "$INSTALL_DIR exists and isn't a UserCue checkout. Use --dir to pick another location."
      fi
      run_step "Downloading UserCue $BRANCH" "Cloned repository" git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR" ||
        die "Couldn't download UserCue. The log is in $INSTALL_LOG."
    fi
  fi
  cd "$INSTALL_DIR"
  INSTALL_DIR="$PWD"
  cat "$TEMP_LOG" >> install.log 2>/dev/null || true
  : > "$TEMP_LOG"
  INSTALL_LOG="$INSTALL_DIR/install.log"
  touch "$INSTALL_LOG"
  chmod 600 "$INSTALL_LOG"
  revision="$(git rev-parse HEAD)"
}

rand() { if command -v openssl >/dev/null; then openssl rand -hex 32; else head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; fi; }

configure_env() {
  local wipe
  step "Configuring"
  if [ -f .env ]; then
    info "Existing .env found, keeping your secrets and settings."
    set_setting PORT "$PORT"
    if [ "$PUBLIC_URL" != "$saved_url" ]; then set_setting PUBLIC_URL "$PUBLIC_URL"; fi
    if [ -n "$DOMAIN" ] || [ -n "$PROXY_HOST" ] || [ "$DROP_HTTPS" -eq 1 ] || [ -n "$saved_proxy" ]; then
      set_setting COOKIE_SECURE "$COOKIE_SECURE"
    fi
  else
    # A leftover Postgres volume has the old password baked in and breaks a fresh .env
    if docker volume ls -q | grep -qx 'usercue_postgres'; then
      warn "Found a Postgres volume from a previous install, but no .env to match it."
      if [ "$TUI" -eq 1 ]; then
        MENU_NOTE="Its password was in a .env file that's gone, so UserCue can't open it." \
          tui_menu "Delete that old database and start fresh?" "Keep it and stop" "Delete it"
        if [ "$REPLY" -eq 1 ]; then wipe=y; else wipe=n; fi
      else
        wipe="$(ask "    Delete that old database and start fresh? [y/N] " "n")"
      fi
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

# Updates: change these in Settings > Updates or by running the installer again
USERCUE_AUTO_UPDATES=$AUTO_UPDATES
USERCUE_UPDATE_WINDOW=$UPDATE_WINDOW
USERCUE_UPDATE_TIMEZONE=$UPDATE_ZONE
EOF
    umask 022
    ok "Wrote .env with freshly generated secrets"
  fi
  set_setting USERCUE_DEPLOY_REF "$DEPLOY_REF"
  if [ "$registry" = "$default_registry" ]; then set_setting USERCUE_REGISTRY ""; else set_setting USERCUE_REGISTRY "$registry"; fi
  set_setting USERCUE_TLS_KEY_EXCHANGE "$TLS_KEY_EXCHANGE"
  set_setting USERCUE_PROXY_HOST "$PROXY_HOST"
  set_setting USERCUE_AUTO_UPDATES "$AUTO_UPDATES"
  set_setting USERCUE_UPDATE_WINDOW "$UPDATE_WINDOW"
  set_setting USERCUE_UPDATE_TIMEZONE "$UPDATE_ZONE"
}

configure_image() {
  local ref="${DEPLOY_REF:-$TARGET_RELEASE}" tag_commit version=""
  image="$custom_image"
  pull_policy=always
  expected_revision=""
  managed_image=""
  if [ -z "$image" ]; then
    image="$registry:latest"
    if [ -z "$ref" ] && [ -n "$previous_image" ] &&
       { [ "$KEEP_IMAGE" -eq 1 ] || [[ "$previous_image" == usercue-rollback:* ]]; }; then
      image="$previous_image"
      pull_policy=never
    elif [ -n "$ref" ]; then
      expected_revision="$revision"
      tag_commit="$(git rev-parse --verify --quiet "refs/tags/$ref^{commit}" || true)"
      if [[ "$ref" =~ $release_tag ]] &&
         [ "$tag_commit" = "$revision" ] && [ "$(git config --get remote.origin.url)" = "$official_repo" ]; then
        image="$registry:$ref"
        if [[ "$ref" =~ $stable_tag ]]; then version="$ref"; fi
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
  set_setting USERCUE_VERSION "$version"
  set_setting USERCUE_PULL_POLICY "$pull_policy"
  export USERCUE_IMAGE="$image" USERCUE_PULL_POLICY="$pull_policy"
}

update_with_script() {
  local script status=0 from="${saved_version:-the previous version}" result
  script="$(mktemp)"
  git show "$TARGET_RELEASE:scripts/usercue-update.sh" > "$script"
  step "Updating UserCue to $TARGET_RELEASE"
  info "A backup is taken first. If $TARGET_RELEASE doesn't start, the backup is restored."
  run_step "Backing up and updating" "Updated to $TARGET_RELEASE" \
    env USERCUE_DIR="$INSTALL_DIR" bash "$script" run --to "$TARGET_RELEASE" --allow-major || status=$?
  rm -f "$script"
  case "$status" in
    0) ;;
    10) die "UserCue $TARGET_RELEASE didn't start, so $from was restored from the backup. Details are in $INSTALL_DIR/logs/update.log." ;;
    11) die "UserCue $TARGET_RELEASE didn't start, and the backup didn't start either. The backup is in $INSTALL_DIR/backups; details are in $INSTALL_DIR/logs/update.log." ;;
    12)
      result="$(state_value LAST_RESULT)"
      case "$result" in
        image_unavailable) die "UserCue $TARGET_RELEASE couldn't be downloaded, so nothing was changed. Try again later." ;;
        no_space) die "There isn't enough free disk space for a backup, so nothing was changed. Free some space and try again." ;;
        interrupted) die "The update was interrupted, so nothing was changed. Details are in $INSTALL_DIR/logs/update.log." ;;
        *) die "The backup failed, so nothing was changed. Details are in $INSTALL_DIR/logs/update.log." ;;
      esac ;;
    4) die "Another update is running. Try again in a few minutes." ;;
    64) die "The update stopped before changing anything. Details are in $INSTALL_DIR/logs/update.log." ;;
    *)
      if [ "$(read_setting USERCUE_VERSION)" = "$TARGET_RELEASE" ] && [ "$(state_value LAST_RESULT)" = ok ]; then
        warn "UserCue $TARGET_RELEASE is running, but the update stopped with an error afterwards. Details are in $INSTALL_DIR/logs/update.log."
      else
        die "The update stopped with an error. Details are in $INSTALL_DIR/logs/update.log."
      fi ;;
  esac
  revision="$(git rev-parse HEAD)"
  expected_revision="$revision"
  image="$(read_setting USERCUE_IMAGE)"
  pull_policy="$(read_setting USERCUE_PULL_POLICY)"
  pull_policy="${pull_policy:-always}"
  export USERCUE_IMAGE="$image" USERCUE_PULL_POLICY="$pull_policy"
}

configure_https() {
  local files name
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
$caddy_marker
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
  elif [ -n "$PROXY_HOST" ]; then
    info "Setting up UserCue to answer on 127.0.0.1:$PORT for your web server"
    if grep -Fqx "$caddy_marker" docker-compose.override.yml 2>/dev/null; then
      rm -f Caddyfile
      info "Removed the HTTPS set-up for $saved_domain"
    elif [ -f docker-compose.override.yml ] && ! grep -Fqx "$proxy_marker" docker-compose.override.yml; then
      mv -f docker-compose.override.yml docker-compose.override.yml.bak
      warn "Moved your docker-compose.override.yml to docker-compose.override.yml.bak."
    fi
    cat > docker-compose.override.yml <<EOF
$proxy_marker
services:
  postgres:
    networks:
      - local
  app:
    ports: !override
      - "127.0.0.1:\${PORT:-3000}:\${PORT:-3000}"
    networks:
      - local
networks:
  local:
    ipam:
      config:
        - subnet: $PROXY_SUBNET
          gateway: $PROXY_GATEWAY
EOF
    set_setting TRUSTED_PROXY_IPS "$PROXY_GATEWAY"
  elif [ "$DROP_HTTPS" -eq 1 ] && grep -Fqx "$caddy_marker" docker-compose.override.yml 2>/dev/null; then
    rm -f docker-compose.override.yml Caddyfile
    set_setting TRUSTED_PROXY_IPS ""
    info "Removed the HTTPS set-up for $saved_domain"
  elif grep -Fqx "$proxy_marker" docker-compose.override.yml 2>/dev/null; then
    rm -f docker-compose.override.yml
    set_setting TRUSTED_PROXY_IPS ""
    info "UserCue no longer sits behind your web server"
  fi
  if grep -q '^COMPOSE_FILE=' .env; then
    files=docker-compose.yml
    for name in docker-compose.override.yml compose.override.yml compose.override.yaml docker-compose.override.yaml docker-compose.updates.yml; do
      if [ -f "$name" ]; then files="$files:$name"; fi
    done
    set_setting COMPOSE_FILE "$files"
  fi
}

open_firewall() {
  if [ -n "$PROXY_HOST" ]; then return 0; fi
  if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active'; then
    step "Opening firewall ports (ufw)"
    if [ -n "$DOMAIN" ]; then ufw allow 80/tcp >/dev/null; ufw allow 443 >/dev/null; else ufw allow "$PORT"/tcp >/dev/null; fi
    ok "Firewall updated"
  fi
}

setup_updates() {
  local status=0 summary
  if [ ! -f scripts/usercue-update.sh ]; then
    UPDATES_NOTE="Automatic updates arrive with a newer release."
    info "$UPDATES_NOTE"
    return 0
  fi
  env USERCUE_DIR="$INSTALL_DIR" bash scripts/usercue-update.sh units < /dev/null >> "$INSTALL_LOG" 2>&1 || status=$?
  case "$status" in
    0)
      UPDATE_ZONE="$(read_setting USERCUE_UPDATE_TIMEZONE)"
      summary="$(describe_updates)"
      ok "Update service ready: automatic updates ${summary,}" ;;
    6)
      UPDATES_NOTE="Automatic updates need systemd, which this server doesn't use."
      info "$UPDATES_NOTE" ;;
    65)
      UPDATES_NOTE="Automatic updates need an install folder whose path has only letters, numbers, dots, dashes, underscores and slashes, so they aren't set up for this one."
      info "$UPDATES_NOTE" ;;
    *)
      UPDATES_NOTE="Automatic updates couldn't be set up. Details are in $INSTALL_DIR/logs/update.log."
      warn "$UPDATES_NOTE" ;;
  esac
}

start_app() {
  local services=(postgres)
  step "Starting UserCue with $image"
  if [ -n "$DOMAIN" ]; then services+=(caddy); fi
  if [ "$pull_policy" = never ]; then
    if [[ "$image" != usercue-rollback:* ]]; then
      run_step "Building UserCue" "Built UserCue" \
        docker build --build-arg "SOURCE_REVISION=$revision" --tag "$image" . || die "The build failed. The log is in $INSTALL_LOG."
    fi
  else
    services+=(app)
  fi
  run_step "Downloading UserCue" "Downloaded UserCue" docker compose pull "${services[@]}" ||
    die "The download failed. The log is in $INSTALL_LOG."
  run_step "Starting UserCue" "Started UserCue" docker compose up -d --pull never --remove-orphans ||
    die "UserCue didn't start. The log is in $INSTALL_LOG."
}

check_ports() {
  local port owner
  if [ -n "$DOMAIN" ]; then
    for port in 80 443; do
      if owner="$(port_in_use "$port")"; then
        die "$owner is already using port $port, which the installer's HTTPS needs. If $owner serves other sites, run this again with --behind-proxy --domain $DOMAIN to put UserCue behind it. Otherwise stop $owner and run this again."
      fi
    done
  fi
}

proxy_site() {
  cat <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $PROXY_HOST;
    client_max_body_size 0;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$http_connection;
        proxy_read_timeout 1h;
    }
}
EOF
}

nginx_site_path() {
  local name="usercue-$PROXY_HOST.conf"
  if [ -d "$NGINX_DIR/sites-available" ] && [ -d "$NGINX_DIR/sites-enabled" ]; then
    printf '%s' "$NGINX_DIR/sites-available/$name"
  elif [ -d "$NGINX_DIR/conf.d" ]; then
    printf '%s' "$NGINX_DIR/conf.d/$name"
  else
    return 1
  fi
}

write_nginx_site() {
  local file="$1" link=""
  proxy_site > "$file"
  if [[ "$file" == */sites-available/* ]]; then
    link="$NGINX_DIR/sites-enabled/$(basename "$file")"
    ln -sf "$file" "$link"
  fi
  if ! nginx -t >> "$INSTALL_LOG" 2>&1; then
    rm -f "$file" ${link:+"$link"}
    return 1
  fi
  if command -v systemctl >/dev/null && systemctl reload nginx >> "$INSTALL_LOG" 2>&1; then return 0; fi
  nginx -s reload >> "$INSTALL_LOG" 2>&1
}

PROXY_DONE=0

setup_web_server() {
  local file
  [ -n "$PROXY_HOST" ] || return 0
  [ "$TUI" -eq 1 ] && command -v nginx >/dev/null || return 0
  file="$(nginx_site_path)" || return 0
  if grep -RqsF "$PROXY_HOST" "$NGINX_DIR/sites-enabled" "$NGINX_DIR/conf.d" 2>/dev/null; then
    info "nginx already has a site for $PROXY_HOST. Check it forwards to http://127.0.0.1:$PORT."
    PROXY_DONE=1
    return 0
  fi
  MENU_NOTE="Writes $file and reloads nginx. If certbot is installed, it then gets a certificate for $PROXY_HOST." \
    tui_menu "Add $PROXY_HOST to nginx?" "Add it" "I'll set it up myself"
  if [ "$REPLY" -ne 0 ]; then return 0; fi
  step "Adding $PROXY_HOST to nginx"
  if ! write_nginx_site "$file"; then
    warn "nginx didn't accept the new site, so it was removed again. Details are in $INSTALL_LOG."
    return 0
  fi
  ok "nginx forwards $PROXY_HOST to UserCue"
  PROXY_DONE=1
  if ! command -v certbot >/dev/null; then
    warn "certbot isn't installed, so $PROXY_HOST has no certificate yet. Add one to $file."
    return 0
  fi
  if run_step "Getting a certificate for $PROXY_HOST" "Got a certificate for $PROXY_HOST" \
       certbot --nginx -d "$PROXY_HOST" --non-interactive --redirect; then
    return 0
  fi
  warn "certbot couldn't get a certificate. Check that $PROXY_HOST points at this server, then run: certbot --nginx -d $PROXY_HOST"
}

probe_ready() {
  local version_info curl_status
  for _ in $(seq 1 90); do
    if version_info="$(curl -fsS --noproxy '*' --max-time 3 "${probe[@]}" 2>/dev/null)"; then
      if [[ "$version_info" =~ \"version\"[[:space:]]*:[[:space:]]*\"[^\"]+\" ]] &&
         { [ -z "$expected_revision" ] || [[ "$version_info" =~ \"revision\"[[:space:]]*:[[:space:]]*\"$expected_revision\" ]]; }; then
        return 0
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
  return 1
}

wait_for_app() {
  probe=("http://127.0.0.1:$PORT/api/version")
  if [ -n "$DOMAIN" ]; then
    probe=(--resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/version")
    if [ "$TLS_KEY_EXCHANGE" = hybrid-only ]; then
      probe=(--tlsv1.3 --curves X25519MLKEM768 "${probe[@]}")
    fi
  fi
  if [ "$TUI" -eq 1 ]; then
    if run_step "Waiting for UserCue to answer" "UserCue is answering" probe_ready; then return 0; fi
  else
    step "Waiting for UserCue to come up"
    if probe_ready; then return 0; fi
  fi
  warn "The version endpoint did not become ready. Last service logs:"
  docker compose logs --tail 60 app || true
  if [ -n "$DOMAIN" ]; then docker compose logs --tail 60 caddy || true; fi
  die "Install did not finish cleanly. Fix the error above and re-run this script (it's safe to re-run)."
}

link_cli() {
  local link="$BIN_DIR/usercue"
  [ -f "$INSTALL_DIR/usercue" ] && [ -d "$BIN_DIR" ] || return 0
  if [ -e "$link" ] && ! [ -L "$link" ]; then return 0; fi
  ln -sfn "$INSTALL_DIR/usercue" "$link" 2>>"$INSTALL_LOG" || true
}

admin_command() {
  [ -f "$INSTALL_DIR/usercue" ] || return 0
  if [ "$(readlink "$BIN_DIR/usercue" 2>/dev/null)" = "$INSTALL_DIR/usercue" ]; then
    echo "sudo usercue"
  else
    echo "sudo $INSTALL_DIR/usercue"
  fi
}

finish() {
  local updates running admin url="${PUBLIC_URL:-http://127.0.0.1:$PORT}"
  if [ -n "$UPDATES_NOTE" ]; then
    updates="$UPDATES_NOTE"
  elif [ "$AUTO_UPDATES" = on ]; then
    updates="On, $(describe_window) $UPDATE_ZONE (stable releases, with a backup first)"
  else
    updates="Off. Update from Settings > Updates or by running the installer again."
  fi
  running="$(read_setting USERCUE_VERSION)"
  running="${running:-${DEPLOY_REF:-$image}}"
  admin="$(admin_command)"
  if [ -n "$NEXT_MAJOR" ] && [ "$TARGET_RELEASE" != "$NEXT_MAJOR" ]; then
    info "UserCue $NEXT_MAJOR is a new major version, which can need changes on the server. Read its release notes, then run the installer again with --branch $NEXT_MAJOR to move to it."
  fi
  if [ -n "$PROXY_HOST" ]; then
    if [ "$PROXY_DONE" -eq 0 ]; then
      info "Point $PROXY_HOST at http://127.0.0.1:$PORT in your web server. For nginx, add this site, then get a certificate with certbot --nginx -d $PROXY_HOST:"
      printf '\n'
      proxy_site | sed 's/^/      /'
      printf '\n'
      info "For another web server, forward the Host and X-Forwarded-For headers and allow WebSocket upgrades."
    fi
  elif [ -n "$DOMAIN" ]; then
    info "Caddy answered the HTTPS check for $DOMAIN."
  elif [ -z "$PUBLIC_URL" ]; then
    info "Set PUBLIC_URL in $INSTALL_DIR/.env to enable connected sign-in and emailed links, then run docker compose up -d app."
  elif [[ "$PUBLIC_URL" != https://* ]]; then
    warn "Running over plain HTTP. Re-run with --domain <your-domain> to enable HTTPS."
  fi
  if [ "$REBOOT_NEEDED" -eq 1 ]; then
    warn "The server needs a restart to finish installing updates. Restart it when it suits you: UserCue starts again on its own."
  fi
  rail_end "Done in $(duration $(( SECONDS - STARTED )))"
  card "UserCue is running." "$url"
  cat <<EOF

    ${D}Version${N}   $running
    ${D}Updates${N}   $updates
    ${D}Install${N}   $INSTALL_DIR
    ${D}Config${N}    $INSTALL_DIR/.env  ${Y}${B}(back this up!)${N}

  Useful commands, run from $INSTALL_DIR:
    docker compose logs -f app      ${D}# view logs${N}
    docker compose restart          ${D}# restart${N}
    docker compose down             ${D}# stop${N}
${admin:+
  Locked out? Reset passwords and two-factor from this server:
    $admin help
}
  To update, change settings or restore a backup, run the install command again.
  Your .env and data are kept.

EOF
}

main() {
  tui_start
  banner
  preflight
  choose_target
  if [ "$TUI" -eq 1 ]; then
    if [ "$EXISTING" -eq 1 ]; then existing_menu; UPGRADE=0; else fresh_questions; fi
  fi
  STARTED="$SECONDS"
  if [ "$TUI" -ne 1 ]; then pick_free_port; fi
  resolve_address
  check_ports
  plan_update
  fetch_code
  configure_env
  if [ "$UPDATE_VIA_SCRIPT" -eq 1 ]; then update_with_script; else configure_image; fi
  configure_https
  open_firewall
  setup_updates
  upgrade_packages
  start_app
  link_cli
  wait_for_app
  setup_web_server
  finish
}

main "$@"
