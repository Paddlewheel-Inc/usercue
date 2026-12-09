#!/usr/bin/env bash
#
# UserCue update service. Runs as root on the host, from the install folder.
#
#   usercue-update.sh check      Refresh control/status/status.json
#   usercue-update.sh run        Update to the newest stable release, after a backup
#   usercue-update.sh requests   Act on requests left by the app
#   usercue-update.sh restore    Restore the newest backup, or the one named
#   usercue-update.sh units      Install or refresh the systemd units
#   usercue-update.sh status     Print the status file

set -euo pipefail

STABLE_TAG='^v[0-9]+\.[0-9]+\.[0-9]+$'
OFFICIAL_REPO=https://github.com/Paddlewheel-Inc/usercue.git
NOTES_URL=https://github.com/Paddlewheel-Inc/usercue/releases/tag

configure() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  DIR="${USERCUE_DIR:-$here}"
  REGISTRY="${USERCUE_REGISTRY:-ghcr.io/paddlewheel-inc/usercue}"
  LOCK="${USERCUE_LOCK:-/run/lock/usercue-update.lock}"
  LOCK_WAIT="${USERCUE_LOCK_WAIT:-1800}"
  SYSTEMD_DIR="${USERCUE_SYSTEMD_DIR:-/etc/systemd/system}"
  SYSTEMD_RUNTIME="${USERCUE_SYSTEMD_RUNTIME:-/run/systemd/system}"
  ZONEINFO="${USERCUE_ZONEINFO:-/usr/share/zoneinfo}"
  HEALTH_TIMEOUT="${USERCUE_HEALTH_TIMEOUT:-180}"
  RELEASES_API="${USERCUE_RELEASES_API:-https://api.github.com/repos/Paddlewheel-Inc/usercue/releases/tags}"
  APP_UID="${USERCUE_APP_UID:-1000}"
  STATUS_DIR="$DIR/control/status"
  REQUESTS_DIR="$DIR/control/requests"
  STATE_FILE="$DIR/.update-state"
  SKIP_FILE="$DIR/.update-skip"
  LOG_FILE="$DIR/logs/update.log"
  STATE=idle
  STEP=""
  cd "$DIR"
}

usage() {
  echo "Usage: usercue-update.sh check|run|requests|restore|units|status"
}

log() {
  mkdir -p "$DIR/logs"
  chmod 700 "$DIR/logs"
  printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" >> "$LOG_FILE"
  printf '%s\n' "$*" >&2
}

trim_log() {
  [ -f "$LOG_FILE" ] || return 0
  if [ "$(wc -c < "$LOG_FILE")" -gt 1000000 ]; then
    tail -n 2000 "$LOG_FILE" > "$LOG_FILE.tmp" && mv -f "$LOG_FILE.tmp" "$LOG_FILE"
  fi
}

read_kv() {
  [ -f "$1" ] || return 0
  awk -v key="$2" 'index($0, key "=") == 1 {value=substr($0, length(key)+2)}
    END {
      quote=substr(value,1,1)
      if ((quote=="\"" || quote=="\047") && substr(value,length(value),1)==quote) value=substr(value,2,length(value)-2)
      print value
    }' "$1"
}

write_kv() {
  local file="$1" key="$2" value="$3" replacement
  touch "$file"
  if grep -q "^${key}=" "$file"; then
    replacement="$(printf '%s' "$value" | sed 's/[\\&|]/\\&/g')"
    sed -i "s|^${key}=.*|${key}=${replacement}|" "$file"
  else
    printf '%s=%s\n' "$key" "$value" >> "$file"
  fi
}

read_setting() { read_kv "$DIR/.env" "$1"; }
set_setting() { write_kv "$DIR/.env" "$1" "$2"; }

locked() {
  mkdir -p "$(dirname "$LOCK")"
  exec 9>"$LOCK"
  if ! flock -w "$LOCK_WAIT" 9; then
    log "Another update task is still running."
    exit 4
  fi
  "$@"
}

