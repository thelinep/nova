'use strict';
// Halant display: Maataa's conjunct fonts are shipped and served, and "show halant" inserts
// a zero-width non-joiner after a virama that would otherwise join two letters.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const lipi = require('../lib/lipi-scripts');

const ZWNJ = '‌';

test('the Maataa conjunct fonts are present, WOFF2 and renamed', () => {
  for (const slug of ['brahmi', 'sharada', 'dives-akuru', 'kharoshthi']) {
    const buf = fs.readFileSync(path.join(__dirname, '..', 'public', 'fonts', 'lipi', `maataa-lipi-${slug}.woff2`));
    assert.equal(buf.subarray(0, 4).toString('latin1'), 'wOF2', slug + ' is WOFF2');
    assert.ok(buf.length > 10000 && buf.length < 400000, slug + ' size');
  }
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'fonts', 'lipi', 'OFL-LICENSE.txt')), 'the OFL travels with the fonts');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'tools', 'build-lipi-conjunct-fonts.py')), 'the fonts can be rebuilt');
});

test('joined by default: a Brahmi conjunct is virama + consonant with nothing between', () => {
  const t = lipi.fromDeva('धर्म', 'Brah').text;
  assert.equal(t, '\u{11025}\u{1102D}\u{11046}\u{1102B}');
  assert.ok(!t.includes(ZWNJ));
});

test('visible halant: ZWNJ after a virama before a letter, not at the end of a word', () => {
  const t = lipi.fromDeva('धर्म त्', 'Brah', { halant: 'visible' }).text;
  assert.equal(t, '\u{11025}\u{1102D}\u{11046}' + ZWNJ + '\u{1102B} \u{11022}\u{11046}');
  const kawi = lipi.fromDeva('धर्म', 'Kawi', { halant: 'visible' }).text;
  assert.ok(!kawi.includes('\u{11F42}') && kawi.includes('\u{11F41}' + ZWNJ), 'Kawi uses its killer, not the conjoiner');
  const conv = lipi.convert('क्त', { scripts: ['Shrd', 'Khar'], halant: 'visible' });
  assert.equal(conv.halant, 'visible');
  for (const r of conv.results) assert.ok(r.text.includes(ZWNJ), r.code + ' shows its halant');
});

test('Brahmi and Brahmi+ hold the same text and differ only in font', () => {
  assert.equal(lipi.fromDeva('धर्म', 'Brah+').text, lipi.fromDeva('धर्म', 'Brah').text);
  const r = lipi.convert('धर्म', { scripts: ['Brah', 'Brah+'] }).results;
  assert.equal(r[0].text, r[1].text); assert.equal(r[1].label, 'Brahmi+');
  assert.equal(lipi.fromDeva('क्त', 'Brah+', { halant: 'visible' }).text, '\u{11013}\u{11046}\u200C\u{11022}');
});

test('every script reports how its halant shows', () => {
  const list = lipi.list();
  for (const s of list) assert.ok(['stacked', 'partial', 'visible'].includes(s.halant), s.code);
  const by = Object.fromEntries(list.map(s => [s.code, s.halant]));
  assert.equal(by.Brah, 'visible'); assert.equal(by['Brah+'], 'stacked'); assert.equal(by.Takr, 'visible'); assert.equal(by.Khar, 'stacked');
  assert.equal(lipi.viramaOf('Brah'), '\u{11046}');
});

