'use strict';
/* ===========================================================================
 * NOVA Runtime — where pictures are made, chosen per machine
 *
 * Text to picture and picture to picture, on one of:
 *  • comfy-here   ComfyUI on this computer (SDXL and any checkpoint, LoRAs)
 *  • comfy-gpu    ComfyUI on a GPU machine (RunPod, Vast.ai, E2E Networks, a
 *                 PC with an Nvidia card) through the same SSH tunnel as video
 *                 (127.0.0.1:<gpuPort>). Workstation still talks only to 127.0.0.1.
 *  • fal-flux     FLUX.1 [dev] on fal.ai (online, per megapixel)
 *  • kling-image  Kling Image 3.0 on the Kling API (online, credits)
 *
 * The default is kept per data folder (video-engines.json, defaultImageEngine).
 * Online engines need network access and the company's API key; one key per
 * company is shared with its video engine (lib/video-engines). Only the
 * prompt and the starting picture are sent.
 * ========================================================================= */

const crypto = require('node:crypto');
const media = require('./media');
const imageGen = require('./image-gen');
const desktopSecurity = require('./desktop-security');
const video = require('./video-engines');

const { error } = video;
const POLL_MS = 3000;
const TIMEOUT_MS = 15 * 60 * 1000;
const MAX_IMAGE_BYTES = 60 * 1024 * 1024;

const ENGINES = [
  { id: 'comfy-here', label: 'ComfyUI on this computer (SDXL and your checkpoints)', where: 'this computer', modes: ['text', 'image'],
    time: 'about 2 to 3 minutes a picture on an 18 GB Mac', cost: 'free', controls: true },
  { id: 'comfy-gpu', label: 'ComfyUI on your GPU machine (RunPod, Vast.ai, E2E Networks or your own PC)', where: 'GPU machine', modes: ['text', 'image'],
    time: 'much faster than a Mac; seconds per SDXL picture on a recent Nvidia card', cost: 'the GPU rent per hour while the machine is on', controls: true,
    note: 'Put SDXL on the GPU machine once: bash gpu-machine-setup.sh install --images (or let "Connect GPU machine" do it). Uses the same tunnel as video.' },
  { id: 'fal-flux', label: 'FLUX.1 [dev] on fal.ai', where: 'online', modes: ['text', 'image'], secret: 'provider-fal', keyHelp: 'fal.ai > Dashboard > Keys',
    time: 'usually well under a minute', cost: '$0.025 per megapixel (a 1024×1024 picture is about $0.03); $0.03 per megapixel from a picture' },
  { id: 'kling-image', label: 'Kling Image 3.0 (Kling API)', where: 'online', modes: ['text', 'image'], secret: 'provider-kling', keyHelp: 'Kling developer console > API keys',
    time: 'usually under a minute, longer when Kling is busy', cost: 'Kling API credits per picture' },
];
const BY_ID = Object.fromEntries(ENGINES.map(e => [e.id, e]));
const ONLINE = new Set(['fal-flux', 'kling-image']);
const KLING_RATIOS = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:3': 4 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '21:9': 21 / 9 };

function defaultEngine(dataDir) { const id = video.readConfig(dataDir).defaultImageEngine; return BY_ID[id] ? id : 'comfy-here'; }
function setDefault(dataDir, id) {
  if (!BY_ID[id]) throw error('Unknown picture engine: ' + String(id).slice(0, 40));
  video.writeConfig(dataDir, { defaultImageEngine: id });
  return { defaultEngine: id };
}
function resolveId(dataDir, requested) {
  if (requested === undefined || requested === null || requested === '' || requested === 'default') return defaultEngine(dataDir);
  if (!BY_ID[requested]) throw error('Unknown picture engine: ' + String(requested).slice(0, 40));
  return requested;
}
function usesLocalMemory(id) { return id === 'comfy-here'; }

function saveKey(store, dataDir, id, value) {
  const e = BY_ID[id]; if (!e || !e.secret) throw error('This engine does not use an API key.');
  const saved = video.saveProviderKey(store, dataDir, e.secret, value);
  return { engine: id, stored: true, updatedAt: saved.updatedAt };
}
function removeKey(store, id) {
  const e = BY_ID[id]; if (!e || !e.secret) throw error('This engine does not use an API key.');
  if (typeof store.delete === 'function') store.delete('secretRecords', e.secret);
  return { engine: id, stored: video.keyStored(store, e.secret) };
}

