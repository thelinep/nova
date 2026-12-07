'use strict';
/* ===========================================================================
 * NOVA Runtime — where AI video is made, chosen per machine
 *
 * Each Workstation (each data folder, so each Mac or PC) picks its own
 * default video engine in Settings > Video engines:
 *
 *  • camera     Camera moves over a still (ffmpeg). Seconds, free, no AI.
 *  • ltx-mac    LTX-2 on this Mac (MLX), with sound. Several minutes a clip.
 *  • wan-local  Wan 2.2 in ComfyUI on this computer. Slow without an Nvidia GPU.
 *  • wan-gpu    Wan 2.2 in ComfyUI on a rented or own GPU machine (RunPod,
 *               Vast.ai, E2E Networks, a PC with an RTX card), reached through
 *               an SSH tunnel on this computer's loopback (127.0.0.1:8189 by
 *               default). Workstation still talks only to 127.0.0.1.
 *  • fal-ltx    LTX-2 Fast on fal.ai (online, per-second billing).
 *  • ltx-api    LTX-2.3 Fast on the LTX API by Lightricks (online).
 *  • kling      Kling 3.0 on the Kling API (online, credits).
 *
 * Online engines need Settings > Privacy > "Allow network access" and an API
 * key, which is stored encrypted in this data folder (lib/desktop-security)
 * and is never sent back to the page. The prompt and the picture go to that
 * company; nothing else does.
 * ========================================================================= */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const media = require('./media');
const imageGen = require('./image-gen');
const videoGen = require('./video-gen');
const videoLtx = require('./video-ltx');
const desktopSecurity = require('./desktop-security');

const CONFIG_FILE = 'video-engines.json';
const DEFAULT_GPU_PORT = 8189;
const POLL_MS = 5000;
const ONLINE_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // ~6.7 MB once base64-encoded; LTX takes 7 MB, fal and Kling more
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

const ENGINES = [
  { id: 'camera', label: 'Camera moves over a picture', where: 'this computer', sound: false, inputs: ['image'],
    time: 'a few seconds', cost: 'free', note: 'Zoom and pan over a still; no AI motion.' },
  { id: 'ltx-mac', label: 'LTX-2 on this Mac', where: 'this computer', sound: true, inputs: ['text', 'image'],
    time: 'several minutes a clip (480p, up to 5 s on an 18 GB Mac)', cost: 'free' },
  { id: 'wan-local', label: 'Wan 2.2 in ComfyUI on this computer', where: 'this computer', sound: false, inputs: ['image'],
    time: 'about 9 minutes per 5 s 720p clip on an RTX 4090; much slower on a Mac', cost: 'free' },
  { id: 'wan-gpu', label: 'Wan 2.2 on your GPU machine (RunPod, Vast.ai, E2E Networks or your own PC)', where: 'GPU machine', sound: false, inputs: ['image'],
    time: 'about 9 minutes per 5 s 720p clip on an RTX 4090; faster on an L40S or A100', cost: 'the GPU rent per hour while the machine is on',
    note: 'Run scripts/gpu-machine-setup.sh on the GPU machine once, then double-click "Connect GPU machine.command" here.' },
  { id: 'fal-ltx', label: 'LTX-2 Fast on fal.ai', where: 'online', sound: true, inputs: ['text', 'image'], secret: 'provider-fal',
    time: 'usually under a minute', cost: '$0.04 a second at 1080p (a 6 s clip is about $0.24)', keyHelp: 'fal.ai > Dashboard > Keys' },
  { id: 'ltx-api', label: 'LTX-2.3 Fast on the LTX API (Lightricks)', where: 'online', sound: true, inputs: ['text', 'image'], secret: 'provider-ltx',
    time: 'usually under a minute', cost: 'per second of video, billed by Lightricks (see your LTX console)', keyHelp: 'console.ltx.video > API keys' },
  { id: 'kling', label: 'Kling 3.0 (Kling API)', where: 'online', sound: true, inputs: ['text', 'image'], secret: 'provider-kling',
    time: 'about 1 to 3 minutes, longer when Kling is busy', cost: 'Kling API credits per clip', keyHelp: 'Kling developer console > API keys' },
];
const BY_ID = Object.fromEntries(ENGINES.map(e => [e.id, e]));
const LEGACY = { ltx: 'ltx-mac', wan: 'wan-local' };
const ONLINE = new Set(['fal-ltx', 'ltx-api', 'kling']);

