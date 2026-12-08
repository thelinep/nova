#!/usr/bin/env node
'use strict';
/* ===========================================================================
 * How well does the Brahmi OCR read real inscriptions? Point it at a folder of photos with
 * readings made by a person, and it reports the error per photo and overall.
 *
 *   node scripts/lipi-ocr-eval.js <folder>            # writes <folder>/ocr-report.md and .json
 *   node scripts/lipi-ocr-eval.js <folder> --template # writes readings.csv listing the photos
 *
 * <folder>/readings.csv: file,reading,source
 *   reading  the inscription as a scholar reads it, in Brahmi or Devanagari; " / " between lines
 *   source   where the reading comes from (book, page), so the report can cite it
 * Two measures, because the OCR may find the lines in another order than the reading:
 *   CER          character error rate on the whole text in the OCR's order (edit distance / length)
 *   akshara F1   how many syllables (aksharas) it found, ignoring order (1 = all, 0 = none)
 * Spaces, punctuation and Brahmi line marks are ignored; Devanagari is converted to Brahmi first.
 * ========================================================================= */
const fs = require('node:fs');
const path = require('node:path');
const lipiOcr = require('../lib/lipi-ocr');
const lipi = require('../lib/lipi-scripts');

const IMG = /\.(png|jpe?g|webp)$/i;
const BRAHMI = /[\u{11000}-\u{1107F}]/u;

function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const csvCell = s => /[",\n]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);

/** Brahmi letters only: Devanagari is converted, everything that is not a Brahmi letter or sign is dropped. */
function normalise(text) {
  let t = String(text || '');
  if (!BRAHMI.test(t) && /[ऀ-ॿ]/.test(t)) t = lipi.fromDeva(t, 'Brah').text;
  return [...t.normalize('NFC')].filter(c => BRAHMI.test(c) && !/[\u{11047}-\u{1104D}]/u.test(c)).join('');
}
function edit(a, b) {
  const A = [...a], B = [...b], prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    let diag = prev[0]; prev[0] = i;
    for (let j = 1; j <= B.length; j++) { const t = prev[j]; prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (A[i - 1] === B[j - 1] ? 0 : 1)); diag = t; }
  }
  return prev[B.length];
}
/** Brahmi aksharas: a consonant or vowel with its signs and virama-joined consonants. */
function aksharas(t) {
  const out = []; for (const c of t) { const sign = /[\u{11000}-\u{11002}\u{11038}-\u{11046}\u{11070}\u{11073}\u{11074}\u{1107F}]/u.test(c); if (sign && out.length) out[out.length - 1] += c; else if (out.length && out[out.length - 1].endsWith('\u{11046}')) out[out.length - 1] += c; else out.push(c); }
  return out;
}
function aksharaF1(ref, got) {
  const count = a => a.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
  const R = count(aksharas(ref)), G = count(aksharas(got));
  let hit = 0; for (const [k, n] of R) hit += Math.min(n, G.get(k) || 0);
  const nr = aksharas(ref).length, ng = aksharas(got).length;
  if (!nr || !ng) return 0;
  const p = hit / ng, r = hit / nr; return p + r ? 2 * p * r / (p + r) : 0;
}

function template(dir) {
  const files = fs.readdirSync(dir).filter(f => IMG.test(f)).sort();
  const file = path.join(dir, 'readings.csv');
  if (fs.existsSync(file)) return { file, created: false, photos: files.length };
  fs.writeFileSync(file, 'file,reading,source\n' + files.map(f => `${csvCell(f)},,\n`).join(''));
  return { file, created: true, photos: files.length };
}

