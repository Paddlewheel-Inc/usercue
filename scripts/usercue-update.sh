#!/usr/bin/env bash

set -euo pipefail

STABLE_TAG='^v[0-9]+\.[0-9]+\.[0-9]+$'
ZONE_NAME='^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$'
OFFICIAL_REPO=https://github.com/Paddlewheel-Inc/usercue.git
NOTES_URL=https://github.com/Paddlewheel-Inc/usercue/releases/tag
ROLLED_BACK=10
RESTORE_FAILED=11
UNCHANGED=12

configure() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  DIR="${USERCUE_DIR:-$here}"
  REGISTRY="${USERCUE_REGISTRY:-$(read_setting USERCUE_REGISTRY)}"
  [[ "$REGISTRY" =~ ^[a-z0-9][a-z0-9._/:-]*$ ]] || REGISTRY=ghcr.io/paddlewheel-inc/usercue
  LOCK="${USERCUE_LOCK:-/run/lock/usercue-update.lock}"
  LOCK_WAIT="${USERCUE_LOCK_WAIT:-1800}"
  SYSTEMD_DIR="${USERCUE_SYSTEMD_DIR:-/etc/systemd/system}"
  SYSTEMD_RUNTIME="${USERCUE_SYSTEMD_RUNTIME:-/run/systemd/system}"
  ZONEINFO="${USERCUE_ZONEINFO:-/usr/share/zoneinfo}"
  BIN_DIR="${USERCUE_BIN_DIR:-/usr/local/bin}"
  HEALTH_TIMEOUT="${USERCUE_HEALTH_TIMEOUT:-180}"
  RELEASES_API="${USERCUE_RELEASES_API:-https://api.github.com/repos/Paddlewheel-Inc/usercue/releases/tags}"
  APP_UID="${USERCUE_APP_UID:-1000}"
  STATUS_DIR="$DIR/control/status"
  REQUESTS_DIR="$DIR/control/requests"
  STATE_FILE="$DIR/.update-state"
  SKIP_FILE="$DIR/.update-skip"
  LOG_FILE="$DIR/logs/update.log"
  TAGS_FILE="$DIR/.update-tags"
  STATE=idle
  STEP=""
  TAGS=""
  CHECKED_AT="$(read_kv "$STATE_FILE" CHECKED_AT)"
  REACHED=0
  CHECK_REQUEST=""
  RUNNING=""
  LATEST=""
  LATEST_DATE=""
  NEXT=""
  NEXT_DATE=""
  SIGNALLED=0
  RECOVERED=0
  cd "$DIR"
}

usage() {
  echo "Usage: usercue-update.sh check|run|requests|restore|recover|units|status"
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
  if [ -n "${USERCUE_LOCK_HELD:-}" ]; then
    "$@"
    return
  fi
  mkdir -p "$(dirname "$LOCK")"
  exec 9>"$LOCK"
  if ! flock -w "$LOCK_WAIT" 9; then
    log "Another update task is still running."
    exit 4
  fi
  trap 'SIGNALLED=1; exit 143' TERM
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap finish_task EXIT
  recover_interrupted
  "$@"
}

finish_task() {
  set +e
  if [ "$SIGNALLED" -eq 0 ] && [ -n "$(read_kv "$STATE_FILE" RUN_STEP)" ]; then
    recover_interrupted
    exit "$RECOVERED"
  fi
}

major_of() {
  local version="${1#v}"
  echo "${version%%.*}"
}

