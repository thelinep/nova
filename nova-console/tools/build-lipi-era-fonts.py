#!/usr/bin/env python3
"""Build Brahmi+ era styles from Maataa Lipi Brahmi (Brahmi+, stacked conjuncts).

Each style is the same font with one rule applied to every letter, so the text, the conjuncts
and the anchors stay exactly as in Brahmi+. These are style approximations made by rules,
not letter-by-letter redrawings of real inscriptions:

  Ashokan  (Maurya, 3rd c. BCE)       Brahmi+ itself; Noto Sans Brahmi follows Ashokan shapes
  Kushan   (1st-3rd c. CE)            a small wedge (head mark) on each top stroke end
  Gupta    (4th-6th c. CE)            a flat bar (box-head) on each top stroke end
  Turkestani (Central Asian, 5th-9th) forward slant with head marks, as on Kizil and Tumshuq texts
  Tamil      (Tamil-Brahmi)           Brahmi+ shapes; the puḷḷi (U+11070) made a mark that sits above
                                       the consonant (Noto draws it as a dot beside the letter)

A top stroke end is found on the outline: on-curve points within TOP_BAND of the letter's top,
grouped when closer than GROUP units. Vowel signs and other marks get no head marks; the slant is
applied to every glyph and to every GPOS anchor, so stacked letters and signs stay in place.
The fonts are renamed (OFL-1.1, "Noto" is a Reserved Font Name) and keep the OFL licence.

Run: python3 tools/build-lipi-era-fonts.py [--src public/fonts/lipi/maataa-lipi-brahmi.woff2]
                                           [--out public/fonts/lipi] [kushan gupta turkestani]
Needs: fontTools, brotli, skia-pathops (pip install fonttools brotli skia-pathops).
"""
import argparse, copy, json, os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TOP_BAND = 0.07      # share of the letter's height that counts as "the top"
GROUP = 140          # font units: top points closer than this are one stroke end (a stroke is ~90 wide)
LETTERS = range(0x11003, 0x11038)   # Brahmi independent vowels and consonants

ERAS = {
    'kushan':     dict(family='Maataa Lipi Brahmi Kushan',     file='maataa-lipi-brahmi-kushan',     head='wedge', slant=0.0),
    'gupta':      dict(family='Maataa Lipi Brahmi Gupta',      file='maataa-lipi-brahmi-gupta',      head='bar',   slant=0.0),
    'turkestani': dict(family='Maataa Lipi Brahmi Turkestani', file='maataa-lipi-brahmi-turkestani', head='wedge', slant=0.25),
    # Tamil-Brahmi: Brahmi+ shapes; the puḷḷi (U+11070 OLD TAMIL VIRAMA) becomes a mark above the letter.
    'tamil':      dict(family='Maataa Lipi Tamil Brahmi',      file='maataa-lipi-brahmi-tamil',      head=None,    slant=0.0, pulli=True),
}
PULLI = 0x11070
PULLI_GAP = 70       # font units between the top of a letter and the puḷḷi


def tops(glyph, glyf):
    """x positions of the top stroke ends of a simple glyph, and the top y."""
    coords, ends, flags = glyph.getCoordinates(glyf)
    pts = [(x, y) for (x, y), f in zip(coords, flags) if f & 1]
    if not pts:
        return [], None
    ys = [y for _, y in pts]
    y1, y0 = max(ys), min(ys)
    band = max(12, (y1 - y0) * TOP_BAND)
    xs = sorted(x for x, y in pts if y >= y1 - band)
    groups, cur = [], [xs[0]]
    for x in xs[1:]:
        if x - cur[-1] <= GROUP: cur.append(x)
        else: groups.append(cur); cur = [x]
    groups.append(cur)
    return [(min(g) + max(g)) / 2 for g in groups], y1


def area(pts):
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1])) / 2