async function evaluate(dir) {
  const file = path.join(dir, 'readings.csv');
  if (!fs.existsSync(file)) throw new Error('No readings.csv in this folder. Run with --template first, then fill in the readings.');
  const rows = csvRows(fs.readFileSync(file, 'utf8')); const head = rows.shift().map(h => h.trim().toLowerCase());
  const col = k => head.indexOf(k);
  if (col('file') < 0 || col('reading') < 0) throw new Error('readings.csv needs the columns file and reading.');
  const items = [];
  for (const r of rows) {
    const name = (r[col('file')] || '').trim(), reading = (r[col('reading')] || '').trim(), source = col('source') >= 0 ? (r[col('source')] || '').trim() : '';
    if (!name || !reading) continue;
    const img = path.join(dir, name);
    if (!fs.existsSync(img)) { items.push({ file: name, error: 'photo not found' }); continue; }
    const ext = (path.extname(name).slice(1).toLowerCase().replace('jpg', 'jpeg'));
    const t0 = Date.now();
    try {
      const res = await lipiOcr.read({ image: `data:image/${ext};base64,${fs.readFileSync(img).toString('base64')}` });
      const got = normalise(res.lines.map(l => l.text).join('')), ref = normalise(reading.split(' / ').join(''));
      if (!ref) { items.push({ file: name, error: 'the reading has no Brahmi or Devanagari letters' }); continue; }
      items.push({ file: name, source, refChars: [...ref].length, gotChars: [...got].length, cer: Math.round(edit(ref, got) / [...ref].length * 1000) / 1000,
        aksharaF1: Math.round(aksharaF1(ref, got) * 1000) / 1000, lines: res.lines.length, legibleLines: res.lines.filter(l => l.legible).length,
        seconds: Math.round((Date.now() - t0) / 100) / 10, read: got, reference: ref });
    } catch (e) { items.push({ file: name, error: e.message }); }
    process.stdout.write(`  ${name}: ${items[items.length - 1].error ? 'error: ' + items[items.length - 1].error : 'CER ' + items[items.length - 1].cer}\n`);
  }
  const ok = items.filter(i => !i.error);
  const chars = ok.reduce((s, i) => s + i.refChars, 0);
  const overall = ok.length ? {
    photos: ok.length, failed: items.length - ok.length,
    cer: Math.round(ok.reduce((s, i) => s + i.cer * i.refChars, 0) / chars * 1000) / 1000,
    medianCer: [...ok.map(i => i.cer)].sort((a, b) => a - b)[Math.floor(ok.length / 2)],
    aksharaF1: Math.round(ok.reduce((s, i) => s + i.aksharaF1, 0) / ok.length * 1000) / 1000,
  } : { photos: 0, failed: items.length };
  const st = lipiOcr.status();
  const report = { createdAt: new Date().toISOString(), folder: dir, model: st.model, overall, baseline: st.evaluation, items };
  fs.writeFileSync(path.join(dir, 'ocr-report.json'), JSON.stringify(report, null, 2));
  const pct = x => (x * 100).toFixed(1) + '%';
  const md = [`# Brahmi OCR on real inscriptions`, '', `${report.createdAt.slice(0, 16).replace('T', ' ')} · model ${st.model.custom ? 'trained here' : 'shipped'} (synthetic-line error ${pct(st.model.valCER)})`, '',
    ok.length ? `**${ok.length} photos: character error ${pct(overall.cer)} (median ${pct(overall.medianCer)}), akshara F1 ${overall.aksharaF1}.** Lower error and higher F1 are better.` : 'No photo could be read.', '',
    '| Photo | Error (CER) | Akshara F1 | Lines (legible) | Source |', '| --- | --- | --- | --- | --- |',
    ...items.map(i => i.error ? `| ${i.file} | — | — | — | error: ${i.error} |` : `| ${i.file} | ${pct(i.cer)} | ${i.aksharaF1} | ${i.lines} (${i.legibleLines}) | ${i.source || ''} |`), '',
    st.evaluation && st.evaluation.lumbini ? `Shipped check: Lumbini pillar, character error ${pct(st.evaluation.lumbini.CER)} (${st.evaluation.lumbini.source}).` : '', '',
    'CER counts every wrong, missing or extra Brahmi character against the reading, in the order the OCR found the lines. Akshara F1 ignores order.'].join('\n');
  fs.writeFileSync(path.join(dir, 'ocr-report.md'), md + '\n');
  return { report, markdown: md };
}

module.exports = { evaluate, template, normalise, edit, aksharas, aksharaF1, csvRows };

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) { console.error('Usage: lipi-ocr-eval.js <folder with photos> [--template]'); process.exit(2); }
  if (process.argv.includes('--template')) { const t = template(dir); console.log(t.created ? `Wrote ${t.file} with ${t.photos} photos. Fill in the readings, then run again.` : `${t.file} already exists.`); process.exit(0); }
  evaluate(path.resolve(dir)).then(r => { console.log('\n' + r.markdown); }).catch(e => { console.error(e.message); process.exit(1); });
}