major_of() {
  local version="${1#v}"
  echo "${version%%.*}"
}

load_tags() {
  TAGS="$(git -C "$DIR" ls-remote --tags --refs origin 2>/dev/null |
    awk '{sub("refs/tags/", "", $2); print $2}' | grep -E "$STABLE_TAG" | sort -V || true)"
}

skip_file() {
  if [ -f "$SKIP_FILE" ]; then echo "$SKIP_FILE"; else echo /dev/null; fi
}

newest_in_major() {
  local current="$1" candidates
  [[ "$current" =~ $STABLE_TAG ]] || return 0
  candidates="$(printf '%s\n' "$TAGS" | grep "^v$(major_of "$current")\." | grep -vxF -f "$(skip_file)" || true)"
  printf '%s\n%s\n' "$current" "$candidates" | grep . | sort -uV |
    awk -v current="$current" 'seen {last=$0} $0 == current {seen=1} END {print last}'
}

newest_major_above() {
  local current="$1" newest
  [[ "$current" =~ $STABLE_TAG ]] || return 0
  newest="$(printf '%s\n' "$TAGS" | grep . | tail -n 1 || true)"
  if [ -n "$newest" ] && (( $(major_of "$newest") > $(major_of "$current") )); then echo "$newest"; fi
}

release_date() {
  local body date
  body="$(curl -fsS --max-time 5 "$RELEASES_API/$1" 2>/dev/null || true)"
  date="$(printf '%s' "$body" | grep -o '"published_at": *"[^"]*"' | head -n 1 | sed 's/.*"\([^"]*\)"$/\1/' || true)"
  if [[ "$date" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]; then echo "$date"; fi
}

refresh_releases() {
  load_tags
  CHECKED_AT="$(date -u +%FT%TZ)"
  RUNNING="$(read_setting USERCUE_VERSION)"
  [[ "$RUNNING" =~ $STABLE_TAG ]] || RUNNING=""
  LATEST="$(newest_in_major "$RUNNING")"
  LATEST_DATE=""
  if [ -n "$LATEST" ]; then LATEST_DATE="$(release_date "$LATEST")"; fi
  NEXT="$(newest_major_above "$RUNNING")"
  NEXT_DATE=""
  if [ -n "$NEXT" ]; then NEXT_DATE="$(release_date "$NEXT")"; fi
}

support_reason() {
  local version image
  version="$(read_setting USERCUE_VERSION)"
  image="$(read_setting USERCUE_IMAGE)"
  if ! [[ "$version" =~ $STABLE_TAG ]] || [ "$image" != "$REGISTRY:$version" ]; then
    echo not_a_release
  elif [ "$(git -C "$DIR" config --get remote.origin.url || true)" != "$OFFICIAL_REPO" ]; then
    echo not_official
  elif [ ! -d "$SYSTEMD_RUNTIME" ]; then
    echo no_systemd
  fi
}

json_str() {
  if [[ "${1:-}" =~ ^[A-Za-z0-9._:/+-]+$ ]]; then printf '"%s"' "$1"; else printf null; fi
}

release_json() {
  if [ -z "$1" ]; then
    printf null
  else
    printf '{"version": %s, "publishedAt": %s, "notesUrl": %s}' \
      "$(json_str "$1")" "$(json_str "$2")" "$(json_str "$NOTES_URL/$1")"
  fi
}

schedule_json() {
  local window start end enabled=false reason supported=true
  window="$(read_setting USERCUE_UPDATE_WINDOW)"
  start="${window%%-*}"
  end="${window#*-}"
  if [ "$(read_setting USERCUE_AUTO_UPDATES)" = on ]; then enabled=true; fi
  reason="$(support_reason)"
  if [ -n "$reason" ]; then supported=false; fi
  printf '{"enabled": %s, "start": %s, "end": %s, "timeZone": %s, "supported": %s, "reason": %s}' \
    "$enabled" "$(json_str "$start")" "$(json_str "$end")" \
    "$(json_str "$(read_setting USERCUE_UPDATE_TIMEZONE)")" "$supported" "$(json_str "$reason")"
}

