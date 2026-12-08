'use strict';
/* ===========================================================================
 * "Your name in Brahmi": an A5 keepsake booklet of eight pages, made from one name.
 *   cover · your name · letter by letter · through the ages · across India · trace it ·
 *   about Brahmi · back cover (who it was made for, where and when)
 * Every letter is a font outline shaped by HarfBuzz (tools/lipi-shape.py, as in Lipi OS export),
 * so the PDF prints the same everywhere and needs no fonts. A Roman name is read with the name
 * kosh first (Krishna -> कृष्ण), then the phonetic rules.
 * ========================================================================= */
const zlib = require('node:zlib');
const lipiScripts = require('./lipi-scripts');
const X = require('./lipi-export');

const PW = 148, PH = 210, M = 14;                  // A5 in mm, margin
const C = { paper: '#f6efe1', ink: '#2a2118', accent: '#9a4a1c', muted: '#6b5a44', soft: '#5b4a33', card: '#fffaf0', line: '#dccdb1', dark: '#2a2118', light: '#f3ead8', gold: '#e0a43a', pale: '#cfc3ad', trace: '#a8977a', trace2: '#c9bb9f' };
const HI_MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const AGES = [['Brah+', 'अशोक-कालीन ब्राह्मी', 'Ashokan · 3rd c. BCE'], ['Brah-Taml', 'तमिऴ-ब्राह्मी', 'Tamil-Brahmi · from c. 2nd c. BCE'],
  ['Brah+Kush', 'कुषाण ब्राह्मी', 'Kushan* · 1st–3rd c. CE'], ['Brah+Gupt', 'गुप्त ब्राह्मी', 'Gupta* · 4th–6th c. CE'],
  ['Brah+Turk', 'तुर्किस्तानी ब्राह्मी', 'Turkestani* · 5th–9th c. CE'], ['Sidd', 'सिद्धम्', 'Siddham · from c. 6th c. CE'],
  ['Shrd', 'शारदा', 'Sharada · from c. 8th c. CE'], ['Deva', 'देवनागरी', 'Devanagari · today']];
const INDIA = [['Gran', 'ग्रन्थ · Grantha', 'old · South India'], ['Khar', 'खरोष्ठी · Kharoshthi', 'old · right to left'], ['Beng', 'बांग्ला · Bengali', 'today'],
  ['Guru', 'गुरमुखी · Gurmukhi', 'today'], ['Gujr', 'गुजराती · Gujarati', 'today'], ['Orya', 'ओड़िया · Odia', 'today'],
  ['Telu', 'तेलुगु · Telugu', 'today'], ['Knda', 'कन्नड़ · Kannada', 'today'], ['Mlym', 'मलयालम · Malayalam', 'today'], ['Deva', 'देवनागरी · Devanagari', 'today']];
const LUMBINI = 'देवानपियेन पियदसिन लाजिन वीसतिवसाभिसितेन';

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const fontOf = code => (code === 'Deva' ? X.DEVA_FONT : X.fontPath(code));
const AKSHARA = /(?:[क-हक़-य़]़?्)*[क-हक़-य़]़?[ा-ौॢॣ]?[ऀ-ः]?|[ऄ-औॠॡ][ऀ-ः]?|[^\s]/gu;

/** The letters of a Devanagari word and what each is made of: हे -> ह + े */
function aksharas(deva) {
  return (deva.match(AKSHARA) || []).filter(a => /[ऀ-ॿ]/.test(a)).map(a => {
    const cons = [...a].filter(ch => /[क-हक़-य़]/.test(ch));
    const signs = [...a].filter(ch => /[ा-ौॢॣऀ-ः]/.test(ch));
    return { deva: a, parts: [...cons, ...signs.map(s => '◌' + s)].join(' + ') || a };
  });
}

