'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const media = require('../lib/media');
const video = require('../lib/video-engines');
const images = require('../lib/image-engines');

function store(){const s=new Map();return{all(n){return[...(s.get(n)?.values()||[])].map(r=>JSON.parse(JSON.stringify(r)));},get(n,id){const r=s.get(n)?.get(id);return r?JSON.parse(JSON.stringify(r)):null;},put(n,r){if(!s.has(n))s.set(n,new Map());s.get(n).set(r.id,JSON.parse(JSON.stringify(r)));return r;},delete(n,id){s.get(n)?.delete(id);}};}
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

function fakeFetch(routes, calls) {
  return async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    for (const [re, reply] of routes) if (re.test(url)) {
      const r = typeof reply === 'function' ? reply(url, init) : reply;
      if (Buffer.isBuffer(r)) return { ok: true, status: 200, headers: { get: () => String(r.length) }, arrayBuffer: async () => r, text: async () => '' };
      return { ok: (r.status || 200) < 400, status: r.status || 200, statusText: 'x', headers: { get: () => null }, text: async () => JSON.stringify(r.body) };
    }
    throw new Error('unexpected fetch ' + url);
  };
}

test('picture default is per data folder, kept next to the video settings, and validated', () => {
  const dir = tmp('nova-ie-');
  assert.equal(images.defaultEngine(dir), 'comfy-here');
  video.writeConfig(dir, { defaultEngine: 'kling' });
  images.setDefault(dir, 'fal-flux');
  assert.equal(images.defaultEngine(dir), 'fal-flux');
  assert.equal(video.readConfig(dir).defaultEngine, 'kling', 'the video default is untouched');
  video.writeConfig(dir, { gpuPort: 9200 });
  assert.equal(images.defaultEngine(dir), 'fal-flux', 'changing the video settings keeps the picture default');
  assert.throws(() => images.setDefault(dir, 'midjourney'), /Unknown picture engine/);
  assert.equal(images.resolveId(dir, undefined), 'fal-flux');
});

test('one key per company: a fal.ai key saved for video also serves pictures, and is never shown', async () => {
  const db = store(), dir = tmp('nova-ie-');
  db.put('preferences', { id: 'default', webAccess: true });
  video.saveKey(db, dir, 'fal-ltx', 'fal-shared-key-123456');
  const st = await images.engineStatus(db, dir, 'fal-flux');
  assert.equal(st.keyStored, true);
  assert.equal(st.ready, true);
  assert.equal(JSON.stringify(await images.status(db, dir)).includes('123456'), false);
  images.removeKey(db, 'fal-flux');
  assert.equal((await video.engineStatus(db, dir, 'fal-ltx')).keyStored, false, 'removing it removes it for video too');
});

test('online settings: fal gets the size and Change amount; Kling gets the nearest shape', () => {
  const db = store(), dir = tmp('nova-ie-');
  const src = media.saveMedia(db, dir, { buffer: PNG, originalName: 's.png' });
  const f = images.onlineSettings(db, { prompt: 'p', width: 1344, height: 768, batch: 2 }, 'fal-flux', 'text');
  assert.deepEqual([f.width, f.height, f.count, f.model], [1344, 768, 2, 'fal-ai/flux/dev']);
  assert.equal(f.estimatedCost, 'about $0.052');
  const g = images.onlineSettings(db, { prompt: 'p', mediaId: src.id, strength: 0.4 }, 'fal-flux', 'img2img');
  assert.equal(g.model, 'fal-ai/flux/dev/image-to-image');
  assert.equal(g.strength, 0.4);
  assert.equal(images.onlineSettings(db, { prompt: 'p', width: 1344, height: 768 }, 'kling-image', 'text').aspect, '16:9');
  assert.equal(images.onlineSettings(db, { prompt: 'p', width: 768, height: 1344 }, 'kling-image', 'text').aspect, '9:16');
  assert.throws(() => images.onlineSettings(db, { prompt: 'x'.repeat(2600) }, 'kling-image', 'text'), /2,500/);
});

async function run(id, routes, input = {}, mode = 'text') {
  const db = store(), dir = tmp('nova-ie-'), calls = [];
  db.put('preferences', { id: 'default', webAccess: true });
  images.saveKey(db, dir, id, 'secret-key-abcdef');
  const src = mode === 'img2img' ? media.saveMedia(db, dir, { buffer: PNG, originalName: 's.png' }) : null;
  video.setFetch(fakeFetch(routes, calls)); video.setSleep(async () => {});
  try {
    const { job, done } = images.startOnline(db, dir, { prompt: 'a chai glass at dawn', ...(src ? { mediaId: src.id } : {}), ...input }, id, mode);
    await done;
    return { db, calls, job: db.get('generationJobs', job.id) };
  } finally { video.setFetch(null); video.setSleep(null); }
}

