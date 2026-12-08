/* ===========================================================================
 * Lipi OS script engine: Devanagari <-> 20+ Brahmic scripts
 *
 * The tables (lib/lipi-scripts.json) are generated from Unicode character
 * names by tools/build-lipi-scripts.py, so a letter maps only where Unicode
 * itself gives the same letter in the other script. Anything without a
 * counterpart stays in Devanagari and is reported, never guessed.
 *
 * Kharoshthi keeps Guru's convention from lib/panini.js (ai/au as e/o plus
 * the length mark). Hindi text can optionally be respelled the way it is
 * pronounced (dropped inherent vowels marked with a virama) before it is
 * written in a historical script; this is a heuristic and is labelled so.
 * ========================================================================= */
const fs = require('node:fs');
const path = require('node:path');
const panini = require('./panini');
const slp1 = require('./slp1');

let data = null, reverse = null;
function load() {
  if (!data) data = JSON.parse(fs.readFileSync(path.join(__dirname, 'lipi-scripts.json'), 'utf8'));
  return data;
}

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const DEVA = /[\u{0900}-\u{097f}]/u;
// Devanagari signs that sit on a letter: candrabindu, anusvara, visarga, nukta, vowel signs, virama, stress marks.
const DEVA_SIGN = /[\u{0900}-\u{0903}\u{093a}-\u{094f}\u{0951}-\u{0957}\u{0962}\u{0963}]/u;
const isDevaConsonant = ch => /[\u{0915}-\u{0939}\u{0958}-\u{095f}\u{0978}-\u{097f}]/u.test(ch);
const isDevaVowelSign = ch => /[\u{093e}-\u{094c}\u{0962}\u{0963}]/u.test(ch);
const isDevaModifier = ch => /[\u{0900}-\u{0903}]/u.test(ch);
const isDevaIndependentVowel = ch => /[\u{0904}-\u{0914}]/u.test(ch);
const VIRAMA = '\u{094d}', NUKTA = '\u{093c}';
const KAWI_CONJOINER = '\u{11F42}';
const ZWNJ = '\u{200C}';

/**
 * How each script's halant (virama) shows with the fonts Maataa ships. "stacked": a virama
 * between consonants forms a conjunct; "partial": the font forms only some conjuncts and shows
 * a visible halant elsewhere; "visible": the halant is drawn (by script convention, or because
 * no font forms conjuncts yet). Measured with HarfBuzz on the shipped fonts (tools/build-lipi-conjunct-fonts.py).
 */
/**
 * Brahmi+ era styles (tools/build-lipi-era-fonts.py): the same Brahmi text and the same stacked
 * conjuncts, drawn in a style of a later period. Made by rules applied to every letter (head marks,
 * slant), not redrawn letter by letter from inscriptions.
 */
const BRAHMI_ERAS = [
  { code: 'Brah+Kush', label: 'Brahmi+ · Kushan', hi: 'ब्राह्मी+ · कुषाण', era: '1st–3rd century CE', font: 'Maataa Lipi Brahmi Kushan', file: 'maataa-lipi-brahmi-kushan', note: 'Brahmi+ with the small wedge (head mark) Kushan carvers put on the top of each stroke.' },
  { code: 'Brah+Gupt', label: 'Brahmi+ · Gupta', hi: 'ब्राह्मी+ · गुप्त', era: '4th–6th century CE', font: 'Maataa Lipi Brahmi Gupta', file: 'maataa-lipi-brahmi-gupta', note: 'Brahmi+ with the flat head bar (box-head) of Gupta inscriptions.' },
  { code: 'Brah+Turk', label: 'Brahmi+ · Turkestani', hi: 'ब्राह्मी+ · तुर्किस्तानी', era: '5th–9th century CE', font: 'Maataa Lipi Brahmi Turkestani', file: 'maataa-lipi-brahmi-turkestani', note: 'Brahmi+ slanted forward with head marks, as in the Central Asian (Kizil, Tumshuq) manuscripts.' },
];
/**
 * Tamil-Brahmi (Old Tamil Brahmi, about 3rd century BCE to 4th century CE): Brahmi with the letters
 * Tamil needs and none it does not stack. Unicode 14 encodes it in the Brahmi block:
 *   ழ 𑀵 (LLLA)  ற 𑀶 (RRA)  ன 𑀷 (NNNA)  ள 𑀴 (LLA)
 *   short e / o: letters 𑁱 𑁲, signs 𑁳 𑁴 (Tamil எ ஒ ெ ொ; Devanagari ऎ ऒ ॆ ॊ)
 *   puḷḷi 𑁰 (OLD TAMIL VIRAMA): the dot that marks a consonant without its vowel.
 * Clusters are written in a row with the puḷḷi, never stacked: தம்ம -> 𑀢𑀫𑁰𑀫. This follows the
 * later inscriptions that mark the puḷḷi (the "TB-III" convention); the earlier ones leave it out
 * and give the bare letter different readings, which a converter cannot know.
 */
