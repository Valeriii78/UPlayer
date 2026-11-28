#!/usr/bin/env bash
# One-time Telegram bot wiring for UPlayer:
#   1) setWebhook  → /api/telegram/webhook (the bot answers /start with an
#      inline button that opens the mini app)
#   2) setChatMenuButton → the bottom-left button becomes "🎧 UPlayer"
#
# Usage:
#   export TELEGRAM_BOT_TOKEN="123456:AA..."   # from @BotFather
#   export APP_URL="https://<your-app-domain>" # no trailing slash
#   bash scripts/tg-bot-setup.sh
#
# The script generates TELEGRAM_WEBHOOK_SECRET itself — copy the printed
# values into Vercel → Settings → Environment Variables:
#   TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, NEXT_PUBLIC_APP_URL
set -euo pipefail

: "${TELEGRAM_BOT_TOKEN:?export TELEGRAM_BOT_TOKEN=<token from @BotFather>}"
: "${APP_URL:?export APP_URL=https://<your-app-domain>}"

SECRET="${TELEGRAM_WEBHOOK_SECRET:-$(openssl rand -hex 16)}"
API="https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}"
WEBHOOK="${APP_URL%/}/api/telegram/webhook"

echo "→ setWebhook: ${WEBHOOK}"
curl -sS "$API/setWebhook" \
  --data-urlencode "url=${WEBHOOK}" \
  --data-urlencode "secret_token=${SECRET}" \
  --data 'allowed_updates=["message"]' \
  --data 'drop_pending_updates=true'
echo

echo "→ setChatMenuButton (bottom-left «🎧 UPlayer»)"
curl -sS "$API/setChatMenuButton" \
  -H 'Content-Type: application/json' \
  -d "{\"menu_button\":{\"type\":\"web_app\",\"text\":\"🎧 UPlayer\",\"web_app\":{\"url\":\"${APP_URL%/}\"}}}"
echo

echo
echo "=== Put these into Vercel → Settings → Environment Variables ==="
echo "TELEGRAM_BOT_TOKEN=<your token>"
echo "TELEGRAM_WEBHOOK_SECRET=${SECRET}"
echo "NEXT_PUBLIC_APP_URL=${APP_URL%/}"
echo "=== Then redeploy so the webhook route picks them up ==="
