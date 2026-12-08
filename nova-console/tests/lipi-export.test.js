'use strict';
// Lipi OS export: print-ready SVG and PDF with every letter as an outline (lib/lipi-export.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const x = require('../lib/lipi-export');

const outlines = x.status().outlines;
const why = 'needs Python with fontTools, brotli and uharfbuzz (Lipi font tools)';

test('only scripts with a font shipped by Maataa can be exported; inputs are bounded', () => {
  assert.throws(() => x.exportFile({ text: 'आशा', codes: ['Tutg'] }), /no font shipped/);
  assert.throws(() => x.exportFile({ text: '' }), /Type some text/);
  assert.throws(() => x.exportFile({ text: 'क'.repeat(201) }), /at most 200/);
  assert.throws(() => x.exportFile({ text: 'आशा', format: 'docx' }), /SVG or PDF/);
  for (const c of ['Brah+', 'Brah+Gupt', 'Brah-Taml', 'Khar', 'Gran', 'Beng', 'Guru', 'Gujr', 'Orya', 'Telu', 'Knda', 'Mlym']) assert.ok(x.FONT_FILES[c], c);
});

test('SVG paths become PDF path operators; quadratic curves become cubic', () => {
  const id = (a, b) => [a, b];
  assert.equal(x.pathToPdf('M0 0L10 0V10H0Z', id), '0 0 m\n10 0 l\n10 10 l\n0 10 l\nh');
  assert.equal(x.pathToPdf('M0 0Q30 30 60 0Z', id), '0 0 m\n20 20 40 20 60 0 c\nh');
});

test('SVG export: outlines, sized in millimetres, nothing that needs a font', { skip: !outlines && why }, () => {
  const r = x.exportFile({ text: 'धम्म', codes: ['Brah+', 'Brah+Gupt', 'Brah-Taml', 'Khar'], format: 'svg', page: 'A4', title: 'Lipi' });
  const s = r.body.toString();
  assert.equal(r.outlines, true);
  assert.match(s, /^<\?xml/); assert.match(s, /width="210mm" height="297mm"/, 'four scripts: portrait A4');
  assert.ok((s.match(/<path /g) || []).length > 10);
  assert.doesNotMatch(s, /<text|@font-face/);
  for (const c of ['Brah+', 'Brah+Gupt', 'Brah-Taml', 'Khar']) assert.ok(s.includes(`data-row="script ${c}"`), c);
});

test('PDF export: a valid single page whose cross-reference table points at every object', { skip: !outlines && why }, () => {
  const r = x.exportFile({ text: 'तमिऴ्', codes: ['Brah-Taml'], format: 'pdf', page: 'A3', orientation: 'landscape' });
  const b = r.body, s = b.toString('latin1');
  assert.equal(s.slice(0, 8), '%PDF-1.4'); assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/MediaBox \[0 0 1190\.551 841\.89\]/, 'A3 landscape in points');
  const start = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.equal(s.slice(start, start + 4), 'xref');
  const offs = [...s.slice(start).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]));
  offs.forEach((o, i) => assert.equal(s.slice(o, o + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`, 'object ' + (i + 1)));
});

test('page "fit" wraps the text with the margin; long lines are scaled to the page width', { skip: !outlines && why }, () => {
  const fit = x.exportFile({ text: 'आशा', codes: ['Brah+'], format: 'svg', page: 'fit', margin: 5, roman: false });
  assert.ok(fit.page.width < 100 && fit.page.height < 100, JSON.stringify(fit.page));
  const long = x.exportFile({ text: 'देवानं पियेन पियदसिना राजा एवं आह', codes: ['Brah+'], format: 'svg', page: 'A4', orientation: 'landscape', size: 200 });
  const xs = [...long.body.toString().matchAll(/translate\(([\d.]+) /g)].map(m => Number(m[1]));
  assert.ok(Math.min(...xs) >= 14 && Math.max(...xs) <= 297 - 14, 'inside the margins');
});

test('the kiosk page is shipped, offline, and asks for the export fonts and phonetic reading', () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'lipi-kiosk.html'), 'utf8');
  assert.doesNotMatch(html, /https?:\/\/(?!127\.0\.0\.1)/, 'no internet addresses');
  assert.match(html, /\/api\/lipi\/export/); assert.match(html, /phonetic: true/);
  const st = x.status();
  for (const c of Object.keys(x.FONT_FILES)) assert.ok(st.fonts[c] && fs.existsSync(path.join(__dirname, '..', 'public', st.fonts[c])), c + ' font is served');
});

test('letters kept in Devanagari are drawn by the Devanagari fallback in outlined files, not as empty boxes', { skip: !outlines && why }, () => {
  const { spawnSync } = require('node:child_process'), path = require('node:path');
  const font = f => path.join(__dirname, '..', 'public', 'fonts', 'lipi', f + '.woff2');
  const items = [{ text: 'ष्𑚔𑚶𑚤', font: font('noto-sans-takri-takri-400-normal'), fallback: font('noto-sans-devanagari-devanagari-400-normal') },
                 { text: 'ष्𑚔𑚶𑚤', font: font('noto-sans-takri-takri-400-normal') }];
  const r = spawnSync(x.status().python, [path.join(__dirname, '..', 'tools', 'lipi-shape.py')], { input: JSON.stringify({ items }), encoding: 'utf8' });
  const [withFb, without] = JSON.parse(r.stdout).items;
  assert.equal(withFb.missing, 0, 'every glyph drawn');
  assert.ok(without.missing > 0, 'without the fallback the Takri font has no ष');
  const takri = x.exportFile({ text: 'राष्ट्र', codes: ['Takr'], format: 'svg', page: 'A4' });
  assert.deepEqual(takri.missing, ['ष']);
});

test('the name book: eight A5 pages of outlines, every letter drawn', { skip: !outlines && why }, () => {
  const nb = require('../lib/lipi-namebook');
  assert.deepEqual(nb.aksharas('कृष्ण').map(a => a.deva), ['कृ', 'ष्ण']);
  const r = nb.nameBook({ text: 'Krishna', title: 'Test Fair', date: '2026-12-08' });
  const s = r.body.toString('latin1');
  assert.equal(r.devanagari, 'कृष्ण', 'the name kosh spells it'); assert.equal(r.pages, 8); assert.equal(r.missing, 0, 'no empty glyph boxes');
  assert.equal(s.slice(0, 8), '%PDF-1.4'); assert.match(s, /\/Count 8/); assert.equal((s.match(/\/MediaBox \[0 0 419\.528 595\.276\]/g) || []).length, 8, 'A5 pages');
  const start = Number(/startxref\n(\d+)/.exec(s)[1]); assert.equal(s.slice(start, start + 4), 'xref');
  assert.throws(() => nb.nameBook({ text: '' }), /Type a name/);
  assert.throws(() => nb.nameBook({ text: 'x'.repeat(41) }), /at most 40/);
  assert.equal(require('../lib/lipi-scripts').convert('फ़ातिमा', { scripts: ['Brah'] }).iast, 'fātimā', 'nukta letters romanise as ISO 15919');
});