const TAMIL_BRAHMI = {
  code: 'Brah-Taml', label: 'Tamil-Brahmi', hi: 'तमिऴ्-ब्राह्मी', era: 'about 3rd century BCE – 4th century CE', font: 'Maataa Lipi Tamil Brahmi', file: 'maataa-lipi-brahmi-tamil',
  note: 'Old Tamil Brahmi: ழ ற ன ள and short e/o have their own letters; a consonant without its vowel takes the puḷḷi dot, and clusters are written in a row, not stacked. Type Tamil or Devanagari (ऴ ऱ ऩ ॆ ॊ for ழ ற ன ெ ொ).',
};
const TB_SPECIAL = {
  'ऴ': '\u{11035}', 'ऱ': '\u{11036}', 'ऩ': '\u{11037}',
  'ऎ': '\u{11071}', 'ऒ': '\u{11072}', 'ॆ': '\u{11073}', 'ॊ': '\u{11074}', '्': '\u{11070}',
};
/** Tamil script -> Devanagari, keeping what Tamil distinguishes (ழ ற ன, short e/o). */
const TAMIL_TO_DEVA = {
  'அ': 'अ', 'ஆ': 'आ', 'இ': 'इ', 'ஈ': 'ई', 'உ': 'उ', 'ஊ': 'ऊ', 'எ': 'ऎ', 'ஏ': 'ए', 'ஐ': 'ऐ', 'ஒ': 'ऒ', 'ஓ': 'ओ', 'ஔ': 'औ',
  'க': 'क', 'ங': 'ङ', 'ச': 'च', 'ஞ': 'ञ', 'ட': 'ट', 'ண': 'ण', 'த': 'त', 'ந': 'न', 'ப': 'प', 'ம': 'म', 'ய': 'य', 'ர': 'र', 'ல': 'ल', 'வ': 'व',
  'ழ': 'ऴ', 'ள': 'ळ', 'ற': 'ऱ', 'ன': 'ऩ', 'ஜ': 'ज', 'ஶ': 'श', 'ஷ': 'ष', 'ஸ': 'स', 'ஹ': 'ह',
  'ா': 'ा', 'ி': 'ि', 'ீ': 'ी', 'ு': 'ु', 'ூ': 'ू', 'ெ': 'ॆ', 'ே': 'े', 'ை': 'ै', 'ொ': 'ॊ', 'ோ': 'ो', 'ௌ': 'ौ', '்': '्', 'ஂ': 'ं', 'ஃ': 'ः',
  '௦': '०', '௧': '१', '௨': '२', '௩': '३', '௪': '४', '௫': '५', '௬': '६', '௭': '७', '௮': '८', '௯': '९',
};
/** Reading Tamil-Brahmi's own characters back into Devanagari. */
const TB_TO_DEVA = Object.fromEntries(Object.entries(TB_SPECIAL).map(([d, b]) => [b, d]));

