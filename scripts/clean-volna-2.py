#!/usr/bin/env python3
"""Second pass: remaining donor-name references -> UPlayer (see clean-volna.py)."""
import pathlib

ROOT = pathlib.Path("/home/z/my-project")

def patch(path, pairs):
    p = ROOT / path
    t = p.read_text(encoding="utf-8")
    for old, new in pairs:
        if old not in t:
            if new in t:
                continue
            raise SystemExit(f"NOT FOUND in {path}: {old[:70]}")
        t = t.replace(old, new)
    p.write_text(t, encoding="utf-8")
    print(f"patched {path}")

patch("src/lib/yt-jobs.ts", [("__volnaFullJobs", "__uplayerFullJobs")])

patch("src/lib/offline-store.ts", [
    ('const CACHE_NAME = "volna-offline-v1";', 'const CACHE_NAME = "uplayer-offline-v1";'),
    ('const CACHE_PREFIX = "/__volna_offline/";', 'const CACHE_PREFIX = "/__uplayer_offline/";'),
    ('"X-Volna-Offline-Meta"', '"X-UPlayer-Offline-Meta"'),
    ('IndexedDB «volna-offline»', 'IndexedDB «uplayer-offline»'),
    ('Cache Storage «volna-offline-v1»', 'Cache Storage «uplayer-offline-v1»'),
])

patch("src/lib/room-client.ts", [
    ('const ID_KEY = "volna-room-user";',
     'const ID_KEY = "uplayer-room-user";\nconst ID_KEY_LEGACY = "volna-room-user";'),
    ("const raw = window.localStorage.getItem(ID_KEY);",
     "const raw =\n      window.localStorage.getItem(ID_KEY) ?? window.localStorage.getItem(ID_KEY_LEGACY);"),
])

patch("src/components/uplayer/search-tab.tsx", [
    ('const HISTORY_KEY = "volna-search-history";', 'const HISTORY_KEY = "uplayer-search-history";'),
    ('JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]")',
     'JSON.parse(\n        localStorage.getItem(HISTORY_KEY) ?? localStorage.getItem("volna-search-history") ?? "[]"\n      )'),
])

patch("src/lib/store/player.ts", [("__volnaAudio", "__uplayerAudio"), ("__volnaPlayer", "__uplayerPlayer")])
patch("src/components/uplayer/app-shell.tsx", [("__volnaAudio", "__uplayerAudio")])
patch("src/components/uplayer/room-screen.tsx", [("__volnaAudio", "__uplayerAudio")])

patch("src/app/api/lyrics/route.ts", [
    ('"LRCLIB-User-Agent": "Volna Web (https://volna.local)"',
     '"LRCLIB-User-Agent": "UPlayer Web (https://github.com/Valeriii78/UPlayer)"'),
    ('"User-Agent": "Volna Web/1.0 (https://volna.local)"',
     '"User-Agent": "UPlayer Web/1.0 (https://github.com/Valeriii78/UPlayer)"'),
])

patch("src/app/api/import/route.ts", [("app_name=volna", "app_name=UPlayer")])
patch("src/components/uplayer/ad-slot.tsx", [('const DISMISS_KEY = "volna-ad-dismiss";', 'const DISMISS_KEY = "uplayer-ad-dismiss";')])
patch("scripts/deploy-uplayer.sh", [("# VOLNA deploy", "# UPlayer deploy"), ('echo "VOLNA is up on :3000', 'echo "UPlayer is up on :3000')])

# CSS class + all usages
n = 0
for f in list((ROOT / "src").rglob("*.ts")) + list((ROOT / "src").rglob("*.tsx")) + list((ROOT / "src/app").rglob("*.css")):
    t = f.read_text(encoding="utf-8")
    if "volna-scroll" in t:
        n += t.count("volna-scroll")
        f.write_text(t.replace("volna-scroll", "uplayer-scroll"), encoding="utf-8")
print(f"volna-scroll renamed: {n} occurrences")

# final leftover check
allowed = ("persist-storage.ts", "library.ts", "playlists.ts", "settings.ts", "yt-jobs.ts", "room-client.ts", "search-tab.tsx", "clean-volna")
left = []
for f in list((ROOT / "src").rglob("*.ts")) + list((ROOT / "src").rglob("*.tsx")) + [ROOT / "scripts/deploy-uplayer.sh"]:
    if any(a in str(f) for a in allowed):
        continue
    for i, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
        if "volna" in line.lower():
            left.append(f"{f.name}:{i}: {line.strip()[:80]}")
print("unexpected leftovers:", len(left))
for l in left:
    print(" ", l)
