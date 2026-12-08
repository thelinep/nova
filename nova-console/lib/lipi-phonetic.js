'use strict';
/* ===========================================================================
 * Everyday Roman spelling -> Devanagari, for names typed at a kiosk ("Asha", "Hemant", "Priya").
 * Not a scholarly scheme (use SLP1 or IAST for that): it reads the spellings people use for
 * Indian names and words, longest match first:
 *   vowels    a aa/A i ee/ii/I u oo/uu/U e ai o au; "ou" as in Gourav = au; "ri" is r + i (Priya)
 *   consonants k kh g gh ch chh j jh ny t th d dh n p ph/f b bh m y r l v/w s sh shh ksh h;
 *             T Th D Dh N (capital, inside a word) are retroflex; x = क्स, q = क़, z = ज़, c = k (except ch)
 * Two consonants in a row join with a halant (Hemant -> हेमन्त); a word ends on its inherent
 * vowel except that a final -a is read long, as in most names (Asha -> आशा, Priya -> प्रिया).
 * Letters are guesses at the sound: the reading is always shown so a person can correct it.
 * Common names are looked up in the name kosh first (lib/lipi-names.json).
 * ========================================================================= */
const V = [ // [spelling, independent vowel, vowel sign]; case is ignored except A I U (long) after the first letter
  ['aa', 'आ', 'ा'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'], ['ou', 'औ', 'ौ'], ['ee', 'ई', 'ी'], ['ii', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['uu', 'ऊ', 'ू'],
  ['a', 'अ', ''], ['i', 'इ', 'ि'], ['u', 'उ', 'ु'], ['e', 'ए', 'े'], ['o', 'ओ', 'ो'],
];
const LONG = { A: ['आ', 'ा'], I: ['ई', 'ी'], U: ['ऊ', 'ू'] };
const C = [ // case is ignored except T D N (retroflex) after the first letter
  ['chh', 'छ'], ['ksh', 'क्ष'], ['shh', 'ष'], ['kh', 'ख'], ['gh', 'घ'], ['ch', 'च'], ['jh', 'झ'], ['ny', 'ञ'], ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'], ['sh', 'श'],
  ['k', 'क'], ['g', 'ग'], ['c', 'क'], ['j', 'ज'], ['t', 'त'], ['d', 'द'], ['n', 'न'], ['p', 'प'], ['f', 'फ़'], ['b', 'ब'], ['m', 'म'],
  ['y', 'य'], ['r', 'र'], ['l', 'ल'], ['v', 'व'], ['w', 'व'], ['s', 'स'], ['h', 'ह'], ['x', 'क्स'], ['q', 'क़'], ['z', 'ज़'],
];
const RETRO = { T: 'ट', D: 'ड', N: 'ण' };
const ASP = { T: 'ठ', D: 'ढ' };
const HALANT = '्';

function word(w) {
  if (w.length > 1 && w === w.toUpperCase()) w = w.toLowerCase();   // NAMES IN CAPITALS: case means nothing
  const out = []; let i = 0, prev = null;   // prev: 'c' after a consonant, 'v' after a vowel, null at the start
  const lw = w.toLowerCase();
  while (i < w.length) {
    const ch = w[i];
    if (i > 0 && LONG[ch]) { out.push(prev === 'c' ? LONG[ch][1] : LONG[ch][0]); i++; prev = 'v'; continue; }
    if (i > 0 && RETRO[ch]) {   // Th Dh: aspirated retroflex
      const asp = w[i + 1] === 'h' && ASP[ch];
      if (prev === 'c') out.push(HALANT); out.push(asp || RETRO[ch]); i += asp ? 2 : 1; prev = 'c'; continue;
    }
    const v = V.find(([k]) => lw.startsWith(k, i));
    const c = C.find(([k]) => lw.startsWith(k, i));
    if (v && (!c || v[0].length >= c[0].length)) {
      const end = i + v[0].length === w.length;
      if (prev === 'v' && /[iI]$|ee$|ii$/.test(w.slice(0, i))) out.push('य');   // Maria -> मरिया: a glide after i
      const after = prev === 'c' || (prev === 'v' && /[iI]$|ee$|ii$/.test(w.slice(0, i)));
      if (after) out.push(v[0] === 'a' && end && w.length > 2 ? 'ा' : v[2]); else out.push(v[1]);
      i += v[0].length; prev = 'v'; continue;
    }
    if (c) { if (prev === 'c') out.push(HALANT); out.push(c[1]); i += c[0].length; prev = 'c'; continue; }
    out.push(ch); i++; prev = null;
  }
  return out.join('');
}

// The name kosh (lib/lipi-names.json, built by tools/build-lipi-names.py): the usual spelling of
// common names, which rules cannot guess (Krishna -> कृष्ण, Lakshmi -> लक्ष्मी). Looked up first.
let names = null;
function nameKosh() {
  if (!names) {
    names = new Map();
    try {
      const d = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, 'lipi-names.json'), 'utf8'));
      for (const n of d.names) for (const r of n.roman) names.set(r, n.deva);
    } catch (_) { /* no kosh: rules only */ }
  }
  return names;
}
const known = w => nameKosh().get(w.toLowerCase()) || null;

/** Roman text -> Devanagari, word by word; anything not Latin is kept as it is. */
function toDevanagari(text) {
  return String(text || '').split(/([A-Za-z]+)/).map(part => (/^[A-Za-z]+$/.test(part) ? (known(part) || word(part)) : part)).join('').normalize('NFC');
}

/** Each Latin word of the text and where its spelling came from: the name kosh or the rules. */
function explain(text) {
  return (String(text || '').match(/[A-Za-z]+/g) || []).map(w => ({ word: w, deva: known(w) || word(w), from: known(w) ? 'kosh' : 'rules' }));
}

module.exports = { toDevanagari, explain, word, known };
