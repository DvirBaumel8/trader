#!/usr/bin/env bash
# Asks for the CallMeBot details without echoing them and stores them as
# Render environment variables of trader-backend. Nothing is printed or saved
# locally. Needs RENDER_API_KEY in ~/.config/trader-host/render.env.
set -euo pipefail
set -a; . "$HOME/.config/trader-host/render.env"; set +a
SERVICE=srv-dae4luf40ujc73dq5g5g

read -r  -p "Your WhatsApp number with country code (e.g. +9725...): " PHONE
read -rs -p "CallMeBot API key: " APIKEY; echo
read -r  -p "Name for the greeting (e.g. Dvir): " NAME

put() {
  local code
  code=$(python3 -c 'import json,sys; print(json.dumps({"value": sys.argv[1]}))' "$2" |
    curl -s -o /dev/null -w '%{http_code}' -X PUT \
      -H "Authorization: Bearer $RENDER_API_KEY" -H 'Content-Type: application/json' \
      --data @- "https://api.render.com/v1/services/$SERVICE/env-vars/$1")
  echo "$1: $code"
}
put CALLMEBOT_PHONE "$PHONE"
put CALLMEBOT_APIKEY "$APIKEY"
put ALERT_NAME "$NAME"