last_json() {
  local result
  result="$(read_kv "$STATE_FILE" LAST_RESULT)"
  if [ -z "$result" ]; then
    printf null
  else
    printf '{"from": %s, "to": %s, "result": %s, "at": %s, "reason": %s}' \
      "$(json_str "$(read_kv "$STATE_FILE" LAST_FROM)")" "$(json_str "$(read_kv "$STATE_FILE" LAST_TO)")" \
      "$(json_str "$result")" "$(json_str "$(read_kv "$STATE_FILE" LAST_AT)")" \
      "$(json_str "$(read_kv "$STATE_FILE" LAST_REASON)")"
  fi
}

write_status() {
  local tmp
  mkdir -p "$STATUS_DIR"
  chmod 755 "$DIR/control" "$STATUS_DIR"
  tmp="$(mktemp "$STATUS_DIR/.status.XXXXXX")"
  {
    printf '{\n  "schema": 1,\n'
    printf '  "checkedAt": %s,\n' "$(json_str "$CHECKED_AT")"
    printf '  "running": %s,\n' "$(json_str "$RUNNING")"
    printf '  "latest": %s,\n' "$(release_json "$LATEST" "$LATEST_DATE")"
    printf '  "nextMajor": %s,\n' "$(release_json "$NEXT" "$NEXT_DATE")"
    printf '  "state": %s,\n' "$(json_str "$STATE")"
    printf '  "step": %s,\n' "$(json_str "$STEP")"
    printf '  "schedule": %s,\n' "$(schedule_json)"
    printf '  "last": %s\n}\n' "$(last_json)"
  } > "$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$STATUS_DIR/status.json"
}

cmd_check() {
  refresh_releases
  write_status
}

record_result() {
  write_kv "$STATE_FILE" LAST_RESULT "$1"
  write_kv "$STATE_FILE" LAST_FROM "$2"
  write_kv "$STATE_FILE" LAST_TO "$3"
  write_kv "$STATE_FILE" LAST_AT "$(date -u +%FT%TZ)"
  write_kv "$STATE_FILE" LAST_REASON "${4:-}"
  chmod 600 "$STATE_FILE"
}

skip_version() {
  touch "$SKIP_FILE"
  chmod 600 "$SKIP_FILE"
  grep -qxF "$1" "$SKIP_FILE" || printf '%s\n' "$1" >> "$SKIP_FILE"
}

set_state() {
  STATE="$1"
  STEP="${2:-}"
  write_status
}

compose() { docker compose "$@"; }

health_wait() {
  local expected="${1#v}" attempts port body
  attempts=$(( (HEALTH_TIMEOUT + 1) / 2 ))
  port="$(read_setting PORT)"
  for _ in $(seq 1 "$attempts"); do
    if body="$(curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:${port:-3000}/api/version" 2>/dev/null)"; then
      body="${body//[[:space:]]/}"
      if [ -z "$expected" ] && [[ "$body" == *'"version":"'?* ]]; then return 0; fi
      if [ -n "$expected" ] && [[ "$body" == *"\"version\":\"$expected\""* ]]; then return 0; fi
    fi
    sleep 2
  done
  return 1
}

enough_space() {
  local db uploads need free
  db="$(compose exec -T postgres psql -U usercue -d usercue -tAc "select pg_database_size('usercue')" | tr -dc 0-9 || true)"
  uploads="$(compose run --rm --no-deps -T --entrypoint du app -sk /data | awk 'NR==1 {print $1}' | tr -dc 0-9 || true)"
  need=$(( ( ${db:-0} / 1024 + ${uploads:-0} ) * 12 / 10 + 512000 ))
  free="$(df -Pk "$DIR/backups" | awk 'NR==2 {print $4}' | tr -dc 0-9 || true)"
  (( ${free:-0} >= need ))
}