test('Brahmi+ era styles: same text as Brahmi, listed for Convert, own fonts, kept off the letters board', () => {
  const eras = lipi.BRAHMI_ERAS;
  assert.deepEqual(eras.map(e => e.code), ['Brah+Kush', 'Brah+Gupt', 'Brah+Turk']);
  const list = lipi.list(), codes = list.map(s => s.code);
  assert.deepEqual(codes.slice(codes.indexOf('Brah+'), codes.indexOf('Brah+') + 4), ['Brah+', 'Brah+Kush', 'Brah+Gupt', 'Brah+Turk'], 'eras sit right after Brahmi+');
  for (const e of eras) {
    assert.equal(lipi.fromDeva('धर्म', e.code).text, lipi.fromDeva('धर्म', 'Brah').text, e.code + ' writes the same characters');
    assert.equal(lipi.fromDeva('क्त', e.code, { halant: 'visible' }).text, '\u{11013}\u{11046}‌\u{11022}');
    const row = list.find(s => s.code === e.code);
    assert.equal(row.halant, 'stacked'); assert.match(row.note, /not redrawn from inscriptions/);
    const file = path.join(__dirname, '..', 'public', 'fonts', 'lipi', e.file + '.woff2');
    assert.ok(fs.existsSync(file), e.file + ' is shipped');
    assert.equal(fs.readFileSync(file).subarray(0, 4).toString('latin1'), 'wOF2');
  }
  const conv = lipi.convert('धर्म', { scripts: ['Brah+', 'Brah+Gupt'] }).results;
  assert.equal(conv.length, 2);
  const board = require('../lib/lipi-letters').board();
  assert.ok(!board.scripts.some(s => /^Brah\+(Kush|Gupt|Turk)$/.test(s.code)), 'era styles are not script columns of the letters board');
  assert.ok(board.letters.every(l => !Object.keys(l.renders).some(c => /^Brah\+(Kush|Gupt|Turk)$/.test(c))), 'nor renders of their own: the same Brahmi text');
  assert.deepEqual(board.letters.find(l => l.char === 'क').ages.filter(a => a.ruled).map(a => a.code), ['Brah+Kush', 'Brah+Gupt', 'Brah+Turk'], 'they appear only in the through-the-ages strip, marked as made by rule');
});

test('the shipped page knows a font for every Brahmi+ era', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'lipi-os.js'), 'utf8');
  for (const e of lipi.BRAHMI_ERAS) { assert.ok(page.includes(`'${e.code}': '${e.file}'`), e.code + ' font file'); assert.ok(page.includes(e.font), e.code + ' family'); }
});

test('Tamil-Brahmi: own letters for ழ ற ன ள and short e/o, the puḷḷi instead of stacking, Tamil or Devanagari input', () => {
  const tb = (t) => lipi.convert(t, { scripts: ['Brah-Taml'] }).results[0];
  assert.equal(tb('தமிழ்').text, '\u{11022}\u{1102B}\u{1103A}\u{11035}\u{11070}');
  assert.equal(tb('தம்ம').text, '\u{11022}\u{1102B}\u{11070}\u{1102B}', 'clusters in a row with the puḷḷi, not stacked');
  assert.equal(tb('கொற்றன்').text, '\u{11013}\u{11074}\u{11036}\u{11070}\u{11036}\u{11037}\u{11070}');
  assert.equal(tb('எழுத்து').text, '\u{11071}\u{11035}\u{1103C}\u{11022}\u{11070}\u{11022}\u{1103C}');
  assert.equal(tb('तमिऴ्').text, tb('தமிழ்').text, 'Devanagari with ऴ gives the same as Tamil');
  assert.deepEqual(tb('தமிழ்').missing, []);
  assert.equal(lipi.convert('𑀢𑀫𑀺𑀵𑁰', { scripts: ['Deva'] }).devanagari, 'तमिऴ्', 'Tamil-Brahmi reads back');
  const row = lipi.list().find(s => s.code === 'Brah-Taml');
  assert.equal(row.halant, 'visible'); assert.match(row.note, /puḷḷi/);
  const font = path.join(__dirname, '..', 'public', 'fonts', 'lipi', 'maataa-lipi-brahmi-tamil.woff2');
  assert.equal(fs.readFileSync(font).subarray(0, 4).toString('latin1'), 'wOF2');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'public', 'lipi-os.js'), 'utf8').includes("'Brah-Taml': 'maataa-lipi-brahmi-tamil'"));
});