/** Brahmi+ and its era styles write the same characters as Brahmi; only the font differs. */
const isBrahmiView = code => typeof code === 'string' && code.startsWith('Brah+');

const HALANT = {
  Brah: ['visible', 'Noto Sans Brahmi draws every virama as a bar. Brahmi+ shows the same text with stacked conjuncts.'],
  'Brah+': ['stacked', 'Maataa Lipi Brahmi: the same Brahmi text, with the stacked conjuncts Noto Sans Brahmi lacks.'],
  'Brah-Taml': ['visible', 'Tamil-Brahmi marks a consonant without its vowel with the puḷḷi dot and writes clusters in a row, as the inscriptions do.'],
  ...Object.fromEntries(BRAHMI_ERAS.map(e => [e.code, ['stacked', e.font + ': Brahmi+ conjuncts in the ' + e.label.split(' · ')[1] + ' style.']])),
  Shrd: ['stacked', 'Maataa Lipi Sharada stacks the conjuncts Noto Sans Sharada leaves open.'],
  Diak: ['stacked', 'Maataa Lipi Dives Akuru stacks the conjuncts Noto Serif Dives Akuru leaves open.'],
  Khar: ['stacked', 'Maataa Lipi Kharoshthi keeps the clusters Noto Sans Kharoshthi draws and stacks the rest (F9).'],
  Takr: ['visible', 'Takri is usually written with a visible halant.'],
  Dogr: ['visible', 'Noto Serif Dogra forms no conjuncts; the halant is shown.'],
  Sind: ['visible', 'Khudawadi does not form conjuncts; the halant is shown.'],
};
const halantOf = code => (HALANT[code] || ['stacked', ''])[0];
/** The virama a script writes, from its table. */
const viramaOf = code => code === 'Brah-Taml' ? '\u{11070}' : isBrahmiView(code) ? viramaOf('Brah') : code === 'Khar' ? '\u{10A3F}' : code === 'Deva' ? VIRAMA : (load().scripts[code] || { map: {} }).map[VIRAMA];

/** Kharoshthi has no generated table: measure it against the same core letters as the other scripts. */
let kharCov = null;
function kharCoverage() {
  if (kharCov) return kharCov;
  const core = [...load().core], missing = core.filter(ch => fromDevaJoined(ch, 'Khar').missing.length);
  return (kharCov = { coverage: Math.round((core.length - missing.length) / core.length * 1000) / 1000, missing });
}

/** Every script Lipi can write, in display order. */
function list() {
  const d = load();
  const out = [{ code: 'Deva', label: 'Devanagari', hi: 'देवनागरी', direction: 'ltr', coverage: 1, missing: [], note: 'The source script for conversion.', halant: 'stacked', halantNote: '' }];
  const kh = kharCoverage();
  out.push({ code: 'Khar', label: 'Kharoshthi', hi: 'खरोष्ठी', direction: 'rtl', coverage: kh.coverage, missing: kh.missing, note: 'Right to left. ai and au are written as e and o with the length mark (Guru convention).', halant: halantOf('Khar'), halantNote: HALANT.Khar[1] });
  for (const s of Object.values(d.scripts).sort((a, b) => a.order - b.order)) {
    out.push({ code: s.code, label: s.label, hi: s.hi, direction: s.direction, coverage: s.coverage, missing: s.missing, note: s.note, halant: halantOf(s.code), halantNote: (HALANT[s.code] || [])[1] || '' });
    // Brahmi+ is a second view of the same Brahmi text: identical characters, drawn with stacked conjuncts.
    if (s.code === 'Brah') out.push({ code: 'Brah+', label: 'Brahmi+', hi: 'ब्राह्मी+', direction: s.direction, coverage: s.coverage, missing: s.missing, note: 'Same Brahmi text as Brahmi, drawn with stacked conjuncts (Maataa Lipi Brahmi).', halant: halantOf('Brah+'), halantNote: HALANT['Brah+'][1], sameAs: 'Brah' });
    if (s.code === 'Brah') for (const e of BRAHMI_ERAS) out.push({ code: e.code, label: e.label, hi: e.hi, direction: s.direction, coverage: s.coverage, missing: s.missing, note: e.note + ' ' + e.era + '. A style made by rules, not redrawn from inscriptions.', halant: 'stacked', halantNote: HALANT[e.code][1], sameAs: 'Brah', era: e.era, font: e.font });
    if (s.code === 'Brah') out.push({ ...TAMIL_BRAHMI, direction: s.direction, coverage: 1, missing: [], halant: 'visible', halantNote: HALANT['Brah-Taml'][1], sameAs: null });
  }
  return out;
}