async function engineStatus(store, dataDir, id) {
  const meta = BY_ID[id];
  const out = { ...meta, ready: false, missing: [], notes: meta.note ? [meta.note] : [] };
  delete out.note;
  try {
    if (id === 'comfy-here' || id === 'comfy-gpu') {
      const url = id === 'comfy-gpu' ? video.gpuUrl(dataDir) : null;
      const st = url ? await imageGen.withBase(url, () => imageGen.status({ remote: true })) : await imageGen.status();
      out.url = st.url; out.device = st.device || null; out.checkpoints = st.checkpoints || []; out.loras = st.loras || [];
      if (!st.reachable) out.missing.push(url ? `the GPU machine's ComfyUI at ${url}: start the GPU machine, then double-click "Connect GPU machine.command"` : 'ComfyUI running on this computer (Maataa starts it when you generate, if Settings > Image engine allows)');
      else if (!st.checkpoints.length) out.missing.push(url ? 'a checkpoint on the GPU machine (run gpu-machine-setup.sh install --images)' : 'a checkpoint in ComfyUI/models/checkpoints');
      out.ready = Boolean(st.reachable && st.checkpoints.length);
      if (id === 'comfy-here' && !st.reachable) out.startsOnDemand = true;
    } else {
      out.keyStored = video.keyStored(store, meta.secret);
      if (!video.networkOn(store)) out.missing.push('network access: Settings > Privacy > "Allow network access"');
      if (!out.keyStored) out.missing.push(`an API key (${meta.keyHelp}), saved in Settings > Picture engines`);
      out.ready = out.missing.length === 0;
      out.notes.push('Your prompt and starting picture are sent to this company to make the picture.');
      if (id === 'kling-image') out.notes.push('Kling has no "Change" amount: it uses the starting picture as a reference.');
    }
  } catch (e) { out.ready = false; out.missing.push(e.message); }
  return out;
}

async function status(store, dataDir) {
  return { defaultEngine: defaultEngine(dataDir), gpuUrl: video.gpuUrl(dataDir), network: video.networkOn(store), engines: await Promise.all(ENGINES.map(e => engineStatus(store, dataDir, e.id))) };
}

/* ------------------------------ online jobs ------------------------------- */

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

function onlineSettings(store, input, id, mode) {
  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw error(mode === 'img2img' ? 'Describe the change you want.' : 'Describe the picture you want.');
  if (prompt.length > (id === 'kling-image' ? 2500 : 4000)) throw error(`The prompt is limited to ${id === 'kling-image' ? '2,500' : '4,000'} characters for this engine.`);
  const record = mode === 'img2img' ? media.getMedia(store, input.mediaId) : null;
  if (mode === 'img2img' && record.kind !== 'image') throw error('Choose an image to start from.');
  const w = Math.round(clamp(input.width, 256, 2048, 1024) / 8) * 8, h = Math.round(clamp(input.height, 256, 2048, 1024) / 8) * 8;
  const count = Math.round(clamp(input.batch, 1, 4, 1));
  const seed = Number.isSafeInteger(Number(input.seed)) && Number(input.seed) >= 0 && input.seed !== '' && input.seed != null ? Number(input.seed) : crypto.randomInt(0, 2 ** 31 - 1);
  const base = { engine: id, mode: mode === 'img2img' ? 'img2img' : 'text', prompt, count, seed,
    sourceMediaId: record ? record.id : null, sourceName: record ? record.originalName : null };
  if (id === 'fal-flux') {
    const strength = mode === 'img2img' ? clamp(input.strength, 0.1, 0.95, 0.55) : null;
    const mp = (w * h) / 1e6;
    return { ...base, provider: 'fal.ai', model: mode === 'img2img' ? 'fal-ai/flux/dev/image-to-image' : 'fal-ai/flux/dev', width: w, height: h, strength,
      steps: Math.round(clamp(input.steps, 10, 50, 28)), guidance: clamp(input.cfg, 1, 20, 3.5),
      estimatedCost: `about $${(mp * count * (mode === 'img2img' ? 0.03 : 0.025)).toFixed(3)}` };
  }
  const ratio = w / h;
  const aspect = Object.entries(KLING_RATIOS).sort((a, b) => Math.abs(a[1] - ratio) - Math.abs(b[1] - ratio))[0][0];
  return { ...base, provider: 'Kling API', model: 'kling-v3', aspect, resolution: Math.max(w, h) > 1536 ? '2k' : '1k', estimatedCost: 'Kling credits' };
}

