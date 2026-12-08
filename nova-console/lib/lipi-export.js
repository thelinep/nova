'use strict';
/* ===========================================================================
 * Lipi OS export: text in one or more historic scripts as print-ready files.
 *
 *   SVG  every letter as an outline (no font needed to open or print it)
 *   PDF  the same outlines on a page (A4, A3, A2, A1 or fitted to the text), vector, one page
 *
 * Text is converted by lib/lipi-scripts.js, then shaped with HarfBuzz by tools/lipi-shape.py,
 * so conjuncts, stacked letters, the Tamil-Brahmi puḷḷi and right-to-left Kharoshthi come out as
 * the app shows them, in the same fonts (an edited font from the conjunct editor is used when
 * there is one). Without the font tools only SVG is possible, with the fonts embedded instead of
 * outlines. Scripts without a font shipped by Maataa (the modern ones) are not exported yet.
 * ========================================================================= */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const lipiScripts = require('./lipi-scripts');
const lipiConjuncts = require('./lipi-conjuncts');

const ROOT = path.join(__dirname, '..');
const FONT_DIR = path.join(ROOT, 'public', 'fonts', 'lipi');
const TOOL = path.join(ROOT, 'tools', 'lipi-shape.py');
// Letters a script's font cannot draw are kept in Devanagari by the converter; this font draws them in outlined files.
const DEVA_FONT = path.join(FONT_DIR, 'noto-sans-devanagari-devanagari-400-normal.woff2');
const LABEL_FONT = path.join(ROOT, 'public', 'fonts', 'ui', 'work-sans-latin-600-normal.woff2');
const TEXT_FONT = path.join(ROOT, 'public', 'fonts', 'ui', 'work-sans-latin-400-normal.woff2');
const noto = s => `noto-sans-${s}-${s}-400-normal`;
/** The font each exportable script is drawn with (the same files the app uses). */
const FONT_FILES = {
  Brah: noto('brahmi'), 'Brah+': 'maataa-lipi-brahmi', 'Brah+Kush': 'maataa-lipi-brahmi-kushan', 'Brah+Gupt': 'maataa-lipi-brahmi-gupta',
  'Brah+Turk': 'maataa-lipi-brahmi-turkestani', 'Brah-Taml': 'maataa-lipi-brahmi-tamil', Khar: 'maataa-lipi-kharoshthi',
  Bhks: noto('bhaiksuki'), Shrd: 'maataa-lipi-sharada', Sidd: noto('siddham'), Gran: noto('grantha'), Nand: noto('nandinagari'),
  Newa: noto('newa'), Tirh: noto('tirhuta'), Takr: noto('takri'), Modi: noto('modi'), Kthi: noto('kaithi'),
  Dogr: 'noto-serif-dogra-dogra-400-normal', Sind: noto('khudawadi'), Diak: 'maataa-lipi-dives-akuru', Kawi: noto('kawi'),
  // today's scripts (Noto, fontsource 5.3.1, OFL)
  Beng: noto('bengali'), Guru: noto('gurmukhi'), Gujr: noto('gujarati'), Orya: noto('oriya'), Telu: noto('telugu'), Knda: noto('kannada'), Mlym: noto('malayalam'),
};
const PAGES = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841] };
const MM = 72 / 25.4;   // PDF points per millimetre
const MAX_CODES = 12, MAX_TEXT = 200;

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

function fontPath(code) {
  const file = FONT_FILES[code];
  if (!file) return null;
  return lipiConjuncts.editedFont(`/fonts/lipi/${file}.woff2`) || path.join(FONT_DIR, file + '.woff2');
}

