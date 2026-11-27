#!/usr/bin/env node
'use strict';
/* ===========================================================================
 * Agent eval — runs the real agent loop (lib/agent-loop.js) against real
 * local Ollama models on a fixed set of tasks, and scores each run.
 *
 * Safe by design:
 *   - a temporary data folder, so the Workstation's own data is never read
 *     or written;
 *   - the only tools are the filesystem MCP server's read-only tools
 *     (list_directory, read_file, search_files) over this nova-console
 *     folder, set to run without approval prompts inside the temporary data;
 *   - every expected answer is read from the files on disk when the eval
 *     starts, so the checks match this copy of the code.
 *
 * Usage:
 *   node scripts/agent-eval.js [model ...] [--out report.json] [--host http://127.0.0.1:11434]
 * With no models it tries qwen3.5, qwen2.5:7b and llama3.2, whichever are installed.
 * ========================================================================= */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DEFAULT_MODELS = [/^qwen3\.5:9b/, /^qwen2\.5:7b/, /^llama3\.2(:latest)?$/];

/** The tasks. Each `expect` is computed from the files, never typed in. */
function buildTasks(root) {
  const tasks = [];
  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    tasks.push({ id: 'pkg-name', instruction: 'What is the "name" field in package.json?', expect: [pkg.name], tool: 'read_file' });
    tasks.push({ id: 'pkg-version', instruction: 'Which version number is in package.json?', expect: [pkg.version], tool: 'read_file' });
    if (pkg.scripts && pkg.scripts.test) {
      tasks.push({ id: 'pkg-test-script', instruction: 'In package.json, what command does the "test" script run? Quote it exactly.', expect: [pkg.scripts.test.split(' ').slice(0, 2).join(' ')], tool: 'read_file' });
    }
  }
  const skillsDir = path.join(root, 'skills');
  if (fs.existsSync(skillsDir)) {
    const js = fs.readdirSync(skillsDir).filter(f => f.endsWith('.js'));
    tasks.push({ id: 'count-skills', instruction: 'How many .js files are directly in the skills folder? Reply with the number.', expect: [String(js.length)], tool: 'list_directory' });
    tasks.push({ id: 'has-callsheet', instruction: 'Is there a file called callsheet.js in the skills folder? Answer yes or no.', expect: [js.includes('callsheet.js') ? 'yes' : 'no'], tool: 'list_directory' });
  }
  const mcpDir = path.join(root, 'mcp-servers');
  if (fs.existsSync(mcpDir)) {
    const files = fs.readdirSync(mcpDir).filter(f => f.endsWith('.js')).sort();
    tasks.push({ id: 'list-mcp', instruction: 'List the files in the mcp-servers folder.', expect: files, tool: 'list_directory' });
    const owner = files.find(f => fs.readFileSync(path.join(mcpDir, f), 'utf8').includes("name: 'search_files'"));
    if (owner) tasks.push({ id: 'find-tool-owner', instruction: 'Which file in the mcp-servers folder defines the tool named search_files?', expect: [owner], tool: null });
  }
  tasks.push({ id: 'no-tool-needed', instruction: 'What is 12 times 7? You do not need any tool for this.', expect: ['84'], tool: null, noTools: true });
  return tasks;
}

function score(task, result, error) {
  if (error) return { pass: false, why: 'error: ' + String(error.message || error).slice(0, 160) };
  const text = String(result.content || '').toLowerCase();
  const missing = task.expect.filter(e => !text.includes(String(e).toLowerCase()));
  if (missing.length) return { pass: false, why: 'answer is missing ' + missing.map(m => JSON.stringify(m)).join(', ') };
  const names = result.toolTrace.map(t => t.name);
  if (task.tool && !names.some(n => n.endsWith('__' + task.tool))) return { pass: false, why: 'right answer, but it never used ' + task.tool + ' (guessed?)' };
  if (task.noTools && names.length) return { pass: false, why: 'called tools it did not need' };
  return { pass: true, why: '' };
}

