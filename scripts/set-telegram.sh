#!/usr/bin/env bash
# Connects the morning message to Telegram. Before running: create a bot with
# @BotFather (it gives a token), open the new bot in Telegram and send it any
# message (e.g. "hi"). This script asks for the token without echoing it,
# finds your chat with the bot, and stores both as Render environment variables
# of trader-backend, then redeploys. Nothing secret is printed or saved locally.
# Needs RENDER_API_KEY in ~/.config/trader-host/render.env.
set -euo pipefail
set -a; . "$HOME/.config/trader-host/render.env"; set +a
SERVICE=srv-dae4luf40ujc73dq5g5g

read -rs -p "Bot token from @BotFather: " TOKEN; echo
read -r  -p "Name for the greeting: " NAME

CHAT=$(curl -s "https://api.telegram.org/bot$TOKEN/getUpdates" | python3 -c '
import json, sys
d = json.load(sys.stdin)
if not d.get("ok"):
    sys.exit("Telegram refused the token: check it and try again")
chats = [u[k]["chat"]["id"] for u in d["result"] for k in ("message", "edited_message") if k in u]
if not chats:
    sys.exit("No message found: send your bot any message in Telegram, then run this again")
print(chats[-1])')
echo "chat found"

put() {
  local code
  code=$(python3 -c 'import json,sys; print(json.dumps({"value": sys.argv[1]}))' "$2" |
    curl -s -o /dev/null -w '%{http_code}' -X PUT \
      -H "Authorization: Bearer $RENDER_API_KEY" -H 'Content-Type: application/json' \
      --data @- "https://api.render.com/v1/services/$SERVICE/env-vars/$1")
  echo "$1: $code"
  [[ "$code" =~ ^2 ]] || { echo "stopping: $1 failed"; exit 1; }
}
put TELEGRAM_BOT_TOKEN "$TOKEN"
put TELEGRAM_CHAT_ID "$CHAT"
put ALERT_NAME "$NAME"

# New env values only apply to a new deploy.
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST \
  -H "Authorization: Bearer $RENDER_API_KEY" -H 'Content-Type: application/json' \
  --data '{}' "https://api.render.com/v1/services/$SERVICE/deploys")
echo "deploy: $code"
