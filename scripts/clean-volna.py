#!/usr/bin/env python3
"""Full donor-name cleanup: every 'volna' in runtime code becomes 'uplayer'.
- env vars UPLAYER_* with VOLNA_* fallback (old Vercel envs keep working)
- Audius app name (externally visible) -> UPlayer
- globalThis keys, event names, sessionStorage keys -> uplayer-*
- localStorage store keys volna-* -> uplayer-* WITH one-time migration
  (renamedKeyStorage reads the old key once and moves data over)
- import paths @/components/volna -> @/components/uplayer (folder moved by git mv afterwards)
"""
import pathlib

ROOT = pathlib.Path("/home/z/my-project")

PERSIST_HELPER = '''import { StateStorage } from "zustand/middleware";

/**
 * localStorage storage that moves data from renamed keys over once.
 * Used when a persist key changed (volna-* -> uplayer-*) so users keep
 * their likes, playlists and settings instead of starting empty.
 */
export function renamedKeyStorage(name: string, oldNames: string[]): StateStorage {
  return {
    getItem: (key) => {
      const fresh = window.localStorage.getItem(key);
      if (fresh !== null) return fresh;
      for (const old of oldNames) {
        const legacy = window.localStorage.getItem(old);
        if (legacy !== null) {
          window.localStorage.setItem(key, legacy);
          window.localStorage.removeItem(old);
          return legacy;
        }
      }
      return null;
    },
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
}
'''

def patch(path: pathlib.Path, pairs: list[tuple[str, str]]) -> None:
    text = path.read_text(encoding="utf-8")
    for old, new in pairs:
        if old not in text:
            if new in text:
                continue  # already applied
            raise SystemExit(f"NOT FOUND in {path.name}: {old[:70]}")
        text = text.replace(old, new)
    path.write_text(text, encoding="utf-8")
    print(f"patched {path.name}")

helper = ROOT / "src/lib/persist-storage.ts"
helper.write_text(PERSIST_HELPER, encoding="utf-8")
print("wrote persist-storage.ts")

LIB = ROOT / "src/lib/store/library.ts"
patch(LIB, [
    ('import { persist } from "zustand/middleware";',
     'import { createJSONStorage, persist } from "zustand/middleware";\nimport { renamedKeyStorage } from "@/lib/persist-storage";'),
    ('name: "volna-library",',
     'name: "uplayer-library",\n      storage: createJSONStorage(() => renamedKeyStorage("uplayer-library", ["volna-library"])),'),
])

PLAY = ROOT / "src/lib/store/playlists.ts"
patch(PLAY, [
    ('import { persist } from "zustand/middleware";',
     'import { createJSONStorage, persist } from "zustand/middleware";\nimport { renamedKeyStorage } from "@/lib/persist-storage";'),
    ('name: "volna-playlists"',
     'name: "uplayer-playlists", storage: createJSONStorage(() => renamedKeyStorage("uplayer-playlists", ["volna-playlists"]))'),
])

SET = ROOT / "src/lib/store/settings.ts"
patch(SET, [
    ('import { persist } from "zustand/middleware";',
     'import { createJSONStorage, persist } from "zustand/middleware";\nimport { renamedKeyStorage } from "@/lib/persist-storage";'),
    ('name: "volna-settings"',
     'name: "uplayer-settings", storage: createJSONStorage(() => renamedKeyStorage("uplayer-settings", ["volna-settings"]))'),
])

patch(ROOT / "src/lib/yt-jobs.ts", [
    ('Override with VOLNA_FULL_SOURCES="yt,sc".',
     'Override with UPLAYER_FULL_SOURCES="yt,sc".'),
    ('const raw = (process.env.VOLNA_FULL_SOURCES || "sc,yt").toLowerCase();',
     'const raw = (process.env.UPLAYER_FULL_SOURCES || process.env.VOLNA_FULL_SOURCES || "sc,yt").toLowerCase();'),
    ("process.env.VOLNA_AUDIO_DIR ||",
     "process.env.UPLAYER_AUDIO_DIR ||\n    process.env.VOLNA_AUDIO_DIR ||"),
    ('process.env.VOLNA_YTDLP ||',
     'process.env.UPLAYER_YTDLP ||\n    process.env.VOLNA_YTDLP ||'),
])

patch(ROOT / "src/lib/audius.ts", [
    ('AUDIUS_APP_NAME = "VolnaFreeMusic"', 'AUDIUS_APP_NAME = "UPlayer"'),
])
patch(ROOT / "src/lib/radio.ts", [
    ("__volnaCountries", "__uplayerCountries"),
])
patch(ROOT / "src/lib/room-store.ts", [
    ("__volnaKV", "__uplayerKV"),
])
patch(ROOT / "src/lib/build-check.ts", [
    ('"volna-stale-build"', '"uplayer-stale-build"'),
    ('"volna-stale-reloaded"', '"uplayer-stale-reloaded"'),
])
patch(ROOT / "src/lib/theme.ts", [
    ('"volna:theme"', '"uplayer:theme"'),
])
patch(ROOT / "src/lib/offline-store.ts", [
    ('const DB_NAME = "volna-offline";', 'const DB_NAME = "uplayer-offline";'),
])

# import paths across the whole src tree (folder is git-mv'ed afterwards)
n_paths = 0
for f in ROOT.glob("src/**/*.{ts,tsx}".replace("{ts,tsx}", "*")):
    pass
for f in list((ROOT / "src").rglob("*.ts")) + list((ROOT / "src").rglob("*.tsx")):
    t = f.read_text(encoding="utf-8")
    if "@/components/volna/" in t:
        n_paths += t.count("@/components/volna/")
        f.write_text(t.replace("@/components/volna/", "@/components/uplayer/"), encoding="utf-8")
print(f"import paths rewritten: {n_paths}")

deploy = ROOT / "scripts/deploy-volna.sh"
patch(deploy, [
    ("VOLNA_AUDIO_DIR=/home/z/my-project/data/audio-cache VOLNA_YTDLP=/home/z/my-project/bin/yt-dlp",
     "UPLAYER_AUDIO_DIR=/home/z/my-project/data/audio-cache UPLAYER_YTDLP=/home/z/my-project/bin/yt-dlp"),
])

# final assertion: no donor name left in runtime code (volna-rev dir excluded)
leftovers = []
for f in list((ROOT / "src").rglob("*.ts")) + list((ROOT / "src").rglob("*.tsx")) + [ROOT / "scripts/deploy-volna.sh"]:
    for i, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
        if "volna" in line.lower():
            leftovers.append(f"{f.name}:{i}: {line.strip()[:80]}")
print("leftovers:", len(leftovers))
for l in leftovers:
    print(" ", l)