def outer_sign(glyph, glyf):
    """The winding of this glyph's largest contour, so added marks fill instead of cancelling."""
    coords, ends, _ = glyph.getCoordinates(glyf)
    best, start = 0, 0
    for e in ends:
        a = area(list(coords[start:e + 1])); start = e + 1
        if abs(a) > abs(best): best = a
    return 1 if best >= 0 else -1


def head_contours(xs, y1, height, kind, sign=-1):
    """Contours for the head marks, wound like the glyph's own outer contour."""
    out = []
    for x in xs:
        if kind == 'wedge':   # flat top, point at the stroke end
            w, h = height * 0.11, height * 0.13
            out.append([(x - w, y1 + h * 0.6), (x + w, y1 + h * 0.6), (x, y1 - h * 0.4)])
        else:                 # Gupta box-head: a short flat bar resting on the stroke end
            w, h = height * 0.15, height * 0.085
            out.append([(x - w, y1 + h), (x + w, y1 + h), (x + w, y1 - h * 0.2), (x - w, y1 - h * 0.2)])
    return [c if (area(c) >= 0) == (sign >= 0) else c[::-1] for c in out]


def union(glyph, glyf):
    """Merge overlapping contours into one outline (skia-pathops), so every renderer fills it alike."""
    try:
        import pathops
    except ImportError:          # without skia-pathops the marks overlap the letter (fine in most renderers)
        return glyph
    from fontTools.pens.ttGlyphPen import TTGlyphPen as Pen
    path = pathops.Path()
    glyph.draw(path.getPen(), glyf)
    path.simplify(fix_winding=True, keep_starting_points=False)
    out = Pen(None)
    path.draw(out)
    return out.glyph()


def pulli_above(f, letters):
    """Noto Sans Brahmi draws U+11070 as a spacing dot after the letter. Unicode makes it a
    combining mark, and the inscriptions put it above the consonant: make it a zero-width mark
    and hang it over the middle of each letter with a mark-to-base lookup."""
    from fontTools.otlLib import builder as otl
    from fontTools.ttLib.tables import otTables as ot
    cmap, glyf, gs = f.getBestCmap(), f['glyf'], f.getGlyphSet()
    g = cmap.get(PULLI)
    if not g:
        return
    bp = BoundsPen(gs); gs[g].draw(bp); x0, y0, x1, y1 = bp.bounds
    pen = TTGlyphPen(gs)
    gs[g].draw(TransformPen(pen, (1, 0, 0, 1, -(x0 + x1) / 2, -y0)))   # centred on x = 0, resting on y = 0
    new = pen.glyph(); new.recalcBounds(glyf); glyf[g] = new
    f['hmtx'][g] = (0, new.xMin)
    gdef = f['GDEF'].table
    gdef.GlyphClassDef.classDefs[g] = 3
    if gdef.MarkAttachClassDef is not None:
        gdef.MarkAttachClassDef.classDefs.setdefault(g, 0)
    bases = {}
    for name in sorted(letters):
        b = BoundsPen(gs); gs[name].draw(b)
        if b.bounds:
            bx0, _, bx1, by1 = b.bounds
            bases[name] = {0: otl.buildAnchor(int((bx0 + bx1) / 2), int(by1 + PULLI_GAP))}
    sub = otl.buildMarkBasePosSubtable({g: (0, otl.buildAnchor(0, 0))}, bases, f.getReverseGlyphMap())
    gpos = f['GPOS'].table
    lk = ot.Lookup(); lk.LookupType = 4; lk.LookupFlag = 0; lk.SubTable = [sub]; lk.SubTableCount = 1
    gpos.LookupList.Lookup.append(lk); gpos.LookupList.LookupCount = len(gpos.LookupList.Lookup)
    idx = len(gpos.LookupList.Lookup) - 1
    for fr in gpos.FeatureList.FeatureRecord:
        if fr.FeatureTag == 'mark':
            fr.Feature.LookupListIndex.append(idx); fr.Feature.LookupCount = len(fr.Feature.LookupListIndex)


