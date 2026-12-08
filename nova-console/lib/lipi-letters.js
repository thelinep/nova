'use strict';
/**
 * Lipi OS letters board: every Devanagari character Lipi OS converts, grouped on boards
 * (vowels, vowel signs, the five vargas, semivowels, sibilants, signs, nukta and regional
 * letters, digits, punctuation), with its grammar, a recorded sound, the scripts that write
 * it and further reading. Data: lib/lipi-letters.json (tools/build-lipi-letters.py);
 * sounds: public/lipi-sounds/ (tools/render-lipi-letter-sounds.py).
 */
const fs = require('node:fs');
const path = require('node:path');
const lipiScripts = require('./lipi-scripts');

let cache = null;
function load() {
  if (cache) return cache;
  cache = JSON.parse(fs.readFileSync(path.join(__dirname, 'lipi-letters.json'), 'utf8'));
  return cache;
}

// The letter through the ages: one simplified line of descent, oldest first. Kushan, Gupta and
// Turkestani are Maataa styles made by rule from one Brahmi font (not traced from inscriptions).
const AGES = [
  ['Brah+', 'Ashokan Brahmi', 'Maurya, 3rd c. BCE', false],
  ['Brah-Taml', 'Tamil-Brahmi', 'south, from c. 2nd c. BCE', false],
  ['Brah+Kush', 'Kushan Brahmi', '1st–3rd c. CE', true],
  ['Brah+Gupt', 'Gupta Brahmi', '4th–6th c. CE', true],
  ['Brah+Turk', 'Turkestani Brahmi', 'Central Asia, 5th–9th c. CE', true],
  ['Sidd', 'Siddham', 'from c. 6th c. CE', false],
  ['Shrd', 'Sharada', 'Kashmir, from c. 8th c. CE', false],
  ['Deva', 'Devanagari', 'today', false],
];

// The conjunct board: the four special letters of the Hindi alphabet, then common clusters.
const CONJUNCTS = ['क्ष', 'त्र', 'ज्ञ', 'श्र', 'द्ध', 'द्य', 'द्व', 'ह्म', 'ह्य', 'ङ्ग', 'ञ्च', 'ट्ट', 'त्त', 'ष्ट्र', 'स्त्र', 'क्र', 'प्र', 'र्य', 'र्म', 'कृ', 'श्री', 'क्ष्म'];
const CONJ_BOARD = 'संयुक्ताक्षर · Conjuncts';
const SPECIAL = { 'क्ष': 'one of the four special letters of the Hindi alphabet', 'त्र': 'one of the four special letters of the Hindi alphabet', 'ज्ञ': 'one of the four special letters of the Hindi alphabet; said gya in Hindi, jña in Sanskrit', 'श्र': 'one of the four special letters of the Hindi alphabet' };

const TAMIL_B = 'Brah-Taml';
function rendersFor(sample, writes) {
  const renders = { Deva: sample };
  for (const code of writes) {
    const r = lipiScripts.fromDeva(sample, code);
    renders[code] = r.missing.length ? null : r.text;
  }
  return renders;
}
const agesOf = renders => AGES.map(([code, label, era, ruled]) => {
  const text = code === 'Deva' ? renders.Deva : /^Brah\+/.test(code) ? renders['Brah+'] : renders[code];
  return text ? { code, label, era, ruled, text } : null;
}).filter(Boolean);

/** The whole board, each letter with its sample written in every script that can write it. */
function board() {
  const d = load();
  // era styles are shown in each letter's "through the ages" strip; Tamil-Brahmi is a script of its own here
  const scripts = lipiScripts.list().filter(s => s.code !== 'Deva' && s.code !== 'Khar' && (!s.era || s.code === TAMIL_B));
  const letters = d.letters.map(l => {
    const base = l.scripts.writes.includes('Brah') ? [...l.scripts.writes, 'Brah+'] : [...l.scripts.writes];
    // Tamil-Brahmi writes ḻa, ṟa, ṉa (OLD TAMIL letters in the Brahmi block) that plain Brahmi lacks
    const tb = lipiScripts.fromDeva(l.sample, TAMIL_B);
    if (!tb.missing.length && l.type !== 'digit' && l.type !== 'punctuation') base.push(TAMIL_B);
    const renders = rendersFor(l.sample, base);
    const writes = base.filter(c => renders[c]);
    const lacks = [...l.scripts.lacks, ...(l.scripts.lacks.includes('Brah') ? ['Brah+'] : [])].filter(c => !writes.includes(c));
    if (!writes.includes(TAMIL_B)) lacks.push(TAMIL_B);
    return { ...l, scripts: { writes, lacks }, renders, ages: agesOf(renders) };
  });
  const codes = scripts.map(s => s.code).concat('Brah+');
  const conjuncts = CONJUNCTS.map(c => {
    const out = lipiScripts.convert(c, { scripts: codes.filter(x => x !== 'Brah+' && x !== TAMIL_B).concat(['Brah+', TAMIL_B]) });
    const renders = { Deva: c };
    for (const r of out.results) renders[r.code] = r.missing.length ? null : r.text;
    const writes = Object.keys(renders).filter(k => k !== 'Deva' && renders[k]);
    const parts = [...c].filter(ch => /[\u0915-\u0939]/.test(ch));
    return {
      char: c, sample: c, board: CONJ_BOARD, type: 'conjunct', name: 'Conjunct ' + out.iast, hi: parts.join(' + '), iast: out.iast,
      codepoint: [...c].map(ch => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' '),
      unicodeName: 'a cluster of ' + [...c].length + ' characters', grammar: {}, sound: { file: null },
      used: SPECIAL[c] ? SPECIAL[c] : 'Sanskrit and Hindi words', note: 'Each script joins these letters its own way: stacked, side by side, or with a visible virama (Tamil-Brahmi).',
      scripts: { writes, lacks: codes.filter(x => !writes.includes(x)) }, renders, ages: agesOf(renders), resources: [],
    };
  });
  const all = letters.concat(conjuncts);
  return {
    format: d.format, boards: [...d.boards, CONJ_BOARD], regions: d.regions, sources: d.sources,
    scripts: scripts.map(s => ({ code: s.code, label: s.label, hi: s.hi, region: d.regions[s.sameAs || s.code] || (s.code === TAMIL_B ? 'Tamil Nadu' : '') })),
    counts: { letters: letters.length, conjuncts: conjuncts.length, withSound: letters.filter(l => l.sound.file).length, boards: d.boards.length + 1 },
    letters: all,
  };
}

/** One letter by its character (or by U+XXXX code point). */
function letter(key) {
  const k = String(key || '');
  const cp = /^u\+?([0-9a-f]{4,5})$/i.exec(k);
  const ch = cp ? String.fromCodePoint(parseInt(cp[1], 16)) : k.normalize('NFC');
  const found = board().letters.find(l => l.char === ch || l.char === k);
  if (!found) throw Object.assign(new Error('Lipi OS has no letter ' + k + '.'), { statusCode: 404 });
  return found;
}

module.exports = { board, letter, _reset: () => { cache = null; } };