const known = code => code === 'Deva' || code === 'Khar' || code === 'Brah+' || code === 'Brah-Taml' || BRAHMI_ERAS.some(e => e.code === code) || !!load().scripts[code];

/**
 * Shows the halant instead of a conjunct: a zero-width non-joiner after every virama that is
 * followed by a letter (the Unicode way to ask for an explicit virama).
 */
function visibleHalant(text, code) {
  const v = viramaOf(code);
  if (!v) return text;
  const chars = [...text], out = [];
  for (let i = 0; i < chars.length; i++) {
    out.push(chars[i]);
    const next = chars[i + 1] || '';
    if (chars[i] === v && next && next !== ZWNJ && !/[\s\p{P}]/u.test(next)) out.push(ZWNJ);
  }
  return out.join('');
}

/**
 * Devanagari text -> one script. Returns { text, missing: [chars kept in Devanagari] }.
 * opts.halant: 'joined' (default; conjuncts where the script forms them) or 'visible'.
 */
function fromDeva(text, code, opts = {}) {
  const r = fromDevaJoined(text, code);
  if (opts.halant !== 'visible') return r;
  return { ...r, text: visibleHalant(code === 'Kawi' ? r.text.split(KAWI_CONJOINER).join(viramaOf('Kawi')) : r.text, code) };
}

// Writing conventions of today's scripts for a nasal before a consonant (Hindi writes the anusvara: हेमंत).
// Bengali, Odia and Malayalam write the nasal of the consonant's own class, joined: হেমন্ত, ହେମନ୍ତ, ഹേമന്ത.
const NASAL_JOINED = new Set(['Beng', 'Orya', 'Mlym']);
const VARGA_NASAL = {};
[['कखगघङ', 'ङ'], ['चछजझञ', 'ञ'], ['टठडढण', 'ण'], ['तथदधन', 'न'], ['पफबभम', 'म']].forEach(([cs, n]) => { for (const c of cs) VARGA_NASAL[c] = n; });
const nasalJoined = src => src.replace(/\u0902(?=([\u0915-\u092E]))/gu, (m, c) => VARGA_NASAL[c] + VIRAMA);
// Gurmukhi does not join consonants with a virama (except the subjoined ra, ha, va): a doubled
// consonant takes the addak (ਪੱਤਾ), and a nasal before a consonant is the tippi after a consonant or a short
// vowel, the bindi after a long one (ਹੇਮੰਤ, ਸ਼ਾਂਤ).
const GURU_C = '[\u0A15-\u0A39\u0A59-\u0A5E]';
const TIPPI_AFTER = /[\u0A15-\u0A39\u0A59-\u0A5E\u0A3F\u0A41\u0A42\u0A05\u0A07\u0A09\u0A0A]/u;
function gurmukhi(t) {
  t = t.replace(/([\u0A15-\u0A18\u0A1A-\u0A1D\u0A1F-\u0A22\u0A24-\u0A27\u0A2A-\u0A2D\u0A2F-\u0A39\u0A59-\u0A5E])\u0A3C?\u0A4D\1/gu, '\u0A71$1');   // geminate -> addak (a doubled nasal takes the tippi below: ਕੰਮ)
  t = t.replace(new RegExp(`([\u0A19\u0A1E\u0A23\u0A28\u0A2E])\u0A4D(?=[\u0A15-\u0A2E])`, 'gu'), '\u0A02');   // nasal + stop -> nasal sign
  return [...t].map((ch, i, a) => (ch === '\u0A02' && i > 0 && TIPPI_AFTER.test(a[i - 1]) ? '\u0A70' : ch)).join('');
}

