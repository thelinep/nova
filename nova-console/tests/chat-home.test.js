'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

async function start(env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-chat-home-'));
  const chat = path.join(dir, 'data', 'chat'); // where launchers/Update Maataa chat puts it
  fs.mkdirSync(path.join(chat, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(chat, 'index.html'), '<!doctype html><title>MAATAA chat</title><div id="root"></div>');
  fs.writeFileSync(path.join(chat, 'assets', 'app.js'), 'console.log("chat")');
  const seen = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      seen.push({ method: req.method, url: req.url, origin: req.headers.origin, body });
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.write('{"message":{"content":"Na"}}\n');
      setTimeout(() => res.end('{"message":{"content":"maste"},"done":true}\n'), 20);
    });
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const child = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: '0', DATA_DIR: path.join(dir, 'data'), NOVA_LIBRARY_DIR: path.join(dir, 'library'),
      OLLAMA_HOST: 'http://127.0.0.1:' + upstream.address().port, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = await new Promise((resolve, reject) => {
    let out = ''; const t = setTimeout(() => reject(new Error('startup: ' + out)), 15000);
    child.stdout.on('data', d => { out += d; const m = out.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/); if (m) { clearTimeout(t); resolve(m[1]); } });
    child.stderr.on('data', d => { out += d; });
  });
  return { base, seen, async stop() { child.kill('SIGTERM'); upstream.closeAllConnections(); await new Promise(r => upstream.close(r)); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const get = (url, opts = {}) => fetch(url, { redirect: 'manual', ...opts });

test('the chat is the main page, the console moves to /console, and /nova and /ollama work', { timeout: 30000 }, async () => {
  const s = await start({});
  try {
    const home = await get(s.base + '/');
    assert.equal(home.status, 302); assert.equal(home.headers.get('location'), '/chat/');
    const chat = await get(s.base + '/chat/');
    assert.match(await chat.text(), /MAATAA chat/);
    assert.match(await (await get(s.base + '/chat/projects/general')).text(), /MAATAA chat/, 'paths the chat routes itself get its page');
    const js = await get(s.base + '/chat/assets/app.js');
    assert.equal(js.status, 200); assert.match(js.headers.get('content-type'), /javascript/);
    assert.notEqual((await get(s.base + '/chat/../server.js')).status, 200);
    const consolePage = await (await get(s.base + '/console')).text();
    assert.ok(consolePage.length > 1000 && !/MAATAA chat<\/title>/.test(consolePage), 'the older console is still there');
    const models = await get(s.base + '/nova/api/store/models');
    assert.equal(models.status, 200); assert.ok(Array.isArray(await models.json()));
    const put = await get(s.base + '/nova/api/store/models', { method: 'PUT', headers: { Origin: s.base, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'm1', name: 'M1', runtime: 'ollama' }) });
    assert.equal(put.status, 200);
    const reply = await get(s.base + '/ollama/api/chat', { method: 'POST', headers: { Origin: s.base, 'Content-Type': 'application/json' }, body: '{"model":"m1","messages":[]}' });
    assert.equal(reply.status, 200);
    assert.equal(await reply.text(), '{"message":{"content":"Na"}}\n{"message":{"content":"maste"},"done":true}\n');
    const sent = s.seen.find(x => x.url === '/api/chat');
    assert.ok(sent); assert.equal(sent.body, '{"model":"m1","messages":[]}');
    assert.notEqual(sent.origin, s.base, 'Ollama sees its own origin, not the page');
    const cross = await get(s.base + '/ollama/api/chat', { method: 'POST', headers: { Origin: 'http://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(cross.status, 403, 'other sites cannot use the Ollama pass-through');
  } finally { await s.stop(); }
});

test('NOVA_HOME=console keeps the console at /', { timeout: 30000 }, async () => {
  const s = await start({ NOVA_HOME: 'console' });
  try {
    const home = await get(s.base + '/');
    assert.equal(home.status, 200);
    assert.ok(!/MAATAA chat<\/title>/.test(await home.text()));
    assert.equal((await get(s.base + '/chat/')).status, 200, 'the chat is still at /chat/');
  } finally { await s.stop(); }
});
