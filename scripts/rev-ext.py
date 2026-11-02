#!/usr/bin/env python3
"""Extract context windows around keywords in minified JS bundles."""
import sys, re, os

DIR = "/tmp/volna-reverse"
KEYWORDS = sys.argv[1:] if len(sys.argv) > 1 else ["api"]
WIN = 260

def main():
    for fn in sorted(os.listdir(DIR)):
        path = os.path.join(DIR, fn)
        if not fn.endswith((".js", ".css")):
            continue
        try:
            text = open(path, encoding="utf-8", errors="replace").read()
        except Exception:
            continue
        low = text.lower()
        hits = []
        for kw in KEYWORDS:
            start = 0
            k = kw.lower()
            while True:
                i = low.find(k, start)
                if i < 0:
                    break
                a = max(0, i - WIN)
                b = min(len(text), i + len(kw) + WIN)
                hits.append((i, kw, text[a:b]))
                start = i + len(kw)
                if len(hits) > 40:
                    break
        for pos, kw, ctx in hits:
            ctx = ctx.replace("\n", " ")
            print(f"\n===== {fn} @ {pos} [{kw}] =====")
            print(ctx)

if __name__ == "__main__":
    main()
