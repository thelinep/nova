'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const media = require('../lib/media');
const engines = require('../lib/video-engines');
const imageGen = require('../lib/image-gen');

function store(){const s=new Map();return{all(n){return[...(s.get(n)?.values()||[])].map(r=>JSON.parse(JSON.stringify(r)));},get(n,id){const r=s.get(n)?.get(id);return r?JSON.parse(JSON.stringify(r)):null;},put(n,r){if(!s.has(n))s.set(n,new Map());s.get(n).set(r.id,JSON.parse(JSON.stringify(r)));return r;},delete(n,id){s.get(n)?.delete(id);}};}
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const MP4 = Buffer.concat([u32(20), Buffer.from('ftypisom'), u32(0), Buffer.from('isom'), u32(33), Buffer.from('hdlr'), u32(0), u32(0), Buffer.from('vide'), Buffer.alloc(13), Buffer.alloc(16)]);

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

test('settings: default engine and GPU tunnel port are kept per data folder and validated', () => {
  const dir = tmp('nova-ve-');
  assert.deepEqual(engines.readConfig(dir), { defaultEngine: 'ltx-mac', gpuPort: 8189 });
  assert.equal(engines.writeConfig(dir, { defaultEngine: 'fal-ltx' }).defaultEngine, 'fal-ltx');
  assert.equal(engines.readConfig(dir).defaultEngine, 'fal-ltx');
  assert.throws(() => engines.writeConfig(dir, { defaultEngine: 'sora' }), /Unknown video engine/);
  assert.throws(() => engines.writeConfig(dir, { gpuPort: 8188 }), /used by this computer/);
  assert.throws(() => engines.writeConfig(dir, { gpuPort: 80 }), /1024 to 65535/);
  assert.equal(engines.writeConfig(dir, { gpuPort: 9100 }).gpuPort, 9100);
  assert.equal(engines.gpuUrl(dir), 'http://127.0.0.1:9100');
  assert.equal(engines.resolveId(dir, undefined), 'fal-ltx', 'no engine = this machine\'s default');
  assert.equal(engines.resolveId(dir, 'ltx'), 'ltx-mac', 'old name ltx still works');
  assert.equal(engines.resolveId(dir, 'wan'), 'wan-local', 'old name wan still works');
});

test('ComfyUI override stays loopback-only', async () => {
  assert.throws(() => imageGen.withBase('http://10.0.0.5:8188', () => 1), /must run on this computer/);
  assert.equal(await imageGen.withBase('http://127.0.0.1:8189', async () => imageGen.baseUrl()), 'http://127.0.0.1:8189');
});

test('online engines need network access and a saved key; the key is stored encrypted and never returned', async () => {
  const db = store(), dir = tmp('nova-ve-');
  let st = await engines.engineStatus(db, dir, 'fal-ltx');
  assert.equal(st.ready, false);
  assert.ok(st.missing.some(m => /network access/.test(m)));
  assert.ok(st.missing.some(m => /API key/.test(m)));
  assert.throws(() => engines.saveKey(db, dir, 'fal-ltx', 'short'), /whole API key/);
  assert.throws(() => engines.saveKey(db, dir, 'camera', 'abcdefghijk'), /does not use an API key/);
  const saved = engines.saveKey(db, dir, 'fal-ltx', 'fal-key-1234567890');
  assert.equal(saved.stored, true);
  assert.equal(JSON.stringify(saved).includes('1234567890'), false);
  assert.equal(JSON.stringify(db.all('secretRecords')).includes('1234567890'), false, 'stored encrypted');
  db.put('preferences', { id: 'default', webAccess: true });
  st = await engines.engineStatus(db, dir, 'fal-ltx');
  assert.equal(st.ready, true);
  assert.equal(st.keyStored, true);
  assert.equal(JSON.stringify(await engines.status(db, dir)).includes('1234567890'), false, 'status never shows the key');
  assert.equal(engines.removeKey(db, 'fal-ltx').stored, false);
  db.put('preferences', { id: 'default', webAccess: false });
  assert.throws(() => engines.startOnline(db, dir, { prompt: 'x' }, 'fal-ltx'), /network access/);
});

test('online settings snap to what each service accepts', () => {
  const db = store();
  assert.equal(engines.onlineSettings(db, { prompt: 'p', seconds: 4 }, 'fal-ltx').seconds, 6);
  assert.equal(engines.onlineSettings(db, { prompt: 'p', seconds: 9 }, 'ltx-api').seconds, 10);
  assert.equal(engines.onlineSettings(db, { prompt: 'p', seconds: 30 }, 'fal-ltx').seconds, 10);
  assert.equal(engines.onlineSettings(db, { prompt: 'p', seconds: 2 }, 'kling').seconds, 3);
  assert.equal(engines.onlineSettings(db, { prompt: 'p', seconds: 20 }, 'kling').seconds, 15);
  assert.equal(engines.onlineSettings(db, { prompt: 'p' }, 'fal-ltx').estimatedCost, 'about $0.24');
  assert.throws(() => engines.onlineSettings(db, { prompt: ' ' }, 'kling'), /Describe the motion/);
});