load_tags() {
  local listed
  if listed="$(git -C "$DIR" ls-remote --tags --refs origin 2>/dev/null)"; then
    TAGS="$(printf '%s\n' "$listed" | awk '{sub("refs/tags/", "", $2); print $2}' | grep -E "$STABLE_TAG" | sort -V || true)"
    printf '%s\n' "$TAGS" > "$TAGS_FILE"
    chmod 600 "$TAGS_FILE"
    CHECKED_AT="$(date -u +%FT%TZ)"
    REACHED=1
    write_kv "$STATE_FILE" CHECKED_AT "$CHECKED_AT"
    chmod 600 "$STATE_FILE"
  else
    REACHED=0
    log "Couldn't reach the UserCue repository to check for releases."
    TAGS="$(grep -E "$STABLE_TAG" "$TAGS_FILE" 2>/dev/null || true)"
    CHECKED_AT="$(read_kv "$STATE_FILE" CHECKED_AT)"
  fi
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

update_window() {
  local window
  window="$(read_setting USERCUE_UPDATE_WINDOW)"
  if [[ "$window" =~ ^([01][0-9]|2[0-3]):00-([01][0-9]|2[0-3]):00$ ]]; then echo "$window"; else echo 02:00-03:00; fi
}

update_zone() {
  local zone
  zone="$(read_setting USERCUE_UPDATE_TIMEZONE)"
  echo "${zone:-UTC}"
}

schedule_json() {
  local window start end enabled=false reason supported=true
  window="$(update_window)"
  start="${window%%-*}"
  end="${window#*-}"
  if [ "$(read_setting USERCUE_AUTO_UPDATES)" = on ]; then enabled=true; fi
  reason="$(support_reason)"
  if [ -n "$reason" ]; then supported=false; fi
  printf '{"enabled": %s, "start": %s, "end": %s, "timeZone": %s, "supported": %s, "reason": %s}' \
    "$enabled" "$(json_str "$start")" "$(json_str "$end")" \
    "$(json_str "$(update_zone)")" "$supported" "$(json_str "$reason")"
}

schedule_request_json() {
  local id result
  id="$(read_kv "$STATE_FILE" SCHEDULE_ID)"
  result="$(read_kv "$STATE_FILE" SCHEDULE_RESULT)"
  if [[ "$id" =~ ^[A-Za-z0-9-]{8,64}$ && "$result" =~ ^(applied|refused)$ ]]; then
    printf '{"id": "%s", "result": "%s"}' "$id" "$result"
  else
    printf null
  fi
}

update_request_json() {
  local id result
  id="$(read_kv "$STATE_FILE" UPDATE_REQUEST_ID)"
  result="$(read_kv "$STATE_FILE" UPDATE_REQUEST_RESULT)"
  if [[ "$id" =~ ^[A-Za-z0-9-]{8,64}$ && "$result" = refused ]]; then
    printf '{"id": "%s", "result": "%s"}' "$id" "$result"
  else
    printf null
  fi
}

check_request_json() {
  local id result
  id="$(read_kv "$STATE_FILE" CHECK_ID)"
  result="$(read_kv "$STATE_FILE" CHECK_RESULT)"
  if [[ "$id" =~ ^[A-Za-z0-9-]{8,64}$ && "$result" =~ ^(checked|failed)$ ]]; then
    printf '{"id": "%s", "result": "%s"}' "$id" "$result"
  else
    printf null
  fi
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
    printf '  "scheduleRequest": %s,\n' "$(schedule_request_json)"
    printf '  "updateRequest": %s,\n' "$(update_request_json)"
    printf '  "checkRequest": %s,\n' "$(check_request_json)"
    printf '  "last": %s\n}\n' "$(last_json)"
  } > "$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$STATUS_DIR/status.json"
}

cmd_check() {
  refresh_releases
  write_status
}

cmd_recover() {
  :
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

mark_run() {
  write_kv "$STATE_FILE" "$1" "$2"
  chmod 600 "$STATE_FILE"
}

set_state() {
  STATE="$1"
  STEP="${2:-}"
  if [ "$STATE" = idle ]; then mark_run RUN_STEP ""; else mark_run RUN_STEP "$STEP"; fi
  write_status
}

compose() { docker compose "$@"; }

compose_run() { USERCUE_PULL_POLICY=never docker compose run --rm --no-deps -T "$@"; }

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
  uploads="$(compose_run --entrypoint du app -sk /data | awk 'NR==1 {print $1}' | tr -dc 0-9 || true)"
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
    compose_run --entrypoint tar app -C /data -cf - . > "$backup/uploads.tar" &&
    cp "$DIR/.env" "$backup/env" &&
    printf 'version=%s\nimage=%s\nimage_id=%s\nrevision=%s\ncreated=%s\n' \
      "$version" "$image" "$image_id" "$revision" "$(date -u +%FT%TZ)" > "$backup/meta"
}

