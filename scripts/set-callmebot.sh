#!/usr/bin/env bash
# Asks for the CallMeBot details without echoing them and stores them as
# Render environment variables of trader-backend. Nothing is printed or saved
# locally. Needs RENDER_API_KEY in ~/.config/trader-host/render.env.
set -euo pipefail
set -a; . "$HOME/.config/trader-host/render.env"; set +a
SERVICE=srv-dae4luf40ujc73dq5g5g

read -rs -p "Your WhatsApp number with country code (e.g. +9725...): " PHONE; echo
read -rs -p "CallMeBot API key: " APIKEY; echo
read -r  -p "Name for the greeting: " NAME

put() {
  local code
  code=$(python3 -c 'import json,sys; print(json.dumps({"value": sys.argv[1]}))' "$2" |
    curl -s -o /dev/null -w '%{http_code}' -X PUT \
      -H "Authorization: Bearer $RENDER_API_KEY" -H 'Content-Type: application/json' \
      --data @- "https://api.render.com/v1/services/$SERVICE/env-vars/$1")
  echo "$1: $code"
  [[ "$code" =~ ^2 ]] || { echo "stopping: $1 failed"; exit 1; }
}
put CALLMEBOT_PHONE "$PHONE"
put CALLMEBOT_APIKEY "$APIKEY"
put ALERT_NAME "$NAME"

# New env values only apply to a new deploy.
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST \
  -H "Authorization: Bearer $RENDER_API_KEY" -H 'Content-Type: application/json' \
  --data '{}' "https://api.render.com/v1/services/$SERVICE/deploys")
echo "deploy: $code"
