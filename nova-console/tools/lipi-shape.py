#!/usr/bin/env python3
"""Shape text with HarfBuzz and return each glyph's outline, for Lipi OS export (lib/lipi-export.js).

Reads JSON on stdin: {"items": [{"text": "...", "font": "/path/font.woff2"}]}
Writes JSON on stdout: {"items": [{"upm", "ascender", "descender", "advance",
                                    "glyphs": [{"d": "<SVG path in font units, y up>", "x", "y"}]}]}
Shaping uses the font's own OpenType rules, so conjuncts, stacked letters, the Tamil-Brahmi
puḷḷi and right-to-left Kharoshthi come out as the app shows them. Paths are in font units with
y pointing up; the caller scales and flips them.
Needs: fontTools, brotli, uharfbuzz (the Lipi font tools: launchers/Lipi - Install font tools).
"""
import io, json, sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen

_cache = {}


def load(path):
    if path not in _cache:
        tt = TTFont(path)
        tt.flavor = None
        buf = io.BytesIO(); tt.save(buf)
        data = buf.getvalue()
        face = hb.Face(data)
        font = hb.Font(face)
        _cache[path] = (tt, font, tt.getGlyphSet(), tt.getGlyphOrder())
    return _cache[path]


def shape(text, path):
    tt, font, gs, order = load(path)
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(font, buf, {})
    x = y = 0
    glyphs = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        name = order[info.codepoint]
        pen = SVGPathPen(gs)
        gs[name].draw(pen)
        d = pen.getCommands()
        if d:
            glyphs.append({'d': d, 'x': x + pos.x_offset, 'y': y + pos.y_offset})
        x += pos.x_advance
        y += pos.y_advance
    hhea = tt['hhea']
    rtl = buf.direction == 'rtl'
    return {'upm': tt['head'].unitsPerEm, 'ascender': hhea.ascent, 'descender': hhea.descent,
            'advance': x, 'rtl': rtl, 'glyphs': glyphs,
            'missing': sum(1 for i in buf.glyph_infos if i.codepoint == 0)}


def main():
    req = json.load(sys.stdin)
    out = [shape(it['text'], it['font']) for it in req.get('items', [])]
    json.dump({'items': out}, sys.stdout)


if __name__ == '__main__':
    main()