function error(message, statusCode = 400) { return Object.assign(new Error(message), { statusCode }); }

let fetchImpl = (...a) => fetch(...a);
/** For tests: replace the HTTP client used for online engines. */
function setFetch(fn) { fetchImpl = typeof fn === 'function' ? fn : (...a) => fetch(...a); }
let sleepImpl = ms => new Promise(r => setTimeout(r, ms));
function setSleep(fn) { sleepImpl = typeof fn === 'function' ? fn : (ms => new Promise(r => setTimeout(r, ms))); }

/* ------------------------------ settings ---------------------------------- */

function configPath(dataDir) { return path.join(dataDir, CONFIG_FILE); }
function readConfig(dataDir) {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(configPath(dataDir), 'utf8')) || {}; } catch (_) {}
  const defaultEngine = BY_ID[raw.defaultEngine] ? raw.defaultEngine : 'ltx-mac';
  const port = Number(raw.gpuPort);
  const out = { defaultEngine, gpuPort: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_GPU_PORT };
  if (typeof raw.defaultImageEngine === 'string' && /^[a-z-]{2,40}$/.test(raw.defaultImageEngine)) out.defaultImageEngine = raw.defaultImageEngine; // checked by lib/image-engines
  return out;
}
function writeConfig(dataDir, patch = {}) {
  const cur = readConfig(dataDir);
  if (patch.defaultEngine !== undefined) {
    if (!BY_ID[patch.defaultEngine]) throw error('Unknown video engine: ' + String(patch.defaultEngine).slice(0, 40));
    cur.defaultEngine = patch.defaultEngine;
  }
  if (patch.defaultImageEngine !== undefined) cur.defaultImageEngine = String(patch.defaultImageEngine); // lib/image-engines validates it first
  if (patch.gpuPort !== undefined) {
    const port = Number(patch.gpuPort);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw error('The GPU tunnel port must be a whole number from 1024 to 65535.');
    if (port === 8188 || port === 8000 || port === 8787 || port === 11434) throw error(`Port ${port} is used by this computer's own services; choose another, such as 8189.`);
    cur.gpuPort = port;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(configPath(dataDir), JSON.stringify(cur, null, 2));
  return cur;
}
function gpuUrl(dataDir) { return `http://127.0.0.1:${readConfig(dataDir).gpuPort}`; }

function resolveId(dataDir, requested) {
  if (requested === undefined || requested === null || requested === '' || requested === 'default') return readConfig(dataDir).defaultEngine;
  const id = LEGACY[requested] || requested;
  if (!BY_ID[id]) throw error('Unknown video engine: ' + String(requested).slice(0, 40));
  return id;
}

function keyStored(store, secretId) { try { return Boolean(store.get('secretRecords', secretId)); } catch (_) { return false; } }
function networkOn(store) { const p = store.get('preferences', 'default'); return Boolean(p && p.webAccess); }

const PROVIDER_LABEL = { 'provider-fal': 'fal.ai', 'provider-ltx': 'LTX API (Lightricks)', 'provider-kling': 'Kling API' };
/** Saves a company's API key (one key per company, shared by its picture and video engines), encrypted. Never returned. */
function saveProviderKey(store, dataDir, secretId, value) {
  if (!PROVIDER_LABEL[secretId]) throw error('This engine does not use an API key.');
  const key = String(value || '').trim();
  if (key.length < 8 || key.length > 4096 || /\s/.test(key)) throw error('Paste the whole API key (no spaces).');
  return desktopSecurity.putSecret(store, dataDir, { id: secretId, label: PROVIDER_LABEL[secretId] + ' API key', value: key });
}
/** Saves an engine's API key, encrypted, in this data folder. The key is never returned. */
function saveKey(store, dataDir, engineId, value) {
  const engine = BY_ID[LEGACY[engineId] || engineId];
  if (!engine || !engine.secret) throw error('This engine does not use an API key.');
  const saved = saveProviderKey(store, dataDir, engine.secret, value);
  return { engine: engine.id, stored: true, updatedAt: saved.updatedAt };
}
function removeKey(store, engineId) {
  const engine = BY_ID[LEGACY[engineId] || engineId];
  if (!engine || !engine.secret) throw error('This engine does not use an API key.');
  if (typeof store.delete === 'function') store.delete('secretRecords', engine.secret);
  return { engine: engine.id, stored: keyStored(store, engine.secret) };
}

/* ------------------------------- status ----------------------------------- */

async function engineStatus(store, dataDir, id) {
  const meta = BY_ID[id];
  const out = { ...meta, ready: false, missing: [], notes: meta.note ? [meta.note] : [] };
  delete out.note;
  try {
    if (id === 'camera') {
      const s = videoGen.motionStatus(dataDir);
      out.ready = s.ready; if (!s.ready) out.missing.push(s.error || 'ffmpeg');
    } else if (id === 'ltx-mac') {
      const s = videoLtx.status();
      out.ready = s.ready; out.missing.push(...s.missing); out.notes.push(...(s.notes || []));
    } else if (id === 'wan-local') {
      const s = await videoGen.aiStatus();
      out.ready = s.reachable && s.ready;
      if (!s.reachable) out.missing.push('ComfyUI running on this computer');
      out.missing.push(...(s.missing || [])); out.notes.push(...(s.notes || []));
    } else if (id === 'wan-gpu') {
      const url = gpuUrl(dataDir);
      out.url = url;
      const s = await imageGen.withBase(url, () => videoGen.aiStatus({ remote: true }));
      out.ready = s.reachable && s.ready;
      out.device = s.device || null;
      if (!s.reachable) out.missing.push(`the GPU machine's ComfyUI at ${url}: start the GPU machine, then double-click "Connect GPU machine.command"`);
      else out.missing.push(...(s.missing || []).map(m => 'on the GPU machine: ' + m));
    } else if (ONLINE.has(id)) {
      out.keyStored = keyStored(store, meta.secret);
      if (!networkOn(store)) out.missing.push('network access: Settings > Privacy > "Allow network access"');
      if (!out.keyStored) out.missing.push(`an API key (${meta.keyHelp}), saved in Settings > Video engines`);
      out.ready = out.missing.length === 0;
      out.notes.push('Your prompt and picture are sent to this company to make the clip.');
    }
  } catch (e) { out.ready = false; out.missing.push(e.message); }
  return out;
}

async function status(store, dataDir) {
  const cfg = readConfig(dataDir);
  const engines = await Promise.all(ENGINES.map(e => engineStatus(store, dataDir, e.id)));
  return { defaultEngine: cfg.defaultEngine, gpuPort: cfg.gpuPort, gpuUrl: `http://127.0.0.1:${cfg.gpuPort}`, network: networkOn(store), engines };
}

/* ------------------------------ online jobs ------------------------------- */

function onlineSettings(store, input, engineId) {
  const record = input.mediaId ? media.getMedia(store, input.mediaId) : null;
  if (record && record.kind !== 'image') throw error('Choose an image to animate.');
  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw error('Describe the motion and sound you want, e.g. "slow push-in, waves crash, gulls call".');
  if (prompt.length > 2000) throw error('The prompt is limited to 2,000 characters.');
  const want = Number(input.seconds);
  const s = Number.isFinite(want) ? want : 6;
  let seconds, resolution, model;
  if (engineId === 'kling') { seconds = Math.min(15, Math.max(3, Math.round(s))); resolution = ['720p', '1080p'].includes(input.resolution) ? input.resolution : '720p'; model = 'kling-3.0'; }
  else {
    seconds = [6, 8, 10].find(d => d >= s) || 10;
    if (engineId === 'fal-ltx') { resolution = '1080p'; model = 'fal-ai/ltx-2/fast'; }
    else { resolution = '1920x1080'; model = 'ltx-2-3-fast'; }
  }
  const aspect = ['16:9', '9:16', '1:1'].includes(input.aspect) ? input.aspect : '16:9';
  const estimatedCost = engineId === 'fal-ltx' ? `about $${(seconds * 0.04).toFixed(2)}` : engineId === 'kling' ? 'Kling credits' : 'per-second LTX API price';
  return { engine: engineId, provider: { 'fal-ltx': 'fal.ai', 'ltx-api': 'Lightricks LTX API', kling: 'Kling API' }[engineId], model,
    input: record ? 'image-to-video' : 'text-to-video', mediaId: record ? record.id : null, sourceName: record ? record.originalName : null,
    prompt, seconds, resolution, aspect, audio: true, estimatedCost };
}

function imageData(store, dataDir, mediaId, { raw = false, types = /^image\/(png|jpeg|webp)$/ } = {}) {
  const record = media.getMedia(store, mediaId);
  if (!types.test(record.mime)) throw error(types.test('image/webp') ? 'Online engines take PNG, JPEG or WebP pictures.' : 'This service takes PNG or JPEG pictures.');
  const buf = fs.readFileSync(media.filePath(dataDir, record));
  if (buf.length > MAX_IMAGE_BYTES) throw error('This picture is too large to send (over 5 MB). Make a smaller copy first, e.g. with Upscale set to a smaller size.', 413);
  const b64 = buf.toString('base64');
  return raw ? b64 : `data:${record.mime};base64,${b64}`;
}

async function httpJson(url, { method = 'GET', headers = {}, body, timeoutMs = 60000 } = {}) {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try { res = await fetchImpl(url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined, signal: controller.signal }); }
  catch (e) { throw error(`Could not reach ${new URL(url).host} (${e.name === 'AbortError' ? 'timed out' : e.message}).`, 502); }
  finally { clearTimeout(timer); }
  const text = await res.text().catch(() => '');
  let json = null; try { json = text ? JSON.parse(text) : null; } catch (_) {}
  if (!res.ok) {
    const msg = (json && (json.error?.message || json.detail?.[0]?.msg || json.detail || json.message)) || text.slice(0, 200) || res.statusText;
    const hint = res.status === 401 || res.status === 403 ? ' Check the API key in Settings > Video engines.' : res.status === 402 ? ' The account has no credit left.' : '';
    throw error(`${new URL(url).host} answered ${res.status}: ${String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 300)}.${hint}`, res.status === 401 || res.status === 403 ? 401 : 502);
  }
  return json;
}

