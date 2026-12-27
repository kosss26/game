#!/usr/bin/env bash
# Explicitly separate Docker project, env, database and ports. No nginx changes.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"
STATE="${POLNOCH_STAGE_STATE:-/var/lib/polnoch-stage}"
ORIGIN="${POLNOCH_STAGE_ORIGIN:-http://127.0.0.1:3218}"
if [[ "$ROOT" == /opt/polnoch-stories || "$ROOT" == /opt/polnoch-stories/* ]]; then
 echo "Cloning a separate checkout is required." >&2; exit 1
fi
project=polnoch-cross-stage
compose() { docker compose --env-file "$STATE/stage.env" -p "$project" -f "$ROOT/deploy/stage/compose.yml" "$@"; }
case "${1:-}" in
 prepare) python3 "$ROOT/deploy/stage/prepare.py" --state "$STATE" --origin "$ORIGIN" ;;
 start)
  [[ -f "$STATE/stage.env" ]] || { echo "Run prepare first";exit 1; }
  grep -qx 'POLNOCH_STAGING=true' "$STATE/stage.env"
  grep -qx 'ROBO_MODE=test' "$STATE/stage.env"
  grep -qx 'PAYMENTS_ENABLED=false' "$STATE/stage.env"
  grep -qx 'ROBO_PASSWORD1=' "$STATE/stage.env"
  grep -qx 'ROBO_PASSWORD2=' "$STATE/stage.env"
  grep -qx 'TELEGRAM_BOT_TOKEN=' "$STATE/stage.env"
  # No --remove-orphans and no down -v. Only this project.
  compose config -q
  compose up -d --build db mailpit app
  for ((i=0;i<60;i++)); do
    if curl -fsS --max-time 3 http://127.0.0.1:3218/api/health >/dev/null; then break; fi
    if [[ "$i" == 59 ]];then echo "Stage health check failed";exit 1;fi
    sleep 2
  done
  compose run --rm --build --no-deps tools npm run seed
  compose ps
  echo "Stage is healthy and seeded. App port 3218, private Mailpit UI port 8026."
  ;;
 status) compose ps; curl -fsS http://127.0.0.1:3218/api/health ;;
 stop) compose stop ;;
 *) echo 'Usage: stage.sh prepare | start | status | stop';exit 2 ;;
esac
