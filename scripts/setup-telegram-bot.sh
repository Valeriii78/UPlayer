#!/bin/bash
# Configure @U_player_bot via Bot API with retries (Telegram rate-limits aggressively).
set -u
cd /home/z/my-project
TOKEN=$(grep '^TELEGRAM_BOT_TOKEN=' .env | cut -d= -f2 | tr -d '\r\n')
LOG=/tmp/botapi.log
: > $LOG

call() { # $1=method, $2=data
  for i in 1 2 3 4 5 6; do
    code=$(curl -s -m 20 -o /tmp/tg_resp.json -w "%{http_code}" "https://api.telegram.org/bot${TOKEN}/$1" $2)
    ok=$(python3 -c "import json;print(json.load(open('/tmp/tg_resp.json')).get('ok'))" 2>/dev/null || echo parse_err)
    echo "[$1] try $i http=$code ok=$ok $(head -c 160 /tmp/tg_resp.json)" >> $LOG
    if [ "$ok" = "True" ]; then return 0; fi
    sleep 45
  done
  return 1
}

call "getMe" ""
sleep 5
call "setMyName" "--data-urlencode first_name=UPlayer"
sleep 5
call "setMyDescription" "--data-urlencode description=Бесплатная музыка в Telegram: поиск по всем источникам, чарты по странам, радио, релакс-мелодии и совместные плейлисты."
echo "DONE" >> $LOG