const PROVIDERS = {
  'fal-ltx': {
    async submit(s, key, image) {
      const app = s.input === 'image-to-video' ? 'image-to-video' : 'text-to-video';
      const body = { prompt: s.prompt, duration: s.seconds, resolution: s.resolution, fps: 25, generate_audio: true, ...(image ? { image_url: image } : {}) };
      const r = await httpJson(`https://queue.fal.run/fal-ai/ltx-2/${app}/fast`, { method: 'POST', headers: { Authorization: 'Key ' + key }, body });
      for (const u of [r && r.status_url, r && r.response_url]) if (!/^https:\/\/queue\.fal\.run\//.test(String(u || ''))) throw error('fal.ai sent an unexpected answer (no queue address).', 502);
      return { remoteId: r.request_id, statusUrl: r.status_url, responseUrl: r.response_url, cancelUrl: r.cancel_url };
    },
    async poll(t, key) {
      const st = await httpJson(t.statusUrl, { headers: { Authorization: 'Key ' + key } });
      if (st.status !== 'COMPLETED') return { done: false, progress: st.status === 'IN_QUEUE' ? `waiting in fal.ai's queue${st.queue_position != null ? ' (position ' + st.queue_position + ')' : ''}` : 'making the clip on fal.ai' };
      if (st.error) throw error('fal.ai: ' + String(st.error).slice(0, 300), 502);
      const out = await httpJson(t.responseUrl, { headers: { Authorization: 'Key ' + key } });
      return { done: true, videoUrl: out && out.video && out.video.url };
    },
    async cancel(t, key) { if (t.cancelUrl && /^https:\/\/queue\.fal\.run\//.test(t.cancelUrl)) await httpJson(t.cancelUrl, { method: 'PUT', headers: { Authorization: 'Key ' + key } }).catch(() => {}); },
  },
  'ltx-api': {
    async submit(s, key, image) {
      const kind = s.input === 'image-to-video' ? 'image-to-video' : 'text-to-video';
      const body = { prompt: s.prompt, model: s.model, duration: s.seconds, resolution: s.resolution, generate_audio: true, ...(image ? { image_uri: image } : {}) };
      const r = await httpJson(`https://api.ltx.io/v2/${kind}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body });
      if (!r || !/^[A-Za-z0-9_-]{4,100}$/.test(String(r.id || ''))) throw error('The LTX API sent an unexpected answer (no job id).', 502);
      return { remoteId: r.id, kind };
    },
    async poll(t, key) {
      const st = await httpJson(`https://api.ltx.io/v2/${t.kind}/${encodeURIComponent(t.remoteId)}`, { headers: { Authorization: 'Bearer ' + key } });
      if (st.status === 'failed') throw error('LTX API: ' + String(st.error?.message || st.error?.type || 'the job failed').slice(0, 300), 502);
      if (st.status !== 'completed') return { done: false, progress: st.status === 'pending' ? 'waiting on the LTX API' : 'making the clip on the LTX API' };
      return { done: true, videoUrl: st.result && (st.result.video_url || Object.values(st.result).find(v => typeof v === 'string' && /^https:/.test(v))) };
    },
    async cancel() {},
  },
  kling: {
    async submit(s, key, image) {
      const settings = { multi_shot: false, audio: 'native', resolution: s.resolution, duration: s.seconds };
      const r = image
        ? await httpJson('https://api-singapore.klingai.com/image-to-video/kling-3.0', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: { contents: [{ type: 'prompt', text: s.prompt }, { type: 'first_frame', url: image }], settings } })
        : await httpJson('https://api-singapore.klingai.com/text-to-video/kling-3.0', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: { prompt: s.prompt, settings: { ...settings, aspect_ratio: s.aspect } } });
      if (!r || r.code !== 0 || !r.data || !r.data.id) throw error('Kling: ' + String((r && r.message) || 'the task was not accepted').slice(0, 300), 502);
      return { remoteId: String(r.data.id) };
    },
    async poll(t, key) {
      const r = await httpJson('https://api-singapore.klingai.com/tasks?task_ids=' + encodeURIComponent(t.remoteId), { headers: { Authorization: 'Bearer ' + key } });
      const task = r && Array.isArray(r.data) ? r.data.find(x => String(x.id) === t.remoteId) || r.data[0] : null;
      if (!task) return { done: false, progress: 'waiting for Kling' };
      if (task.status === 'failed') throw error('Kling: ' + String(task.message || 'the task failed').slice(0, 300), 502);
      if (task.status !== 'succeeded') return { done: false, progress: task.status === 'submitted' ? 'waiting in Kling\'s queue' : 'making the clip on Kling' };
      const out = (task.outputs || []).find(o => o && o.url && (!o.type || o.type === 'video'));
      return { done: true, videoUrl: out && out.url };
    },
    async cancel() {},
  },
};

async function download(url, max = MAX_VIDEO_BYTES) {
  if (!/^https:\/\//.test(String(url || ''))) throw error('The service did not return a file address.', 502);
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 5 * 60 * 1000);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) throw error(`Downloading the result failed (${res.status}).`, 502);
    const len = Number(res.headers && res.headers.get && res.headers.get('content-length'));
    if (len > max) throw error('The file is too large.', 502);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > max) throw error('The file is too large.', 502);
    return buf;
  } finally { clearTimeout(timer); }
}

