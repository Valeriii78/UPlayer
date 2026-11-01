#!/usr/bin/env python3
"""Extract Russian UI strings and feature hints from downloaded JS chunks of volna.dalga.club."""
import re, sys, json, pathlib

SRC = pathlib.Path("/home/z/my-project/source-study")
OUT = pathlib.Path("/home/z/my-project/source-study")

CYR = re.compile(r'[\u0400-\u04FF]')

# find string literals (single/double/backtick) containing Cyrillic
STR_RE = re.compile(r'"((?:[^"\\]|\\.){2,400})"|\'((?:[^\'\\]|\\.){2,400})\'|`((?:[^`\\]|\\.){2,400})`')

def unescape(s: str) -> str:
    try:
        return json.loads('"' + s.replace('"', '\\"') + '"')
    except Exception:
        return s

def main():
    strings = {}
    per_file = {}
    for f in sorted(SRC.glob("*.js")):
        text = f.read_text(encoding="utf-8", errors="replace")
        found = []
        for m in STR_RE.finditer(text):
            s = m.group(1) or m.group(2) or m.group(3)
            if not s:
                continue
            if not CYR.search(s):
                continue
            u = unescape(s)
            if not CYR.search(u):
                continue
            found.append(u)
            strings[u] = strings.get(u, 0) + 1
        if found:
            per_file[f.name] = found

    # grouped output: unique strings sorted alphabetically
    uniq = sorted(strings.keys())
    out_lines = [f"TOTAL UNIQUE: {len(uniq)}", ""]
    for s in uniq:
        out_lines.append(s.replace("\n", "\\n"))
    (OUT / "ru-strings-all.txt").write_text("\n".join(out_lines), encoding="utf-8")

    # per-file for the app chunks (exclude vendor-ish big ones? keep all, separate files)
    for name, arr in per_file.items():
        p = OUT / ("strings-" + name.replace(".js", "") + ".txt")
        seen = []
        for s in arr:
            if s not in seen:
                seen.append(s)
        p.write_text("\n".join(seen), encoding="utf-8")

    print(f"files with cyrillic strings: {len(per_file)}")
    print(f"total unique strings: {len(uniq)}")
    for name in sorted(per_file, key=lambda n: -len(per_file[n])):
        print(f"  {name}: {len(per_file[name])} occurrences, {len(set(per_file[name]))} unique")

if __name__ == "__main__":
    main()