def build(src, out_dir, era):
    spec = ERAS[era]
    f = TTFont(src)
    f.flavor = None
    glyf, gs = f['glyf'], f.getGlyphSet()
    cmap = f.getBestCmap()
    gdef = f['GDEF'].table if 'GDEF' in f else None
    marks = set()
    if gdef and gdef.GlyphClassDef:
        marks = {g for g, c in gdef.GlyphClassDef.classDefs.items() if c == 3}
    letters = {cmap[cp] for cp in LETTERS if cp in cmap}
    subjoined = {g for g in f.getGlyphOrder() if g.endswith('.sub') and g[:-4] in letters}
    heads_for = letters   # stacked (lower) letters carry no head mark, as in the inscriptions
    sh = spec['slant']
    marked = 0
    for name in f.getGlyphOrder():
        g = glyf[name]
        if g.numberOfContours == 0:
            continue
        pen = TTGlyphPen(gs)
        tp = TransformPen(pen, (1, 0, sh, 1, 0, 0)) if sh else pen
        gs[name].draw(tp)                         # also decomposes composite glyphs
        if spec['head'] and name in heads_for:
            ref = g
            if g.isComposite():
                ref = pen.glyph()
                pen = TTGlyphPen(gs); tp = TransformPen(pen, (1, 0, sh, 1, 0, 0)) if sh else pen
                gs[name].draw(tp)
            xs, y1 = tops(ref, glyf)
            sign = outer_sign(ref, glyf)
            if xs:
                bp = BoundsPen(gs); gs[name].draw(bp); height = bp.bounds[3] - bp.bounds[1]
                for c in head_contours(xs, y1, height, spec['head'], sign):
                    tp.moveTo(c[0])
                    for p in c[1:]: tp.lineTo(p)
                    tp.closePath()
                marked += 1
        new = pen.glyph()
        if spec['head'] and name in heads_for and new.numberOfContours > 0:
            new = union(new, glyf)                # one clean outline: no overlaps, no seams
        new.recalcBounds(glyf)
        glyf[name] = new
        adv, _ = f['hmtx'][name]
        f['hmtx'][name] = (adv, getattr(new, 'xMin', 0))   # keep lsb = xMin, or renderers shift the glyph
    if spec.get('pulli'):
        pulli_above(f, letters)
    if sh and 'GPOS' in f:                       # move every anchor with the slant
        def walk(o, seen):
            if id(o) in seen: return
            seen.add(id(o))
            if type(o).__name__ == 'Anchor' and hasattr(o, 'XCoordinate'):
                o.XCoordinate = int(round(o.XCoordinate + sh * o.YCoordinate)); return
            if isinstance(o, list):
                for v in o: walk(v, seen)
            elif hasattr(o, '__dict__'):
                for v in vars(o).values(): walk(v, seen)
        walk(f['GPOS'].table, set())
    if 'post' in f and sh:
        f['post'].italicAngle = -round(__import__('math').degrees(__import__('math').atan(sh)), 1)
    full, ps = spec['family'], spec['family'].replace(' ', '')
    for rec in f['name'].names:
        if rec.nameID in (1, 16): rec.string = full
        elif rec.nameID == 4: rec.string = full
        elif rec.nameID == 6: rec.string = ps + '-Regular'
        elif rec.nameID == 3: rec.string = '1.0;MAATAA;' + ps
    f.flavor = 'woff2'
    path = os.path.join(out_dir, spec['file'] + '.woff2')
    f.save(path)
    return dict(era=era, family=full, file=os.path.relpath(path, ROOT), letters_with_heads=marked, slant=sh)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'public', 'fonts', 'lipi', 'maataa-lipi-brahmi.woff2'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'public', 'fonts', 'lipi'))
    ap.add_argument('eras', nargs='*', default=list(ERAS))
    a = ap.parse_args()
    for era in a.eras:
        print(json.dumps(build(a.src, a.out, era), ensure_ascii=False))


if __name__ == '__main__':
    main()