let toolCache = null;
/** Is outline export possible here? Needs a Python with fontTools, brotli and uharfbuzz. */
function status() {
  // A yes is kept; a no is asked again after 30 s, so installing the font tools works without a restart.
  if (toolCache && (toolCache.outlines || Date.now() - toolCache.checkedAt < 30000)) return toolCache;
  const py = lipiConjuncts.findPython();
  let shaping = false;
  if (py.found) {
    const r = spawnSync(py.python, ['-c', 'import uharfbuzz'], { timeout: 15000 });
    shaping = r.status === 0;
  }
  toolCache = { python: py.python, outlines: shaping, formats: shaping ? ['svg', 'pdf'] : ['svg'],
    scripts: Object.keys(FONT_FILES), page: Object.keys(PAGES).concat('fit'),
    fonts: Object.fromEntries(Object.entries(FONT_FILES).map(([c, f]) => [c, `/fonts/lipi/${f}.woff2`])),
    checkedAt: Date.now(),
    note: shaping ? 'Letters are exported as outlines.' : 'Font tools with HarfBuzz are not installed: SVG embeds the fonts and PDF is not available. Double-click "Lipi - Install font tools" in brahmini/launchers.' };
  return toolCache;
}

function shape(items) {
  const st = status();
  if (!st.outlines) return null;
  const r = spawnSync(st.python, [TOOL], { input: JSON.stringify({ items }), cwd: ROOT, timeout: 60000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' });
  if (r.status !== 0) throw error('Shaping failed: ' + String(r.stderr || '').trim().split('\n').slice(-2).join(' '), 500);
  return JSON.parse(r.stdout).items;
}

/** The rows to draw: an optional title, then each script with its label above it. */
function rows(input) {
  const text = String(input.text || '').trim();
  if (!text) throw error('Type some text to export.');
  if (text.length > MAX_TEXT) throw error(`Export at most ${MAX_TEXT} characters.`);
  const codes = (Array.isArray(input.codes) && input.codes.length ? input.codes : ['Brah+']).map(String);
  if (codes.length > MAX_CODES) throw error(`Export at most ${MAX_CODES} scripts at a time.`);
  const bad = codes.filter(c => !FONT_FILES[c]);
  if (bad.length) throw error(`These scripts have no font shipped with Maataa, so they cannot be exported yet: ${bad.join(', ')}.`);
  const meta = Object.fromEntries(lipiScripts.list().map(s => [s.code, s]));
  const conv = lipiScripts.convert(text, { scripts: codes, halant: input.halant, phonetic: !!input.phonetic });
  const labels = input.labels !== false && codes.length > 1;
  const out = [];
  if (input.title) out.push({ kind: 'title', text: String(input.title).slice(0, 120), font: TEXT_FONT, rel: 0.32 });
  for (const r of conv.results) {
    if (labels) out.push({ kind: 'label', text: meta[r.code].label + (meta[r.code].era ? '  ·  ' + meta[r.code].era : ''), font: LABEL_FONT, rel: 0.16 });
    out.push({ kind: 'script', code: r.code, text: r.text, font: fontPath(r.code), rel: 1, missing: r.missing });
  }
  if (input.roman !== false && conv.iast) out.push({ kind: 'caption', text: conv.iast, font: TEXT_FONT, rel: 0.22 });
  return { rows: out, conv };
}

/** Places every row on the page: returns sizes in millimetres. */
function layout(input, shaped) {
  const margin = clamp(Number(input.margin ?? 15), 0, 100);
  let [pw, ph] = PAGES[input.page] || PAGES.A4;
  const scriptRows = shaped.filter(s => s.kind === 'script').length;
  const orient = input.orientation === 'portrait' || input.orientation === 'landscape' ? input.orientation : (scriptRows > 2 ? 'portrait' : 'landscape');
  if (orient === 'landscape' && input.page !== 'fit') [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];
  const fit = input.page === 'fit';
  const avail = (fit ? 1000 : pw) - margin * 2;
  // size: the script line's height in mm; every other row is a share of it
  const widest = Math.max(...shaped.map(s => (s.advance / s.upm) * s.rel));
  let size = clamp(Number(input.size) || 40, 4, 400);
  if (widest * size > avail) size = avail / widest;
  const lineH = s => (s.ascender - s.descender) / s.upm * size * s.rel;
  const gap = r => (r.kind === 'label' ? 0.05 : 0.18) * size;
  let total = shaped.reduce((t, s) => t + lineH(s) + gap(s), 0);
  if (!fit && total > ph - margin * 2) { const k = (ph - margin * 2) / total; size *= k; total *= k; }
  if (fit) { pw = Math.max(...shaped.map(s => (s.advance / s.upm) * s.rel * size)) + margin * 2; ph = total + margin * 2; }
  let y = fit ? margin : (ph - total) / 2;
  const align = input.align === 'left' ? 'left' : 'center';
  const placed = shaped.map(s => {
    const k = size * s.rel / s.upm, w = s.advance * k;
    const top = y; y += lineH(s) + gap(s);
    const x = align === 'left' ? margin : (pw - w) / 2;
    return { ...s, k, x, baseline: top + s.ascender * k };
  });
  return { width: pw, height: ph, size, rows: placed };
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = v => Math.round(v * 1000) / 1000;
const colour = c => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : '#000000');

function svgOutlined(lay, input) {
  const fill = colour(input.color), bg = input.background && /^#[0-9a-f]{6}$/i.test(input.background) ? input.background : null;
  const parts = lay.rows.map(r => {
    const fillRow = r.kind === 'label' || r.kind === 'caption' ? '#555555' : fill;
    return `<g fill="${fillRow}" data-row="${r.kind}${r.code ? ' ' + esc(r.code) : ''}">` + r.glyphs.map(g =>
      `<path transform="translate(${n(r.x + g.x * r.k)} ${n(r.baseline - g.y * r.k)}) scale(${n(r.k)} ${n(-r.k)})" d="${g.d}"/>`).join('') + '</g>';
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n(lay.width)}mm" height="${n(lay.height)}mm" viewBox="0 0 ${n(lay.width)} ${n(lay.height)}">
<title>${esc(input.text)}</title><desc>Made with Lipi OS (Maataa Workstation). Letters are outlines; fonts under the SIL Open Font License.</desc>
${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}${parts.join('\n')}
</svg>
`;
}

/** Without HarfBuzz: SVG text with the fonts embedded, laid out by the viewer. */
function svgEmbedded(rowsIn, input) {
  const page = PAGES[input.page] || PAGES.A4;
  const [w, h] = input.orientation === 'landscape' ? [page[1], page[0]] : page;
  const used = [...new Set(rowsIn.map(r => r.font))];
  const faces = used.map((f, i) => `@font-face{font-family:"L${i}";src:url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')}) format("woff2")}`).join('');
  const size = clamp(Number(input.size) || 30, 4, 200);
  let y = 20;
  const lines = rowsIn.map(r => { const s = size * r.rel; y += s * 1.3; return `<text x="${w / 2}" y="${n(y)}" font-size="${n(s)}" font-family="L${used.indexOf(r.font)}" text-anchor="middle" fill="${r.kind === 'script' ? colour(input.color) : '#555555'}">${esc(r.text)}</text>`; });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}"><style>${faces}</style>
${lines.join('\n')}
</svg>
`;
}

/** SVG path commands (absolute M L H V Q C Z, as fontTools writes them) -> PDF path operators. */
function pathToPdf(d, tf) {
  const tok = String(d).match(/[MLHVQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
  const out = []; let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0;
  const num = () => Number(tok[i++]);
  const P = (x, y) => { const [X, Y] = tf(x, y); return `${n(X)} ${n(Y)}`; };
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i])) cmd = tok[i++].toUpperCase();
    if (cmd === 'M') { cx = num(); cy = num(); sx = cx; sy = cy; out.push(P(cx, cy) + ' m'); cmd = 'L'; }
    else if (cmd === 'L') { cx = num(); cy = num(); out.push(P(cx, cy) + ' l'); }
    else if (cmd === 'H') { cx = num(); out.push(P(cx, cy) + ' l'); }
    else if (cmd === 'V') { cy = num(); out.push(P(cx, cy) + ' l'); }
    else if (cmd === 'Q') {
      const qx = num(), qy = num(), x = num(), y = num();
      const c1 = [cx + 2 / 3 * (qx - cx), cy + 2 / 3 * (qy - cy)], c2 = [x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y)];
      out.push(`${P(...c1)} ${P(...c2)} ${P(x, y)} c`); cx = x; cy = y;
    } else if (cmd === 'C') {
      const a = [num(), num()], b = [num(), num()], x = num(), y = num();
      out.push(`${P(...a)} ${P(...b)} ${P(x, y)} c`); cx = x; cy = y;
    } else if (cmd === 'Z') { out.push('h'); cx = sx; cy = sy; cmd = ''; }
    else i++;
  }
  return out.join('\n');
}

function pdf(lay, input) {
  const W = lay.width * MM, H = lay.height * MM;
  const rgb = c => [1, 3, 5].map(j => n(parseInt(colour(c).slice(j, j + 2), 16) / 255)).join(' ');
  const ops = [];
  if (input.background && /^#[0-9a-f]{6}$/i.test(input.background)) ops.push(`${rgb(input.background)} rg 0 0 ${n(W)} ${n(H)} re f`);
  for (const r of lay.rows) {
    ops.push((r.kind === 'label' || r.kind === 'caption' ? '0.333 0.333 0.333' : rgb(input.color)) + ' rg');
    for (const g of r.glyphs) {
      // font units (y up) -> mm on the page (y down) -> PDF points (y up)
      const tf = (x, y) => [(r.x + (g.x + x) * r.k) * MM, H - (r.baseline - (g.y + y) * r.k) * MM];
      ops.push(pathToPdf(g.d, tf) + '\nf');
    }
  }
  const content = zlib.deflateSync(Buffer.from(ops.join('\n'), 'latin1'));
  const title = String(input.text || '').replace(/[^\x20-\x7e]/g, '').slice(0, 80) || 'Lipi OS export';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(W)} ${n(H)}] /Contents 4 0 R /Resources << >> >>`,
    null,
    `<< /Title (${title.replace(/[()\\]/g, '\\$&')}) /Producer (Lipi OS, Maataa Workstation) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`,
  ];
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets = []; let pos = chunks[0].length;
  objs.forEach((o, idx) => {
    offsets.push(pos);
    const head = Buffer.from(`${idx + 1} 0 obj\n`, 'latin1');
    const body = o === null
      ? Buffer.concat([Buffer.from(`<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream', 'latin1')])
      : Buffer.from(o, 'latin1');
    const buf = Buffer.concat([head, body, Buffer.from('\nendobj\n', 'latin1')]);
    chunks.push(buf); pos += buf.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

/** Builds the file. Returns { body, type, filename, outlines, missing }. */
function exportFile(input = {}) {
  const format = String(input.format || 'svg').toLowerCase();
  if (!['svg', 'pdf'].includes(format)) throw error('Choose SVG or PDF.');
  const { rows: rowsIn } = rows(input);
  const missing = [...new Set(rowsIn.flatMap(r => r.missing || []))];
  const shaped = shape(rowsIn.map(r => ({ text: r.text, font: r.font, fallback: DEVA_FONT })));
  const base = 'lipi-' + (input.codes && input.codes.length === 1 ? String(input.codes[0]).replace(/[^A-Za-z0-9-]/g, '-') : 'sheet');
  if (!shaped) {
    if (format === 'pdf') throw error(status().note, 412);
    return { body: Buffer.from(svgEmbedded(rowsIn, input)), type: 'image/svg+xml', filename: base + '.svg', outlines: false, missing };
  }
  const lay = layout(input, shaped.map((s, i) => ({ ...s, ...rowsIn[i], glyphs: s.glyphs })));
  if (format === 'svg') return { body: Buffer.from(svgOutlined(lay, input)), type: 'image/svg+xml', filename: base + '.svg', outlines: true, missing, page: { width: lay.width, height: lay.height } };
  return { body: pdf(lay, input), type: 'application/pdf', filename: base + '.pdf', outlines: true, missing, page: { width: lay.width, height: lay.height } };
}

module.exports = { exportFile, status, layout, pathToPdf, shape, fontPath, FONT_FILES, PAGES, DEVA_FONT, TEXT_FONT, LABEL_FONT, MM, _reset: () => { toolCache = null; } };
