"""Cuts the five static font files Seam ships from two variable Google Fonts (both OFL).

Usage:
  uv run --with fonttools scripts/make-fonts.py Archivo.ttf Anybody.ttf

Static cuts, because phones can't set a variable font's width reliably. Each is limited to Latin
letters; anything else falls back to the system font. Also writes the letter widths used to fit
names on posters (src/domain/letters.ts reads them).
"""
import json
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ARCHIVO, ANYBODY = sys.argv[1:3]
CUTS = {
    "SeamText": (ARCHIVO, 90, 470),
    "SeamTextBold": (ARCHIVO, 88, 670),
    "SeamScore": (ARCHIVO, 70, 820),
    "SeamPoster": (ANYBODY, 112, 900),
    "SeamPosterNarrow": (ANYBODY, 78, 900),
}
LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x20AC, 0x2212]
# The display cuts are so narrow and heavy that their own word space all but closes up.
WORD_SPACE = {"SeamScore": 0.25, "SeamPoster": 0.3, "SeamPosterNarrow": 0.27}
widths = {}
for name, (source, wdth, wght) in CUTS.items():
    font = instantiateVariableFont(TTFont(source), {"wdth": wdth, "wght": wght})
    options = subset.Options(layout_features=["*"], name_IDs=["*"], hinting=False)
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=LATIN)
    cutter.subset(font)
    for record in list(font["name"].names):
        if record.nameID in (1, 4, 6, 16):
            font["name"].setName(name, record.nameID, record.platformID, record.platEncID, record.langID)
        elif record.nameID in (2, 17):
            font["name"].setName("Regular", record.nameID, record.platformID, record.platEncID, record.langID)
    font["OS/2"].usWeightClass = 400
    font["OS/2"].fsSelection = (font["OS/2"].fsSelection & ~0x21) | 0x40
    font["head"].macStyle = 0
    cmap, em = font.getBestCmap(), font["head"].unitsPerEm
    if name in WORD_SPACE:
        font["hmtx"][cmap[0x20]] = (round(WORD_SPACE[name] * em), 0)
    font.save(f"assets/fonts/{name}.ttf")
    widths[name] = [round(1000 * font["hmtx"][cmap[c]][0] / em) for c in range(0x20, 0x7F)]
    print(name, em, font["hhea"].ascent, font["hhea"].descent, font["OS/2"].sCapHeight)
json.dump({k: widths[k] for k in ("SeamPoster", "SeamPosterNarrow", "SeamScore")}, open("src/domain/letterWidths.json", "w"))
