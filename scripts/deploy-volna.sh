#!/bin/bash
# VOLNA deploy: production build + static copy + restart.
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

pkill -f "standalone/server.js" 2>/dev/null || true
sleep 1
nohup bash -c 'NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 bun .next/standalone/server.js' > prod.log 2>&1 &
sleep 3

echo "--- health checks ---"
curl -s -o /dev/null -w "home: %{http_code}\n" http://localhost:3000/
CSS=$(ls .next/static/chunks/*.css | head -1 | xargs basename)
curl -s -o /dev/null -w "css:  %{http_code} (%{url_effective})\n" "http://localhost:3000/_next/static/chunks/$CSS"
curl -s -o /dev/null -w "chart: %{http_code}\n" "http://localhost:3000/api/apple/chart?country=ua&limit=3"
echo "VOLNA is up on :3000"
