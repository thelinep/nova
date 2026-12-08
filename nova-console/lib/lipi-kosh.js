'use strict';
/* ===========================================================================
 * Lipi OS kosh: the two word lists, for browsing and search.
 *   शब्द कोश  lib/lipi-brahmi-lexicon.json  Ashokan Prakrit and early Sanskrit words of the inscriptions,
 *                                            each form in Brahmi; verbs linked to the Paninian Dhatupatha.
 *   नाम कोश   lib/lipi-names.json           usual Hindi spellings of common names (kiosk input).
 * ========================================================================= */
const fs = require('node:fs');
const path = require('node:path');
const scripts = require('./lipi-scripts');

let cache = null;
function load() {
  if (cache) return cache;
  const words = JSON.parse(fs.readFileSync(path.join(__dirname, 'lipi-brahmi-lexicon.json'), 'utf8'));
  const names = JSON.parse(fs.readFileSync(path.join(__dirname, 'lipi-names.json'), 'utf8'));
  const named = names.names.map(n => ({ ...n, brahmi: scripts.fromDeva(n.deva, 'Brah').text }));
  return (cache = { words, names: { ...names, names: named } });
}

const norm = s => String(s || '').normalize('NFC').toLowerCase();

/** kind: 'words' | 'names' | '' (both). q: any spelling, meaning or form. */
function search({ q = '', kind = '', cat = '' } = {}) {
  const { words, names } = load();
  const needle = norm(q).trim();
  const hit = parts => !needle || parts.some(p => norm(p).includes(needle));
  const w = kind === 'names' ? [] : words.entries.filter(e => (!cat || e.cat === cat)
    && hit([e.head, e.hi, e.en, e.topic, ...e.forms.map(f => f.deva), ...e.forms.map(f => f.brahmi), e.dhatu && e.dhatu.deva, e.dhatu && e.dhatu.artha]));
  const n = kind === 'words' ? [] : names.names.filter(x => hit([x.deva, x.brahmi, ...x.roman]));
  return {
    words: w, names: n,
    counts: { words: words.entries.length, forms: words.entries.reduce((s, e) => s + e.forms.length, 0), toReview: words.entries.filter(e => e.review).length, names: names.names.length, spellings: names.names.reduce((s, x) => s + x.roman.length, 0) },
    categories: words.categories, topics: words.topics, kinds: names.kinds, about: { words: words.about, names: names.about },
  };
}

module.exports = { search };