function fromDevaJoined(text, code) {
  if (code === 'Brah-Taml') return tamilBrahmi(text);
  if (isBrahmiView(code)) code = 'Brah'; // same characters; only the font differs
  const src = String(text).normalize('NFD');
  if (code === 'Deva') return { text: src.normalize('NFC'), missing: [] };
  if (code === 'Khar') {
    // Guru's Kharoshthi writer keeps any letter it has no form for in Devanagari; report those (F7).
    // A letter Kharoshthi lacks (ṅa, for one) stays in Devanagari; its virama must too, or it shows on a dotted circle.
    const text = panini.fromDeva(src, 'kharoshthi').replace(/([\u{0900}-\u{097f}])\u{10a3f}/gu, '$1\u094d');
    return { text, missing: [...new Set([...text].filter(ch => DEVA.test(ch) && ch !== NUKTA && ch !== VIRAMA))] };
  }
  const s = load().scripts[code];
  if (!s) throw error(`Lipi does not know the script ${code}.`);
  const chars = [...(NASAL_JOINED.has(code) ? nasalJoined(src) : src)], out = [], missing = new Set();
  let kept = false;   // the last letter was kept in Devanagari: its signs stay with it, or they show on a dotted circle
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (!DEVA.test(ch)) { kept = false; out.push(ch); continue; }
    if (kept && DEVA_SIGN.test(ch)) { out.push(ch); continue; }
    kept = false;
    let m = s.map[ch];
    if (code === 'Kawi' && ch === VIRAMA && isDevaConsonant(chars[i + 1] || '')) m = KAWI_CONJOINER;
    if (m === undefined) {
      if (ch === NUKTA) continue; // no nukta in this script: the base letter stands
      missing.add(ch); out.push(ch); kept = true; continue;
    }
    out.push(m);
  }
  const joined = out.join('');
  return { text: (code === 'Guru' ? gurmukhi(joined) : joined).normalize('NFC'), missing: [...missing] };
}

/** Devanagari (or Tamil, via toDeva) -> Tamil-Brahmi. */
function tamilBrahmi(text) {
  const map = load().scripts.Brah.map, chars = [...String(text).normalize('NFC')], out = [], missing = new Set();
  for (const ch of chars) {
    if (!DEVA.test(ch)) { out.push(ch); continue; }
    const m = TB_SPECIAL[ch] !== undefined ? TB_SPECIAL[ch] : map[ch];
    if (m === undefined) { if (ch !== NUKTA) missing.add(ch); out.push(ch); continue; }
    out.push(m);
  }
  return { text: out.join(''), missing: [...missing] };
}

function reverseTable() {
  if (reverse) return reverse;
  reverse = new Map(); // target sequence -> Devanagari; the lowest Devanagari letter wins a shared form
  for (const s of Object.values(load().scripts)) {
    for (const [dev, tgt] of Object.entries(s.map).sort((a, b) => a[0].codePointAt(0) - b[0].codePointAt(0))) {
      if (!reverse.has(tgt)) reverse.set(tgt, dev);
    }
  }
  reverse.set(KAWI_CONJOINER, VIRAMA);
  return reverse;
}