async function runOnline(engineId, routes, input = {}) {
  const db = store(), dir = tmp('nova-ve-'), calls = [];
  db.put('preferences', { id: 'default', webAccess: true });
  engines.saveKey(db, dir, engineId, 'secret-key-abcdef');
  const still = input.withImage ? media.saveMedia(db, dir, { buffer: PNG, originalName: 'still.png' }) : null;
  engines.setFetch(fakeFetch(routes, calls)); engines.setSleep(async () => {});
  try {
    const { job, done } = engines.startOnline(db, dir, { prompt: 'waves crash, gulls call', seconds: 6, ...(still ? { mediaId: still.id } : {}) }, engineId);
    await done;
    return { db, dir, calls, job: db.get('generationJobs', job.id) };
  } finally { engines.setFetch(null); engines.setSleep(null); }
}

test('fal.ai: queue submit, poll, fetch result, download into the media library', async () => {
  let polls = 0;
  const { db, calls, job } = await runOnline('fal-ltx', [
    [/^https:\/\/queue\.fal\.run\/fal-ai\/ltx-2\/image-to-video\/fast$/, { body: { request_id: 'r1', status_url: 'https://queue.fal.run/fal-ai/ltx-2/requests/r1/status', response_url: 'https://queue.fal.run/fal-ai/ltx-2/requests/r1', cancel_url: 'https://queue.fal.run/fal-ai/ltx-2/requests/r1/cancel' } }],
    [/requests\/r1\/status$/, () => ({ body: { status: ++polls < 2 ? 'IN_QUEUE' : 'COMPLETED' } })],
    [/requests\/r1$/, { body: { video: { url: 'https://v3.fal.media/files/clip.mp4' } } }],
    [/^https:\/\/v3\.fal\.media\//, MP4],
  ], { withImage: true });
  assert.equal(job.status, 'done', job.error);
  assert.equal(calls[0].headers.Authorization, 'Key secret-key-abcdef');
  assert.match(calls[0].body.image_url, /^data:image\/png;base64,/);
  assert.equal(calls[0].body.duration, 6);
  assert.equal(calls[0].body.generate_audio, true);
  const clip = media.getMedia(db, job.mediaIds[0]);
  assert.equal(clip.kind, 'video');
  assert.equal(clip.provenance.generator, 'fal-ltx');
  assert.equal(JSON.stringify(job).includes('secret-key'), false, 'the key is not kept in the job');
});

test('LTX API: v2 job, poll until completed, result.video_url', async () => {
  let polls = 0;
  const { calls, job } = await runOnline('ltx-api', [
    [/^https:\/\/api\.ltx\.io\/v2\/text-to-video$/, { body: { id: 'job123', created_at: 'x' } }],
    [/v2\/text-to-video\/job123$/, () => ({ body: ++polls < 2 ? { id: 'job123', status: 'processing' } : { id: 'job123', status: 'completed', result: { video_url: 'https://storage.ltx.io/out.mp4' } } })],
    [/^https:\/\/storage\.ltx\.io\//, MP4],
  ]);
  assert.equal(job.status, 'done', job.error);
  assert.equal(calls[0].headers.Authorization, 'Bearer secret-key-abcdef');
  assert.equal(calls[0].body.model, 'ltx-2-3-fast');
  assert.equal(calls[0].body.resolution, '1920x1080');
});

test('Kling: image-to-video with first frame, /tasks poll, outputs url; failures are reported', async () => {
  const ok = await runOnline('kling', [
    [/image-to-video\/kling-3\.0$/, { body: { code: 0, data: { id: 't9', status: 'submitted' } } }],
    [/tasks\?task_ids=t9$/, { body: { code: 0, data: [{ id: 't9', status: 'succeeded', outputs: [{ type: 'video', url: 'https://p1.klingai.com/out.mp4' }] }] } }],
    [/^https:\/\/p1\.klingai\.com\//, MP4],
  ], { withImage: true });
  assert.equal(ok.job.status, 'done', ok.job.error);
  const body = ok.calls[0].body;
  assert.equal(body.contents[0].type, 'prompt');
  assert.equal(body.contents[1].type, 'first_frame');
  assert.doesNotMatch(body.contents[1].url, /^data:/, 'Kling takes plain base64');
  assert.equal(body.settings.audio, 'native');
  const bad = await runOnline('kling', [[/text-to-video\/kling-3\.0$/, { status: 401, body: { message: 'invalid api key' } }]]);
  assert.equal(bad.job.status, 'failed');
  assert.match(bad.job.error, /401.*Check the API key/);
});

test('start(): no engine uses the machine default; camera moves need a picture; GPU Wan needs a picture', async () => {
  const db = store(), dir = tmp('nova-ve-');
  engines.writeConfig(dir, { defaultEngine: 'camera' });
  await assert.rejects(engines.start(db, dir, { prompt: 'x' }), /Camera moves need a picture/);
  await assert.rejects(engines.start(db, dir, { prompt: 'x', engine: 'wan-gpu' }), /animates a picture/);
  assert.equal(engines.usesLocalMemory('ltx-mac'), true);
  assert.equal(engines.usesLocalMemory('wan-gpu'), false);
  assert.equal(engines.usesLocalMemory('fal-ltx'), false);
});

test('GPU machine status reports a closed tunnel plainly', async () => {
  const db = store(), dir = tmp('nova-ve-');
  const srv = http.createServer(); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const freePort = srv.address().port; await new Promise(r => srv.close(r)); // nothing listens there now
  engines.writeConfig(dir, { gpuPort: freePort });
  const st = await engines.engineStatus(db, dir, 'wan-gpu');
  assert.equal(st.ready, false);
  assert.ok(st.missing.some(m => /Connect GPU machine/.test(m)), st.missing.join(' | '));
});
