'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, Store } = require('../lib/db');
const { runAgentLoop, resolveToolName, coerceArgs, parseToolArgs } = require('../lib/agent-loop');

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-agent-guards-'));
  const { db } = openDb(dir);
  const store = new Store(db);
  store.put('models', { id: 'local-model', runtime: 'ollama' });
  for (const id of ['skl_alpha', 'skl_beta']) {
    store.put('skills', { id, name: id, description: 'Demo skill ' + id, enabled: true, manifest: { inputs: ['text'] } });
  }
  return { store, close() { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

function agentWith(store, extra = {}) {
  const agent = { id: 'ag', name: 'Guard agent', modelId: 'local-model', systemPrompt: 'Be brief.', skills: ['skl_alpha', 'skl_beta'], mcpServers: [], ...extra };
  store.put('agents', agent);
  return agent;
}

/** A fake Ollama that answers from a script and records every request. */
function scripted(replies) {
  const calls = [];
  return {
    calls,
    async chat(model, messages, tools, extra) {
      const opts = { tools, ...(extra || {}) };
      calls.push({ model, messages, opts });
      const next = replies.shift();
      if (next instanceof Error) throw next;
      if (typeof next === 'function') return next(messages, opts);
      return next || { role: 'assistant', content: '' };
    },
  };
}

const toolCall = (name, args) => ({ function: { name, arguments: args } });

test('plans first, keeps only real tools, and maps a misspelled tool to the one it means', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store);
    const ollama = scripted([
      { role: 'assistant', content: JSON.stringify({ steps: [{ tool: 'skill__alpha', why: 'get the facts' }, { tool: 'made_up_tool', why: 'x' }, { tool: 'answer', why: 'reply' }] }) },
      { role: 'assistant', content: '', tool_calls: [toolCall('skill_alpha', { text: 42 })] },
      { role: 'assistant', content: 'Done.' },
    ]);
    const result = await runAgentLoop(ws.store, ollama, agent, 'Do the thing', null, 'test');
    assert.equal(result.content, 'Done.');
    assert.equal(result.partial, false);
    assert.deepEqual(result.plan.map(s => s.tool), ['skill__alpha', 'answer']);
    assert.ok(ollama.calls[0].opts.format, 'the plan call asks for structured JSON');
    assert.match(ollama.calls[1].messages.at(-1).content, /^Plan \(follow it/);
    assert.equal(result.toolTrace[0].name, 'skill__alpha');
    assert.equal(result.toolTrace[0].askedAs, 'skill_alpha');
    assert.deepEqual(result.toolTrace[0].arguments, { text: '42' });
    assert.equal(ollama.calls[1].opts.options.temperature, 0.2);
    const toolMsg = ollama.calls[2].messages.find(m => m.role === 'tool');
    assert.equal(toolMsg.tool_name, 'skill__alpha');
  } finally { ws.close(); }
});

test('the same call with the same arguments is never run twice', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store, { planFirst: false });
    const ollama = scripted([
      { role: 'assistant', content: '', tool_calls: [toolCall('skill__beta', { text: 'a' })] },
      { role: 'assistant', content: '', tool_calls: [toolCall('skill__beta', { text: 'a' })] },
      { role: 'assistant', content: 'Final.' },
    ]);
    const result = await runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test');
    assert.equal(ollama.calls.length, 3, 'planFirst:false skips the plan call');
    assert.equal(result.toolTrace.length, 2);
    assert.equal(result.toolTrace[1].repeated, true);
    assert.match(result.toolTrace[1].result, /already called skill__beta/);
    assert.equal(result.toolTrace[1].result.includes(result.toolTrace[0].result.slice(0, 20)), true);
  } finally { ws.close(); }
});