wait_for_database() {
  local attempts=60
  compose up -d --pull never postgres > /dev/null 2>&1 || true
  while (( attempts-- > 0 )); do
    if compose exec -T postgres pg_isready -U usercue -d usercue > /dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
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
  git -C "$DIR" checkout -q --detach --force "$revision" &&
    cp "$backup/env" "$DIR/.env" || return 1
  chmod 600 "$DIR/.env"
  if ! pinned_image "$image" && [ -n "$image_id" ]; then
    set_setting USERCUE_IMAGE "usercue-rollback:$stamp"
    set_setting USERCUE_MANAGED_IMAGE "usercue-rollback:$stamp"
    set_setting USERCUE_PULL_POLICY never
  elif pinned_image "$image" && ! docker image inspect "$image" > /dev/null 2>&1; then
    docker pull -q "$image" > /dev/null || return 1
  fi
  wait_for_database &&
    compose exec -T postgres dropdb -U usercue --if-exists --force usercue &&
    compose exec -T postgres createdb -U usercue usercue &&
    compose exec -T postgres pg_restore -U usercue -d usercue < "$backup/db.dump" &&
    compose_run --entrypoint sh app -c 'find /data -mindepth 1 -delete && tar -C /data -xf -' < "$backup/uploads.tar" ||
    return 1
  compose up -d --pull never --remove-orphans && health_wait "$version"
}

recover_interrupted() {
  local step kind backup from to
  step="$(read_kv "$STATE_FILE" RUN_STEP)"
  [ -n "$step" ] || return 0
  kind="$(read_kv "$STATE_FILE" RUN_KIND)"
  backup="$(read_kv "$STATE_FILE" RUN_BACKUP)"
  from="$(read_kv "$STATE_FILE" RUN_FROM)"
  to="$(read_kv "$STATE_FILE" RUN_TO)"
  if [[ "$backup" != "$DIR/backups/"* ]]; then backup=""; fi
  log "The last update task stopped before it finished."
  case "$step" in
    switching|starting|restoring)
      if [ -n "$backup" ] && [ -f "$backup/meta" ] && return_to "$backup"; then
        log "UserCue is running from the backup $(basename "$backup")."
        if [ "$kind" = restore ]; then
          record_result restored "$from" "$to"
          RECOVERED=0
        else
          record_result rolled_back "$from" "$to"
          RECOVERED="$ROLLED_BACK"
        fi
      else
        log "UserCue didn't start from the backup."
        record_result restore_failed "$from" "$to"
        RECOVERED="$RESTORE_FAILED"
      fi ;;
    *)
      if [ "$step" = backing_up ] && [ -n "$backup" ]; then rm -rf "$backup"; fi
      compose up -d --pull never app || true
      log "Nothing was changed, and UserCue was started again."
      record_result interrupted "$from" "$to"
      RECOVERED="$UNCHANGED" ;;
  esac
  after_change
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

