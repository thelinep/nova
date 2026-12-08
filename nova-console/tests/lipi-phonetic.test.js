'use strict';
// Everyday Roman spelling -> Devanagari for names typed at the Lipi OS kiosk.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const p = require('../lib/lipi-phonetic');
const lipi = require('../lib/lipi-scripts');

test('common names read as people spell them', () => {
  const cases = { Hemant: 'हेमन्त', Priya: 'प्रिया', Meera: 'मीरा', Deepak: 'दीपक', Vikram: 'विक्रम', Gourav: 'गौरव', Nisha: 'निशा', Pooja: 'पूजा', Arjun: 'अर्जुन', Lakshmi: 'लक्ष्मि', Maria: 'मरिया', Chhaya: 'छया', Kabir: 'कबिर' };
  for (const [roman, deva] of Object.entries(cases)) assert.equal(p.toDevanagari(roman), deva, roman);
});

test('capitals mean nothing in a name typed in capitals; A I U and T D N mark long vowels and retroflex letters inside a word', () => {
  assert.equal(p.toDevanagari('PRIYA'), p.toDevanagari('Priya'));
  assert.equal(p.toDevanagari('rAm'), 'राम');
  assert.equal(p.toDevanagari('kaNTh'), 'कण्ठ');
});

test('anything that is not Latin is kept; convert uses it only when asked (SLP1 stays the default)', () => {
  assert.equal(p.toDevanagari('Asha, नमस्ते'), 'अशा, नमस्ते');
  assert.equal(lipi.convert('Hemant', { scripts: ['Brah+'], phonetic: true }).devanagari, 'हेमन्त');
  assert.notEqual(lipi.convert('Hemant', { scripts: ['Brah+'] }).devanagari, 'हेमन्त', 'without phonetic, Latin is read as SLP1');
});