/** Any supported script (or SLP1 in Latin letters) -> Devanagari. */
function toDeva(text, opts = {}) {
  const t = String(text);
  if (!t.trim()) return '';
  if (opts.phonetic && /[a-zA-Z]/.test(t)) return toDeva(require('./lipi-phonetic').toDevanagari(t));   // everyday spelling (kiosk)
  if (/[a-zA-Z]/.test(t) && /^[\x00-\x7f]*$/.test(t)) return slp1.toDevanagari(t);
  if (/[\u{10A00}-\u{10A5F}]/u.test(t)) throw error('Kharoshthi can be written here but not read back yet. Type Devanagari or another Brahmic script.');
  const rev = reverseTable(), out = [];
  // Gurmukhi's addak and tippi read back as a joined consonant and an anusvara
  const chars = [...t.normalize('NFC').replace(new RegExp(`\u0A71(${GURU_C})`, 'gu'), '$1\u0A4D$1').replace(/\u0A70/gu, '\u0A02')];
  for (let i = 0; i < chars.length; i++) {
    const tb = TAMIL_TO_DEVA[chars[i]] || TB_TO_DEVA[chars[i]];   // Tamil script, and Tamil-Brahmi's own letters
    if (tb) { out.push(tb); continue; }
    const two = chars[i] + (chars[i + 1] || '');
    if (chars[i + 1] && rev.has(two)) { out.push(rev.get(two)); i++; continue; }
    out.push(rev.has(chars[i]) ? rev.get(chars[i]) : chars[i]);
  }
  return out.join('').normalize('NFC');
}

/**
 * Hindi pronunciation spelling: marks inherent vowels that Hindi drops.
 * Rule (Ohala's, simplified): the word-final inherent vowel is silent; a
 * medial one is dropped in V C _ C V when the following vowel is itself
 * sounded. Applied right to left so two neighbours are never both dropped.
 * Example: आपका -> आप्का, स्वागत stays (its final a is the silent one).
 */
function hindiSpelling(text) {
  return String(text).normalize('NFC').split(/(\s+)/).map(word => {
    if (!DEVA.test(word)) return word;
    const ch = [...word], syl = [];
    for (let i = 0; i < ch.length;) {
      const start = i;
      if (isDevaConsonant(ch[i])) {
        let j = i, cluster = 1;
        while (ch[j + 1] === NUKTA) j++;
        while (ch[j + 1] === VIRAMA && isDevaConsonant(ch[j + 2] || '')) { j += 2; cluster++; while (ch[j + 1] === NUKTA) j++; }
        if (ch[j + 1] === VIRAMA) { syl.push({ start, end: j + 2, vowel: 'none', cluster }); i = j + 2; continue; }
        let vowel = 'inherent', k = j + 1;
        if (isDevaVowelSign(ch[k] || '')) { vowel = 'sign'; k++; }
        while (isDevaModifier(ch[k] || '')) { if (vowel === 'inherent') vowel = 'nasal'; k++; }
        syl.push({ start, end: k, vowel, cluster, consonantEnd: j });
        i = k;
      } else {
        let k = i + 1; while (isDevaModifier(ch[k] || '')) k++;
        syl.push({ start, end: k, vowel: isDevaIndependentVowel(ch[i]) ? 'independent' : 'other', cluster: 0 }); i = k;
      }
    }
    if (syl.length < 3) return word;
    const sounded = syl.map(s => s.vowel !== 'none' && s.vowel !== 'other');
    if (syl[syl.length - 1].vowel === 'inherent') sounded[syl.length - 1] = false;
    const drop = new Set();
    for (let i = syl.length - 2; i >= 1; i--) {
      const s = syl[i];
      if (s.vowel !== 'inherent' || s.cluster !== 1) continue;
      if (!sounded[i - 1] || !sounded[i + 1] || syl[i + 1].cluster !== 1) continue;
      drop.add(i); sounded[i] = false;
    }
    if (!drop.size) return word;
    return syl.map((s, i) => drop.has(i) ? ch.slice(s.start, s.consonantEnd + 1).join('') + VIRAMA + ch.slice(s.consonantEnd + 1, s.end).join('') : ch.slice(s.start, s.end).join('')).join('');
  }).join('');
}

