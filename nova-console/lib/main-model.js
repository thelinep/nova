'use strict';

// Maataa's main local model, chosen 2026-12-07 after the real-model checks on an 18 GB Mac:
// qwen3.5:9b at q4_K_M passed 11/11 Indian-language checks, reads pictures, is Apache 2.0 and
// fits in about 6 GB. It is the default wherever nobody picked a model; a model the person
// picks always wins. Override with MAATAA_MAIN_MODEL. The console mirrors this in
// public/index.html (MAIN_MODEL_RE).
const MAIN_MODEL = process.env.MAATAA_MAIN_MODEL || 'qwen3.5:9b-q4_K_M';

/** True for the main model itself and for other builds of the same 9B model (qwen3.5:9b, :9b-q8_0 ...). */
function isMain(id) {
  const s = String(id || '').toLowerCase();
  if (s === MAIN_MODEL.toLowerCase()) return true;
  const family = MAIN_MODEL.toLowerCase().split('-')[0];
  return s === family || s.startsWith(family + '-');
}

/** Lower is better: the exact main model, then another build of it, then everything else. */
function rank(id) { const s = String(id || '').toLowerCase(); return s === MAIN_MODEL.toLowerCase() ? 0 : isMain(s) ? 1 : 2; }

/** From a list of model records ({ id }), the main model if it is installed, else null. */
function pick(models) {
  const list = (models || []).filter(m => m && isMain(m.id));
  return list.sort((a, b) => rank(a.id) - rank(b.id))[0] || null;
}

/** Ollama cloud models (name ending in :cloud or -cloud) run on ollama.com and may need a paid plan. */
function isCloud(id) { return /(:|-)cloud$/i.test(String(id || '')); }

module.exports = { MAIN_MODEL, isMain, rank, pick, isCloud };
