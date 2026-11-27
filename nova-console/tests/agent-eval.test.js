'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, Store } = require('../lib/db');
const mcpManager = require('../lib/mcp-manager');
const { runAgentLoop } = require('../lib/agent-loop');
const { buildTasks, score, runEval, summaryLines } = require('../scripts/agent-eval');

const ROOT = path.join(__dirname, '..');

/** A fake model that knows the answers. `useTools` decides whether it looks them up first. */
function fakeModel(tasks, useTools) {
  const byInstruction = new Map(tasks.map(t => [t.instruction, t]));
  return {
    async chat(model, messages, tools, extra) {
      if (extra && extra.format) return { role: 'assistant', content: '{"steps":[{"tool":"answer","why":"reply"}]}' };
      const task = byInstruction.get(messages.find(m => m.role === 'user' && byInstruction.has(m.content)).content);
      const last = messages[messages.length - 1];
      const wantTool = useTools && task.tool && last.role !== 'tool';
      if (wantTool) {
        const where = task.id.startsWith('pkg') ? 'package.json' : task.id === 'list-mcp' ? 'mcp-servers' : 'skills';
        return { role: 'assistant', content: '', tool_calls: [{ function: { name: 'mcp__mcp_fs__' + task.tool, arguments: { path: where } } }] };
      }
      return { role: 'assistant', content: 'Answer: ' + task.expect.join(', ') };
    },
  };
}

async function withEvalStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-agent-eval-test-'));
  const { db } = openDb(dir);
  const store = new Store(db);
  try {
    store.put('mcpServers', { id: 'mcp_fs', name: 'Filesystem', status: 'disconnected', approvalPolicy: 'auto', logs: [] });
    await mcpManager.connectServer(store, 'mcp_fs');
    return await fn(store);
  } finally { mcpManager.shutdownAll(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('eval tasks read their expected answers from the files on disk', () => {
  const tasks = buildTasks(ROOT);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(tasks.find(t => t.id === 'pkg-name').expect, [pkg.name]);
  assert.equal(tasks.find(t => t.id === 'find-tool-owner').expect[0], 'fs-server.js');
  assert.ok(tasks.find(t => t.id === 'no-tool-needed').noTools);
});

test('scoring: a right answer without looking it up does not pass', () => {
  const task = { id: 't', expect: ['nova-runtime'], tool: 'read_file' };
  assert.equal(score(task, { content: 'It is nova-runtime', toolTrace: [{ name: 'mcp__mcp_fs__read_file' }] }).pass, true);
  assert.match(score(task, { content: 'It is nova-runtime', toolTrace: [] }).why, /never used read_file/);
  assert.match(score(task, { content: 'no idea', toolTrace: [] }).why, /missing "nova-runtime"/);
  assert.match(score(task, null, new Error('boom')).why, /error: boom/);
  assert.match(score({ id: 'n', expect: ['84'], noTools: true }, { content: '84', toolTrace: [{ name: 'x' }] }).why, /did not need/);
});

test('runs the real agent loop with the real read-only filesystem tools and scores every task', async () => {
  await withEvalStore(async store => {
    const tasks = buildTasks(ROOT);
    const good = await runEval({ ollama: fakeModel(tasks, true), models: ['good-model'], store, mcpManager, runAgentLoop, tasks });
    const lazy = await runEval({ ollama: fakeModel(tasks, false), models: ['lazy-model'], store, mcpManager, runAgentLoop, tasks });
    const g = good.models[0], l = lazy.models[0];
    assert.equal(g.passed, g.total, JSON.stringify(g.runs.filter(r => !r.pass)));
    assert.ok(g.runs.find(r => r.task === 'list-mcp').toolCalls >= 1);
    assert.equal(l.passed, tasks.filter(t => !t.tool).length, 'answers without looking things up only pass where no tool was needed');
    const lines = summaryLines({ models: [g, l] }).join('\n');
    assert.match(lines, /Best for agents on this Mac: good-model/);
  });
});