prune_images() {
  local current needed meta tag
  current="$(read_setting USERCUE_IMAGE)"
  needed="$current"
  for meta in "$DIR"/backups/*/meta; do
    [ -f "$meta" ] && needed="$needed"$'\n'"$(read_kv "$meta" image)"
  done
  docker image ls --format '{{.Repository}}:{{.Tag}}' "$REGISTRY" 2>/dev/null |
    grep -E ":v[0-9]+\.[0-9]+\.[0-9]+$" |
    while read -r tag; do
      printf '%s\n' "$needed" | grep -qxF "$tag" || docker image rm "$tag" >/dev/null 2>&1 || true
    done
}

after_change() {
  refresh_releases
  set_state idle
  prune_images || true
  refresh_units_from_checkout
}

valid_target() {
  local previous="$1" target="$2" any_major="${3:-0}"
  [[ "$target" =~ $STABLE_TAG ]] && printf '%s\n' "$TAGS" | grep -qxF "$target" || return 1
  [ -z "$previous" ] && return 0
  { [ "$any_major" -eq 1 ] || [ "$(major_of "$target")" = "$(major_of "$previous")" ]; } && [ "$target" != "$previous" ] &&
    [ "$(printf '%s\n%s\n' "$previous" "$target" | sort -V | tail -n 1)" = "$target" ]
}

cmd_run() {
  local target="" any_major=0 previous image image_id container revision stamp backup reason
  while [ $# -gt 0 ]; do
    case "$1" in
      --scheduled|--requested) shift ;;
      --allow-major) any_major=1; shift ;;
      --to) target="${2:-}"; shift 2 || { usage >&2; exit 64; } ;;
      *) usage >&2; exit 64 ;;
    esac
  done
  refresh_releases
  previous="$RUNNING"
  if [ -n "$target" ]; then
    if ! valid_target "$previous" "$target" "$any_major"; then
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
  mark_run RUN_KIND run
  mark_run RUN_FROM "$previous"
  mark_run RUN_TO "$target"
  mark_run RUN_BACKUP ""
  set_state updating downloading
  if ! docker pull -q "$REGISTRY:$target" > /dev/null; then
    log "Couldn't download $REGISTRY:$target. Nothing was changed."
    record_result image_unavailable "$previous" "$target"
    set_state idle
    return "$UNCHANGED"
  fi
  mkdir -p "$DIR/backups"
  if ! enough_space; then
    log "Not enough free disk space for a backup. Nothing was changed."
    record_result no_space "$previous" "$target"
    set_state idle
    return "$UNCHANGED"
  fi

  image="$(read_setting USERCUE_IMAGE)"
  container="$(compose ps -q app || true)"
  image_id=""
  if [ -n "$container" ]; then image_id="$(docker inspect --format '{{.Image}}' "$container" || true)"; fi
  revision="$(git -C "$DIR" rev-parse HEAD)"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  backup="$DIR/backups/$stamp-${previous:-unknown}"

  mark_run RUN_BACKUP "$backup"
  set_state updating backing_up
  compose stop app
  if ! take_backup "$backup" "$image" "$image_id" "$revision" "$previous" ||
     { [ -n "$image_id" ] && ! docker tag "$image_id" "usercue-rollback:$stamp"; }; then
    log "The backup failed, so UserCue wasn't updated."
    rm -rf "$backup"
    compose up -d --pull never app || true
    record_result backup_failed "$previous" "$target"
    after_change
    return "$UNCHANGED"
  fi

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
    return "$ROLLED_BACK"
  fi
  log "The previous version didn't start either. The backup is in $backup."
  record_result restore_failed "$previous" "$target"
  after_change
  return "$RESTORE_FAILED"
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
  mark_run RUN_KIND restore
  mark_run RUN_FROM "$previous"
  mark_run RUN_TO "$version"
  mark_run RUN_BACKUP "$backup"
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
  return "$RESTORE_FAILED"
}

has_systemd() { [ -d "$SYSTEMD_RUNTIME" ]; }

window_minutes() {
  local start=$(( 10#${1%%:*} * 60 + 10#${1#*:} )) end=$(( 10#${2%%:*} * 60 + 10#${2#*:} ))
  echo $(( (end - start + 1440) % 1440 ))
}

calendar() {
  printf '*-*-* %s:00 %s' "$1" "$2"
}

compose_files() {
  local files=docker-compose.yml name
  for name in docker-compose.override.yml compose.override.yml compose.override.yaml docker-compose.override.yaml; do
    if [ -f "$DIR/$name" ]; then files="$files:$name"; fi
  done
  echo "$files:docker-compose.updates.yml"
}

write_unit() {
  local tmp
  tmp="$(mktemp "$SYSTEMD_DIR/.usercue.XXXXXX")"
  cat > "$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$SYSTEMD_DIR/$1"
}

write_units() {
  local window start end zone exec="$DIR/scripts/usercue-update.sh"
  window="$(update_window)"
  start="${window%%-*}"
  end="${window#*-}"
  zone="$(update_zone)"
  if ! systemd-analyze calendar "$(calendar "$start" "$zone")" > /dev/null 2>&1; then
    log "This server's systemd can't schedule updates in $zone, so they now run on UTC."
    zone=UTC
    set_setting USERCUE_UPDATE_TIMEZONE UTC
  fi
  mkdir -p "$SYSTEMD_DIR"
  write_unit usercue-update.service <<EOF
[Unit]
Description=Update UserCue to the newest stable release
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
ExecStart=$exec run --scheduled
EOF
  write_unit usercue-update.timer <<EOF
[Unit]
Description=Update UserCue between $start and $end ($zone)

[Timer]
OnCalendar=$(calendar "$start" "$zone")
RandomizedDelaySec=$(( $(window_minutes "$start" "$end") * 60 ))
AccuracySec=1min
Persistent=false

[Install]
WantedBy=timers.target
EOF
  write_unit usercue-update-check.service <<EOF
[Unit]
Description=Check for new UserCue releases
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
ExecStart=$exec check
EOF
  write_unit usercue-update-check.timer <<EOF
[Unit]
Description=Check for new UserCue releases every day

[Timer]
OnBootSec=5min
OnCalendar=daily
RandomizedDelaySec=6h
Persistent=true

[Install]
WantedBy=timers.target
EOF
  write_unit usercue-update-request.service <<EOF
[Unit]
Description=Carry out update requests from UserCue
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
ExecStart=$exec requests
EOF
  write_unit usercue-update-recover.service <<EOF
[Unit]
Description=Finish an interrupted UserCue update after a restart
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
ExecStart=$exec recover

[Install]
WantedBy=multi-user.target
EOF
  write_unit usercue-update-request.path <<EOF
[Unit]
Description=Watch for update requests from UserCue

[Path]
PathExistsGlob=$DIR/control/requests/[a-z]*
Unit=usercue-update-request.service

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now usercue-update-check.timer usercue-update-request.path
  systemctl enable usercue-update-recover.service
  if [ "$(read_setting USERCUE_AUTO_UPDATES)" = on ] && [ -z "$(support_reason)" ]; then
    systemctl enable --now usercue-update.timer
  else
    systemctl disable --now usercue-update.timer
  fi
}

refresh_units() {
  if has_systemd && [ -f "$SYSTEMD_DIR/usercue-update.service" ]; then write_units; fi
}

refresh_units_from_checkout() {
  local next="$DIR/scripts/usercue-update.sh"
  if [ -z "${USERCUE_LOCK_HELD:-}" ] && has_systemd && [ -f "$SYSTEMD_DIR/usercue-update.service" ] &&
     [ -f "$next" ] && grep -q USERCUE_LOCK_HELD "$next" &&
     USERCUE_LOCK_HELD=1 bash "$next" units < /dev/null; then
    return 0
  fi
  refresh_units
}

link_cli() {
  local link="$BIN_DIR/usercue"
  [ -f "$DIR/usercue" ] && [ -d "$BIN_DIR" ] || return 0
  if [ -e "$link" ] && ! [ -L "$link" ]; then return 0; fi
  ln -sfn "$DIR/usercue" "$link" 2>/dev/null || true
}

cmd_units() {
  if ! has_systemd; then
    log "Automatic updates need systemd, which this server doesn't use."
    exit 6
  fi
  if ! [[ "$DIR" =~ ^/[A-Za-z0-9._/-]+$ ]]; then
    log "Automatic updates need an install folder whose path has only letters, numbers, dots, dashes, underscores and slashes."
    exit 65
  fi
  mkdir -p "$STATUS_DIR" "$REQUESTS_DIR"
  chmod 755 "$DIR/control" "$STATUS_DIR"
  chown "$APP_UID:$APP_UID" "$REQUESTS_DIR"
  chmod 700 "$REQUESTS_DIR"
  cat > "$DIR/docker-compose.updates.yml" <<'EOF'
# Generated by usercue-update.sh - lets the app show and request updates.
services:
  app:
    environment:
      USERCUE_CONTROL_DIR: /control
    volumes:
      - ./control/status:/control/status:ro
      - ./control/requests:/control/requests
EOF
  set_setting COMPOSE_FILE "$(compose_files)"
  write_units
  link_cli
  refresh_releases
  write_status
}

take_request() {
  local path="$REQUESTS_DIR/$1" held="$DIR/.request-$1"
  REQUEST=""
  [ -e "$path" ] || [ -L "$path" ] || return 1
  rm -rf "$held"
  mv -f "$path" "$held"
  if [ -f "$held" ] && [ ! -L "$held" ]; then
    REQUEST="$(head -c 1025 "$held"; printf x)"
    REQUEST="${REQUEST%x}"
    rm -f "$held"
    if [ "$(printf '%s' "$REQUEST" | wc -c)" -le 1024 ]; then return 0; fi
    REQUEST=""
  fi
  rm -rf "$held"
  log "Ignored an unreadable $1 request."
  return 1
}

parse_request() {
  local key value
  R_id="" R_version="" R_enabled="" R_start="" R_end="" R_timezone=""
  while IFS='=' read -r key value; do
    case "$key" in
      id|version|enabled|start|end|timezone) printf -v "R_$key" '%s' "$value" ;;
      "") ;;
      *) return 1 ;;
    esac
  done <<< "$REQUEST"
}

update_refused() {
  [[ "$R_id" =~ ^[A-Za-z0-9-]{8,64}$ ]] || return 0
  write_kv "$STATE_FILE" UPDATE_REQUEST_ID "$R_id"
  write_kv "$STATE_FILE" UPDATE_REQUEST_RESULT refused
  chmod 600 "$STATE_FILE"
}

handle_update_request() {
  local reason
  if ! parse_request || ! [[ "$R_version" =~ $STABLE_TAG ]]; then
    log "Ignored an update request that wasn't understood."
    update_refused
    return 0
  fi
  mark_run RUN_KIND run
  mark_run RUN_FROM "$(read_setting USERCUE_VERSION)"
  mark_run RUN_TO "$R_version"
  mark_run RUN_BACKUP ""
  set_state updating downloading
  refresh_releases
  reason="$(support_reason)"
  if [ "$reason" = not_a_release ] || [ "$reason" = not_official ] || ! valid_target "$RUNNING" "$R_version"; then
    log "Ignored a request to update to $R_version, which can't be installed here."
    update_refused
    set_state idle
    return 0
  fi
  cmd_run --requested --to "$R_version"
}

current_zone() {
  local zone="$1" target
  [[ "$zone" =~ $ZONE_NAME ]] || return 0
  if [ -f "$ZONEINFO/$zone" ]; then echo "$zone"; return 0; fi
  target="$(awk -v alias="$zone" '$1 == "L" && $3 == alias {print $2; exit}' "$ZONEINFO/tzdata.zi" 2>/dev/null || true)"
  if [[ "$target" =~ $ZONE_NAME ]] && [ -f "$ZONEINFO/$target" ]; then echo "$target"; fi
}

schedule_outcome() {
  [[ "$R_id" =~ ^[A-Za-z0-9-]{8,64}$ ]] || return 0
  write_kv "$STATE_FILE" SCHEDULE_ID "$R_id"
  write_kv "$STATE_FILE" SCHEDULE_RESULT "$1"
  chmod 600 "$STATE_FILE"
}

handle_schedule_request() {
  local time='^([01][0-9]|2[0-3]):00$' minutes zone=""
  if parse_request; then zone="$(current_zone "$R_timezone")"; fi
  if [ -z "$zone" ] || ! [[ "$R_enabled" =~ ^(true|false)$ && "$R_start" =~ $time && "$R_end" =~ $time ]]; then
    log "Ignored a schedule request that wasn't understood."
    schedule_outcome refused
    return 0
  fi
  minutes="$(window_minutes "$R_start" "$R_end")"
  if (( minutes < 60 || minutes > 720 )); then
    log "Ignored a schedule request for a window that isn't 1 to 12 hours long."
    schedule_outcome refused
    return 0
  fi
  if has_systemd && ! systemd-analyze calendar "$(calendar "$R_start" "$zone")" > /dev/null 2>&1; then
    log "Ignored a schedule request this server's systemd can't schedule."
    schedule_outcome refused
    return 0
  fi
  if [ "$R_enabled" = true ]; then set_setting USERCUE_AUTO_UPDATES on; else set_setting USERCUE_AUTO_UPDATES off; fi
  set_setting USERCUE_UPDATE_WINDOW "$R_start-$R_end"
  set_setting USERCUE_UPDATE_TIMEZONE "$zone"
  log "Automatic updates are now $(read_setting USERCUE_AUTO_UPDATES), between $R_start and $R_end ($zone)."
  schedule_outcome applied
  refresh_units
}

handle_check_request() {
  if parse_request && [[ "$R_id" =~ ^[A-Za-z0-9-]{8,64}$ ]]; then
    CHECK_REQUEST="$R_id"
  else
    log "Ignored a check request that wasn't understood."
  fi
}

check_outcome() {
  [ -n "$CHECK_REQUEST" ] || return 0
  write_kv "$STATE_FILE" CHECK_ID "$CHECK_REQUEST"
  if [ "$REACHED" -eq 1 ]; then
    write_kv "$STATE_FILE" CHECK_RESULT checked
  else
    write_kv "$STATE_FILE" CHECK_RESULT failed
  fi
  chmod 600 "$STATE_FILE"
}

cmd_requests() {
  local code=0
  mkdir -p "$REQUESTS_DIR"
  find "$REQUESTS_DIR" -mindepth 1 -maxdepth 1 -name '.*' -mmin +60 -exec rm -rf {} +
  if take_request check; then handle_check_request; fi
  if take_request schedule; then handle_schedule_request; fi
  if take_request update; then handle_update_request || code=$?; fi
  find "$REQUESTS_DIR" -mindepth 1 -maxdepth 1 ! -name '.*' ! -name check ! -name schedule ! -name update -exec rm -rf {} +
  refresh_releases
  check_outcome
  write_status
  return "$code"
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
    requests) locked cmd_requests ;;
    recover) locked cmd_recover ;;
    units) locked cmd_units ;;
    status) cat "$STATUS_DIR/status.json" ;;
    *) usage >&2; exit 64 ;;
  esac
}

main "$@"
