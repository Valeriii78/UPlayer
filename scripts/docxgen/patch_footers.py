#!/usr/bin/env python3
"""Post-process the generated docx per toc.md:
1) strip empty <w:pgNumType/> (cover section, WPS-safe)
2) footer instrText: section 2 (front matter) -> PAGE \\* ROMAN \\* MERGEFORMAT,
   section 3 (body) -> PAGE \\* arabic \\* MERGEFORMAT
"""
import re
import sys
import zipfile
import shutil

SRC = "/home/z/my-project/download/UPlayer-инструкция-Vercel.docx"
TMP = SRC + ".tmp"

with zipfile.ZipFile(SRC) as z:
    names = z.namelist()
    data = {n: z.read(n) for n in names}

doc = data["word/document.xml"].decode("utf-8")

# 1) remove empty pgNumType
before = doc.count("<w:pgNumType/>")
doc = doc.replace("<w:pgNumType/>", "")
print(f"removed empty pgNumType: {before}")

# 2) sectPr blocks in document order -> footerReference rIds
sect_blocks = re.findall(r"<w:sectPr[ >].*?</w:sectPr>", doc, flags=re.S)
print(f"sections found: {len(sect_blocks)}")
refs = []
for blk in sect_blocks:
    m = re.search(r'<w:footerReference w:type="default" r:id="(rId\d+)"', blk)
    refs.append(m.group(1) if m else None)
print("footer refs per section:", refs)

rels = data["word/_rels/document.xml.rels"].decode("utf-8")
rid2file = dict(re.findall(r'Id="(rId\d+)"[^>]*Target="(footer\d+\.xml)"', rels))
print("rid->file:", rid2file)

def patch_footer(fname, fmt):
    key = f"word/{fname}"
    xml = data[key].decode("utf-8")
    xml2, n = re.subn(
        r"(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)",
        rf"\1 PAGE \\* {fmt} \\* MERGEFORMAT \2",
        xml,
    )
    data[key] = xml2.encode("utf-8")
    print(f"patched {fname} -> {fmt} ({n} field)")

# front matter = 2nd section, body = 3rd
if len(refs) >= 3:
    if refs[1] and refs[1] in rid2file:
        patch_footer(rid2file[refs[1]], "ROMAN")
    if refs[2] and refs[2] in rid2file:
        patch_footer(rid2file[refs[2]], "arabic")
else:
    sys.exit("unexpected section count")

data["word/document.xml"] = doc.encode("utf-8")

with zipfile.ZipFile(TMP, "w", zipfile.ZIP_DEFLATED) as z:
    for n in names:
        z.writestr(n, data[n])
shutil.move(TMP, SRC)
print("saved:", SRC)