/** Convert text into many scripts at once. opts: { scripts: [codes], hindi: bool, halant: 'joined' | 'visible' } */
// IAST has no nukta letters; ISO 15919 writes them as below. SLP1 cannot hold them either, so a nukta letter
// (with the signs that follow it) is romanised by itself from its base letter, then given its own consonant.
const NUKTA_ROMAN = { 'क': ['k', 'q'], 'ख': ['kh', 'ḵh'], 'ग': ['g', 'ġ'], 'ज': ['j', 'z'], 'ड': ['ḍ', 'ṛ'], 'ढ': ['ḍh', 'ṛh'], 'फ': ['ph', 'f'], 'य': ['y', 'ẏ'] };
function toIast(deva) {
  const one = t => { try { return slp1.toIast(slp1.fromDevanagari(t)); } catch (_) { return ''; } };
  return String(deva).normalize('NFD').split(/([कखगजडढफय]\u093C[\u093E-\u094D\u0900-\u0903]*)/u).map((part, i) => {
    if (i % 2 === 0) return part ? one(part) : '';
    const [plain, nuk] = NUKTA_ROMAN[part[0]], base = one(part.replace('\u093C', ''));
    return base.startsWith(plain) ? nuk + base.slice(plain.length) : base;
  }).join('');
}

function convert(text, opts = {}) {
  const raw = String(text || '');
  if (!raw.trim()) throw error('Type some text.');
  if (raw.length > 5000) throw error('Convert at most 5,000 characters at a time.');
  const codes = Array.isArray(opts.scripts) && opts.scripts.length ? opts.scripts : list().map(s => s.code);
  const bad = codes.filter(c => !known(c));
  if (bad.length) throw error(`Lipi does not know: ${bad.join(', ')}.`);
  const devanagari = toDeva(raw, { phonetic: !!opts.phonetic });
  const spelled = opts.hindi ? hindiSpelling(devanagari) : devanagari;
  const meta = Object.fromEntries(list().map(s => [s.code, s]));
  const iast = toIast(spelled);
  return {
    input: raw, devanagari, spelling: opts.hindi ? 'hindi-pronunciation' : 'as-written', spelled, iast, halant: opts.halant === 'visible' ? 'visible' : 'joined',
    results: codes.map(code => ({ code, label: meta[code].label, hi: meta[code].hi, direction: meta[code].direction, halantStyle: meta[code].halant || 'stacked', ...fromDeva(spelled, code, { halant: opts.halant }) })),
  };
}

const WELCOME = { hindi: 'आपका स्वागत है', roman: 'Aapkaa swaagata hai', english: 'You are welcome' };
const WELCOME_SCRIPTS = ['Brah', 'Khar', 'Bhks', 'Shrd', 'Sidd', 'Gran', 'Nand', 'Newa', 'Tirh', 'Takr', 'Modi', 'Kthi'];

/** The modern Hindi welcome carried across the twelve historic scripts. */
function welcome(scripts = WELCOME_SCRIPTS) {
  const r = convert(WELCOME.hindi, { scripts, hindi: true });
  return { ...WELCOME, spelled: r.spelled, note: 'Heritage rendering draft: the modern Hindi phrase written in each script as it is pronounced. It is not an ancient inscription or a translation, and script-specific spelling still needs scholarly review.', results: r.results };
}

module.exports = { BRAHMI_ERAS, TAMIL_BRAHMI, isBrahmiView, tamilBrahmi, HALANT, viramaOf, visibleHalant, list, known, fromDeva, toDeva, hindiSpelling, convert, welcome, WELCOME, WELCOME_SCRIPTS, _reset: () => { data = null; reverse = null; } };
