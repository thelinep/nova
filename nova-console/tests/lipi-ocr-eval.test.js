'use strict';
// Measuring the Brahmi OCR on real inscriptions (scripts/lipi-ocr-eval.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ev = require('../scripts/lipi-ocr-eval');
const lipiOcr = require('../lib/lipi-ocr');

test('readings in Devanagari or Brahmi compare alike; spaces and punctuation are ignored', () => {
  assert.equal(ev.normalise('देवानं पियेन'), ev.normalise('𑀤𑁂𑀯𑀸𑀦𑀁 𑀧𑀺𑀬𑁂𑀦'));
  assert.equal(ev.normalise('𑀤𑁂𑀯𑀸𑀦𑀁, 𑀧𑀺𑀬𑁂𑀦 𑁇'), ev.normalise('𑀤𑁂𑀯𑀸𑀦𑀁𑀧𑀺𑀬𑁂𑀦'));
  assert.equal(ev.edit('abc', 'abc'), 0); assert.equal(ev.edit('abc', 'axc'), 1); assert.equal(ev.edit('abc', ''), 3);
  assert.deepEqual(ev.aksharas('𑀤𑁂𑀯𑀸𑀦𑀁𑀥𑀫𑁆𑀫'), ['𑀤𑁂', '𑀯𑀸', '𑀦𑀁', '𑀥', '𑀫𑁆𑀫']);
  assert.equal(ev.aksharaF1('𑀤𑁂𑀯𑀸', '𑀯𑀸𑀤𑁂'), 1, 'order does not matter for F1');
  assert.deepEqual(ev.csvRows('file,reading\n"a, b.jpg","x ""y"""\n'), [['file', 'reading'], ['a, b.jpg', 'x "y"']]);
});

test('template lists the photos; evaluation reports per photo and overall, weighted by length', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-eval-'));
  for (const f of ['a.jpg', 'b.png', 'notes.txt']) fs.writeFileSync(path.join(dir, f), 'x');
  const t = ev.template(dir);
  assert.equal(t.photos, 2); assert.match(fs.readFileSync(t.file, 'utf8'), /^file,reading,source\na\.jpg,,\nb\.png,,\n$/);
  fs.writeFileSync(t.file, 'file,reading,source\na.jpg,देवानं / पियेन,Hultzsch p.1\nb.png,𑀥𑀫𑁆𑀫,\nmissing.jpg,𑀓,\n');
  const fake = { 'a.jpg': ['𑀤𑁂𑀯𑀸𑀦𑀁', '𑀧𑀺𑀬𑁂𑀦'], 'b.png': ['𑀥𑀫'] };
  const real = lipiOcr.read; let n = 0;
  lipiOcr.read = async () => { const k = ['a.jpg', 'b.png'][n++]; return { lines: fake[k].map(text => ({ text, legible: true })) }; };
  try {
    const { report } = await ev.evaluate(dir);
    const a = report.items.find(i => i.file === 'a.jpg'), b = report.items.find(i => i.file === 'b.png');
    assert.equal(a.cer, 0); assert.equal(a.aksharaF1, 1); assert.equal(a.source, 'Hultzsch p.1');
    assert.equal(b.cer, 0.5, '𑀥𑀫𑁆𑀫 has four characters; 𑀥𑀫 misses two');
    assert.equal(report.overall.cer, Math.round(2 / (a.refChars + 4) * 1000) / 1000, 'overall error is weighted by length');
    assert.equal(report.items.find(i => i.file === 'missing.jpg').error, 'photo not found');
    assert.equal(report.overall.photos, 2); assert.equal(report.overall.failed, 1);
    assert.ok(fs.existsSync(path.join(dir, 'ocr-report.md')) && fs.existsSync(path.join(dir, 'ocr-report.json')));
    assert.match(fs.readFileSync(path.join(dir, 'ocr-report.md'), 'utf8'), /2 photos: character error/);
  } finally { lipiOcr.read = real; }
});
