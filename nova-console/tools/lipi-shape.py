#!/usr/bin/env python3
"""Shape text with HarfBuzz and return each glyph's outline, for Lipi OS export (lib/lipi-export.js).

Reads JSON on stdin: {"items": [{"text": "...", "font": "/path/font.woff2", "fallback": "/path/devanagari.woff2"}]}
Writes JSON on stdout: {"items": [{"upm", "ascender", "descender", "advance",
                                    "glyphs": [{"d": "<SVG path in font units, y up>", "x", "y"}]}]}
Shaping uses the font's own OpenType rules, so conjuncts, stacked letters, the Tamil-Brahmi
puḷḷi and right-to-left Kharoshthi come out as the app shows them. Paths are in font units with
y pointing up; the caller scales and flips them.
Letters the script's font cannot draw (the converter keeps such letters in Devanagari) are
shaped with the "fallback" font instead and scaled to the main font's units, so a print file
never shows the font's empty box.
Needs: fontTools, brotli, uharfbuzz (the Lipi font tools: launchers/Lipi - Install font tools).
"""
import io, json, sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

_cache = {}


def load(path):
    if path not in _cache:
        tt = TTFont(path)
        tt.flavor = None
        buf = io.BytesIO(); tt.save(buf)
        data = buf.getvalue()
        face = hb.Face(data)
        font = hb.Font(face)
        _cache[path] = (tt, font, tt.getGlyphSet(), tt.getGlyphOrder(), tt.getBestCmap())
    return _cache[path]


def runs(text, cmap, fb_cmap):
    """Splits text into (use_fallback, run). A character the main font lacks but the fallback
    draws goes to the fallback; spaces and joiners stay with the run they are in."""
    out = []
    for ch in text:
        cp = ord(ch)
        if cp in (0x20, 0x200C, 0x200D) and out:
            use = out[-1][0]
        else:
            use = bool(fb_cmap) and cp not in cmap and cp in fb_cmap
        if out and out[-1][0] == use:
            out[-1][1] += ch
        else:
            out.append([use, ch])
    return out


def shape_run(text, path, scale, x0, glyphs):
    tt, font, gs, order, _ = load(path)
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(font, buf, {})
    x = y = 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        pen = SVGPathPen(gs)
        gs[order[info.codepoint]].draw(TransformPen(pen, (scale, 0, 0, scale, 0, 0)) if scale != 1 else pen)
        d = pen.getCommands()
        if d:
            glyphs.append({'d': d, 'x': x0 + (x + pos.x_offset) * scale, 'y': (y + pos.y_offset) * scale})
        x += pos.x_advance
        y += pos.y_advance
    return x * scale, buf.direction == 'rtl', sum(1 for i in buf.glyph_infos if i.codepoint == 0)


def shape(text, path, fallback=None):
    tt, _, _, _, cmap = load(path)
    upm = tt['head'].unitsPerEm
    fb = load(fallback) if fallback else None
    parts = runs(text, cmap, fb[4] if fb else None)
    x, rtl, missing, glyphs = 0, False, 0, []
    for use_fb, run in parts:
        p, scale = (fallback, upm / fb[0]['head'].unitsPerEm) if use_fb else (path, 1)
        adv, r, m = shape_run(run, p, scale, x, glyphs)
        x += adv; missing += m
        rtl = rtl or (r and not use_fb)
    hhea = tt['hhea']
    return {'upm': upm, 'ascender': hhea.ascent, 'descender': hhea.descent,
            'advance': x, 'rtl': rtl, 'glyphs': glyphs, 'missing': missing}


def main():
    req = json.load(sys.stdin)
    out = [shape(it['text'], it['font'], it.get('fallback')) for it in req.get('items', [])]
    json.dump({'items': out}, sys.stdout)


if __name__ == '__main__':
    main()