function startOnline(store, dataDir, input, engineId) {
  const st = BY_ID[engineId];
  if (!networkOn(store)) throw error('Online video needs network access. Turn on Settings > Privacy > "Allow network access", or choose an engine on this computer.', 403);
  if (!keyStored(store, st.secret)) throw error(`${st.label} needs an API key (${st.keyHelp}). Add it in Settings > Video engines.`, 412);
  const settings = onlineSettings(store, input, engineId);
  const image = settings.mediaId ? imageData(store, dataDir, settings.mediaId, { raw: engineId === 'kling' }) : null;
  const job = { id: 'gen_' + crypto.randomBytes(8).toString('hex'), type: 'video-online', status: 'running', settings, promptId: null, mediaIds: [], error: null, progress: 'sending to ' + settings.provider, cancelRequested: false, createdAt: new Date().toISOString(), finishedAt: null };
  store.put('generationJobs', job);
  const provider = PROVIDERS[engineId];
  const done = (async () => {
    let ticket = null, key = null;
    try {
      key = desktopSecurity.getSecret(store, dataDir, st.secret);
      ticket = await provider.submit(settings, key, image);
      job.settings = { ...job.settings, remoteId: ticket.remoteId }; store.put('generationJobs', job);
      const deadline = Date.now() + ONLINE_TIMEOUT_MS;
      let result = null;
      while (!result) {
        if (store.get('generationJobs', job.id)?.cancelRequested) { job.cancelRequested = true; await provider.cancel(ticket, key); throw error('Cancelled (the service may still finish and bill the clip).', 499); }
        if (Date.now() > deadline) throw error(`${settings.provider} took longer than 30 minutes; the clip may still appear in your account there.`, 504);
        const p = await provider.poll(ticket, key);
        if (p.done) result = p; else { if (p.progress && p.progress !== job.progress) { job.progress = p.progress; store.put('generationJobs', job); } await sleepImpl(POLL_MS); }
      }
      job.progress = 'downloading the clip'; store.put('generationJobs', job);
      const buffer = await download(result.videoUrl);
      const record = media.saveMedia(store, dataDir, { buffer, originalName: settings.prompt.slice(0, 60) + '.mp4', source: engineId, expectKind: 'video',
        provenance: { generator: engineId, ...settings, jobId: job.id } });
      job.mediaIds = [record.id]; job.status = 'done'; job.progress = null;
    } catch (e) { job.status = e.statusCode === 499 ? 'cancelled' : 'failed'; job.error = e.message || String(e); }
    finally { key = null; job.finishedAt = new Date().toISOString(); store.put('generationJobs', job); }
  })();
  return { job, done };
}

