'use strict';
const test = require('node:test');
const assert = require('node:assert');
const tl = require('../lib/lipi-timeline');

const { d, byCode } = tl._load();

test('every script has a known family, a real parent and a sane range', () => {
  assert.ok(d.scripts.length >= 230, 'world list');
  for (const s of d.scripts) {
    assert.ok(d.families.includes(s.family), s.code + ' family');
    if (s.parent) assert.ok(byCode.has(s.parent), s.code + ' parent ' + s.parent);
    assert.ok(Number.isInteger(s.from), s.code + ' from');
    if (s.to != null) assert.ok(s.to >= s.from, s.code + ' range');
  }
});

test('no parent loops, and Devanagari descends from Egyptian through Brahmi', () => {
  for (const s of d.scripts) assert.ok(tl.lineage(s.code).length >= 1);
  const line = tl.lineage('Deva');
  assert.strictEqual(line[0], 'Egyp');
  for (const c of ['Phnx', 'Armi', 'Brah', 'Deva']) assert.ok(line.includes(c), c);
});

test('every place is on the globe, has a source and known scripts', () => {
  for (const p of d.places) {
    assert.ok(p.lat >= -90 && p.lat <= 90 && p.lon >= -180 && p.lon <= 180, p.id);
    assert.ok(['wikidata', 'editorial'].includes(p.coordSrc), p.id + ' source');
    for (const c of p.scripts) assert.ok(byCode.has(c), p.id + ' ' + c);
  }
});

test('every script outside fiction has at least one place', () => {
  const missing = d.scripts.filter(s => s.family !== 'constructed' && s.code !== 'x-voyn' && !s.attest.length).map(s => s.code);
  assert.deepStrictEqual(missing, []);
});

test('year filter keeps only scripts in use', () => {
  const r = tl.query({ year: -250 });
  const codes = new Set(r.scripts.map(s => s.code));
  assert.ok(codes.has('Brah') && codes.has('Khar') && codes.has('Grek'));
  assert.ok(!codes.has('Hang') && !codes.has('Deva'));
  assert.ok(r.places.every(p => p.year == null || p.year <= -250));
});

test('focus gives lineage, children and attestations; search finds by region', () => {
  const r = tl.query({ focus: 'Brah' });
  assert.strictEqual(r.focus.code, 'Brah');
  assert.ok(r.focus.children.some(c => c.code === 'x-gupt'));
  assert.ok(r.focus.attestations.some(p => /Lumbini/.test(p.name)));
  assert.ok(tl.query({ q: 'kerala' }).scripts.some(s => s.code === 'Mlym'));
});

test('Wikidata object layer maps to known scripts', () => {
  const r = tl.query({ objects: true });
  assert.ok(r.objects.length > 1000);
  for (const o of r.objects.slice(0, 200)) for (const c of o.scripts) assert.ok(byCode.has(c));
});

test('world land path and projection', () => {
  const w = tl.world();
  assert.strictEqual(w.viewBox, '0 0 720 360');
  assert.ok(w.path.startsWith('M') && w.path.length > 10000);
  assert.deepStrictEqual(tl.project(0, 0), [360, 180]);
});