const PROVIDERS = {
  'fal-flux': {
    async submit(s, key, image) {
      const body = { prompt: s.prompt, num_images: s.count, seed: s.seed, num_inference_steps: s.steps, guidance_scale: s.guidance, output_format: 'png', enable_safety_checker: true,
        ...(image ? { image_url: image, strength: s.strength } : { image_size: { width: s.width, height: s.height } }) };
      const r = await video.httpJson(`https://queue.fal.run/${s.model}`, { method: 'POST', headers: { Authorization: 'Key ' + key }, body });
      for (const u of [r && r.status_url, r && r.response_url]) if (!/^https:\/\/queue\.fal\.run\//.test(String(u || ''))) throw error('fal.ai sent an unexpected answer (no queue address).', 502);
      return { remoteId: r.request_id, statusUrl: r.status_url, responseUrl: r.response_url, cancelUrl: r.cancel_url };
    },
    async poll(t, key) {
      const st = await video.httpJson(t.statusUrl, { headers: { Authorization: 'Key ' + key } });
      if (st.status !== 'COMPLETED') return { done: false, progress: st.status === 'IN_QUEUE' ? 'waiting in fal.ai\'s queue' : 'drawing on fal.ai' };
      if (st.error) throw error('fal.ai: ' + String(st.error).slice(0, 300), 502);
      const out = await video.httpJson(t.responseUrl, { headers: { Authorization: 'Key ' + key } });
      const flagged = Array.isArray(out && out.has_nsfw_concepts) && out.has_nsfw_concepts.some(Boolean);
      return { done: true, urls: ((out && out.images) || []).map(i => i && i.url).filter(Boolean), flagged };
    },
    async cancel(t, key) { if (t.cancelUrl && /^https:\/\/queue\.fal\.run\//.test(t.cancelUrl)) await video.httpJson(t.cancelUrl, { method: 'PUT', headers: { Authorization: 'Key ' + key } }).catch(() => {}); },
  },
  'kling-image': {
    async submit(s, key, image) {
      const body = { model_name: s.model, prompt: s.prompt, resolution: s.resolution, aspect_ratio: s.aspect, n: s.count, ...(image ? { image } : {}) };
      const r = await video.httpJson('https://api-singapore.klingai.com/v1/images/generations', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body });
      if (!r || r.code !== 0 || !r.data || !r.data.task_id) throw error('Kling: ' + String((r && r.message) || 'the task was not accepted').slice(0, 300), 502);
      return { remoteId: String(r.data.task_id) };
    },
    async poll(t, key) {
      const r = await video.httpJson('https://api-singapore.klingai.com/v1/images/generations/' + encodeURIComponent(t.remoteId), { headers: { Authorization: 'Bearer ' + key } });
      const d = r && r.data;
      if (!d) return { done: false, progress: 'waiting for Kling' };
      if (d.task_status === 'failed') throw error('Kling: ' + String(d.task_status_msg || 'the task failed').slice(0, 300), 502);
      if (d.task_status !== 'succeed') return { done: false, progress: d.task_status === 'submitted' ? 'waiting in Kling\'s queue' : 'drawing on Kling' };
      return { done: true, urls: ((d.task_result && d.task_result.images) || []).map(i => i && i.url).filter(Boolean) };
    },
    async cancel() {},
  },
};

function startOnline(store, dataDir, input, id, mode) {
  const e = BY_ID[id];
  if (!video.networkOn(store)) throw error('Online pictures need network access. Turn on Settings > Privacy > "Allow network access", or choose an engine on this computer.', 403);
  if (!video.keyStored(store, e.secret)) throw error(`${e.label} needs an API key (${e.keyHelp}). Add it in Settings > Picture engines.`, 412);
  const settings = onlineSettings(store, input, id, mode);
  const image = settings.sourceMediaId ? video.imageData(store, dataDir, settings.sourceMediaId, id === 'kling-image' ? { raw: true, types: /^image\/(png|jpeg)$/ } : {}) : null;
  const job = { id: 'gen_' + crypto.randomBytes(8).toString('hex'), type: 'image-generation', status: 'running', settings, promptId: null, mediaIds: [], error: null, progress: 'sending to ' + settings.provider, cancelRequested: false, createdAt: new Date().toISOString(), finishedAt: null };
  store.put('generationJobs', job);
  const provider = PROVIDERS[id];
  const done = (async () => {
    let key = null;
    try {
      key = desktopSecurity.getSecret(store, dataDir, e.secret);
      const ticket = await provider.submit(settings, key, image);
      job.settings = { ...job.settings, remoteId: ticket.remoteId }; store.put('generationJobs', job);
      const deadline = Date.now() + TIMEOUT_MS;
      let result = null;
      while (!result) {
        if (store.get('generationJobs', job.id)?.cancelRequested) { job.cancelRequested = true; await provider.cancel(ticket, key); throw error('Cancelled (the service may still finish and bill it).', 499); }
        if (Date.now() > deadline) throw error(`${settings.provider} took longer than 15 minutes.`, 504);
        const p = await provider.poll(ticket, key);
        if (p.done) result = p; else { if (p.progress !== job.progress) { job.progress = p.progress; store.put('generationJobs', job); } await video.sleep(POLL_MS); }
      }
      if (!result.urls.length) throw error(`${settings.provider} finished without a picture.`, 502);
      job.progress = 'downloading'; store.put('generationJobs', job);
      const ids = [];
      for (const [i, url] of result.urls.entries()) {
        const buffer = await video.download(url, MAX_IMAGE_BYTES);
        ids.push(media.saveMedia(store, dataDir, { buffer, originalName: settings.prompt.slice(0, 60) + (result.urls.length > 1 ? ` (${i + 1})` : ''), source: id, expectKind: 'image',
          provenance: { generator: id, ...settings, jobId: job.id, flagged: Boolean(result.flagged) } }).id);
      }
      job.mediaIds = ids; job.status = 'done'; job.progress = null;
      if (result.flagged) job.notice = 'fal.ai\'s safety check flagged a picture; flagged pictures come back black.';
    } catch (err) { job.status = err.statusCode === 499 ? 'cancelled' : 'failed'; job.error = err.message || String(err); }
    finally { key = null; job.finishedAt = new Date().toISOString(); store.put('generationJobs', job); }
  })();
  return { job, done };
}

/* --------------------------------- start ---------------------------------- */

/** mode 'text' (POST /api/images/generate) or 'img2img'. Returns {job, done, engine}. */
async function start(store, dataDir, input = {}, mode = 'text') {
  const engine = resolveId(dataDir, input.engine);
  let started;
  if (engine === 'comfy-here') started = mode === 'img2img' ? await imageGen.generateFromImage(store, dataDir, input) : await imageGen.generate(store, dataDir, input);
  else if (engine === 'comfy-gpu') {
    const url = video.gpuUrl(dataDir);
    started = await imageGen.withBase(url, async () => {
      // A checkpoint or LoRA picked from this computer's list may not be on the GPU machine: use its first one instead.
      const st = await imageGen.status({ remote: true });
      if (!st.reachable) throw error(`The GPU machine's ComfyUI is not reachable at ${url}. Start the GPU machine and double-click "Connect GPU machine.command".`, 503);
      const req = { ...input };
      if (req.checkpoint && !(st.checkpoints || []).includes(req.checkpoint)) delete req.checkpoint;
      if (req.lora && !(st.loras || []).includes(req.lora)) delete req.lora;
      return mode === 'img2img' ? imageGen.generateFromImage(store, dataDir, req, { ensureLocal: false }) : imageGen.generate(store, dataDir, req, { ensureLocal: false });
    });
  } else started = startOnline(store, dataDir, input, engine, mode);
  started.job.settings = { ...started.job.settings, engineId: engine };
  store.put('generationJobs', started.job);
  return { ...started, engine };
}

module.exports = { ENGINES, status, engineStatus, start, startOnline, onlineSettings, resolveId, setDefault, defaultEngine, usesLocalMemory, saveKey, removeKey, PROVIDERS };