/* --------------------------------- start ---------------------------------- */

/** Starts a clip on the requested engine (or this machine's default). Returns {job, done, engine}. */
async function start(store, dataDir, input = {}) {
  const engine = resolveId(dataDir, input.engine);
  let started;
  if (engine === 'camera') {
    if (!input.mediaId) throw error('Camera moves need a picture. Add a shot, or choose an AI engine in Settings > Video engines.');
    const seconds = Number(input.seconds) || 4;
    started = videoGen.startMotion(store, dataDir, { shots: [{ mediaId: input.mediaId, move: input.move || 'push-in', seconds }], size: '1280x720', fps: 24 });
  } else if (engine === 'ltx-mac') started = videoLtx.start(store, dataDir, input);
  else if (engine === 'wan-local') started = await videoGen.startAi(store, dataDir, input);
  else if (engine === 'wan-gpu') {
    if (!input.mediaId) throw error('Wan 2.2 animates a picture. Add a shot first.');
    started = await imageGen.withBase(gpuUrl(dataDir), () => videoGen.startAi(store, dataDir, input, { ensureLocal: false }));
  } else started = startOnline(store, dataDir, input, engine);
  started.job.settings = { ...started.job.settings, engineId: engine };
  store.put('generationJobs', started.job);
  return { ...started, engine };
}

/** Whether a run on this engine uses this computer's memory (so other models should be freed first). */
function usesLocalMemory(engineId) { return ['ltx-mac', 'wan-local'].includes(engineId); }

module.exports = { httpJson, download, imageData, keyStored, networkOn, saveProviderKey, configPath, error, sleep: ms => sleepImpl(ms), fetchCall: (...a) => fetchImpl(...a), ENGINES, DEFAULT_GPU_PORT, readConfig, writeConfig, resolveId, status, engineStatus, saveKey, removeKey, start, startOnline, onlineSettings, usesLocalMemory, gpuUrl, setFetch, setSleep, PROVIDERS };
