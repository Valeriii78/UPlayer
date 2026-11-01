#!/usr/bin/env python3
"""Extract full i18n key-value dictionaries from the source chunk 4125 (ru/en/az)."""
import re, json, pathlib

SRC = pathlib.Path("/home/z/my-project/source-study/_next_static_chunks_4125-9dca440f0da5e977.js")
OUT = pathlib.Path("/home/z/my-project/source-study")

text = SRC.read_text(encoding="utf-8", errors="replace")

# i18n entries look like "key.sub.key":"Value with spaces" (JSON-ish string pairs).
PAIR = re.compile(r'"([A-Za-z0-9_.\-]{3,60})"\s*:\s*"((?:[^"\\]|\\.)*)"')

pairs = {}
for m in PAIR.finditer(text):
    k, v = m.group(1), m.group(2)
    try:
        v = json.loads('"' + v + '"')
    except Exception:
        pass
    if k not in pairs:
        pairs[k] = v

# keys that look like i18n (contain a dot and lowercase segments)
i18n_keys = sorted(k for k in pairs if "." in k)

# group by first segment (namespace)
groups = {}
for k in i18n_keys:
    ns = k.split(".")[0]
    groups.setdefault(ns, []).append(k)

lines = [f"TOTAL KEYS: {len(i18n_keys)}", ""]
for ns in sorted(groups):
    lines.append(f"### {ns} ({len(groups[ns])} keys)")
    for k in groups[ns]:
        lines.append(f"{k} = {pairs[k]}")
    lines.append("")

(OUT / "i18n-keys.txt").write_text("\n".join(lines), encoding="utf-8")
print(f"total keys: {len(i18n_keys)}")
print("namespaces:", ", ".join(f"{n}({len(ks)})" for n, ks in sorted(groups.items())))