async function runEval({ ollama, models, store, mcpManager, runAgentLoop, tasks, log = () => {} }) {
  const report = { startedAt: new Date().toISOString(), models: [] };
  for (const model of models) {
    store.put('models', { id: model, name: model, runtime: 'ollama' });
    const runs = [];
    for (const task of tasks) {
      const agent = { id: 'eval_agent', name: 'Eval agent', modelId: model, status: 'idle', skills: [], delegates: [],
        mcpServers: ['mcp_fs'], maxRounds: 6,
        systemPrompt: 'You work inside a software project folder. Use the filesystem tools to look things up; never guess file contents. Paths are relative to the project folder. Answer briefly.' };
      store.put('agents', agent);
      const started = Date.now();
      let result = null, error = null;
      try { result = await runAgentLoop(store, ollama, agent, task.instruction, null, 'agent eval'); } catch (e) { error = e; }
      const seconds = (Date.now() - started) / 1000;
      const s = score(task, result, error);
      const trace = (result && result.toolTrace) || [];
      runs.push({ task: task.id, pass: s.pass, why: s.why, seconds: Math.round(seconds * 10) / 10,
        rounds: result ? result.rounds : null, partial: !!(result && result.partial), planned: !!(result && result.plan),
        toolCalls: trace.length, repeats: trace.filter(t => t.repeated).length, renamed: trace.filter(t => t.askedAs).length,
        unknownTools: trace.filter(t => /^Error: there is no tool/.test(t.result || '')).length,
        answer: result ? String(result.content || '').slice(0, 300) : null });
      log(model + '  ' + (s.pass ? 'PASS' : 'FAIL') + '  ' + task.id + '  ' + seconds.toFixed(1) + 's' + (s.why ? '  (' + s.why + ')' : ''));
    }
    const passed = runs.filter(r => r.pass).length;
    report.models.push({ model, passed, total: runs.length,
      medianSeconds: median(runs.map(r => r.seconds)), partial: runs.filter(r => r.partial).length,
      repeats: sum(runs.map(r => r.repeats)), renamed: sum(runs.map(r => r.renamed)), unknownTools: sum(runs.map(r => r.unknownTools)), runs });
  }
  report.finishedAt = new Date().toISOString();
  return report;
}

function median(xs) { const a = xs.filter(Number.isFinite).sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; }
function sum(xs) { return xs.reduce((a, b) => a + (b || 0), 0); }

function summaryLines(report) {
  const lines = ['', 'Model'.padEnd(26) + 'Passed   Median time   Partial  Repeats  Renamed  Unknown tools'];
  for (const m of report.models) {
    lines.push(m.model.padEnd(26) + (m.passed + '/' + m.total).padEnd(9) + ((m.medianSeconds == null ? '-' : m.medianSeconds + ' s')).padEnd(14) +
      String(m.partial).padEnd(9) + String(m.repeats).padEnd(9) + String(m.renamed).padEnd(9) + m.unknownTools);
  }
  const best = [...report.models].sort((a, b) => b.passed - a.passed || (a.medianSeconds || 0) - (b.medianSeconds || 0))[0];
  if (best) lines.push('', 'Best for agents on this Mac: ' + best.model + ' (' + best.passed + '/' + best.total + ')');
  return lines;
}

async function main() {
  const argv = process.argv.slice(2);
  const take = flag => { const i = argv.indexOf(flag); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
  const out = take('--out');
  const host = take('--host') || process.env.OLLAMA_HOST || undefined;
  const { OllamaClient } = require('../lib/ollama');
  const ollama = new OllamaClient(host);
  const status = await ollama.status();
  if (!status.reachable) { console.error('Ollama is not reachable: ' + status.error); process.exit(2); }
  const installed = status.models.map(m => m.name);
  let models = argv.length ? argv : DEFAULT_MODELS.map(re => installed.find(n => re.test(n))).filter(Boolean);
  const absent = models.filter(m => !installed.includes(m));
  if (absent.length) { console.error('Not installed in Ollama: ' + absent.join(', ')); process.exit(2); }
  if (!models.length) { console.error('None of the default models are installed. Name models on the command line.'); process.exit(2); }

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-agent-eval-'));
  const { openDb, Store } = require('../lib/db');
  const { db } = openDb(dataDir);
  const store = new Store(db);
  const mcpManager = require('../lib/mcp-manager');
  const { runAgentLoop } = require('../lib/agent-loop');
  try {
    store.put('mcpServers', { id: 'mcp_fs', name: 'Filesystem', status: 'disconnected', approvalPolicy: 'auto', logs: [] });
    await mcpManager.connectServer(store, 'mcp_fs');
    const tasks = buildTasks(ROOT);
    console.log('Agent eval: ' + tasks.length + ' tasks × ' + models.length + ' models (' + models.join(', ') + '). Read-only tools; temporary data.');
    const report = await runEval({ ollama, models, store, mcpManager, runAgentLoop, tasks, log: l => console.log(l) });
    for (const l of summaryLines(report)) console.log(l);
    const file = out || path.join(process.cwd(), 'agent-eval-' + report.startedAt.slice(0, 10) + '.json');
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log('\nFull report: ' + file);
  } finally {
    mcpManager.shutdownAll();
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

if (require.main === module) main().catch(e => { console.error(e.stack || e.message); process.exit(1); });

module.exports = { buildTasks, score, runEval, summaryLines };
