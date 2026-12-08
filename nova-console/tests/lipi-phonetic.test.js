'use strict';
// Everyday Roman spelling -> Devanagari for names typed at the Lipi OS kiosk.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const p = require('../lib/lipi-phonetic');
const lipi = require('../lib/lipi-scripts');

test('the rules read names as people spell them', () => {
  const cases = { Hemant: 'हेमन्त', Priya: 'प्रिया', Meera: 'मीरा', Deepak: 'दीपक', Vikram: 'विक्रम', Gourav: 'गौरव', Nisha: 'निशा', Pooja: 'पूजा', Arjun: 'अर्जुन', Lakshmi: 'लक्ष्मि', Maria: 'मरिया', Chhaya: 'छया', Kabir: 'कबिर' };
  for (const [roman, deva] of Object.entries(cases)) assert.equal(p.word(roman), deva, roman);
  assert.equal(p.toDevanagari('Vikram Chhaya'), 'विक्रम छया', 'a name not in the kosh falls back to the rules');
});

test('the name kosh gives the usual spelling that rules cannot guess', () => {
  const cases = { Krishna: 'कृष्ण', Lakshmi: 'लक्ष्मी', LAXMI: 'लक्ष्मी', Hemant: 'हेमंत', Asha: 'आशा', Shraddha: 'श्रद्धा', Fatima: 'फ़ातिमा', Gurpreet: 'गुरप्रीत', Mohd: 'मोहम्मद', Iyer: 'अय्यर' };
  for (const [roman, deva] of Object.entries(cases)) assert.equal(p.toDevanagari(roman), deva, roman);
  assert.deepEqual(p.explain('Krishna Vesahe').map(x => x.from), ['kosh', 'rules']);
  const kosh = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'lib', 'lipi-names.json'), 'utf8'));
  assert.ok(kosh.names.length >= 300, 'at least 300 names');
  const seen = new Map();
  for (const n of kosh.names) for (const r of n.roman) { assert.match(r, /^[a-z]+$/); assert.ok(!seen.has(r) || seen.get(r) === n.deva, r + ' has one spelling'); seen.set(r, n.deva); }
});

test('capitals mean nothing in a name typed in capitals; A I U and T D N mark long vowels and retroflex letters inside a word', () => {
  assert.equal(p.toDevanagari('PRIYA'), p.toDevanagari('Priya'));
  assert.equal(p.toDevanagari('rAm'), 'राम');
  assert.equal(p.toDevanagari('kaNTh'), 'कण्ठ');
});

test('anything that is not Latin is kept; convert uses it only when asked (SLP1 stays the default)', () => {
  assert.equal(p.toDevanagari('Asha, नमस्ते'), 'आशा, नमस्ते');
  assert.equal(lipi.convert('Hemant', { scripts: ['Brah+'], phonetic: true }).devanagari, 'हेमंत');
  assert.notEqual(lipi.convert('Hemant', { scripts: ['Brah+'] }).devanagari, 'हेमंत', 'without phonetic, Latin is read as SLP1');
});