test('fal.ai FLUX: text to picture through the queue, two pictures saved', async () => {
  let n = 0;
  const { db, calls, job } = await run('fal-flux', [
    [/^https:\/\/queue\.fal\.run\/fal-ai\/flux\/dev$/, { body: { request_id: 'q1', status_url: 'https://queue.fal.run/fal-ai/flux/requests/q1/status', response_url: 'https://queue.fal.run/fal-ai/flux/requests/q1' } }],
    [/q1\/status$/, () => ({ body: { status: ++n < 2 ? 'IN_PROGRESS' : 'COMPLETED' } })],
    [/requests\/q1$/, { body: { images: [{ url: 'https://v3.fal.media/a.png' }, { url: 'https://v3.fal.media/b.png' }], has_nsfw_concepts: [false, false] } }],
    [/^https:\/\/v3\.fal\.media\//, PNG],
  ], { batch: 2, width: 1024, height: 768 });
  assert.equal(job.status, 'done', job.error);
  assert.equal(job.mediaIds.length, 2);
  assert.deepEqual(calls[0].body.image_size, { width: 1024, height: 768 });
  assert.equal(calls[0].headers.Authorization, 'Key secret-key-abcdef');
  assert.equal(media.getMedia(db, job.mediaIds[0]).provenance.generator, 'fal-flux');
  assert.equal(JSON.stringify(job).includes('secret-key'), false);
});

test('fal.ai FLUX: picture to picture sends a data URI and the Change amount', async () => {
  const { calls, job } = await run('fal-flux', [
    [/flux\/dev\/image-to-image$/, { body: { request_id: 'q2', status_url: 'https://queue.fal.run/fal-ai/flux/requests/q2/status', response_url: 'https://queue.fal.run/fal-ai/flux/requests/q2' } }],
    [/q2\/status$/, { body: { status: 'COMPLETED' } }],
    [/requests\/q2$/, { body: { images: [{ url: 'https://v3.fal.media/c.png' }] } }],
    [/^https:\/\/v3\.fal\.media\//, PNG],
  ], { strength: 0.35 }, 'img2img');
  assert.equal(job.status, 'done', job.error);
  assert.match(calls[0].body.image_url, /^data:image\/png;base64,/);
  assert.equal(calls[0].body.strength, 0.35);
  assert.equal(calls[0].body.image_size, undefined);
});

test('Kling Image 3.0: plain base64 reference, poll until succeed, errors are reported', async () => {
  const ok = await run('kling-image', [
    [/v1\/images\/generations$/, { body: { code: 0, data: { task_id: 'k1', task_status: 'submitted' } } }],
    [/v1\/images\/generations\/k1$/, { body: { code: 0, data: { task_id: 'k1', task_status: 'succeed', task_result: { images: [{ index: 0, url: 'https://p1.klingai.com/i.png' }] } } } }],
    [/^https:\/\/p1\.klingai\.com\//, PNG],
  ], {}, 'img2img');
  assert.equal(ok.job.status, 'done', ok.job.error);
  assert.equal(ok.calls[0].body.model_name, 'kling-v3');
  assert.doesNotMatch(ok.calls[0].body.image, /^data:/);
  const bad = await run('kling-image', [
    [/v1\/images\/generations$/, { body: { code: 0, data: { task_id: 'k2' } } }],
    [/generations\/k2$/, { body: { code: 0, data: { task_id: 'k2', task_status: 'failed', task_status_msg: 'risk control' } } }],
  ]);
  assert.equal(bad.job.status, 'failed');
  assert.match(bad.job.error, /Kling: risk control/);
});

test('GPU machine: picture jobs go through the tunnel; a checkpoint missing there falls back to the GPU machine\'s own', async () => {
  const db = store(), dir = tmp('nova-ie-'), seen = [];
  const PNGOUT = PNG;
  const srv = http.createServer((q, r) => { let b = []; q.on('data', d => b.push(d)); q.on('end', () => {
    seen.push(q.method + ' ' + q.url); const j = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (q.url === '/system_stats') return j({ system: {}, devices: [{ name: 'cuda:0 NVIDIA L40S' }] });
    if (q.url === '/object_info/CheckpointLoaderSimple') return j({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['sd_xl_base_1.0.safetensors']] } } } });
    if (q.url.startsWith('/object_info/')) return j({});
    if (q.url === '/prompt') { seen.push('graph ' + JSON.parse(Buffer.concat(b)).prompt['4'].inputs.ckpt_name); return j({ prompt_id: 'p9' }); }
    if (q.url.startsWith('/history/')) return j({ p9: { status: { status_str: 'success' }, outputs: { '9': { images: [{ filename: 'nova_1.png', subfolder: '', type: 'output' }] } } } });
    if (q.url.startsWith('/view')) { r.writeHead(200, { 'Content-Type': 'image/png' }); return r.end(PNGOUT); }
    j({});
  }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    video.writeConfig(dir, { gpuPort: srv.address().port });
    const st = await images.engineStatus(db, dir, 'comfy-gpu');
    assert.equal(st.ready, true, st.missing.join(' | '));
    assert.equal(st.device, 'cuda:0 NVIDIA L40S');
    const { job, done } = await images.start(db, dir, { engine: 'comfy-gpu', prompt: 'a red kite', checkpoint: 'my-local-only.safetensors', width: 512, height: 512, steps: 4 });
    await done;
    const saved = db.get('generationJobs', job.id);
    assert.equal(saved.status, 'done', saved.error);
    assert.equal(saved.settings.engineId, 'comfy-gpu');
    assert.ok(seen.includes('graph sd_xl_base_1.0.safetensors'), seen.join(' | '));
  } finally { srv.close(); }
});