test('an unknown tool gets the list of real tools back and the run goes on', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store, { planFirst: false });
    const ollama = scripted([
      { role: 'assistant', content: '', tool_calls: [toolCall('search_web', { q: 'x' })] },
      { role: 'assistant', content: 'Answered without it.' },
    ]);
    const result = await runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test');
    assert.equal(result.content, 'Answered without it.');
    assert.match(result.toolTrace[0].result, /no tool called "search_web".*skill__alpha, skill__beta/);
  } finally { ws.close(); }
});

test('when the round budget runs out, one last turn without tools gives a partial answer', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store, { planFirst: false, maxRounds: 2 });
    const ollama = scripted([
      { role: 'assistant', content: '', tool_calls: [toolCall('skill__alpha', { text: '1' })] },
      { role: 'assistant', content: '', tool_calls: [toolCall('skill__alpha', { text: '2' })] },
      (messages, opts) => {
        assert.ok(!opts.tools || !opts.tools.length, 'the last turn offers no tools');
        assert.match(messages.at(-1).content, /used all 2 tool rounds/);
        return { role: 'assistant', content: 'Best so far; step 3 unfinished.' };
      },
    ]);
    const result = await runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test');
    assert.equal(result.partial, true);
    assert.equal(result.rounds, 2);
    assert.equal(result.content, 'Best so far; step 3 unfinished.');
  } finally { ws.close(); }
});

test('still throws when even the last turn gives nothing', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store, { planFirst: false, maxRounds: 1 });
    const ollama = scripted([
      { role: 'assistant', content: '', tool_calls: [toolCall('skill__alpha', { text: '1' })] },
      { role: 'assistant', content: '' },
    ]);
    await assert.rejects(runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test'), /did not finish within 1 tool-call rounds/);
  } finally { ws.close(); }
});

test('a model that cannot call tools is reported as a setup problem', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store, { planFirst: false });
    const ollama = scripted([new Error('Ollama chat failed: 400 {"error":"registry.ollama.ai/library/gemma:2b does not support tools"}')]);
    await assert.rejects(runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test'), err => err.statusCode === 400 && /cannot call tools/.test(err.message));
  } finally { ws.close(); }
});

test('an unreadable plan is skipped, not fatal', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store);
    const ollama = scripted([
      { role: 'assistant', content: 'I will just help.' },
      { role: 'assistant', content: 'Answer.' },
    ]);
    const result = await runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test');
    assert.equal(result.plan, null);
    assert.equal(result.content, 'Answer.');
    assert.ok(!ollama.calls[1].messages.some(m => /^Plan \(/.test(m.content)));
  } finally { ws.close(); }
});

test('helpers: names, arguments and coercion', () => {
  const owners = new Map([['skill__shotlist', {}], ['mcp__fs__read_file', {}], ['mcp__git__read_file', {}]]);
  assert.equal(resolveToolName('skill__shotlist', owners), 'skill__shotlist');
  assert.equal(resolveToolName('Skill_ShotList', owners), 'skill__shotlist');
  assert.equal(resolveToolName('functions.shotlist', owners), 'skill__shotlist');
  assert.equal(resolveToolName('read_file', owners), null, 'two tools share that name, so no guess');
  assert.equal(resolveToolName('', owners), null);
  assert.deepEqual(parseToolArgs({ function: { arguments: '{"parameters":{"text":"hi"}}' } }), { text: 'hi' });
  assert.deepEqual(parseToolArgs({ function: { arguments: 'not json' } }), {});
  assert.deepEqual(coerceArgs({ text: true, n: 3, o: { a: 1 } }, { properties: { text: { type: 'string' }, o: { type: 'string' } } }), { text: 'true', n: 3, o: '{"a":1}' });
});