// --- a tiny page language: boxes, lines and text, laid out in mm from the top left -------------
function plan(input) {
  const raw = String(input.text || '').trim();
  if (!raw) throw error('Type a name for the book.');
  if (raw.length > 40) throw error('A name of at most 40 characters.');
  const codes = [...new Set([...AGES, ...INDIA].map(a => a[0]).filter(c => c !== 'Deva'))];
  const conv = lipiScripts.convert(raw, { scripts: codes, phonetic: true });
  const deva = conv.devanagari, iast = conv.iast;
  const R = Object.fromEntries(conv.results.map(r => [r.code, r.text])); R.Deva = deva;
  const lacks = Object.fromEntries(conv.results.map(r => [r.code, r.missing.length > 0]));
  const brahmi = R['Brah+'];
  const roman = /[A-Za-z]/.test(raw) ? raw.replace(/\s+/g, ' ') : iast;
  const title = String(input.title || 'Lipi OS').slice(0, 60);
  const d = input.date ? new Date(input.date) : new Date();
  const dateHi = `${d.getDate()} ${HI_MONTHS[d.getMonth()]} ${d.getFullYear()}`, dateEn = `${d.getDate()} ${EN_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  const T = (text, x, y, size, o = {}) => ({ t: 'text', text, x, y, size, font: o.font || X.TEXT_FONT, color: o.color || C.ink, align: o.align || 'left', maxW: o.maxW, stroke: o.stroke });
  const P = (text, x, y, size, w, lh, o = {}) => ({ t: 'para', text, x, y, size, w, lh, font: o.font || X.TEXT_FONT, color: o.color || C.ink });
  const box = (x, y, w, h, fill, stroke) => ({ t: 'rect', x, y, w, h, fill, stroke });
  const line = (x1, y1, x2, y2, color, w = 0.3, dash) => ({ t: 'line', x1, y1, x2, y2, color, w, dash });
  const eyebrow = (s, y = 22) => T(s, M, y, 3.1, { font: X.LABEL_FONT, color: C.accent });
  const folio = n => T(String(n), PW / 2, PH - 8, 3, { align: 'center', color: C.muted });
  const W = PW - 2 * M;
  const pages = [];

  // cover
  pages.push({ bg: C.dark, items: [
    eyebrow(/^lipi os$/i.test(title) ? 'LIPI OS' : 'LIPI OS · ' + title.toUpperCase(), 18),
    T(brahmi, PW / 2, 88, 30, { font: fontOf('Brah+'), color: C.light, align: 'center', maxW: W }),
    line(PW / 2 - 9, 112, PW / 2 + 9, 112, C.gold, 0.6),
    T(deva, PW / 2, 128, 11, { color: C.light, align: 'center', maxW: W }),
    T(roman.toUpperCase(), PW / 2, 137, 4, { color: C.pale, align: 'center', maxW: W }),
    T('आपका नाम, लगभग 2,300 साल पुरानी लिपि में', PW / 2, 180, 5, { color: C.light, align: 'center', maxW: W }),
    T('Your name in Ashokan Brahmi', PW / 2, 188, 3.8, { color: C.pale, align: 'center' }),
  ] });

  // 1 · your name
  pages.push({ items: [
    eyebrow('1 · आपका नाम · YOUR NAME'),
    T(deva + ', अशोक के समय की ब्राह्मी में', M, 34, 6.4, { font: X.LABEL_FONT, maxW: W }),
    box(M, 42, W, 58, C.card, C.line),
    T(brahmi, PW / 2, 72, 24, { font: fontOf('Brah+'), align: 'center', maxW: W - 10 }),
    T(iast, PW / 2, 95, 4, { color: C.muted, align: 'center', maxW: W - 10 }),
    P('ब्राह्मी हिन्दी की तरह बाएँ से दाएँ पढ़ी जाती है। हर अक्षर में “अ” की ध्वनि छिपी होती है; मात्रा जुड़ने पर वह बदल जाती है, जैसे देवनागरी में।', M, 106, 4, W, 7),
    P('Brahmi reads left to right, like Hindi. Every letter carries a short “a”; a vowel sign changes it, just as in Devanagari.', M, 136, 3.4, W, 5.6, { color: C.soft }),
    folio(1)] });

  // 2 · letter by letter
  const ak = aksharas(deva).slice(0, 12);
  const cols = ak.length > 6 ? 2 : 1, rowsN = Math.ceil(ak.length / cols), cw = (W - (cols - 1) * 4) / cols;
  const ch = Math.min(28, (150 - (rowsN - 1) * 4) / Math.max(1, rowsN));
  const items2 = [eyebrow('2 · अक्षर-अक्षर · LETTER BY LETTER'), T(`${ak.length} अक्षर, एक नाम`, M, 34, 6, { font: X.LABEL_FONT })];
  ak.forEach((a, i) => {
    const x = M + (i % cols) * (cw + 4), y = 42 + Math.floor(i / cols) * (ch + 4);
    const b = lipiScripts.fromDeva(a.deva, 'Brah').text;
    const ai = lipiScripts.convert(a.deva, { scripts: ['Brah'] }).iast;
    items2.push(box(x, y, cw, ch, C.card, C.line),
      T(b, x + Math.min(16, cw * 0.22), y + ch * 0.66, Math.min(15, ch * 0.55), { font: fontOf('Brah+'), align: 'center', maxW: Math.min(30, cw * 0.4) }),
      T(a.deva + '  ·  ' + ai, x + Math.min(34, cw * 0.46), y + ch * 0.42, Math.min(6, ch * 0.22), { maxW: cw * 0.5 }),
      T(a.parts, x + Math.min(34, cw * 0.46), y + ch * 0.74, Math.min(4, ch * 0.16), { color: C.soft, maxW: cw * 0.5 }));
  });
  items2.push(folio(2));
  pages.push({ items: items2 });

  // 3 · through the ages
  const items3 = [eyebrow('3 · युगों में · THROUGH THE AGES'), T('आपका नाम, 2,300 सालों में', M, 34, 6, { font: X.LABEL_FONT })];
  AGES.forEach(([code, hi, en], i) => {
    const y = 42 + i * 18.5;
    items3.push(line(M, y, PW - M, y, C.line, 0.25),
      T(R[code], M, y + 12.5, 9.5, { font: fontOf(code), maxW: W - 52 }),
      T(hi, PW - M - 48, y + 8, 3.6, { font: X.LABEL_FONT, maxW: 48 }),
      T(en, PW - M - 48, y + 13.5, 2.9, { color: C.muted, maxW: 48 }));
  });
  items3.push(P('* Styles made by rule from one Brahmi font to show each period’s look; not traced from a particular inscription.', M, 194, 2.7, W, 4, { color: C.muted }), folio(3));
  pages.push({ items: items3 });

  // 4 · across India
  const items4 = [eyebrow('4 · भारत भर में · ACROSS INDIA'), T('ब्राह्मी की संतानें: एक नाम, कई लिपियाँ', M, 34, 6, { font: X.LABEL_FONT, maxW: W })];
  const cw4 = (W - 4) / 2;
  // a script that has no letter for part of the name (Gurmukhi has no ष or ृ) is left out, not shown half in Devanagari
  INDIA.filter(([code]) => !lacks[code]).forEach(([code, label, when], i) => {
    const x = M + (i % 2) * (cw4 + 4), y = 41 + Math.floor(i / 2) * 29;
    items4.push(box(x, y, cw4, 26, C.card, C.line),
      T(R[code], x + 4, y + 13, 7.5, { font: fontOf(code), maxW: cw4 - 8 }),
      T(label, x + 4, y + 19.5, 3.2, { font: X.LABEL_FONT, maxW: cw4 - 8 }),
      T(when, x + 4, y + 23.5, 2.7, { color: C.muted, maxW: cw4 - 8 }));
  });
  items4.push(folio(4));
  pages.push({ items: items4 });

  // 5 · trace it
  pages.push({ items: [
    eyebrow('5 · लिखकर देखें · TRACE IT'), T('पहले ऊपर से लिखें, फिर ख़ुद', M, 34, 6, { font: X.LABEL_FONT }),
    T(brahmi, M, 70, 22, { font: fontOf('Brah+'), stroke: [C.trace, 0.35], maxW: W }),
    T(brahmi, M, 108, 22, { font: fontOf('Brah+'), stroke: [C.trace2, 0.35], maxW: W }),
    line(M, 136, PW - M, 136, C.trace2, 0.2, [1, 1.2]), line(M, 150, PW - M, 150, C.trace, 0.4),
    line(M, 166, PW - M, 166, C.trace2, 0.2, [1, 1.2]), line(M, 180, PW - M, 180, C.trace, 0.4),
    P('Brahmi is made of simple strokes: straight lines, curves and dots. Write each letter from the top.', M, 190, 3.3, W, 5, { color: C.soft }),
    folio(5)] });

  // 6 · about Brahmi
  const lum = lipiScripts.convert(LUMBINI, { scripts: ['Brah+'] });
  pages.push({ items: [
    eyebrow('6 · ब्राह्मी के बारे में · ABOUT BRAHMI'), T('अशोक की लिपि', M, 34, 6, { font: X.LABEL_FONT }),
    P('ईसा से लगभग 250 साल पहले सम्राट अशोक ने अपने संदेश चट्टानों और स्तंभों पर ब्राह्मी में खुदवाए। देवनागरी, बांग्ला, तमिऴ, तेलुगु से लेकर तिब्बती और थाई तक, भारत और दक्षिण-पूर्व एशिया की ज़्यादातर लिपियाँ इसी से निकली हैं।', M, 44, 3.9, W, 6.6),
    P('सदियों तक कोई इसे पढ़ नहीं पाया। 1837 में जेम्स प्रिंसेप ने इसका रहस्य खोला।', M, 82, 3.9, W, 6.6),
    box(M, 104, W, 62, C.card, C.line),
    T('LUMBINI PILLAR · FIRST WORDS', M + 5, 113, 2.8, { font: X.LABEL_FONT, color: C.accent }),
    P(lum.results[0].text, M + 5, 125, 6.2, W - 10, 10, { font: fontOf('Brah+') }),
    P(lum.iast, M + 5, 148, 3, W - 10, 4.6, { color: C.muted }),
    P('“देवताओं के प्रिय राजा प्रियदर्शी ने, अभिषेक के बीसवें वर्ष में…”', M + 5, 159, 3.4, W - 10, 5, { color: C.soft }),
    P('Modern names have no single “correct” Brahmi spelling; this is a reading by Lipi OS.', M, 178, 3, W, 4.6, { color: C.muted }),
    folio(6)] });

  // back cover
  pages.push({ bg: C.dark, items: [
    P(`यह पुस्तिका ${deva} के लिए ${title} में ${dateHi} को बनाई गई।`, M + 6, 80, 4.6, W - 12, 7.6, { color: C.light }),
    P(`Made for ${roman} at ${title} on ${dateEn}.`, M + 6, 104, 3.4, W - 12, 5.4, { color: C.pale }),
    line(M, 176, PW - M, 176, '#4a3f31', 0.3),
    P('Lipi OS by Vesahe Film Solutions.', M, 183, 2.7, W, 4, { color: C.pale }),
    P('Script fonts: Noto, by the Noto Project Authors, and Maataa Lipi fonts built from them; Work Sans. SIL Open Font License 1.1. Lumbini reading after E. Hultzsch, Inscriptions of Asoka (1925).', M, 188, 2.7, W, 4, { color: C.pale }),
  ] });
  return { pages, deva, iast, roman, title };
}

// --- shaping, layout and the PDF -----------------------------------------------------------------
function render(book) {
  // everything to shape: whole texts, and each word of a paragraph
  const jobs = new Map();
  const want = (text, font) => { const k = font + '\u0000' + text; if (!jobs.has(k)) jobs.set(k, { text, font }); return k; };
  for (const p of book.pages) for (const it of p.items) {
    if (it.t === 'text') it.key = want(it.text, it.font);
    if (it.t === 'para') { it.words = it.text.split(/\s+/).filter(Boolean).map(w => want(w, it.font)); it.space = want('a a', it.font); it.aa = want('aa', it.font); }
  }
  const keys = [...jobs.keys()];
  const shaped = X.shape(keys.map(k => ({ ...jobs.get(k), fallback: X.DEVA_FONT })));
  if (!shaped) throw error('The name book needs the Lipi font tools (HarfBuzz). Double-click "Lipi - Install font tools".', 409);
  const S = Object.fromEntries(keys.map((k, i) => [k, shaped[i]]));
  let missing = 0;
  const pagesOps = book.pages.map(p => {
    const H = PH * X.MM, ops = [];
    const rgb = c => [1, 3, 5].map(j => (parseInt(c.slice(j, j + 2), 16) / 255).toFixed(3)).join(' ');
    const pt = v => (v * X.MM).toFixed(3);
    ops.push(`${rgb(p.bg || C.paper)} rg 0 0 ${pt(PW)} ${pt(PH)} re f`);
    const draw = (s, x, base, k, color, stroke) => {
      missing += s.missing || 0;
      ops.push(stroke ? `${rgb(stroke[0])} RG ${pt(stroke[1])} w 1 j` : `${rgb(color)} rg`);
      for (const g of s.glyphs) {
        const tf = (gx, gy) => [(x + (g.x + gx) * k) * X.MM, H - (base - (g.y + gy) * k) * X.MM];
        ops.push(X.pathToPdf(g.d, tf) + (stroke ? '\nS' : '\nf'));
      }
    };
    for (const it of p.items) {
      if (it.t === 'rect') ops.push(`${it.fill ? rgb(it.fill) + ' rg ' : ''}${it.stroke ? rgb(it.stroke) + ' RG 0.6 w ' : ''}${pt(it.x)} ${pt(PH - it.y - it.h)} ${pt(it.w)} ${pt(it.h)} re ${it.fill && it.stroke ? 'B' : it.fill ? 'f' : 'S'}`);
      if (it.t === 'line') ops.push(`${rgb(it.color)} RG ${pt(it.w)} w ${it.dash ? `[${it.dash.map(pt).join(' ')}] 0 d` : '[] 0 d'} ${pt(it.x1)} ${pt(PH - it.y1)} m ${pt(it.x2)} ${pt(PH - it.y2)} l S [] 0 d`);
      if (it.t === 'text') {
        const s = S[it.key]; let k = it.size / s.upm; let w = s.advance * k;
        if (it.maxW && w > it.maxW) { k *= it.maxW / w; w = it.maxW; }
        const x = it.align === 'center' ? it.x - w / 2 : it.align === 'right' ? it.x - w : it.x;
        draw(s, x, it.y, k, it.color, it.stroke);
      }
      if (it.t === 'para') {
        const k = it.size / S[it.words[0]].upm;
        const space = (S[it.space].advance - S[it.aa].advance) * k;
        let x = 0, y = it.y;
        for (const wk of it.words) {
          const s = S[wk], w = s.advance * k;
          if (x > 0 && x + w > it.w) { x = 0; y += it.lh; }
          draw(s, it.x + x, y, k, it.color);
          x += w + space;
        }
      }
    }
    return zlib.deflateSync(Buffer.from(ops.join('\n'), 'latin1'));
  });
  return { pdf: writePdf(pagesOps, book), missing };
}

function writePdf(streams, book) {
  const W = (PW * X.MM).toFixed(3), H = (PH * X.MM).toFixed(3), n = streams.length;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${streams.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`];
  const title = ('Your name in Brahmi - ' + book.roman).replace(/[^\x20-\x7e]/g, '').slice(0, 100);
  objs.push(`<< /Title (${title.replace(/[()\\]/g, '\\$&')}) /Producer (Lipi OS, Maataa Workstation) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
  streams.forEach((st, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${5 + i * 2} 0 R /Resources << >> >>`);
    objs.push(st);
  });
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets = []; let pos = chunks[0].length;
  objs.forEach((o, idx) => {
    offsets.push(pos);
    const body = Buffer.isBuffer(o)
      ? Buffer.concat([Buffer.from(`<< /Length ${o.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), o, Buffer.from('\nendstream', 'latin1')])
      : Buffer.from(o, 'latin1');
    const buf = Buffer.concat([Buffer.from(`${idx + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
    chunks.push(buf); pos += buf.length;
  });
  chunks.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}

/** { text: a name, title: the exhibition, date } -> { body: PDF, filename, pages, devanagari, missing } */
function nameBook(input = {}) {
  const book = plan(input);
  const { pdf, missing } = render(book);
  const slug = book.roman.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'name';
  return { body: pdf, type: 'application/pdf', filename: `lipi-name-book-${slug}.pdf`, pages: book.pages.length, devanagari: book.deva, missing };
}

module.exports = { nameBook, aksharas, _plan: plan };
