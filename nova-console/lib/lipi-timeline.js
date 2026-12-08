'use strict';
/* ===========================================================================
 * Lipi OS script timeline (लिपि-काल): every writing system of the world in
 * ISO 15924 / Unicode 18, plus proto-writing, undeciphered and unencoded
 * scripts, with their parent script, a date range, and the inscriptions,
 * manuscripts and places that attest them, each with coordinates.
 *
 *   lib/lipi-timeline.json    data (built by tools/lipi-timeline/build.py)
 *   lib/lipi-world-land.json  Natural Earth 1:110m land as one SVG path
 *
 * Years are approximate; negative = BCE; `to: null` = still in use.
 * Every place says where its coordinates came from: `wikidata` (the item's
 * own coordinates, or its findspot / place of making) or `editorial`
 * (set by hand, to check). Script ranges are editorial; `wikidataYears`
 * keeps what Wikidata says, so the two can be compared.
 * ========================================================================= */
const fs = require('node:fs');
const path = require('node:path');

let cache = null;
function load() {
  if (cache) return cache;
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'lipi-timeline.json'), 'utf8'));
  const byCode = new Map(d.scripts.map(s => [s.code, s]));
  const byPlace = new Map(d.places.map(p => [p.id, p]));
  const children = new Map();
  for (const s of d.scripts) if (s.parent) (children.get(s.parent) || children.set(s.parent, []).get(s.parent)).push(s.code);
  const objects = d.wikidataObjects.rows.map(r => Object.fromEntries(d.wikidataObjects.fields.map((f, i) => [f, r[i]])));
  return (cache = { d, byCode, byPlace, children, objects });
}

let land = null;
function world() {
  if (!land) land = JSON.parse(fs.readFileSync(path.join(__dirname, 'lipi-world-land.json'), 'utf8'));
  return land;
}

/** x = (lon + 180) * 2, y = (90 - lat) * 2 on a 720 x 360 box (equirectangular). */
function project(lat, lon) { return [(lon + 180) * 2, (90 - lat) * 2]; }

const norm = s => String(s || '').normalize('NFC').toLowerCase();
const NOW = 2026;
const alive = (s, year) => s.from <= year && (s.to == null ? NOW : s.to) >= year;

/** Parent chain, oldest first, ending with the script itself. */
function lineage(code) {
  const { byCode } = load(), out = [], seen = new Set();
  for (let c = code; c && byCode.has(c) && !seen.has(c); c = byCode.get(c).parent) { seen.add(c); out.unshift(c); }
  return out;
}

/**
 * family, status: exact match ('' = all). q: name, code or region.
 * year: when given, `scripts` keeps only those in use that year and the
 * places and objects up to that year. objects: include the Wikidata layer.
 */
function query({ family = '', status = '', q = '', year = null, objects = false, focus = '' } = {}) {
  const { d, byCode, byPlace, children, objects: objs } = load();
  const needle = norm(q).trim();
  const y = year == null || year === '' || Number.isNaN(+year) ? null : +year;
  const scripts = d.scripts.filter(s => (!family || s.family === family) && (!status || s.status === status)
    && (!needle || [s.code, s.name, s.region, s.family].some(v => norm(v).includes(needle)))
    && (y == null || alive(s, y)));
  const codes = new Set(scripts.map(s => s.code));
  const places = d.places.filter(p => p.scripts.some(c => codes.has(c))
    && (y == null || (p.year != null ? p.year <= y : p.scripts.some(c => codes.has(c) && alive(byCode.get(c), y)))));
  const layer = objects ? objs.filter(o => o.scripts.some(c => codes.has(c)) && (y == null || (o.year != null && o.year <= y))) : [];
  const f = focus && byCode.get(focus);
  return {
    note: d.note, sources: d.sources, families: d.families, generated: d.generated,
    counts: {
      scripts: d.scripts.length, places: d.places.length, objects: objs.length,
      unicode: d.scripts.filter(s => s.unicode).length, lipiOS: d.scripts.filter(s => s.lipiOS).length,
      editorialCoords: d.places.filter(p => p.coordSrc === 'editorial').length,
      statuses: [...new Set(d.scripts.map(s => s.status))].sort(),
    },
    year: y, scripts, places, objects: layer,
    focus: f ? {
      ...f, lineage: lineage(f.code).map(c => ({ code: c, name: byCode.get(c).name })),
      children: (children.get(f.code) || []).map(c => ({ code: c, name: byCode.get(c).name })),
      attestations: f.attest.map(id => byPlace.get(id)).filter(Boolean),
      objectCount: objs.filter(o => o.scripts.includes(f.code)).length,
    } : null,
  };
}

module.exports = { query, lineage, project, world, alive, _load: load };
