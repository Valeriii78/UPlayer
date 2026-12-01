#!/usr/bin/env bash
# E2E test of the monetization admin panel: login -> GET -> PUT (commit) ->
# git pull -> /api/ads serves the edit -> PUT restore -> logout 401.
set -uo pipefail
cd /home/z/my-project
PW=$(grep '^ADMIN_PASSWORD=' .env | cut -d= -f2)
J=/tmp/admin-test-cookies.txt
rm -f "$J"
B=http://127.0.0.1:3000

echo "--- 1) wrong password (expect 401):"
curl -sS -o /dev/null -w "%{http_code}\n" -X POST $B/api/admin/auth -H "Content-Type: application/json" -d '{"password":"wrong"}'

echo "--- 2) login:"
curl -sS -c "$J" -X POST $B/api/admin/auth -H "Content-Type: application/json" -d "{\"password\":\"$PW\"}"
echo

echo "--- 3) GET config:"
curl -sS -b "$J" $B/api/admin/ads | python3 -c "import json,sys; c=json.load(sys.stdin)['config']; print('slots:', {k: len(v) for k,v in c['slots'].items()}, '| support.enabled:', c['support'].get('enabled'))"

echo "--- 4) PUT test edit (player title -> TEST-ADMIN-EDIT):"
python3 - <<'EOF'
import json
c=json.load(open('ads.config.json'))
c['slots']['player'][0]['title']='TEST-ADMIN-EDIT'
json.dump(c, open('/tmp/ads-test-config.json','w'), ensure_ascii=False, indent=2)
EOF
curl -sS -b "$J" -X PUT $B/api/admin/ads -H "Content-Type: application/json" -d @/tmp/ads-test-config.json | python3 -c "import json,sys; j=json.load(sys.stdin); print('ok:', j.get('ok'), '| commit:', (j.get('commit') or '')[:12], j.get('error',''))"

echo "--- 5) pull the commit locally:"
git pull --ff-only origin main 2>&1 | tail -1
grep -o 'TEST-ADMIN-EDIT' ads.config.json | head -1

echo "--- 6) /api/ads serves the edited creative:"
sleep 1
curl -sS "$B/api/ads?slot=player&lang=ru" | python3 -c "import json,sys; c=json.load(sys.stdin)['creative']; print('title:', c.get('title'), '| kind:', c.get('kind'))"

echo "--- 7) PUT restore original title:"
python3 - <<'EOF'
import json
c=json.load(open('ads.config.json'))
c['slots']['player'][0]['title']='U-Player — Твоя музыка. Твой поток.'
json.dump(c, open('/tmp/ads-restore-config.json','w'), ensure_ascii=False, indent=2)
EOF
curl -sS -b "$J" -X PUT $B/api/admin/ads -H "Content-Type: application/json" -d @/tmp/ads-restore-config.json | python3 -c "import json,sys; j=json.load(sys.stdin); print('ok:', j.get('ok'), j.get('error',''))"
git pull --ff-only origin main 2>&1 | tail -1
curl -sS "$B/api/ads?slot=player&lang=ru" | python3 -c "import json,sys; c=json.load(sys.stdin)['creative']; print('title:', c.get('title'))"

echo "--- 8) logout -> expect 401:"
curl -sS -b "$J" -X DELETE $B/api/admin/auth > /dev/null
curl -sS -o /dev/null -w "%{http_code}\n" -b "$J" $B/api/admin/ads