pinned_image() {
  [[ "$1" =~ :v[0-9]+\.[0-9]+\.[0-9]+$ || "$1" == *@sha256:* ]]
}

take_backup() {
  local backup="$1" image="$2" image_id="$3" revision="$4" version="$5"
  mkdir -p "$backup"
  chmod 700 "$DIR/backups" "$backup"
  compose exec -T postgres pg_dump -U usercue -Fc usercue > "$backup/db.dump" &&
    compose run --rm --no-deps -T --entrypoint tar app -C /data -cf - . > "$backup/uploads.tar" &&
    cp "$DIR/.env" "$backup/env" &&
    printf 'version=%s\nimage=%s\nimage_id=%s\nrevision=%s\ncreated=%s\n' \
      "$version" "$image" "$image_id" "$revision" "$(date -u +%FT%TZ)" > "$backup/meta"
}

return_to() {
  local backup="$1" stamp version image image_id revision
  stamp="$(basename "$backup")"
  stamp="${stamp%%-*}"
  version="$(read_kv "$backup/meta" version)"
  image="$(read_kv "$backup/meta" image)"
  image_id="$(read_kv "$backup/meta" image_id)"
  revision="$(read_kv "$backup/meta" revision)"
  set_state restoring restoring
  compose stop app || true
  compose exec -T postgres dropdb -U usercue --if-exists usercue &&
    compose exec -T postgres createdb -U usercue usercue &&
    compose exec -T postgres pg_restore -U usercue -d usercue < "$backup/db.dump" &&
    compose run --rm --no-deps -T --entrypoint sh app -c 'find /data -mindepth 1 -delete && tar -C /data -xf -' < "$backup/uploads.tar" &&
    git -C "$DIR" checkout -q --detach --force "$revision" &&
    cp "$backup/env" "$DIR/.env" || return 1
  chmod 600 "$DIR/.env"
  if ! pinned_image "$image" && [ -n "$image_id" ]; then
    set_setting USERCUE_IMAGE "usercue-rollback:$stamp"
    set_setting USERCUE_PULL_POLICY never
  fi
  compose up -d --pull never --remove-orphans && health_wait "$version"
}

prune_backups() {
  local old
  find "$DIR/backups" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' |
    grep -E '^[0-9]{8}T[0-9]{6}Z-' | sort | head -n -3 |
    while read -r old; do
      rm -rf "${DIR:?}/backups/$old"
      docker image rm "usercue-rollback:${old%%-*}" >/dev/null 2>&1 || true
    done
}

after_change() {
  refresh_releases
  set_state idle
}

valid_target() {
  local previous="$1" target="$2"
  [[ "$target" =~ $STABLE_TAG ]] && printf '%s\n' "$TAGS" | grep -qxF "$target" || return 1
  [ -z "$previous" ] && return 0
  [ "$(major_of "$target")" = "$(major_of "$previous")" ] && [ "$target" != "$previous" ] &&
    [ "$(printf '%s\n%s\n' "$previous" "$target" | sort -V | tail -n 1)" = "$target" ]
}