test('a thinking model is asked to answer each step straight away, unless the agent wants it to think', async () => {
  const ws = workspace();
  try {
    for (const [extra, want] of [[{}, false], [{ think: true }, true]]) {
      const agent = agentWith(ws.store, { planFirst: false, ...extra });
      const ollama = scripted([{ role: 'assistant', content: 'ok' }]);
      ollama.show = async () => ({ capabilities: ['completion', 'tools', 'thinking'] });
      await runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test');
      assert.equal(ollama.calls[0].opts.think, want);
    }
    const plain = scripted([{ role: 'assistant', content: 'ok' }]);
    plain.show = async () => ({ capabilities: ['completion', 'tools'] });
    await runAgentLoop(ws.store, plain, agentWith(ws.store, { planFirst: false }), 'Go', null, 'test');
    assert.equal('think' in plain.calls[0].opts, false, 'models that do not think get no option');
  } finally { ws.close(); }
});

test('a build that refuses the think option still answers', async () => {
  const ws = workspace();
  try {
    const agent = agentWith(ws.store, { planFirst: false });
    const ollama = scripted([new Error('Ollama chat failed: 400 think value not supported'), { role: 'assistant', content: 'fine' }]);
    ollama.show = async () => ({ capabilities: ['thinking', 'tools'] });
    const result = await runAgentLoop(ws.store, ollama, agent, 'Go', null, 'test');
    assert.equal(result.content, 'fine');
    assert.equal('think' in ollama.calls[1].opts, false);
  } finally { ws.close(); }
});

test('new agents default to a local model that can call tools', () => {
  const { preferredAgentModel } = require('../lib/agent-builder');
  const pick = list => preferredAgentModel(list).id;
  assert.equal(pick([{ id: 'llama3.2:latest', capabilities: ['completion', 'tools'] }, { id: 'qwen3.5:9b-q4_K_M', capabilities: ['completion', 'tools', 'thinking'] }]), 'qwen3.5:9b-q4_K_M');
  assert.equal(pick([{ id: 'deepseek-v4.1-flash:cloud', capabilities: ['tools'] }, { id: 'qwen2.5:7b', capabilities: ['tools'] }]), 'qwen2.5:7b');
  assert.equal(pick([{ id: 'gemma:2b', capabilities: ['completion'] }, { id: 'maataa:latest', capabilities: ['completion', 'tools'] }]), 'maataa:latest');
  assert.equal(pick([{ id: 'a' }, { id: 'b' }]), 'a', 'unknown capabilities keep the first model');
});

test('tool schemas: full JSON Schema passes through; the flat form still works', () => {
  const { toJsonSchema } = require('../lib/agent-loop');
  const full = { type: 'object', properties: { path: { type: 'string' } }, required: [] };
  assert.deepEqual(toJsonSchema(full), { type: 'object', properties: { path: { type: 'string' } } });
  assert.deepEqual(toJsonSchema({ type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] }),
    { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] });
  assert.deepEqual(toJsonSchema({ repo: 'string' }), { type: 'object', properties: { repo: { type: 'string' } } });
  for (const v of Object.values(toJsonSchema(full).properties)) assert.ok(v && typeof v === 'object' && !Array.isArray(v));
});

test('the real filesystem server\'s tools reach the model in a shape Ollama accepts', async () => {
  const mcpManager = require('../lib/mcp-manager');
  const { buildToolSpecs } = require('../lib/agent-loop');
  const ws = workspace();
  try {
    ws.store.put('mcpServers', { id: 'mcp_fs', name: 'Filesystem', status: 'disconnected', approvalPolicy: 'auto', logs: [] });
    await mcpManager.connectServer(ws.store, 'mcp_fs');
    const { specs } = buildToolSpecs(ws.store, { id: 'a', skills: [], mcpServers: ['mcp_fs'], delegates: [] });
    assert.ok(specs.length >= 3);
    for (const s of specs) {
      const params = s.function.parameters;
      assert.equal(params.type, 'object');
      for (const [name, prop] of Object.entries(params.properties)) {
        assert.ok(prop && typeof prop === 'object' && !Array.isArray(prop), s.function.name + '.' + name + ' must be an object schema');
        assert.equal(typeof prop.type, 'string', s.function.name + '.' + name);
      }
    }
  } finally { mcpManager.shutdownAll(); ws.close(); }
});
