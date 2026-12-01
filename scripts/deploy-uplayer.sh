#!/bin/bash
# UPlayer deploy: production build + static copy + restart.
# IMPORTANT: `next build` with output:standalone does NOT copy .next/static
# and public/ into .next/standalone — without this all CSS/JS/icons 404
# through the preview gateway and the app renders unstyled (broken client).
set -e
cd /home/z/my-project

if [ "$1" == "--build" ]; then
  # stamp the build so the running version is identifiable in the Profile tab
  printf 'export const BUILD_STAMP = "%s";\n' "$(TZ=Europe/Kiev date '+%d.%m %H:%M')" > src/lib/build-info.ts
  npx next build
fi

mkdir -p .next/standalone/.next
rm -rf .next/standalone/.next/static
cp -r .next/static .next/standalone/.next/static
[ -d public ] && rm -rf .next/standalone/public && cp -r public .next/standalone/public

# Kill EVERYTHING that can hold :3000 — the standalone server AND a possible
# `next dev` fallback (the sandbox supervisor runs `next dev` when no
# standalone build exists at boot; if it survives, the "restart" silently
# keeps serving the slow dev server and the health check lies with 200).
pkill -f "standalone/server.js" 2>/dev/null || true
pkill -f "next dev" 2>/dev/null || true
pkill -f "next-server" 2>/dev/null || true

# wait until the port is actually free before starting (EADDRINUSE guard)
for i in $(seq 1 20); do
  if ! curl -s -o /dev/null -m 1 http://localhost:3000/; then break; fi
  sleep 0.5
done

# Full-track cache must survive rebuilds: the standalone server's cwd is
# .next/standalone (wiped on every build), so pin the audio cache + yt-dlp
# binary to the real project root.
mkdir -p /home/z/my-project/data/audio-cache

# admin panel env (ADMIN_PASSWORD, GITHUB_TOKEN, ...) lives in .env
set -a; [ -f /home/z/my-project/.env ] && . /home/z/my-project/.env; set +a

nohup bash -c 'NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 UPLAYER_AUDIO_DIR=/home/z/my-project/data/audio-cache UPLAYER_YTDLP=/home/z/my-project/bin/yt-dlp bun .next/standalone/server.js' > prod.log 2>&1 &
sleep 3

echo "--- health checks ---"
# verify it is REALLY the production standalone, not a dev fallback:
if ps -eo cmd | grep -q "[n]ext dev"; then
  echo "FATAL: next dev is still running — production server did not take over"
  exit 1
fi
curl -s -o /dev/null -w "home: %{http_code}\n" http://localhost:3000/
CSS=$(ls .next/static/chunks/*.css | head -1 | xargs basename)
curl -s -o /dev/null -w "css:  %{http_code} (%{url_effective})\n" "http://localhost:3000/_next/static/chunks/$CSS"
curl -s -o /dev/null -w "chart: %{http_code}\n" "http://localhost:3000/api/apple/chart?country=ua&limit=3"
echo "UPlayer is up on :3000 (production standalone)"