cmd_run() {
  local target="" previous image image_id container revision stamp backup reason
  while [ $# -gt 0 ]; do
    case "$1" in
      --scheduled|--requested) shift ;;
      --to) target="${2:-}"; shift 2 || { usage >&2; exit 64; } ;;
      *) usage >&2; exit 64 ;;
    esac
  done
  refresh_releases
  previous="$RUNNING"
  if [ -n "$target" ]; then
    if ! valid_target "$previous" "$target"; then
      log "Can't update to $target from ${previous:-this install}."
      exit 64
    fi
  else
    reason="$(support_reason)"
    if [ "$reason" = not_a_release ] || [ "$reason" = not_official ]; then
      log "This install doesn't follow UserCue releases, so it isn't updated here."
      write_status
      return 0
    fi
    target="$LATEST"
  fi
  if [ -z "$target" ]; then
    log "UserCue ${previous:-} is the newest release."
    write_status
    return 0
  fi

  log "Updating UserCue from ${previous:-the current version} to $target."
  if ! docker pull -q "$REGISTRY:$target" > /dev/null; then
    log "Couldn't download $REGISTRY:$target. Nothing was changed."
    record_result image_unavailable "$previous" "$target"
    write_status
    return 3
  fi
  mkdir -p "$DIR/backups"
  if ! enough_space; then
    log "Not enough free disk space for a backup. Nothing was changed."
    record_result no_space "$previous" "$target"
    write_status
    return 3
  fi

  image="$(read_setting USERCUE_IMAGE)"
  container="$(compose ps -q app || true)"
  image_id=""
  if [ -n "$container" ]; then image_id="$(docker inspect --format '{{.Image}}' "$container" || true)"; fi
  revision="$(git -C "$DIR" rev-parse HEAD)"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  backup="$DIR/backups/$stamp-${previous:-unknown}"

  set_state updating backing_up
  compose stop app
  if ! take_backup "$backup" "$image" "$image_id" "$revision" "$previous"; then
    log "The backup failed, so UserCue wasn't updated."
    rm -rf "$backup"
    compose up -d --pull never app || true
    record_result backup_failed "$previous" "$target"
    after_change
    return 3
  fi
  if [ -n "$image_id" ]; then docker tag "$image_id" "usercue-rollback:$stamp"; fi

  set_state updating switching
  if git -C "$DIR" fetch -q --depth 1 origin "refs/tags/$target:refs/tags/$target" &&
     git -C "$DIR" checkout -q --detach --force "$target"; then
    set_setting USERCUE_IMAGE "$REGISTRY:$target"
    set_setting USERCUE_MANAGED_IMAGE "$REGISTRY:$target"
    set_setting USERCUE_VERSION "$target"
    set_setting USERCUE_PULL_POLICY always
    set_state updating starting
    if compose up -d --pull never --remove-orphans && health_wait "$target"; then
      log "UserCue $target is running."
      record_result ok "$previous" "$target"
      prune_backups
      after_change
      return 0
    fi
  fi

  log "UserCue $target didn't start. Restoring the backup of ${previous:-the previous version}."
  skip_version "$target"
  if return_to "$backup"; then
    log "UserCue ${previous:-} is running again."
    record_result rolled_back "$previous" "$target"
    after_change
    return 1
  fi
  log "The previous version didn't start either. The backup is in $backup."
  record_result restore_failed "$previous" "$target"
  after_change
  return 2
}

cmd_restore() {
  local name="${1:-}" backup previous version
  if [ -z "$name" ]; then
    name="$(find "$DIR/backups" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null |
      grep -E '^[0-9]{8}T[0-9]{6}Z-' | sort | tail -n 1 || true)"
  fi
  if ! [[ "$name" =~ ^[0-9]{8}T[0-9]{6}Z-[A-Za-z0-9.]+$ ]] || [ ! -f "$DIR/backups/$name/meta" ]; then
    log "There's no backup called ${name:-that}."
    exit 5
  fi
  backup="$DIR/backups/$name"
  refresh_releases
  previous="$RUNNING"
  version="$(read_kv "$backup/meta" version)"
  log "Restoring the backup $name."
  if return_to "$backup"; then
    if [ -n "$previous" ] && [ "$previous" != "$version" ]; then skip_version "$previous"; fi
    log "UserCue ${version:-} is running from the backup."
    record_result restored "$previous" "$version"
    after_change
    return 0
  fi
  log "UserCue didn't start from the backup."
  record_result restore_failed "$previous" "$version"
  after_change
  return 2
}

main() {
  configure
  local command="${1:-}"
  if [ $# -gt 0 ]; then shift; fi
  trim_log
  case "$command" in
    check) locked cmd_check ;;
    run) locked cmd_run "$@" ;;
    restore) locked cmd_restore "$@" ;;
    status) cat "$STATUS_DIR/status.json" ;;
    *) usage >&2; exit 64 ;;
  esac
}

main "$@"
