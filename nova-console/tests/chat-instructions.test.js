'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, Store } = require('../lib/db');
const activity = require('../lib/activity');
const chatTurn = require('../lib/chat-turn');

function stream(lines) { return { body: (async function* () { for (const l of lines) yield Buffer.from(JSON.stringify(l) + '\n'); })() }; }

async function systemFor(extraBody) {
  activity._reset();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-instr-'));
  const { db } = openDb(dataDir); const store = new Store(db);
  try {
    activity.configure(store);
    store.put('models', { id: 'llama3.2', name: 'llama3.2', runtime: 'ollama', capabilities: ['completion'] });
    let sent = null;
    const ollama = { show: async () => ({ capabilities: ['completion'] }), async chatStream(m, msgs) { sent = msgs; return stream([{ message: { content: 'ok' } }, { done: true, eval_count: 1 }]); } };
    await chatTurn.runTurn({ store, dataDir, ollama }, { sessionId: 's1', model: 'llama3.2', followups: false, memory: false, messages: [{ role: 'user', content: 'hi' }], ...extraBody }, () => {});
    return sent.filter(m => m.role === 'system').map(m => m.content).join('\n');
  } finally { activity._reset(); db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
}

test('instructions from the chat app reach the system prompt', async () => {
  const sys = await systemFor({ instructions: 'For a 3D scene, write a ```threejs block.' });
  assert.match(sys, /Instructions from the chat app[\s\S]*```threejs block/);
});

test('no instructions, no extra section; very long ones are cut to 16000 characters', async () => {
  assert.doesNotMatch(await systemFor({}), /Instructions from the chat app/);
  assert.doesNotMatch(await systemFor({ instructions: 42 }), /Instructions from the chat app/);
  const long = await systemFor({ instructions: 'x'.repeat(40000) });
  assert.match(long, /x{16000}/);
  assert.doesNotMatch(long, /x{16001}/);
});
