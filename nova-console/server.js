'use strict';
/* ===========================================================================
 * NOVA Runtime
 *
 * The local backend behind the NOVA Console prototype (Phase 1 of its
 * roadmap: "Real inference core"). Serves the modified console HTML,
 * persists every store to real SQLite (node:sqlite — no install step),
 * and proxies real inference, model lifecycle, and telemetry to/from a
 * local Ollama daemon. No external npm dependencies: node:sqlite, global
 * fetch, and node:http are all that Node 22+ needs to ship this.
 *
 * Run: node server.js   (or: npm start)
 * Config via env vars:
 *   PORT          — default 8787
 *   OLLAMA_HOST   — default http://127.0.0.1:11434
 *   DATA_DIR      — default ./data  (holds nova.db)
 * ========================================================================= */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { STORE_NAMES, openDb, Store } = require('./lib/db');
const { OllamaClient } = require('./lib/ollama');
const { TelemetryReader } = require('./lib/telemetry');
const { ingestDocument, reindexCollection, searchKnowledge, deleteDocument } = require('./lib/knowledge');
const mcpManager = require('./lib/mcp-manager');
const { runSkillSandboxed } = require('./lib/skill-runner');
const { buildSkillHost } = require('./lib/skill-host');
const { runAgentLoop } = require('./lib/agent-loop');
const agentBuilder = require('./lib/agent-builder');
const workflowEngine = require('./lib/workflow-engine');
const evalBench = require('./lib/eval-bench');
const scheduler = require('./lib/scheduler');
const { uid, logExecution } = require('./lib/exec-log');
const systemDisk = require('./lib/system-disk');
const { checkLocalAccess } = require('./lib/local-access');
const collectorWorkflows = require('./lib/collector-workflows');
const codePlanner = require('./lib/code-planner');
const modelQualifications = require('./lib/model-qualifications');
const { createGuruReadiness } = require('./lib/guru-readiness');
const neuronFactory = require('./lib/neuron-factory');
const panini = require('./lib/panini');
const sutraNeurons = require('./lib/sutra-neurons');
const aai = require('./lib/aai');
const aaiEvidence = require('./lib/aai-evidence');
const hkdm = require('./lib/hkdm-tensor');
const lipiScripts = require('./lib/lipi-scripts');
const lipiLetters = require('./lib/lipi-letters');
const lipiConjuncts = require('./lib/lipi-conjuncts');
const heritage = require('./lib/heritage');
const lipiGallery = require('./lib/lipi-gallery');
const lipiOcr = require('./lib/lipi-ocr');
const lipiIndus = require('./lib/lipi-indus');
const lipiExport = require('./lib/lipi-export');
const lipiShare = require('./lib/lipi-share');
const lipiKosh = require('./lib/lipi-kosh');
const lipiTimeline = require('./lib/lipi-timeline');
const lipiNameBook = require('./lib/lipi-namebook');
const brahmiNotes = require('./lib/brahmi-notes');
const BRAHMI_PAD_JS = path.join(__dirname, 'lib', 'brahmi-pad.js');
const backgroundJobs = require('./lib/background-jobs');
const artifactGovernance = require('./lib/artifact-governance');
const prConnectors = require('./lib/pr-connectors');
const releaseGates = require('./lib/release-gates');
const mainModel = require('./lib/main-model');
const githubPr = require('./lib/github-pr');
const workspaceScanner = require('./lib/workspace-scanner');
const browserService = require('./lib/browser-service');
const workspacePlanner = require('./lib/workspace-planner');
const workspaceChanges = require('./lib/workspace-changes');
const workspaceProjects = require('./lib/workspace-projects');
const devLoop = require('./lib/dev-loop');
const appBuilder = require('./lib/app-builder');
const { createRadheya } = require('./lib/radheya');
const { createInstallers } = require('./lib/installers');
const media = require('./lib/media');
const transcriber = require('./lib/transcribe');
const imageGen = require('./lib/image-gen');
const comfyManager = require('./lib/comfy-manager');
const characters = require('./lib/characters');
const puppet = require('./lib/puppet');
const imageTo3d = require('./lib/image-to-3d');
const scenes = require('./lib/scenes');
const helper = require('./lib/helper');
const deviceIdentity = require('./lib/device-identity');
const contracts = require('./lib/contracts');
// A local model as voice director for Voice Studio characters (falls back to text signs when there is none).
function voiceDirector() {
  let model; try { model = helper.pickModel(store); } catch (_) { return null; }
  return async ({ system, user }) => {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 20000);
    try { return (await ollama.chatFull(model, [{ role: 'system', content: system }, { role: 'user', content: user }], { format: 'json', options: { temperature: 0.2, num_predict: 700 }, signal: c.signal }))?.message?.content || ''; }
    finally { clearTimeout(t); }
  };
}
const comfyLive = require('./lib/comfy-live');
const liveAddon = { at: 0, installed: false, reachable: false };
const videoGen = require('./lib/video-gen');
const videoLtx = require('./lib/video-ltx');
const videoEngines = require('./lib/video-engines');
const imageEngines = require('./lib/image-engines');
const heavyJobs = require('./lib/heavy-jobs');
const library = require('./lib/library');
const audioGen = require('./lib/audio-gen');
const songWriter = require('./lib/song-writer');
const mediaFilters = require('./lib/media-filters');
const imageEdit = require('./lib/image-edit');
const mediaActions = require('./lib/media-actions');
const timeline = require('./lib/timeline');
const boards = require('./lib/boards');
const { ensureFirstPartySkills } = require('./lib/first-party-skills');
const workspaceRunner = require('./lib/workspace-runner');
const workspaceGit = require('./lib/workspace-git');
const desktopSecurity = require('./lib/desktop-security');
const supportReport = require('./lib/support-report');
const activity = require('./lib/activity');
const chatSources = require('./lib/chat-sources');
const computer = require('./lib/computer');
const chatTurn = require('./lib/chat-turn');
const userMemory = require('./lib/user-memory');
const voiceChat = require('./lib/voice-chat');
const imageToCode = require('./lib/image-to-code');
const ocr = require('./lib/ocr');
const { Workbench } = require('./lib/workbench');
const { WorkbenchActions } = require('./lib/workbench-actions');
const { AgentRegistry } = require('./lib/agents');
const { AgentTasks } = require('./lib/agent-tasks');
const { BudgetEngine } = require('./lib/budgets');
const { AgentBudgets } = require('./lib/agent-budgets');
const { CodingAgentRuntime } = require('./lib/coding-agent-runtime');
const { ActivationLadder } = require('./lib/activation');
const { SecretVault } = require('./lib/secrets');
const { ConnectorRegistry } = require('./lib/connectors');
const { GitHubConnector } = require('./lib/github-connector');
const { ConnectorActions } = require('./lib/connector-actions');
const { RollbackManager } = require('./lib/rollback');
const { KillSwitch } = require('./lib/killswitch');
const { PolicyEngine } = require('./lib/policy');
const { JobEngine } = require('./lib/jobs');
const resumePassphrase = require('./lib/resume-passphrase');


const PORT = process.env.PORT === undefined ? 8787 : Number(process.env.PORT);
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) throw new Error('PORT must be an integer from 0 to 65535');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
// The MAATAA chat, built with base /chat/ (launchers/Update Maataa chat.command). When it is there, it is the
// main page and the older console moves to /console. NOVA_HOME=console keeps the console at /.
// It lives in the data folder, so updating it needs no rebuild of the app.
const chatDir = () => process.env.NOVA_CHAT_DIR ? path.resolve(process.env.NOVA_CHAT_DIR) : path.join(DATA_DIR, 'chat');
const chatInstalled = () => process.env.NOVA_HOME !== 'console' && fs.existsSync(path.join(chatDir(), 'index.html'));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

function gitSnapshot() {
  try {
    const branch = execFileSync('git', ['branch', '--show-current'], { cwd: WORKSPACE_ROOT, encoding: 'utf8', timeout: 3000 }).trim();
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: WORKSPACE_ROOT, encoding: 'utf8', timeout: 3000 }).trim();
    const lines = execFileSync('git', ['status', '--short'], { cwd: WORKSPACE_ROOT, encoding: 'utf8', timeout: 3000 }).trim().split('\n').filter(Boolean);
    return { available: true, branch, head, changed: lines.length, files: lines.slice(0, 100), sampledAt: new Date().toISOString() };
  } catch (error) { return { available: false, error: error.message, sampledAt: new Date().toISOString() }; }
}

const { db } = openDb(DATA_DIR);
const store = new Store(db);
const agentRegistry = new AgentRegistry(store);
const agentTasks = new AgentTasks(store, { registry: agentRegistry });
const budgetEngine = new BudgetEngine(store);
const agentBudgets = new AgentBudgets({ store, registry: agentRegistry, budgetEngine });
activity.configure(store);
// This install's device identity (Ed25519), and contracts a restart left open are sealed as cancelled.
deviceIdentity.ensure(store, DATA_DIR); contracts.sweep(store, DATA_DIR);
characters.ensureNova(store); // Nova, the helper, is a built-in character
// Query options for the HKDM tensor routes: epoch bin size and record filters.
function hkdmOpts(req) {
  const q = new URL(req.url, 'http://x').searchParams;
  const o = {};
  if (q.get('bin')) o.bin = Number(q.get('bin'));
  if (['established', 'debated'].includes(q.get('confidence'))) o.confidence = q.get('confidence');
  if (['source', 'general'].includes(q.get('basis'))) o.basis = q.get('basis');
  return o;
}
function hkdmFilter(q) { const f = {}; for (const k of hkdm.AXIS_KEYS) if (q.get(k)) f[k] = q.get(k); return f; }
// R1: every AAI derivation, form check and Ask answer is sealed as a signed evidence record
// (lib/aai-evidence.js). A failure to seal never hides the answer; it is reported with it.
async function sealAai(body, kind, request, result) {
  if (body && body.evidence === false) return result;
  try { result.evidence = aaiEvidence.record(store, DATA_DIR, { kind, request, result, engine: kind === 'ask' ? null : await aai.engineInfo() }); }
  catch (e) { result.evidence = { error: e.message }; }
  return result;
}
aai.configure({ dataDir: DATA_DIR }); comfyManager.configure({ store, dataDir: DATA_DIR, imageGen, activity }); imageGen.setEnsure(() => comfyManager.ensure());
const browser = new browserService.BrowserService(store, DATA_DIR, desktopSecurity);
const jobEngine = new JobEngine(store, { pollMs: 500 });

const workbenchRollback = new RollbackManager(store, { domains: ['workspace', 'neuron-factory', 'browser-tools', 'release'] });
const workbenchKillSwitch = new KillSwitch(store, {
  authFn: (credential) => resumePassphrase.verify(DATA_DIR, credential),
});
// Halting NOVA also closes every agent browser page at once.
workbenchKillSwitch.onHalt(() => { browser.closeAll().catch(() => {}); });
const workbenchPolicy = new PolicyEngine(store);
const workbenchActions = new WorkbenchActions(store, {
  rollback: workbenchRollback,
  killSwitch: workbenchKillSwitch,
  policy: workbenchPolicy,
  jobs: jobEngine,
});


let secretVault = null;
let connectorRegistry = null;
let githubConnector = null;
let connectorActions = null;
try {
  secretVault = new SecretVault(store, { dataDir: DATA_DIR });
  connectorRegistry = new ConnectorRegistry(store);
  githubConnector = new GitHubConnector({
    registry: connectorRegistry,
    vault: secretVault,
  });
  connectorActions = new ConnectorActions({
    store,
    registry: connectorRegistry,
    connector: githubConnector,
    policy: workbenchPolicy,
  });
} catch (e) {
  console.warn('[nova-runtime] connector stack unavailable:', e.message);
}
if (workbenchActions) workbenchActions.connectorActions = connectorActions;

const ollama = new OllamaClient(process.env.OLLAMA_HOST);
const codingAgentRuntime = new CodingAgentRuntime({
  store, registry: agentRegistry, tasks: agentTasks, scanner: workspaceScanner,
  changes: workspaceChanges, planner: codePlanner, ollama, budgets: agentBudgets, policy: workbenchPolicy,
  audit: event => desktopSecurity.appendAudit(DATA_DIR, event),
});
const radheya = createRadheya({ store, dataDir: DATA_DIR, ollama, browser, security: desktopSecurity });
const installers = createInstallers({ store, dataDir: DATA_DIR, ollama, comfyManager, activity, aai, audioGen, ltx: videoLtx, transcribe: transcriber, browserService, killSwitch: workbenchKillSwitch });
const telemetry = new TelemetryReader();

// Cached reachability flag the frontend's diagnostics/status-bar can read
// cheaply and synchronously; refreshed on a slow interval in the
// background rather than on every request.
let ollamaStatusCache = { reachable: false, models: [], runningModelNames: [], error: 'not checked yet' };
async function refreshOllamaStatus() {
  ollamaStatusCache = await ollama.status();
  return ollamaStatusCache;
}
refreshOllamaStatus();
setInterval(refreshOllamaStatus, 5000);

function supportDeps() {
  return {
    store, storeNames: STORE_NAMES, dataDir: DATA_DIR, version: require('./package.json').version,
    ollamaStatus: () => ollamaStatusCache, imageStatus: () => imageGen.status(), audioStatus: () => audioGen.status(),
    transcribeStatus: () => transcriber.status(DATA_DIR), libraryInfo: () => library.info(),
  };
}

/* ---------------------------- tiny helpers ---------------------------- */

function sendJson(res, statusCode, body) {
  const text = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

function safeJson(value) {
  try { return JSON.parse(value || 'null'); } catch { return null; }
}

function agentTaskSummary(task) {
  return {
    id: task.id,
    title: task.title,
    description: task.description || null,
    state: task.state,
    creator_id: task.creator_id,
    assignee_id: task.assignee_id || null,
    parent_task_id: task.parent_task_id || null,
    handoff_count: task.handoff_count || 0,
    created_at: task.created_at,
    updated_at: task.updated_at,
  };
}

function sendError(res, err) {
  const codeMap = {
    not_found: 404,
    not_cancellable: 409,
    bad_operator: 400,
    bad_reason: 400,
    bad_id: 400,
    bad_decision: 400,
    auth_failed: 403,
    already_halted: 409,
    not_halted: 409,
    no_rollback: 503,
    no_jobs: 503,
    no_killswitch: 503,
    no_policy: 503,
  };
  const statusCode = err.statusCode || codeMap[err.code] || 500;
  if (statusCode >= 500) console.error('[nova-runtime] error:', err);
  sendJson(res, statusCode, err.browser ? { ok:false, error:err.message || 'Internal error', ...(err.policyId ? { policy_id:err.policyId } : {}) } : { error: err.message || 'Internal error' });
}

function requireFields(body, fields) {
  for (const f of fields) {
    const v = body[f];
    if (v === undefined || v === null || v === '') {
      const e = new Error(`field_required:${f}`);
      e.statusCode = 400;
      throw e;
    }
  }
}

function requireUrl(value, field) {
  try { new URL(String(value)); }
  catch {
    const e = new Error(`field_invalid:${field}`);
    e.statusCode = 400;
    throw e;
  }
}

function requireApprovalTrue(value) {
  if (value !== true) {
    const e = new Error('field_required:approve');
    e.statusCode = 400;
    throw e;
  }
}

// uid()/logExecution() now live in lib/exec-log.js — lib/scheduler.js needs
// the same audit-trail helper from a background tick with no request/
// response in play, so it moved out from under server.js rather than being
// duplicated (see lib/exec-log.js's own header for why).

/** Reads a raw upload body up to `limit` bytes. */
function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('File too large'), { statusCode: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 25 * 1024 * 1024) { reject(Object.assign(new Error('Body too large'), { statusCode: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 })); }
    });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg' };
function serveStatic(req, res, pathname, root = PUBLIC_DIR) {
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(root, rel);
  if (filePath !== root && !filePath.startsWith(root + path.sep)) { sendJson(res, 403, { error: 'Forbidden' }); return; }
  fs.realpath(filePath, (resolveError, canonical) => {
    if (resolveError || (canonical !== root && !canonical.startsWith(fs.realpathSync(root) + path.sep))) { sendJson(res, resolveError?.code==='ENOENT'?404:403, { error: resolveError?.code==='ENOENT'?'Not found':'Forbidden' }); return; }
    fs.lstat(filePath, (linkError, stat) => {
      if (linkError || stat.isSymbolicLink()) { sendJson(res, linkError?404:403, { error: linkError?'Not found':'Forbidden' }); return; }
      fs.readFile(canonical, (err, data) => {
    if (err) { sendJson(res, 404, { error: 'Not found' }); return; }
    const ext = path.extname(canonical);
    // no-cache: the browser revalidates every load, so an updated console shows up on a normal refresh.
    const type = MIME[ext] || 'application/octet-stream';
    // Safari/WebKit only plays video that answers byte-range requests.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
      if (start >= data.length || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${data.length}` }); res.end(); return; }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
      res.end(data.subarray(start, end + 1)); return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
    res.end(data);
      });
    });
  });
}

/* ----------------------------- model mapping ----------------------------- */

/** Maps one entry from Ollama's GET /api/tags into the shape the NOVA
 *  Console frontend already knows how to render (see modelCardHtml in the
 *  console). Anything Ollama doesn't expose (context window, GPU layer
 *  count) is left null rather than guessed — the frontend already renders
 *  null as "—". promptTps/genTps/ttft come from benchmark(), not here. */
function mapOllamaTagToModel(tag, runningNames, existing, metadata, loadedInfo = []) {
  const prior = existing || {};
  const live = loadedInfo.find(x => x.name === tag.name) || null; // measured by Ollama while the model is in memory
  const diskGb = typeof tag.size === 'number' ? tag.size / 1e9 : null;
  const info = (metadata && metadata.model_info) || {};
  const contextKey = Object.keys(info).find(key => key.endsWith('.context_length'));
  const contextLength = Number(contextKey ? info[contextKey] : 0) || null;
  return {
    id: tag.name,
    name: tag.name,
    runtime: 'ollama',
    format: 'GGUF',
    quant: (tag.details && tag.details.quantization_level) || '—',
    params: (tag.details && tag.details.parameter_size) || '—',
    diskGb: typeof tag.size === 'number' ? tag.size / 1e9 : null,
    // In memory: Ollama's measured size while loaded; otherwise an estimate from the file size (weights plus a working context).
    ramGb: live && live.size ? live.size / 1e9 : (diskGb != null ? Math.round((diskGb * 1.15 + 0.4) * 10) / 10 : (prior.ramGb != null ? prior.ramGb : null)),
    ramMeasured: Boolean(live && live.size),
    expiresAt: live ? live.expiresAt : null,
    // ctx/ctxMax are in K tokens (the unit the console renders, e.g. "8K");
    // contextTokens keeps Ollama's exact figure. Older syncs stored raw
    // tokens in ctxMax, so values above 1024 are normalised here.
    contextTokens: contextLength || (prior.contextTokens != null ? prior.contextTokens : null),
    ctxMax: contextLength ? Math.round(contextLength / 1024) : (prior.ctxMax != null ? (prior.ctxMax > 1024 ? Math.round(prior.ctxMax / 1024) : prior.ctxMax) : null),
    ctx: live && live.contextLength ? Math.round(live.contextLength / 1024) : prior.ctx != null ? (prior.ctx > 1024 ? Math.round(prior.ctx / 1024) : prior.ctx) : (contextLength ? Math.round(contextLength / 1024) : null),
    // Ollama reports how much of a loaded model sits on the GPU, not layer counts.
    gpuLayers: live && live.size ? Math.round((live.sizeVram / live.size) * 100) + '% on GPU' : '—',
    gpuLayersMax: '—',
    promptTps: prior.promptTps != null ? prior.promptTps : null,
    genTps: prior.genTps != null ? prior.genTps : null,
    ttft: prior.ttft != null ? prior.ttft : null,
    loaded: runningNames.includes(tag.name),
    runtimeKind: 'local',
    family: (tag.details && tag.details.family) || null,
    modifiedAt: tag.modified_at || null,
    capabilities: Array.isArray(metadata && metadata.capabilities) ? metadata.capabilities : (prior.capabilities || []),
    hasChatTemplate: metadata ? Boolean(metadata.template) : (prior.hasChatTemplate || false),
    capabilityCheckedAt: metadata ? new Date().toISOString() : (prior.capabilityCheckedAt || null),
    digest: tag.digest || prior.digest || null,
    codePlanningQualification: tag.digest ? modelQualifications.summary(store, tag.digest) : null,
  };
}

const DEMO_MODEL_IDS = new Set(['m_llama', 'm_mistral', 'm_qwen', 'm_phi', 'm_remote']);
async function syncModelsFromOllama() {
  const status = await ollama.status();
  if (!status.reachable) {
    const err = new Error('Ollama is not reachable at ' + ollama.host + (status.error ? (' (' + status.error + ')') : ''));
    err.statusCode = 503;
    throw err;
  }
  const existingById = new Map(store.all('models').map(m => [m.id, m]));
  const inspected = await Promise.all(status.models.map(async tag => {
    try { return await ollama.show(tag.name); }
    catch (_) { return null; }
  }));
  const mapped = status.models.map((tag, index) => mapOllamaTagToModel(tag, status.runningModelNames, existingById.get(tag.name), inspected[index], status.loaded || []));
  // Replace only the models that came from Ollama (runtimeKind local/ollama
  // rows not present in this tag list are left alone — e.g. a remote/API
  // model entry the user added by hand has nothing to do with `ollama list`).
  const mappedIds = new Set(mapped.map(m => m.id));
  // A model renamed in Ollama (ollama cp + rm) keeps its digest: chats, agents, automations and saved
  // profiles that used the old name follow it to the new one. Coding qualifications are keyed by digest already.
  const renamed = new Map();
  for (const m of existingById.values()) {
    if (m.runtime !== 'ollama' || mappedIds.has(m.id) || !m.digest) continue;
    const same = mapped.find(x => x.digest === m.digest && !existingById.has(x.id));
    if (same) renamed.set(m.id, same.id);
  }
  if (renamed.size) {
    for (const [storeName, field] of [['sessions', 'modelId'], ['agents', 'modelId'], ['automations', 'modelId'], ['modelProfiles', 'modelId'], ['workflows', 'modelId']]) {
      for (const row of store.all(storeName)) if (renamed.has(row[field])) store.put(storeName, { ...row, [field]: renamed.get(row[field]) });
    }
  }
  for (const m of existingById.values()) {
    if (m.runtime === 'ollama' && !mappedIds.has(m.id)) store.delete('models', m.id);
  }
  for (const m of mapped) store.put('models', m);
  // The example models shown before Ollama was connected are not real: once real models exist they are
  // marked as examples (never loaded), so the registry stops presenting made-up numbers as this Mac's.
  if (mapped.length) for (const m of existingById.values()) {
    if (m.runtime !== 'ollama' && DEMO_MODEL_IDS.has(m.id) && (!m.example || m.loaded)) store.put('models', { ...m, example: true, loaded: false });
  }

  // Phase 5 fix: the seeded demo agents/automations point at seeded demo
  // model rows (runtime 'llama.cpp'/'MLX'/'API', never 'ollama') — real
  // ids that were never meant to be run against, only displayed. Syncing
  // real models in without also repointing anything still aimed at a demo
  // model left every seeded agent run and automation run rejected by
  // resolveOllamaModel() ("not Ollama-backed") the moment a real (or
  // stubbed) Ollama actually became reachable — the sync fixed the model
  // list but silently broke the two Phase 4/5 features built on top of it.
  // Repoint anything still aimed at a non-Ollama model at the first real
  // synced one, once, here — where the swap actually happens.
  if (mapped.length) {
    const fallbackModelId = (mainModel.pick(mapped) || mapped[0]).id;
    for (const a of store.all('agents')) {
      const am = store.get('models', a.modelId);
      if (!am || am.runtime !== 'ollama') { a.modelId = fallbackModelId; store.put('agents', a); }
    }
    for (const auto of store.all('automations')) {
      const am = store.get('models', auto.modelId);
      if (!am || am.runtime !== 'ollama') { auto.modelId = fallbackModelId; store.put('automations', auto); }
    }
  }
  if (renamed.size) mapped.renamed = Object.fromEntries(renamed);
  return mapped;
}

/* --------------------------------- routes -------------------------------- */


// Approved workspace writes are execution contracts too: approval → execution → sealed evidence.
function writeContract(kind, rec, files) {
  const c = contracts.open(store, DATA_DIR, { actor: { type: 'agent', id: 'workspace-planner', label: 'Workspace planner', onBehalfOf: 'local-operator' }, intent: (kind === 'batch' ? 'Apply change batch: ' : 'Apply change: ') + String(rec.summary || rec.impact || rec.relativePath || rec.id).slice(0, 200), context: { [kind === 'batch' ? 'batchId' : 'proposalId']: rec.id }, capability: 'file.write', resource: { type: 'workspace', id: rec.rootPath || '' }, plan: { kind, id: rec.id, files }, risk: 'change', links: { [kind]: rec.id } });
  return contracts.approve(store, DATA_DIR, c.id, 'allow', { via: 'nova-desktop' });
}
function governedExecute(kind, id, files, run) {
  let c = contracts.list(store, { status: 'approved', limit: 500 }).find(x => x.links && x.links[kind] === id);
  if (!c) {
    const rec = store.get(kind === 'batch' ? 'workspaceChangeBatches' : 'workspaceChanges', id);
    if (!rec || rec.status !== 'approved' || !rec.approval || rec.approval.consumedAt) return run(); // not approved: the workspace check refuses it
    c = writeContract(kind, rec, files()); // approved before contracts existed
  }
  contracts.begin(store, c.id, { adapter: 'desktop.workspace' });
  try { const r = run(); contracts.observe(store, c.id, { ok: true, summary: r.status + ' · ' + (r.execution ? JSON.stringify(r.execution).slice(0, 200) : '') }); contracts.seal(store, DATA_DIR, c.id); return r; }
  catch (e) { contracts.observe(store, c.id, { ok: false, error: e.message }); contracts.seal(store, DATA_DIR, c.id, 'failed'); throw e; }
}
const routes = [
  { method: 'GET', pattern: /^\/api\/guru\/readiness$/, handler: async (_req, res) => sendJson(res, 200, createGuruReadiness({ repoRoot: WORKSPACE_ROOT })) },
  /* ---- media: uploads, generated images, transcripts ---- */
  { method: 'GET', pattern: /^\/api\/media$/, handler: async (_req, res) => sendJson(res, 200, store.all('media').reverse()) },
  { method: 'POST', pattern: /^\/api\/media$/, handler: async (req, res) => {
      const name = decodeURIComponent(String(req.headers['x-file-name'] || 'upload'));
      const buffer = await readRawBody(req, Math.max(...Object.values(media.LIMITS)));
      sendJson(res, 201, media.saveMedia(store, DATA_DIR, { buffer, originalName: name, source: 'upload' }));
    } },
  { method: 'GET', pattern: /^\/api\/media\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, media.getMedia(store, decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/media\/([^/]+)\/file$/, handler: async (req, res, [id]) => {
      const record = media.getMedia(store, decodeURIComponent(id));
      const file = media.filePath(DATA_DIR, record);
      const size = fs.statSync(file).size;
      const headers = { 'Content-Type': record.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Disposition': `inline; filename="${record.id}${path.extname(record.fileName)}"` };
      // Video and audio players seek with Range requests (Safari requires them).
      const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      if (range && (range[1] || range[2])) {
        let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
        let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
        fs.createReadStream(file, { start, end }).pipe(res);
        return;
      }
      res.writeHead(200, { ...headers, 'Content-Length': size });
      fs.createReadStream(file).pipe(res);
    } },
  { method: 'DELETE', pattern: /^\/api\/media\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, media.deleteMedia(store, DATA_DIR, decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/transcribe\/status$/, handler: async (_req, res) => sendJson(res, 200, transcriber.status(DATA_DIR)) },
  { method: 'POST', pattern: /^\/api\/media\/([^/]+)\/transcribe$/, handler: async (req, res, [id]) => {
      const body = await readJsonBody(req);
      const { record } = transcriber.start(store, DATA_DIR, { ingestDocument, ollama }, decodeURIComponent(id), body);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.transcription.started', mediaId: record.id, collectionId: body.collectionId || null });
      sendJson(res, 202, record);
    } },
  { method: 'GET', pattern: /^\/api\/comfy\/live$/, handler: async (_req, res) => {
      const snap = comfyLive.snapshot();
      // Is NOVA's ComfyUI add-on (audio tensor heatmaps) loaded? Checked at most once a minute.
      if (!liveAddon.at || Date.now() - liveAddon.at > 60000) {
        liveAddon.at = Date.now();
        try { const info = await (await imageGen.call('/object_info/NovaTensorView', {}, 1500)).json(); liveAddon.installed = !!info?.NovaTensorView; liveAddon.reachable = true; }
        catch (_) { liveAddon.reachable = false; }
      }
      sendJson(res, 200, { ...snap, addon: { installed: liveAddon.installed, comfyReachable: liveAddon.reachable } });
    } },
  { method: 'GET', pattern: /^\/api\/comfy\/live\/preview\/([^/]+)\/([^/]+)$/, handler: async (_req, res, [promptId, seq]) => {
      const p = comfyLive.preview(decodeURIComponent(promptId), seq === 'latest' ? 'latest' : Number(seq));
      if (!p) { sendJson(res, 404, { error: 'No preview yet.' }); return; }
      res.writeHead(200, { 'Content-Type': p.mime, 'Content-Length': p.data.length, 'Cache-Control': seq === 'latest' ? 'no-store' : 'private, max-age=3600' });
      res.end(p.data);
    } },
  { method: 'POST', pattern: /^\/api\/helper\/ask$/, handler: async (req, res) => sendJson(res, 200, await helper.ask({ store, ollama, characters }, await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/characters$/, handler: async (_req, res) => sendJson(res, 200, characters.list(store).map(c => ({ ...c, voiceLabel: characters.voiceLabel(c.voice), agents: store.all('agents').filter(a => a.characterId === c.id).map(a => ({ id: a.id, name: a.name })) }))) },
  { method: 'GET', pattern: /^\/api\/characters\/voices$/, handler: async (_req, res) => sendJson(res, 200, { ...(await characters.catalog()), moods: Object.entries(characters.MOODS).map(([id, m]) => ({ id, label: m.label })) }) },
  { method: 'GET', pattern: /^\/api\/characters\/designer$/, handler: async (_req, res) => sendJson(res, 200, { traits: characters.TRAITS, presets: characters.PRESETS, face: characters.FACE, moods: Object.entries(characters.MOODS).map(([id, m]) => ({ id, label: m.label })) }) },
  { method: 'POST', pattern: /^\/api\/characters\/phonemes$/, handler: async (req, res) => {
      // Kokoro's own phonemes for lip-sync (the sounds the voice really makes); without Kokoro the app uses spelling rules.
      const b = await readJsonBody(req); const text = String(b.text || '').slice(0, 4000);
      let lang = 'en-us'; try { const c = b.id ? characters.get(store, b.id) : null; const L = { hindi: 'hi', spanish: 'es', french: 'fr-fr', italian: 'it', japanese: 'ja', portuguese: 'pt-br', chinese: 'cmn' }; lang = L[String(c?.language || b.language || '').toLowerCase()] || (/[ऀ-ॿ]/.test(text) ? 'hi' : 'en-us'); } catch (_) {}
      const py = audioGen.kokoroStatus().ready ? audioGen.kokoroPython() : null;
      if (!py || !text) return sendJson(res, 200, { phonemes: null, source: 'rules', lang });
      try {
        const out = await new Promise((resolve, reject) => { const c = require('node:child_process').execFile(py, [path.join(__dirname, 'scripts', 'kokoro-phonemes.py')], { timeout: 20000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => err ? reject(err) : resolve(stdout)); c.stdin.end(JSON.stringify({ text, lang })); });
        sendJson(res, 200, { phonemes: JSON.parse(out).phonemes, source: 'kokoro', lang });
      } catch (_) { sendJson(res, 200, { phonemes: null, source: 'rules', lang }); }
    } },
  { method: 'POST', pattern: /^\/api\/characters\/([^/]+)\/export$/, handler: async (req, res, [id]) => {
      const c = characters.get(store, decodeURIComponent(id)); const q = new URL(req.url, 'http://localhost').searchParams;
      const buffer = await readRawBody(req, 200 * 1024 * 1024); const lib = library.info();
      sendJson(res, 201, await puppet.saveExport(buffer, { dir: lib.enabled ? lib.dir : null, name: q.get('name') || c.name, format: q.get('format') === 'fbx' ? 'fbx' : 'glb' }));
    } },
  { method: 'GET', pattern: /^\/api\/capture\/status$/, handler: async (_req, res) => sendJson(res, 200, puppet.captureStatus(DATA_DIR)) },
  { method: 'GET', pattern: /^\/api\/capture\/models\/([^/]+)$/, handler: async (_req, res, [name]) => { const f = puppet.captureModelPath(DATA_DIR, decodeURIComponent(name)); const data = fs.readFileSync(f); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'max-age=86400' }); res.end(data); } },
  // Character Studio scenes: several characters on a background, beats, dialogue, camera; directed by a local model or imported from a script.
  { method: 'GET', pattern: /^\/api\/scenes$/, handler: async (_req, res) => sendJson(res, 200, scenes.list(store)) },
  { method: 'GET', pattern: /^\/api\/scenes\/catalog$/, handler: async (_req, res) => sendJson(res, 200, { ...scenes.catalog(), models: scenes.chatModels(store) }) },
  { method: 'POST', pattern: /^\/api\/scenes$/, handler: async (req, res) => sendJson(res, 201, scenes.create(store, await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/scenes\/starter$/, handler: async (_req, res) => sendJson(res, 201, scenes.addStarter(store, DATA_DIR)) },
  { method: 'POST', pattern: /^\/api\/scenes\/import-script$/, handler: async (req, res) => {
      const q = new URL(req.url, 'http://localhost').searchParams; let aliases = {}; try { aliases = JSON.parse(q.get('aliases') || '{}'); } catch (_) {}
      sendJson(res, 201, await scenes.importScript(store, await readRawBody(req, 16 * 1024 * 1024), { name: q.get('name') || 'script.txt', aliases, title: q.get('title') || undefined }));
    } },
  { method: 'GET', pattern: /^\/api\/scenes\/([^/]+)\/srt$/, handler: async (req, res, [id]) => {
      const sc = scenes.get(store, decodeURIComponent(id)); const body = Buffer.from(scenes.toSrt(sc, { speakers: new URL(req.url, 'http://localhost').searchParams.get('speakers') === '1' }), 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/x-subrip; charset=utf-8', 'Content-Length': body.length, 'Content-Disposition': `attachment; filename="${encodeURIComponent(sc.name.replace(/[^\wऀ-ॿ .-]+/g, '').trim() || 'scene')}.srt"` }); res.end(body);
    } },
  { method: 'POST', pattern: /^\/api\/scenes\/([^/]+)\/direct$/, handler: async (req, res, [id]) => sendJson(res, 200, await scenes.direct({ store, ollama }, decodeURIComponent(id), await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/scenes\/([^/]+)\/recording$/, handler: async (req, res, [id]) => { const sc = scenes.get(store, decodeURIComponent(id)); sendJson(res, 201, await scenes.saveRecording(store, DATA_DIR, await readRawBody(req, 400 * 1024 * 1024), sc)); } },
  { method: 'GET', pattern: /^\/api\/scenes\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, scenes.get(store, decodeURIComponent(id))) },
  { method: 'PUT', pattern: /^\/api\/scenes\/([^/]+)$/, handler: async (req, res, [id]) => sendJson(res, 200, scenes.update(store, decodeURIComponent(id), await readJsonBody(req))) },
  { method: 'DELETE', pattern: /^\/api\/scenes\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, scenes.remove(store, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/characters\/scan$/, handler: async (req, res) => {
      // Scan a picture into the posable 3D rig: the page sends measured colours and proportions; a local vision model (if any) names the clothes.
      const b = await readJsonBody(req); let prior = null;
      if (b.id) { const c = characters.get(store, String(b.id)); prior = c.rig3d || null; }
      sendJson(res, 200, await imageTo3d.analyse({ store, dataDir: DATA_DIR, ollama }, { mediaId: b.mediaId, samples: b.samples, metrics: b.metrics, model: b.model, useVision: b.useVision !== false, prior }));
    } },
  { method: 'GET', pattern: /^\/api\/characters\/mesh\/status$/, handler: async (_req, res) => { const st = imageTo3d.meshStatus(DATA_DIR); sendJson(res, 200, { ready: st.ready, missing: st.missing, visionModels: imageTo3d.visionModels(store) }); } },
  { method: 'GET', pattern: /^\/api\/characters\/meshes\/([^/]+)$/, handler: async (_req, res, [name]) => { const f = imageTo3d.meshFile(DATA_DIR, decodeURIComponent(name)); const data = fs.readFileSync(f); res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': data.length, 'Cache-Control': 'private, max-age=86400' }); res.end(data); } },
  { method: 'POST', pattern: /^\/api\/characters\/([^/]+)\/mesh$/, handler: async (req, res, [id]) => {
      const c = characters.get(store, decodeURIComponent(id)); const b = await readJsonBody(req);
      heavyJobs.check(store, 'mesh'); await heavyJobs.freeMemory({ ollama });
      const { job, done } = imageTo3d.startMesh(store, DATA_DIR, { mediaId: b.mediaId, removeBackground: b.removeBackground !== false, resolution: b.resolution });
      done.then(j => {
        if (j.status !== 'done') return;
        try { const cur = characters.get(store, c.id); const meshes = [{ file: j.mesh.file, bytes: j.mesh.bytes, sourceMediaId: j.settings.sourceMediaId, name: String(j.settings.sourceName || 'Scan').replace(/\.[a-z0-9]+$/i, '').slice(0, 60), createdAt: j.finishedAt }, ...(cur.meshes || [])].slice(0, 12); characters.update(store, c.id, { meshes }); } catch (_) {}
      });
      sendJson(res, 202, job);
    } },
  { method: 'GET', pattern: /^\/api\/characters\/studio$/, handler: async (_req, res) => sendJson(res, 200, puppet.catalog()) },
  { method: 'POST', pattern: /^\/api\/characters\/([^/]+)\/portrait$/, handler: async (req, res, [id]) => {
      const c = characters.get(store, decodeURIComponent(id)); const b = await readJsonBody(req);
      if (!c.puppet) throw Object.assign(new Error('Design the look in Character Studio first.'), { statusCode: 400 });
      heavyJobs.check(store, 'image'); await heavyJobs.freeMemory({ ollama });
      const r = puppet.portraitRequest(c, b.view);
      const { job } = await imageGen.generate(store, DATA_DIR, { ...r, seed: b.newSeed ? undefined : r.seed });
      sendJson(res, 202, { ...job, view: puppet.VIEWS[b.view] ? b.view : 'portrait' });
    } },
  { method: 'POST', pattern: /^\/api\/characters\/([^/]+)\/clip$/, handler: async (req, res, [id]) => {
      const c = characters.get(store, decodeURIComponent(id));
      const buffer = await readRawBody(req, 300 * 1024 * 1024);
      const action = new URL(req.url, 'http://localhost').searchParams.get('action') || '';
      sendJson(res, 201, await puppet.saveClip(store, DATA_DIR, buffer, { character: c, action }));
    } },
  { method: 'POST', pattern: /^\/api\/characters\/nova\/reset$/, handler: async (_req, res) => sendJson(res, 200, characters.resetNova(store)) },
  { method: 'POST', pattern: /^\/api\/characters$/, handler: async (req, res) => sendJson(res, 201, characters.create(store, await readJsonBody(req))) },
  { method: 'PUT', pattern: /^\/api\/characters\/([^/]+)$/, handler: async (req, res, [id]) => sendJson(res, 200, characters.update(store, decodeURIComponent(id), await readJsonBody(req))) },
  { method: 'DELETE', pattern: /^\/api\/characters\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, characters.remove(store, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/characters\/preview$/, handler: async (req, res) => {
      const b = await readJsonBody(req);
      const c = b.id ? characters.get(store, b.id) : characters.normalise({ name: 'Preview', ...(b.character || {}) });
      const out = await characters.speak(c, b.text || `Hello, I am ${c.name}. ${c.tagline || 'This is how I sound.'}`, { maxChars: 600, mood: b.mood || null, director: voiceDirector() });
      res.writeHead(200, { 'Content-Type': out.type, 'Content-Length': out.data.length, 'Cache-Control': 'no-store', 'X-Nova-Voice': encodeURIComponent(out.voice), 'X-Nova-Delivery': encodeURIComponent((out.delivery || []).join(',')), 'Access-Control-Expose-Headers': 'X-Nova-Voice, X-Nova-Delivery' }); res.end(out.data);
    } },
  { method: 'POST', pattern: /^\/api\/characters\/([^/]+)\/face$/, handler: async (req, res, [id]) => {
      const c = characters.get(store, decodeURIComponent(id)); const b = await readJsonBody(req);
      heavyJobs.check(store, 'image'); await heavyJobs.freeMemory({ ollama });
      const prompt = String(b.prompt || `Portrait of ${c.name}${c.tagline ? ', ' + c.tagline : ''}. ${c.personality ? c.personality.slice(0, 200) + '. ' : ''}Friendly face looking at the camera, head and shoulders, soft studio light, clean plain background, illustrated character design`).slice(0, 900);
      const { job } = await imageGen.generate(store, DATA_DIR, { prompt, negative: 'text, watermark, extra fingers, distorted face, multiple people', width: 768, height: 768 });
      sendJson(res, 202, job);
    } },
  { method: 'PUT', pattern: /^\/api\/agents\/([^/]+)\/character$/, handler: async (req, res, [id]) => {
      const agent = store.get('agents', decodeURIComponent(id)); if (!agent) return sendJson(res, 404, { error: 'Unknown agent.' });
      const b = await readJsonBody(req); if (b.characterId) characters.get(store, b.characterId);
      sendJson(res, 200, store.put('agents', { ...agent, characterId: b.characterId || null }));
    } },
  { method: 'GET', pattern: /^\/api\/comfy\/status$/, handler: async (_req, res) => sendJson(res, 200, { ...comfyManager.status(), running: Boolean(await comfyManager.findRunning()) }) },
  { method: 'GET', pattern: /^\/api\/comfy\/log$/, handler: async (_req, res) => sendJson(res, 200, { log: comfyManager.logTail(200) }) },
  { method: 'PUT', pattern: /^\/api\/comfy\/settings$/, handler: async (req, res) => sendJson(res, 200, comfyManager.setPrefs(await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/comfy\/(start|stop|restart)$/, handler: async (_req, res, [action]) => sendJson(res, 200, await comfyManager[action]({ reason: 'from Settings' })) },
  { method: 'POST', pattern: /^\/api\/comfy\/install$/, handler: async (req, res) => sendJson(res, 202, comfyManager.install(await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/images\/status$/, handler: async (_req, res) => sendJson(res, 200, await imageGen.status()) },
  { method: 'GET', pattern: /^\/api\/images\/jobs$/, handler: async (_req, res) => sendJson(res, 200, store.all('generationJobs').reverse()) },
  { method: 'GET', pattern: /^\/api\/images\/jobs\/([^/]+)$/, handler: async (_req, res, [id]) => { const job = store.get('generationJobs', decodeURIComponent(id)); if (!job) { sendJson(res, 404, { error: 'Unknown generation job.' }); return; } sendJson(res, 200, job); } },
  // No engine (the chat's Media studio) = this machine's default from Settings > Picture engines.
  { method: 'POST', pattern: /^\/api\/images\/(generate|img2img)$/, handler: async (req, res, [kind]) => {
      const body = await readJsonBody(req);
      const engine = imageEngines.resolveId(DATA_DIR, body.engine);
      if (imageEngines.usesLocalMemory(engine)) { heavyJobs.check(store, 'image'); await heavyJobs.freeMemory({ ollama }); }
      const { job } = await imageEngines.start(store, DATA_DIR, { ...body, engine }, kind === 'img2img' ? 'img2img' : 'text');
      desktopSecurity.appendAudit(DATA_DIR, kind === 'img2img'
        ? { action: 'media.image.img2img.started', engine, jobId: job.id, source: job.settings.sourceMediaId }
        : { action: 'media.image.generation.started', engine, jobId: job.id, checkpoint: job.settings.checkpoint || null });
      sendJson(res, 202, job);
    } },
  { method: 'GET', pattern: /^\/api\/images\/engines$/, handler: async (_req, res) => sendJson(res, 200, await imageEngines.status(store, DATA_DIR)) },
  { method: 'PUT', pattern: /^\/api\/images\/engines$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      const cfg = imageEngines.setDefault(DATA_DIR, body.defaultEngine);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.image.engines.changed', defaultEngine: cfg.defaultEngine });
      sendJson(res, 200, cfg);
    } },
  { method: 'PUT', pattern: /^\/api\/images\/engines\/([a-z-]+)\/key$/, handler: async (req, res, [id]) => {
      const result = imageEngines.saveKey(store, DATA_DIR, id, (await readJsonBody(req)).value);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.image.engines.key-saved', engine: result.engine });
      sendJson(res, 200, result);
    } },
  { method: 'DELETE', pattern: /^\/api\/images\/engines\/([a-z-]+)\/key$/, handler: async (_req, res, [id]) => {
      const result = imageEngines.removeKey(store, id);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.image.engines.key-removed', engine: result.engine });
      sendJson(res, 200, result);
    } },
  { method: 'POST', pattern: /^\/api\/images\/engines\/([a-z-]+)\/check$/, handler: async (_req, res, [id]) => sendJson(res, 200, await imageEngines.engineStatus(store, DATA_DIR, imageEngines.resolveId(DATA_DIR, id))) },
  { method: 'GET', pattern: /^\/api\/audio\/status$/, handler: async (_req, res) => sendJson(res, 200, await audioGen.status()) },
  { method: 'POST', pattern: /^\/api\/audio\/song-lyrics$/, handler: async (req, res) => sendJson(res, 200, await songWriter.writeLyrics(store, ollama, await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/audio\/voice$/, handler: async (req, res) => { const { job } = audioGen.speak(store, DATA_DIR, await readJsonBody(req)); sendJson(res, 202, job); } },
  { method: 'POST', pattern: /^\/api\/audio\/music-compare$/, handler: async (req, res) => {
      heavyJobs.check(store, 'music'); await heavyJobs.freeMemory({ ollama });
      const { job } = await audioGen.compareMusic(store, DATA_DIR, await readJsonBody(req));
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.audio.music-compare.started', jobId: job.id });
      sendJson(res, 202, job);
    } },
  { method: 'POST', pattern: /^\/api\/audio\/(sfx|music)$/, handler: async (req, res, [kind]) => {
      heavyJobs.check(store, kind); await heavyJobs.freeMemory({ ollama });
      const { job } = await audioGen.generate(store, DATA_DIR, kind, await readJsonBody(req));
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.audio.' + kind + '.started', jobId: job.id });
      sendJson(res, 202, job);
    } },
  { method: 'POST', pattern: /^\/api\/media\/([^/]+)\/filter$/, handler: async (req, res, [id]) => { const { job } = mediaFilters.start(store, DATA_DIR, decodeURIComponent(id), await readJsonBody(req)); sendJson(res, 202, job); } },
  { method: 'POST', pattern: /^\/api\/images\/(edit|expand)$/, handler: async (req, res, [kind]) => {
      heavyJobs.check(store, 'image'); await heavyJobs.freeMemory({ ollama });
      const body = await readJsonBody(req);
      const { job } = kind === 'edit' ? await imageEdit.inpaint(store, DATA_DIR, body) : await imageEdit.outpaint(store, DATA_DIR, body);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.image.' + kind + '.started', jobId: job.id, source: job.settings.sourceMediaId });
      sendJson(res, 202, job);
    } },
  { method: 'POST', pattern: /^\/api\/images\/upscale$/, handler: async (req, res) => {
      heavyJobs.check(store, 'image');
      const { job } = await imageEdit.upscale(store, DATA_DIR, await readJsonBody(req), { ffmpeg: transcriber.status(DATA_DIR).ffmpeg });
      sendJson(res, 202, job);
    } },
  { method: 'GET', pattern: /^\/api\/media\/([^/]+)\/info$/, handler: async (_req, res, [id]) => {
      const record = media.getMedia(store, decodeURIComponent(id));
      const ffmpeg = transcriber.status(DATA_DIR).ffmpeg;
      if (record.kind !== 'image' && !ffmpeg) { sendJson(res, 200, { id: record.id, kind: record.kind, duration: null, hasAudio: null }); return; }
      const info = await timeline.mediaInfo(store, DATA_DIR, ffmpeg, record);
      sendJson(res, 200, { id: record.id, kind: record.kind, duration: info.duration, hasAudio: info.hasAudio });
    } },
  { method: 'GET', pattern: /^\/api\/media\/isolate\/status$/, handler: async (req, res) => sendJson(res, 200, mediaActions.isolateStatus(DATA_DIR)) },
  { method: 'POST', pattern: /^\/api\/media\/([^/]+)\/isolate$/, handler: async (req, res, [id]) => { const { job } = await mediaActions.isolateVoice(store, DATA_DIR, decodeURIComponent(id), await readJsonBody(req)); sendJson(res, 202, job); } },
  { method: 'POST', pattern: /^\/api\/media\/([^/]+)\/enhance$/, handler: async (req, res, [id]) => { const { job } = await mediaActions.enhanceSpeech(store, DATA_DIR, decodeURIComponent(id), await readJsonBody(req)); sendJson(res, 202, job); } },
  { method: 'POST', pattern: /^\/api\/media\/([^/]+)\/translate$/, handler: async (req, res, [id]) => {
      const { job } = mediaActions.translate(store, DATA_DIR, { ollama, ingestDocument }, decodeURIComponent(id), await readJsonBody(req));
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.translate.started', jobId: job.id, language: job.settings.language, mode: job.settings.mode });
      sendJson(res, 202, job);
    } },
  { method: 'GET', pattern: /^\/api\/translate\/languages$/, handler: async (_req, res) => sendJson(res, 200, mediaActions.LANGUAGES) },
  /* ---- boards and timelines ---- */
  { method: 'GET', pattern: /^\/api\/boards$/, handler: async (_req, res) => sendJson(res, 200, store.all('boards').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))) },
  { method: 'POST', pattern: /^\/api\/boards$/, handler: async (req, res) => { const b = boards.normalise(store, await readJsonBody(req)); store.put('boards', b); sendJson(res, 201, b); } },
  { method: 'GET', pattern: /^\/api\/boards\/([^/]+)$/, handler: async (_req, res, [id]) => { const b = store.get('boards', decodeURIComponent(id)); if (!b) { sendJson(res, 404, { error: 'Unknown board.' }); return; } sendJson(res, 200, b); } },
  { method: 'PUT', pattern: /^\/api\/boards\/([^/]+)$/, handler: async (req, res, [id]) => { const old = store.get('boards', decodeURIComponent(id)); if (!old) { sendJson(res, 404, { error: 'Unknown board.' }); return; } const b = boards.normalise(store, await readJsonBody(req), old); store.put('boards', b); sendJson(res, 200, b); } },
  { method: 'DELETE', pattern: /^\/api\/boards\/([^/]+)$/, handler: async (_req, res, [id]) => { store.delete('boards', decodeURIComponent(id)); sendJson(res, 200, { ok: true }); } },
  { method: 'GET', pattern: /^\/api\/timelines$/, handler: async (_req, res) => sendJson(res, 200, store.all('timelines').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))) },
  { method: 'POST', pattern: /^\/api\/timelines$/, handler: async (req, res) => { const t = timeline.normalise(store, await readJsonBody(req)); store.put('timelines', t); sendJson(res, 201, t); } },
  { method: 'GET', pattern: /^\/api\/timelines\/([^/]+)$/, handler: async (_req, res, [id]) => { const t = store.get('timelines', decodeURIComponent(id)); if (!t) { sendJson(res, 404, { error: 'Unknown timeline.' }); return; } sendJson(res, 200, t); } },
  { method: 'PUT', pattern: /^\/api\/timelines\/([^/]+)$/, handler: async (req, res, [id]) => { const old = store.get('timelines', decodeURIComponent(id)); if (!old) { sendJson(res, 404, { error: 'Unknown timeline.' }); return; } const t = timeline.normalise(store, await readJsonBody(req), old); store.put('timelines', t); sendJson(res, 200, t); } },
  { method: 'DELETE', pattern: /^\/api\/timelines\/([^/]+)$/, handler: async (_req, res, [id]) => { store.delete('timelines', decodeURIComponent(id)); sendJson(res, 200, { ok: true }); } },
  { method: 'POST', pattern: /^\/api\/timelines\/([^/]+)\/export$/, handler: async (_req, res, [id]) => { const { job } = timeline.exportTimeline(store, DATA_DIR, decodeURIComponent(id)); desktopSecurity.appendAudit(DATA_DIR, { action: 'media.timeline.export.started', jobId: job.id, timelineId: job.settings.timelineId }); sendJson(res, 202, job); } },
  { method: 'GET', pattern: /^\/api\/library$/, handler: async (_req, res) => sendJson(res, 200, library.info()) },
  { method: 'POST', pattern: /^\/api\/library$/, handler: async (req, res) => { const cfg = library.setDir(store, await readJsonBody(req)); desktopSecurity.appendAudit(DATA_DIR, { action: 'library.folder.changed', dir: cfg.dir }); sendJson(res, 200, library.info()); } },
  { method: 'POST', pattern: /^\/api\/library\/backfill$/, handler: async (_req, res) => sendJson(res, 200, library.backfill(store, DATA_DIR)) },
  { method: 'GET', pattern: /^\/api\/skills\/([^/]+)\/outputs$/, handler: async (_req, res, [id]) => sendJson(res, 200, library.listSkillOutputs(store, decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/skill-outputs$/, handler: async (_req, res) => sendJson(res, 200, library.listSkillOutputs(store, null, 200)) },
  { method: 'GET', pattern: /^\/api\/skill-outputs\/([^/]+)\/print$/, handler: async (_req, res, [id]) => {
      const out = store.get('skillOutputs', decodeURIComponent(id));
      if (!out) return sendJson(res, 404, { error: 'Saved output not found' });
      const printView = require('./lib/print-view'), nonce = crypto.randomBytes(16).toString('base64');
      const body = Buffer.from(printView.printPage(out, nonce), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': printView.cspFor(nonce) });
      res.end(body);
    } },
  { method: 'GET', pattern: /^\/api\/video\/status$/, handler: async (_req, res) => sendJson(res, 200, await videoGen.status(DATA_DIR)) },
  { method: 'POST', pattern: /^\/api\/video\/camera-moves$/, handler: async (req, res) => {
      const { job } = videoGen.startMotion(store, DATA_DIR, await readJsonBody(req));
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.video.camera-moves.started', jobId: job.id, shots: job.settings.shots.length });
      sendJson(res, 202, job);
    } },
  { method: 'POST', pattern: /^\/api\/media\/([^/]+)\/last-frame$/, handler: async (_req, res, [id]) => sendJson(res, 201, await videoGen.lastFrame(store, DATA_DIR, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/video\/join$/, handler: async (req, res) => {
      const { job } = videoGen.startJoin(store, DATA_DIR, await readJsonBody(req));
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.video.join.started', jobId: job.id, clips: job.settings.clips.length });
      sendJson(res, 202, job);
    } },
  { method: 'POST', pattern: /^\/api\/video\/animate$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      // No engine (the chat's Media studio) = this machine's default from Settings > Video engines.
      // Old names still work: engine 'ltx' = LTX-2 on this Mac, 'wan' = Wan 2.2 in local ComfyUI.
      const engine = videoEngines.resolveId(DATA_DIR, body.engine);
      if (videoEngines.usesLocalMemory(engine)) {
        heavyJobs.check(store, engine === 'wan-local' ? 'wan' : 'ltx');
        const freed = await heavyJobs.freeMemory({ ollama, comfyUrl: engine === 'wan-local' ? null : (() => { try { return imageGen.baseUrl(); } catch (_) { return null; } })() });
        if (freed.length) console.log('  freed memory before video: ' + freed.join(', '));
      }
      const { job } = await videoEngines.start(store, DATA_DIR, { ...body, engine });
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.video.ai.started', engine, generator: job.settings.engine, jobId: job.id, mediaId: job.settings.mediaId || null });
      sendJson(res, 202, job);
    } },
  { method: 'GET', pattern: /^\/api\/video\/engines$/, handler: async (_req, res) => sendJson(res, 200, await videoEngines.status(store, DATA_DIR)) },
  { method: 'PUT', pattern: /^\/api\/video\/engines$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      const cfg = videoEngines.writeConfig(DATA_DIR, { defaultEngine: body.defaultEngine, gpuPort: body.gpuPort });
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.video.engines.changed', defaultEngine: cfg.defaultEngine, gpuPort: cfg.gpuPort });
      sendJson(res, 200, cfg);
    } },
  { method: 'PUT', pattern: /^\/api\/video\/engines\/([a-z-]+)\/key$/, handler: async (req, res, [id]) => {
      const body = await readJsonBody(req);
      const result = videoEngines.saveKey(store, DATA_DIR, id, body.value);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.video.engines.key-saved', engine: result.engine });
      sendJson(res, 200, result);
    } },
  { method: 'DELETE', pattern: /^\/api\/video\/engines\/([a-z-]+)\/key$/, handler: async (_req, res, [id]) => {
      const result = videoEngines.removeKey(store, id);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'media.video.engines.key-removed', engine: result.engine });
      sendJson(res, 200, result);
    } },
  { method: 'POST', pattern: /^\/api\/video\/engines\/([a-z-]+)\/check$/, handler: async (_req, res, [id]) => sendJson(res, 200, await videoEngines.engineStatus(store, DATA_DIR, videoEngines.resolveId(DATA_DIR, id))) },
  { method: 'POST', pattern: /^\/api\/images\/jobs\/([^/]+)\/cancel$/, handler: async (_req, res, [id]) => sendJson(res, 200, imageGen.cancel(store, decodeURIComponent(id))) },
  { method:'POST',pattern:/^\/browser\/open$/,handler:async(req,res)=>{const b=await readJsonBody(req);requireFields(b,['agentId','url']);requireUrl(b.url,'url');sendJson(res,201,await browser.open(b.url,b));} },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/click$/,handler:async(req,res,[id])=>{const b=await readJsonBody(req);requireFields(b,['selector']);sendJson(res,200,await browser.click(decodeURIComponent(id),b.selector));} },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/type$/,handler:async(req,res,[id])=>{const b=await readJsonBody(req);requireFields(b,['selector','text']);sendJson(res,200,await browser.type(decodeURIComponent(id),b.selector,b.text));} },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/read$/,handler:async(req,res,[id])=>sendJson(res,200,await browser.read(decodeURIComponent(id),await readJsonBody(req))) },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/wait$/,handler:async(req,res,[id])=>{const b=await readJsonBody(req);if(!b.selector&&!b.ms){const e=new Error('field_required:selector_or_ms');e.statusCode=400;throw e;}sendJson(res,200,await browser.wait(decodeURIComponent(id),b));} },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/screenshot$/,handler:async(req,res,[id])=>sendJson(res,200,await browser.screenshot(decodeURIComponent(id),await readJsonBody(req))) },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/download$/,handler:async(req,res,[id])=>{const b=await readJsonBody(req);requireFields(b,['approve','selector','path']);requireApprovalTrue(b.approve);sendJson(res,200,await browser.download(decodeURIComponent(id),b));} },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/upload$/,handler:async(req,res,[id])=>{const b=await readJsonBody(req);requireFields(b,['approve','selector','path']);requireApprovalTrue(b.approve);sendJson(res,200,await browser.upload(decodeURIComponent(id),b));} },
  { method:'POST',pattern:/^\/browser\/pages\/([^/]+)\/close$/,handler:async(_q,res,[id])=>sendJson(res,200,await browser.close(decodeURIComponent(id))) },
  { method:'POST',pattern:/^\/browser\/halt$/,handler:async(_q,res)=>sendJson(res,200,await browser.halt()) },
  { method:'GET',pattern:/^\/browser\/pages$/,handler:async(req,res)=>{const agentId=new URL(req.url,'http://localhost').searchParams.get('agentId');sendJson(res,200,agentId?browser.list(agentId):browser.listAll());} },
  { method:'GET',pattern:/^\/browser\/status$/,handler:async(_q,res)=>sendJson(res,200,browser.status()) },
  { method:'GET',pattern:/^\/browser\/allowlist$/,handler:async(_q,res)=>sendJson(res,200,{ok:true,allowlist:browser.allowlist()}) },
  { method:'POST',pattern:/^\/browser\/allowlist$/,handler:async(req,res)=>{const b=await readJsonBody(req);requireFields(b,['domain']);sendJson(res,200,browser.allowDomain(b.domain,b.operator));} },
  { method:'DELETE',pattern:/^\/browser\/allowlist\/([^/]+)$/,handler:async(_q,res,[d])=>sendJson(res,200,browser.removeDomain(decodeURIComponent(d))) },
  { method:'GET',pattern:/^\/browser\/log$/,handler:async(req,res)=>sendJson(res,200,{ok:true,...browser.log(new URL(req.url,'http://localhost').searchParams.get('limit'))}) },
  { method:'POST',pattern:/^\/browser\/close-all$/,handler:async(_q,res)=>sendJson(res,200,await browser.closeAll()) },
  { method:'GET',pattern:/^\/browser\/shots\/([\w-]+)\/([\w.-]+\.png)$/,handler:async(_q,res,[dir,name])=>{const f=browser.shotFile(dir+'/'+name);const data=fs.readFileSync(f);res.writeHead(200,{'Content-Type':'image/png','Content-Length':data.length,'Cache-Control':'private, max-age=3600'});res.end(data);} },
  { method: 'GET', pattern: /^\/api\/workspace\/roots$/, handler: async (_req, res) => sendJson(res, 200, store.all('workspaceRoots')) },
  { method: 'POST', pattern: /^\/api\/workspace\/roots$/, handler: async (req, res) => {const root=workspaceScanner.approveRoot(store,await readJsonBody(req));const permission=desktopSecurity.recordPermission(store,{rootId:root.id,path:root.path,capabilities:['filesystem:read'],source:'explicit-root-approval'});desktopSecurity.appendAudit(DATA_DIR,{action:'permission.granted',rootId:root.id,permissionId:permission.id,exactPath:root.path});sendJson(res,201,root);} },
  { method: 'DELETE', pattern: /^\/api\/workspace\/roots\/([^/]+)$/, handler: async (_req, res, [id]) => {const rootId=decodeURIComponent(id);store.delete('workspaceRoots',rootId);for(const permission of store.all('workspacePermissions').filter(x=>x.rootId===rootId)){permission.status='revoked';permission.revokedAt=new Date().toISOString();store.put('workspacePermissions',permission);}desktopSecurity.appendAudit(DATA_DIR,{action:'permission.revoked',rootId});sendJson(res, 200, { ok:true });} },
  { method: 'POST', pattern: /^\/api\/workspace\/scan$/, handler: async (req, res) => sendJson(res, 200, workspaceScanner.scanWorkspace(store, await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/search$/, handler: async (req, res) => sendJson(res, 200, workspaceScanner.searchWorkspace(store, await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/structured-report$/, handler: async (req, res) => sendJson(res, 200, workspaceScanner.createStructuredReport(store, await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/workspace\/reports$/, handler: async (_req, res) => sendJson(res, 200, store.all('workspaceReports').reverse()) },
  { method: 'GET', pattern: /^\/api\/workspace\/plans$/, handler: async (_req, res) => sendJson(res, 200, store.all('workspacePlans').reverse()) },
  { method: 'POST', pattern: /^\/api\/workspace\/plans\/from-conversation$/, handler: async (req, res) => sendJson(res, 200, workspacePlanner.createConversationPlan(store, await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/plans\/([^/]+)\/root$/, handler: async (req, res, [id]) => { const body=await readJsonBody(req); sendJson(res, 200, workspacePlanner.setPlanRoot(store, decodeURIComponent(id), body.rootId)); } },
  { method: 'POST', pattern: /^\/api\/workspace\/plans\/([^/]+)\/run$/, handler: async (_req, res, [id]) => sendJson(res, 200, workspacePlanner.runPlan(store, workspaceScanner, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/workspace\/code-plan\/preview$/, handler: async (req,res)=>sendJson(res,200,await codePlanner.preview(store,workspaceScanner,ollama,await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/code-plan$/, handler: async (req, res) => {
    const controller = new AbortController();
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', cancel);
    try {
      const input = await readJsonBody(req);
      const draft = await codePlanner.plan(store, workspaceScanner, workspaceChanges, ollama, input, { signal: controller.signal });
      if (!res.destroyed) sendJson(res, 201, draft);
    } finally { res.removeListener('close', cancel); }
  } },
  { method: 'GET', pattern: /^\/api\/workspace\/changes$/, handler: async (_req, res) => sendJson(res, 200, store.all('workspaceChanges').reverse()) },
  { method: 'POST', pattern: /^\/api\/models\/qualify$/, handler: async (req, res) => {
      const b = await readJsonBody(req);
      if (!b.model) return sendJson(res, 400, { error: 'Say which model to qualify.' });
      if (activity.list().some(j => j.kind === 'qualify' && j.status === 'running')) return sendJson(res, 409, { error: 'A qualification run is already going. Watch it in Activity.' });
      const job = activity.start({ kind: 'qualify', title: 'Coding checks for ' + b.model });
      require('./lib/qualification-suite').qualifyModel(store, ollama, String(b.model), { job })
        .then(r => { try { syncModelsFromOllama().catch(() => {}); } catch (_) {} job.done(`${r.passed} passed, ${r.failed} failed · qualified for: ${r.summary.qualified.join(', ') || 'nothing yet'}`); })
        .catch(e => job.fail(e));
      sendJson(res, 202, { jobId: job.id });
    } },
  { method: 'GET', pattern: /^\/api\/model-qualifications$/, handler: async (_req,res)=>sendJson(res,200,store.all('modelQualifications').reverse()) },
  { method: 'POST', pattern: /^\/api\/workspace\/changes$/, handler: async (req, res) => sendJson(res, 201, workspaceChanges.proposeChange(store, workspaceScanner, await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/changes\/([^/]+)\/check$/, handler: async (_req, res, [id]) => sendJson(res, 200, workspaceChanges.checkProposal(store, workspaceScanner, DATA_DIR, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/workspace\/changes\/([^/]+)\/approve$/, handler: async (_req, res, [id]) => {const result=workspaceChanges.approveProposal(store,workspaceScanner,decodeURIComponent(id));writeContract('proposal',result,result.approval.affectedFiles);desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.write.approved',proposalId:result.id,affectedFiles:result.approval.affectedFiles});sendJson(res,200,result);} },
  { method: 'POST', pattern: /^\/api\/workspace\/changes\/([^/]+)\/execute$/, handler: async (_req, res, [id]) => {const pid=decodeURIComponent(id);const result=governedExecute('proposal',pid,()=>(store.get('workspaceChanges',pid)?.approval?.affectedFiles||[]),()=>workspaceChanges.executeProposal(store,workspaceScanner,DATA_DIR,pid));desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.write.executed',proposalId:result.id,execution:result.execution,rollback:result.rollback});sendJson(res,200,result);} },
  { method: 'GET', pattern: /^\/api\/workspace\/loops$/, handler: async (_req,res)=>sendJson(res,200,store.all('workspaceLoops').reverse()) },
  { method: 'GET', pattern: /^\/api\/workspace\/loops\/([^/]+)$/, handler: async (_req,res,[id])=>{const loop=store.get('workspaceLoops',decodeURIComponent(id));if(!loop){sendJson(res,404,{error:'Unknown development loop.'});return;}sendJson(res,200,loop);} },
  { method: 'POST', pattern: /^\/api\/workspace\/loops$/, handler: async (req,res)=>{const {loop}=devLoop.startLoop(store,{scanner:workspaceScanner,changes:workspaceChanges,runner:workspaceRunner,planner:codePlanner,ollama,dataDir:DATA_DIR},await readJsonBody(req));desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.loop.started',loopId:loop.id,rootId:loop.rootId,maxAttempts:loop.maxAttempts});sendJson(res,201,loop);} },
  { method: 'POST', pattern: /^\/api\/workspace\/loops\/([^/]+)\/cancel$/, handler: async (_req,res,[id])=>sendJson(res,200,devLoop.cancelLoop(store,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/installers$/, handler: async (_req,res)=>sendJson(res,200,await installers.list()) },
  { method: 'POST', pattern: /^\/api\/installers\/cancel$/, handler: async (_req,res)=>sendJson(res,200,installers.cancel()) },
  { method: 'POST', pattern: /^\/api\/installers\/([\w-]+)\/install$/, handler: async (_req,res,[id])=>{const r=installers.install(id);desktopSecurity.appendAudit(DATA_DIR,{action:'installer.started',component:id});sendJson(res,202,r);} },
  { method: 'GET', pattern: /^\/api\/installers\/([\w-]+)\/log$/, handler: async (_req,res,[id])=>sendJson(res,200,{log:installers.logTail(id,80)}) },
  { method: 'GET', pattern: /^\/api\/radheya$/, handler: async (_req,res)=>sendJson(res,200,radheya.view()) },
  { method: 'POST', pattern: /^\/api\/radheya\/settings$/, handler: async (req,res)=>sendJson(res,200,radheya.saveSettings(await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/radheya\/cards$/, handler: async (req,res)=>sendJson(res,201,radheya.createCard(await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/radheya\/cards\/([^/]+)$/, handler: async (req,res,[id])=>sendJson(res,200,radheya.updateCard(decodeURIComponent(id),await readJsonBody(req))) },
  { method: 'DELETE', pattern: /^\/api\/radheya\/cards\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,radheya.archiveCard(decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/radheya\/cards\/([^/]+)\/move$/, handler: async (req,res,[id])=>{const b=await readJsonBody(req);sendJson(res,200,radheya.move(decodeURIComponent(id),String(b.to||''),'human'));} },
  { method: 'POST', pattern: /^\/api\/radheya\/cards\/([^/]+)\/notes$/, handler: async (req,res,[id])=>{const b=await readJsonBody(req);sendJson(res,200,radheya.addNote(decodeURIComponent(id),b.text,'human'));} },
  { method: 'POST', pattern: /^\/api\/radheya\/cards\/([^/]+)\/evidence$/, handler: async (req,res,[id])=>{const b=await readJsonBody(req);sendJson(res,200,radheya.addEvidence(decodeURIComponent(id),{kind:'link',url:b.url,label:b.label},'human'));} },
  { method: 'POST', pattern: /^\/api\/radheya\/cards\/([^/]+)\/run$/, handler: async (req,res,[id])=>{const {run}=radheya.startRun(decodeURIComponent(id),await readJsonBody(req));sendJson(res,202,run);} },
  { method: 'POST', pattern: /^\/api\/radheya\/cards\/([^/]+)\/cancel$/, handler: async (_req,res,[id])=>sendJson(res,200,radheya.cancelRun(decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/radheya\/runs\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,radheya.getRun(decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/radheya\/predictions$/, handler: async (_req,res)=>sendJson(res,200,radheya.predictions()) },
  { method: 'GET', pattern: /^\/api\/radheya\/model$/, handler: async (_req,res)=>sendJson(res,200,radheya.modelStatus()) },
  { method: 'POST', pattern: /^\/api\/radheya\/model\/evolve$/, handler: async (req,res)=>{const {done}=radheya.startEvolution(await readJsonBody(req));done.catch(e=>console.warn('[radheya] training round failed:',e.message));sendJson(res,202,{started:true});} },
  { method: 'POST', pattern: /^\/api\/radheya\/model\/proposals\/([^/]+)\/(approve|reject)$/, handler: async (_req,res,[id,decision])=>sendJson(res,200,radheya.decide(decodeURIComponent(id),decision,'local-operator')) },
  { method: 'POST', pattern: /^\/api\/radheya\/model\/rollback$/, handler: async (_req,res)=>sendJson(res,200,radheya.rollback()) },
  { method: 'GET', pattern: /^\/api\/radheya\/events\.ndjson$/, handler: async (_req,res)=>{res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Content-Disposition':'attachment; filename="radheya-events.ndjson"'});res.end(radheya.events().map(e=>JSON.stringify(e)).join('\n')+'\n');} },
  { method: 'GET', pattern: /^\/api\/app-builder\/templates$/, handler: async (_req,res)=>sendJson(res,200,{templates:workspaceProjects.listTemplates().filter(t=>appBuilder.RECIPES[t.id]),projectsFolder:appBuilder.defaultProjectsDir()}) },
  { method: 'POST', pattern: /^\/api\/app-builder\/projects-folder$/, handler: async (_req,res)=>{const root=appBuilder.ensureProjectsRoot(store,workspaceScanner);desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.root.approved',rootId:root.id,source:'app-builder'});sendJson(res,200,root);} },
  { method: 'POST', pattern: /^\/api\/app-builder\/suggest$/, handler: async (req,res)=>{const b=await readJsonBody(req);const template=b.template||appBuilder.suggestTemplate(b.description);const name=appBuilder.suggestName(b.description);sendJson(res,200,{template,name,title:appBuilder.titleFrom(name),request:appBuilder.composeRequest(template,String(b.description||''))});} },
  { method: 'GET', pattern: /^\/api\/app-builder\/builds$/, handler: async (_req,res)=>sendJson(res,200,appBuilder.list(store)) },
  { method: 'POST', pattern: /^\/api\/app-builder\/builds$/, handler: async (req,res)=>sendJson(res,201,appBuilder.draft(store,{scanner:workspaceScanner,projects:workspaceProjects},await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/app-builder\/builds\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,appBuilder.detail(store,decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/app-builder\/builds\/([^/]+)\/start$/, handler: async (_req,res,[id])=>{const build=appBuilder.start(store,{scanner:workspaceScanner,projects:workspaceProjects,runner:workspaceRunner,devLoop,loopDeps:{scanner:workspaceScanner,changes:workspaceChanges,runner:workspaceRunner,planner:codePlanner,ollama,dataDir:DATA_DIR},audit:event=>desktopSecurity.appendAudit(DATA_DIR,event)},decodeURIComponent(id));sendJson(res,202,appBuilder.detail(store,build.id));} },
  { method: 'GET', pattern: /^\/api\/workspace\/project-templates$/, handler: async (_req,res)=>sendJson(res,200,workspaceProjects.listTemplates()) },
  { method: 'GET', pattern: /^\/api\/workspace\/projects$/, handler: async (_req,res)=>sendJson(res,200,store.all('workspaceProjects').reverse()) },
  { method: 'POST', pattern: /^\/api\/workspace\/projects$/, handler: async (req,res)=>sendJson(res,201,workspaceProjects.draftProject(store,workspaceScanner,await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/projects\/([^/]+)\/create$/, handler: async (_req,res,[id])=>{const result=workspaceProjects.createProject(store,workspaceScanner,decodeURIComponent(id));desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.project.created',projectId:result.id,path:result.created.path,template:result.template,files:result.created.files,commit:result.created.commit});sendJson(res,200,result);} },
  { method: 'GET', pattern: /^\/api\/workspace\/change-batches$/, handler: async (_req,res)=>sendJson(res,200,store.all('workspaceChangeBatches').reverse()) },
  { method: 'POST', pattern: /^\/api\/workspace\/change-batches$/, handler: async (req,res)=>sendJson(res,201,workspaceChanges.createBatch(store,workspaceScanner,await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/change-batches\/([^/]+)\/check$/, handler: async (_req,res,[id])=>sendJson(res,200,workspaceChanges.checkBatch(store,workspaceScanner,DATA_DIR,decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/workspace\/change-batches\/([^/]+)\/approve$/, handler: async (_req,res,[id])=>{const result=workspaceChanges.approveBatch(store,workspaceScanner,decodeURIComponent(id));writeContract('batch',result,result.approval.hashes);desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.batch.approved',batchId:result.id,approval:result.approval});sendJson(res,200,result);} },
  { method: 'POST', pattern: /^\/api\/workspace\/change-batches\/([^/]+)\/rollback$/, handler: async (_req,res,[id])=>{const result=workspaceChanges.rollbackBatch(store,workspaceScanner,DATA_DIR,decodeURIComponent(id));desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.batch.rolled-back',batchId:result.id,rollback:result.rollback});sendJson(res,200,result);} },
  { method: 'POST', pattern: /^\/api\/workspace\/change-batches\/([^/]+)\/execute$/, handler: async (_req,res,[id])=>{const bid=decodeURIComponent(id);const result=governedExecute('batch',bid,()=>(store.get('workspaceChangeBatches',bid)?.approval?.hashes||[]),()=>workspaceChanges.executeBatch(store,workspaceScanner,DATA_DIR,bid));desktopSecurity.appendAudit(DATA_DIR,{action:'workspace.batch.executed',batchId:result.id,execution:result.execution,rollback:result.rollback});sendJson(res,200,result);} },
  { method: 'GET', pattern: /^\/api\/workspace\/runs$/, handler: async (_req, res) => sendJson(res, 200, store.all('workspaceRuns').reverse()) },
  { method: 'POST', pattern: /^\/api\/workspace\/roots\/([^/]+)\/commands\/allow$/, handler: async (req, res, [id]) => {const body=await readJsonBody(req),root=workspaceRunner.allowRepository(store,workspaceScanner,decodeURIComponent(id),body.actions),permission=desktopSecurity.recordPermission(store,{rootId:root.id,path:root.path,capabilities:root.commandAllowlist.actions.map(x=>'command:'+x),source:'explicit-command-allowlist'});desktopSecurity.appendAudit(DATA_DIR,{action:'command.allowlist.granted',rootId:root.id,permissionId:permission.id,actions:root.commandAllowlist.actions});sendJson(res,200,root);} },
  { method: 'POST', pattern: /^\/api\/workspace\/runs$/, handler: async (req, res) => sendJson(res, 200, await workspaceRunner.run(store,workspaceScanner,workspaceChanges,DATA_DIR,await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/workspace\/runs\/([^/]+)$/, handler: async (req,res,[id])=>sendJson(res,200,workspaceRunner.getRun(store,decodeURIComponent(id),new URL(req.url,'http://127.0.0.1').searchParams.get('since'))) },
  { method: 'POST', pattern: /^\/api\/workspace\/runs\/([^/]+)\/cancel$/, handler: async (_req,res,[id])=>sendJson(res,200,workspaceRunner.cancel(store,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/workspace\/git$/, handler: async (req, res) => {const rootId=new URL(req.url,'http://localhost').searchParams.get('rootId');sendJson(res,200,workspaceGit.snapshot(store,workspaceScanner,rootId));} },
  { method: 'GET', pattern: /^\/api\/workspace\/git\/drafts$/, handler: async (_req, res) => sendJson(res,200,store.all('workspaceGitDrafts').reverse()) },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/drafts$/, handler: async (req, res) => {const result=workspaceGit.createDraft(store,workspaceScanner,await readJsonBody(req));desktopSecurity.appendAudit(DATA_DIR,{action:'git.draft.created',draftId:result.id,stagedFiles:result.stagedFiles,diffSha256:result.stagedDiffSha256});sendJson(res,201,result);} },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/drafts\/([^/]+)\/review$/, handler: async (_req, res, [id]) => {const result=workspaceGit.reviewDraft(store,workspaceScanner,decodeURIComponent(id));desktopSecurity.appendAudit(DATA_DIR,{action:'git.draft.reviewed',draftId:result.id,exactFiles:result.review.exactFiles,diffSha256:result.review.stagedDiffSha256});sendJson(res,200,result);} },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/drafts\/([^/]+)\/commit$/, handler: async (_req, res, [id]) => {const result=workspaceGit.commitDraft(store,workspaceScanner,decodeURIComponent(id));desktopSecurity.appendAudit(DATA_DIR,{action:'git.commit.created',draftId:result.id,commit:result.commit});sendJson(res,200,result);} },
  { method: 'GET', pattern: /^\/api\/workspace\/git\/history$/, handler: async (req,res)=>{const url=new URL(req.url,'http://localhost');sendJson(res,200,workspaceGit.history(store,workspaceScanner,url.searchParams.get('rootId'),url.searchParams.get('limit')));} },
  { method: 'GET', pattern: /^\/api\/workspace\/git\/conflicts$/, handler: async (req,res)=>sendJson(res,200,workspaceGit.conflicts(store,workspaceScanner,new URL(req.url,'http://localhost').searchParams.get('rootId'))) },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/branch$/, handler: async (req,res)=>sendJson(res,200,workspaceGit.branch(store,workspaceScanner,await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/pull-request-drafts$/, handler: async (req,res)=>sendJson(res,201,workspaceGit.preparePullRequest(store,workspaceScanner,await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/pull-request-drafts\/([^/]+)\/review$/, handler: async (_req,res,[id])=>sendJson(res,200,workspaceGit.reviewPullRequest(store,workspaceScanner,decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/pull-request-drafts\/([^/]+)\/execute$/, handler: async (req,res,[id])=>{const body=await readJsonBody(req);const result=githubPr.executePullRequest(store,workspaceScanner,desktopSecurity,DATA_DIR,decodeURIComponent(id),body.connectorId);desktopSecurity.appendAudit(DATA_DIR,{action:'github.pull-request.created',actionId:result.id,url:result.delivery.url,reviewedHeadSha:result.review.headSha});sendJson(res,201,result);} },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/pull-request-drafts\/([^/]+)\/checks$/, handler: async (req,res,[id])=>{const body=await readJsonBody(req);const result=githubPr.refreshChecks(store,desktopSecurity,DATA_DIR,decodeURIComponent(id),body.connectorId);desktopSecurity.appendAudit(DATA_DIR,{action:'github.pull-request.ci-checked',actionId:result.id,status:result.ci.status});sendJson(res,200,result);} },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/push-requests$/, handler: async (req,res)=>sendJson(res,201,workspaceGit.preparePush(store,workspaceScanner,await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/push-requests\/([^/]+)\/review$/, handler: async (_req,res,[id])=>sendJson(res,200,workspaceGit.reviewPush(store,workspaceScanner,decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/workspace\/git\/push-requests\/([^/]+)\/execute$/, handler: async (_req,res,[id])=>sendJson(res,200,workspaceGit.executePush(store,workspaceScanner,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/security\/permissions$/, handler: async (_req, res) => sendJson(res,200,store.all('workspacePermissions').reverse()) },
  { method: 'GET', pattern: /^\/api\/security\/audit$/, handler: async (_req, res) => sendJson(res,200,desktopSecurity.readAudit(DATA_DIR).reverse().slice(0,200)) },
  { method: 'GET', pattern: /^\/api\/security\/backups$/, handler: async (_req, res) => sendJson(res,200,store.all('securityBackups').reverse()) },
  { method: 'POST', pattern: /^\/api\/security\/backups$/, handler: async (req, res) => {const body=await readJsonBody(req),backup=desktopSecurity.createBackup(store,DATA_DIR,body.label);desktopSecurity.appendAudit(DATA_DIR,{action:'backup.created',backupId:backup.id,sha256:backup.sha256});sendJson(res,201,backup);} },
  { method: 'POST', pattern: /^\/api\/security\/backups\/([^/]+)\/restore$/, handler: async (_req, res, [id]) => {const result=desktopSecurity.restoreBackup(store,DATA_DIR,decodeURIComponent(id));contracts._resetHeads(store);deviceIdentity.ensure(store,DATA_DIR);desktopSecurity.appendAudit(DATA_DIR,{action:'backup.restored',...result});sendJson(res,200,result);} },
  { method: 'GET', pattern: /^\/api\/git\/status$/, handler: async (_req, res) => sendJson(res, 200, gitSnapshot()) },
  { method: 'GET', pattern: /^\/api\/collector\/runs$/, handler: async (_req, res) => sendJson(res, 200, store.all('collectionRuns')) },
  { method: 'POST', pattern: /^\/api\/collector\/plans$/, handler: async (req, res) => sendJson(res, 201, collectorWorkflows.createPlan(store, await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/collector\/runs\/([^/]+)\/approve$/, handler: async (_req, res, [id]) => sendJson(res, 200, collectorWorkflows.approvePlan(store, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/collector\/runs\/([^/]+)\/execute$/, handler: async (_req, res, [id]) => sendJson(res, 202, collectorWorkflows.executePlan(store, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/collector\/runs\/([^/]+)\/cancel$/, handler: async (_req, res, [id]) => sendJson(res, 200, collectorWorkflows.cancelRun(store, decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/collector\/evidence$/, handler: async (_req, res) => sendJson(res, 200, store.all('collectorEvidence').reverse()) },
  { method: 'GET', pattern: /^\/api\/collector\/venues$/, handler: async (_req, res) => sendJson(res, 200, store.all('venueObservations').reverse()) },
  /* ---------- conversation: sources, activity, computer, memory, voice ---------- */
  { method: 'POST', pattern: /^\/api\/chat\/turn$/, handler: async (req, res) => {
    const body = await readJsonBody(req);
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    const emit = ev => { if (!res.writableEnded) res.write(JSON.stringify(ev) + '\n'); };
    try { await chatTurn.runTurn({ store, dataDir: DATA_DIR, ollama, media }, body, emit, controller.signal); }
    catch (e) { emit({ type: 'error', error: e.message || String(e) }); }
    finally { res.end(); }
  } },
  { method: 'GET', pattern: /^\/api\/chat\/sources$/, handler: async (req, res) => sendJson(res, 200, chatSources.list(store, new URL(req.url, 'http://x').searchParams.get('sessionId'))) },
  { method: 'POST', pattern: /^\/api\/chat\/sources$/, handler: async (req, res) => {
    const body = await readJsonBody(req);
    const source = chatSources.add(store, DATA_DIR, activity, body);
    desktopSecurity.appendAudit(DATA_DIR, { action: 'chat.source.added', kind: source.kind, sourceId: source.id, origin: source.kind === 'file' ? source.label : source.origin });
    sendJson(res, 202, source);
  } },
  { method: 'POST', pattern: /^\/api\/chat\/sources\/file$/, handler: async (req, res) => {
    const q = new URL(req.url, 'http://x').searchParams;
    const file = await readRawBody(req, 60 * 1024 * 1024);
    const source = chatSources.add(store, DATA_DIR, activity, { kind: 'file', sessionId: q.get('sessionId'), name: q.get('name'), file });
    sendJson(res, 202, source);
  } },
  { method: 'DELETE', pattern: /^\/api\/chat\/sources\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, chatSources.remove(store, DATA_DIR, decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/chat\/sources\/([^/]+)\/files$/, handler: async (_req, res, [id]) => sendJson(res, 200, chatSources.files(DATA_DIR, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/pick$/, handler: async (req, res) => {
    const body = await readJsonBody(req).catch(() => ({}));
    if (process.platform !== 'darwin') { sendJson(res, 501, { error: 'The native picker works on macOS. Type the full path instead.' }); return; }
    const kind = body.kind === 'file' ? 'file' : 'folder';
    const script = kind === 'folder' ? 'POSIX path of (choose folder with prompt "Add a folder to this conversation")' : 'set fs to (choose file with prompt "Add files to this conversation" with multiple selections allowed)\nset out to ""\nrepeat with f in fs\nset out to out & POSIX path of f & linefeed\nend repeat\nout';
    const { execFile } = require('node:child_process');
    execFile('/usr/bin/osascript', ['-e', 'tell application "System Events" to activate', '-e', script], { timeout: 10 * 60 * 1000 }, (err, stdout) => {
      if (err) { sendJson(res, 400, { error: 'Nothing was chosen.' }); return; }
      sendJson(res, 200, { paths: String(stdout).split('\n').map(s => s.trim()).filter(Boolean) });
    });
  } },
  { method: 'POST', pattern: /^\/api\/chat\/sources\/local-file$/, handler: async (req, res) => {
    const body = await readJsonBody(req);
    const p = require('node:path').resolve(String(body.path || '').replace(/^~(?=$|\/)/, require('node:os').homedir()));
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) { sendJson(res, 404, { error: 'File not found: ' + body.path }); return; }
    const source = chatSources.add(store, DATA_DIR, activity, { kind: 'file', sessionId: body.sessionId, name: require('node:path').basename(p), file: fs.readFileSync(p) });
    sendJson(res, 202, source);
  } },
  { method: 'GET', pattern: /^\/api\/activity$/, handler: async (req, res) => { const q = new URL(req.url, 'http://x').searchParams; sendJson(res, 200, { jobs: activity.list({ sessionId: q.get('sessionId') || null }), approvals: computer.pendingApprovals() }); } },
  { method: 'GET', pattern: /^\/api\/activity\/stream$/, handler: async (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const send = ev => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`); };
    const offA = activity.subscribe(send), offC = computer.subscribe(send);
    const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 20000);
    req.on('close', () => { clearInterval(ping); offA(); offC(); });
  } },
  { method: 'POST', pattern: /^\/api\/activity\/([^/]+)\/cancel$/, handler: async (_req, res, [id]) => sendJson(res, 200, { ok: activity.cancel(decodeURIComponent(id)) }) },
  { method: 'GET', pattern: /^\/api\/computer\/status$/, handler: async (_req, res) => sendJson(res, 200, { ...(await computer.status()), policy: computer.policy(store), workspaceRoots: computer.workspaceRoots(store) }) },
  { method: 'PUT', pattern: /^\/api\/computer\/policy$/, handler: async (req, res) => { const p = computer.setPolicy(store, await readJsonBody(req)); desktopSecurity.appendAudit(DATA_DIR, { action: 'computer.policy.changed', policy: p }); sendJson(res, 200, p); } },
  // NOVA Everywhere: device identity and execution contracts (docs/architecture/nova-everywhere.md).
  { method: 'GET', pattern: /^\/api\/device$/, handler: async (_req, res) => sendJson(res, 200, { device: deviceIdentity.ensure(store, DATA_DIR), classes: deviceIdentity.CLASSES, capabilities: deviceIdentity.CAPABILITIES }) },
  { method: 'GET', pattern: /^\/api\/devices$/, handler: async (_req, res) => sendJson(res, 200, deviceIdentity.list(store, DATA_DIR)) },
  { method: 'GET', pattern: /^\/api\/contracts$/, handler: async (req, res) => { const q = new URL(req.url, 'http://x').searchParams; sendJson(res, 200, contracts.list(store, { status: q.get('status'), capability: q.get('capability'), sessionId: q.get('sessionId'), limit: q.get('limit') })); } },
  { method: 'GET', pattern: /^\/api\/contracts\/verify$/, handler: async (_req, res) => sendJson(res, 200, contracts.verifyChain(store, DATA_DIR)) },
  { method: 'GET', pattern: /^\/api\/contracts\/([^/]+)\/challenge$/, handler: async (_req, res, [id]) => sendJson(res, 200, contracts.challenge(store, decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/contracts\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, contracts.get(store, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/contracts\/([^/]+)\/approval$/, handler: async (req, res, [id]) => {
    // An approval for a contract: given here, or signed by a registered device that may approve (a paired phone, Phase 2).
    const b = await readJsonBody(req);
    const c = contracts.approve(store, DATA_DIR, decodeURIComponent(id), b.decision, { deviceId: b.deviceId, signature: b.signature, planHash: b.planHash, human: b.human, via: b.via });
    const waiting = c.links && c.links.approvalId && computer.pendingApprovals().find(a => a.id === c.links.approvalId);
    if (waiting) computer.decide(waiting.id, c.approval.decision === 'allow' ? 'allow' : 'deny');
    desktopSecurity.appendAudit(DATA_DIR, { action: 'contract.approval', contract: c.id, decision: c.approval.decision, device: c.approval.device && c.approval.device.id, planHash: c.planHash });
    sendJson(res, 200, c);
  } },
  { method: 'GET', pattern: /^\/api\/computer\/approvals$/, handler: async (_req, res) => sendJson(res, 200, computer.pendingApprovals()) },
  { method: 'POST', pattern: /^\/api\/computer\/approvals\/([^/]+)$/, handler: async (req, res, [id]) => {
    const body = await readJsonBody(req);
    const pendingInfo = computer.pendingApprovals().find(a => a.id === decodeURIComponent(id));
    const r = computer.decide(decodeURIComponent(id), body.decision);
    desktopSecurity.appendAudit(DATA_DIR, { action: 'computer.approval', decision: r.decision, tool: pendingInfo && pendingInfo.tool, detail: pendingInfo && String(pendingInfo.detail || '').slice(0, 300) });
    logExecution(store, 'computer', (pendingInfo ? pendingInfo.title + ': ' + String(pendingInfo.detail || '').slice(0, 80) : 'Computer action'), r.decision === 'deny' ? 'rejected' : 'success', 'Decision: ' + r.decision);
    sendJson(res, 200, r);
  } },
  { method: 'GET', pattern: /^\/api\/computer\/shots\/([^/]+)$/, handler: async (_req, res, [name]) => { const f = computer.shotFile(DATA_DIR, decodeURIComponent(name)); const data = fs.readFileSync(f); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': data.length, 'Cache-Control': 'private, max-age=3600' }); res.end(data); } },
  { method: 'GET', pattern: /^\/api\/builds\/([^/]+)\/([^/]+)$/, handler: async (_req, res, [id, name]) => {
    const f = imageToCode.buildFile(DATA_DIR, decodeURIComponent(id), decodeURIComponent(name));
    const data = fs.readFileSync(f);
    const html = f.endsWith('.html');
    // A built page runs in an opaque sandbox: it cannot reach NOVA's API or the network.
    res.writeHead(200, { 'Content-Type': html ? 'text/html; charset=utf-8' : 'image/png', 'Content-Length': data.length, 'Cache-Control': 'no-store',
      ...(html ? { 'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:" } : {}) });
    res.end(data);
  } },
  { method: 'POST', pattern: /^\/api\/builds\/([^/]+)\/save$/, handler: async (req, res, [id]) => {
    const body = await readJsonBody(req);
    const src = store.get('chatSources', String(body.sourceId || ''));
    if (!src || src.kind !== 'folder') { sendJson(res, 400, { error: 'Choose a folder added to this chat.' }); return; }
    const name = String(body.name || 'index.html').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '');
    if (!/\.html?$/i.test(name) || name.length > 120) { sendJson(res, 400, { error: 'Use a file name ending in .html' }); return; }
    const dest = require('node:path').join(src.origin, name);
    if (fs.existsSync(dest)) { sendJson(res, 409, { error: name + ' already exists in ' + src.label + '. Pick another name.' }); return; }
    fs.copyFileSync(imageToCode.buildFile(DATA_DIR, decodeURIComponent(id), 'index.html'), dest, fs.constants.COPYFILE_EXCL);
    desktopSecurity.appendAudit(DATA_DIR, { action: 'build.saved', buildId: decodeURIComponent(id), path: dest });
    sendJson(res, 201, { ok: true, path: dest });
  } },
  { method: 'POST', pattern: /^\/api\/media\/([^/]+)\/ocr$/, handler: async (req, res, [id]) => {
    const body = await readJsonBody(req).catch(() => ({}));
    const rec = media.getMedia(store, decodeURIComponent(id));
    if (rec.kind !== 'image') { sendJson(res, 400, { error: 'Text can only be read from images.' }); return; }
    sendJson(res, 200, await ocr.recognize(media.filePath(DATA_DIR, rec), { mode: body.mode === 'code' ? 'code' : 'prose' }));
  } },
  { method: 'GET', pattern: /^\/api\/memory$/, handler: async (_req, res) => sendJson(res, 200, userMemory.list(store)) },
  { method: 'POST', pattern: /^\/api\/memory$/, handler: async (req, res) => { const b = await readJsonBody(req); sendJson(res, 201, userMemory.add(store, b.text, b.source || 'you')); } },
  { method: 'DELETE', pattern: /^\/api\/memory\/([^/]+)$/, handler: async (_req, res, [id]) => sendJson(res, 200, userMemory.remove(store, decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/voice\/transcribe$/, handler: async (req, res) => {
    const q = new URL(req.url, 'http://x').searchParams;
    const buffer = await readRawBody(req, 25 * 1024 * 1024);
    sendJson(res, 200, await voiceChat.transcribeClip(DATA_DIR, buffer, req.headers['content-type'] || 'audio/webm', q.get('lang') || 'auto'));
  } },
  { method: 'POST', pattern: /^\/api\/voice\/speak$/, handler: async (req, res) => {
    const b = await readJsonBody(req);
    // A Voice Studio character speaks in its own voice: asked for, or set in Settings > Voice.
    const charId = b.characterId || (!b.voice && (store.get('preferences', 'default') || {}).replyCharacter) || null;
    let character = null; if (charId) { try { character = characters.get(store, charId); } catch (_) {} }
    const out = character ? await characters.speak(character, voiceChat.speakable(b.text), { director: voiceDirector() }) : await voiceChat.speakText(DATA_DIR, b.text, { voice: b.voice || null, rate: b.rate });
    res.writeHead(200, { 'Content-Type': out.type, 'Content-Length': out.data.length, 'Cache-Control': 'no-store', 'X-Nova-Voice': encodeURIComponent(out.voice), ...(out.language ? { 'X-Nova-Language': out.language, 'X-Nova-Voice-Matches-Language': out.voiceMatchesLanguage ? '1' : '0' } : {}) });
    res.end(out.data);
  } },

  { method: 'GET', pattern: /^\/api\/support\/report$/, handler: async (req, res) => {
    const includeLog = new URL(req.url, 'http://x').searchParams.get('log') === '1';
    sendJson(res, 200, await supportReport.buildReport(supportDeps(), { includeLog }));
  } },
  { method: 'POST', pattern: /^\/api\/support\/report\/save$/, handler: async (req, res) => {
    const body = await readJsonBody(req).catch(() => ({}));
    const report = await supportReport.buildReport(supportDeps(), { includeLog: Boolean(body && body.includeLog) });
    const lib = library.info();
    const file = supportReport.saveReport(report, lib && lib.enabled && lib.dir ? lib.dir : DATA_DIR);
    sendJson(res, 200, { ok: true, file: supportReport.redact(file) });
  } },
  { method: 'GET', pattern: /^\/api\/neuron-factory\/blueprints$/, handler: async (_req,res)=>sendJson(res,200,store.all('neuronBlueprints').reverse()) },
  { method: 'GET', pattern: /^\/api\/neuron-factory\/artifacts$/, handler: async (_req,res)=>sendJson(res,200,store.all('neuronArtifacts').reverse()) },
  { method: 'GET', pattern: /^\/api\/background-jobs$/, handler: async (_req,res)=>sendJson(res,200,store.all('backgroundJobs').reverse()) },
  { method: 'POST', pattern: /^\/api\/neuron-factory\/blueprints$/, handler: async (req,res)=>sendJson(res,201,neuronFactory.createBlueprint(store,await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/neuron-factory\/presets$/, handler: async (_req,res)=>sendJson(res,200,sutraNeurons.list()) },
  { method: 'POST', pattern: /^\/api\/neuron-factory\/presets\/([^/]+)$/, handler: async (_req,res,[id])=>{const input=sutraNeurons.blueprintInput(decodeURIComponent(id));sendJson(res,201,neuronFactory.createBlueprint(store,input,{sutra:input.sutra}));} },
  { method: 'POST', pattern: /^\/api\/neuron-factory\/artifacts\/([^/]+)\/try$/, handler: async (req,res,[id])=>{const artifact=store.get('neuronArtifacts',decodeURIComponent(id));if(!artifact)return sendJson(res,404,{error:'Unknown neuron artifact.'});const blueprint=store.get('neuronBlueprints',artifact.blueprintId),body=await readJsonBody(req);sendJson(res,200,sutraNeurons.tryPair(artifact,blueprint?.sutra,body.first,body.second));} },
  { method: 'GET', pattern: /^\/api\/aai$/, handler: async (_req,res)=>sendJson(res,200,await aai.status()) },
  { method: 'POST', pattern: /^\/api\/aai\/engine\/install$/, handler: async (_req,res)=>sendJson(res,202,aai.startInstall({killSwitch:workbenchKillSwitch})) },
  { method: 'POST', pattern: /^\/api\/aai\/derive\/verb$/, handler: async (req,res)=>{const b=await readJsonBody(req);const r=await aai.deriveVerb(b);sendJson(res,200,await sealAai(b,'derive-verb',r.request,r));} },
  { method: 'POST', pattern: /^\/api\/aai\/paradigm\/verb$/, handler: async (req,res)=>sendJson(res,200,await aai.paradigm(await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/aai\/derive\/noun$/, handler: async (req,res)=>{const b=await readJsonBody(req);const r=await aai.deriveNoun(b);sendJson(res,200,await sealAai(b,'derive-noun',r.request,r));} },
  { method: 'POST', pattern: /^\/api\/aai\/paradigm\/noun$/, handler: async (req,res)=>sendJson(res,200,await aai.declension(await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/aai\/check-form$/, handler: async (req,res)=>{const b=await readJsonBody(req);const r=await aai.checkForm(b);const keep={};for(const k of ['code','lakara','prayoga','pada','prefixes','stem','linga','form'])if(b[k]!=null)keep[k]=b[k];sendJson(res,200,await sealAai(b,'check-form',keep,r));} },
  { method: 'POST', pattern: /^\/api\/aai\/lipi$/, handler: async (req,res)=>sendJson(res,200,aai.lipi(await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/aai\/check-citations$/, handler: async (req,res)=>{const body=await readJsonBody(req);sendJson(res,200,panini.checkCitations(body.text||''));} },
  { method: 'POST', pattern: /^\/api\/aai\/ask$/, handler: async (req,res)=>{const body=await readJsonBody(req);const r=await aai.ask({ollama,question:body.question,model:body.model,killSwitch:workbenchKillSwitch});sendJson(res,200,await sealAai(body,'ask',{question:r.question,model:r.model},r));} },
  // Brahmi Notepad: the shared transliteration core (also used by the web notepad) and the notes.
  { method: 'GET', pattern: /^\/api\/brahmi\/pad\.js$/, handler: async (_req,res)=>{res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});res.end(fs.readFileSync(BRAHMI_PAD_JS));} },
  { method: 'POST', pattern: /^\/api\/brahmi\/convert$/, handler: async (req,res)=>sendJson(res,200,brahmiNotes.convert(await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/brahmi\/notes$/, handler: async (_req,res)=>sendJson(res,200,brahmiNotes.list(store)) },
  { method: 'POST', pattern: /^\/api\/brahmi\/notes$/, handler: async (req,res)=>sendJson(res,201,brahmiNotes.create(store,await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/brahmi\/notes\/([^/]+)\/export$/, handler: async (req,res,[id])=>{const q=new URL(req.url,'http://x').searchParams;const both=q.get('format')==='both';res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':`attachment; filename="brahmi-note${both?'-with-reading':''}.txt"`});res.end(brahmiNotes.exportText(store,decodeURIComponent(id),both?'both':'brahmi'));} },
  { method: 'POST', pattern: /^\/api\/brahmi\/notes\/([^/]+)$/, handler: async (req,res,[id])=>sendJson(res,200,brahmiNotes.update(store,decodeURIComponent(id),await readJsonBody(req))) },
  { method: 'DELETE', pattern: /^\/api\/brahmi\/notes\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,brahmiNotes.remove(store,decodeURIComponent(id))) },
  // Lipi OS (lib/lipi-scripts.js, lib/heritage.js): many-script converter, script registry, learning library,
  // chronology and atlas, newsroom editions and the reading desk. Absorbed from the Rakhigarhi / Lipi OS prototype.
  { method: 'GET', pattern: /^\/api\/lipi\/scripts$/, handler: async (_req,res)=>sendJson(res,200,lipiScripts.list()) },
  { method: 'GET', pattern: /^\/api\/lipi\/conjuncts$/, handler: async (_req,res)=>sendJson(res,200,lipiConjuncts.data(store)) },
  { method: 'POST', pattern: /^\/api\/lipi\/conjuncts$/, handler: async (req,res)=>sendJson(res,200,lipiConjuncts.save(store,await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/lipi\/conjuncts\/rebuild$/, handler: async (_req,res)=>sendJson(res,200,await lipiConjuncts.rebuild(store)) },
  { method: 'POST', pattern: /^\/api\/lipi\/conjuncts\/reset-fonts$/, handler: async (_req,res)=>sendJson(res,200,lipiConjuncts.resetFonts()) },
  { method: 'GET', pattern: /^\/api\/lipi\/letters$/, handler: async (_req,res)=>sendJson(res,200,lipiLetters.board()) },
  { method: 'GET', pattern: /^\/api\/lipi\/letters\/([^/]+)$/, handler: async (_req,res,[k])=>sendJson(res,200,lipiLetters.letter(decodeURIComponent(k))) },
  { method: 'POST', pattern: /^\/api\/lipi\/convert$/, handler: async (req,res)=>{const b=await readJsonBody(req);sendJson(res,200,lipiScripts.convert(b.text,{scripts:b.scripts,hindi:!!b.hindi,halant:b.halant,phonetic:!!b.phonetic}));} },
  // Kiosk "QR for visitors": a separate read-only server on the local network (lib/lipi-share.js), off until started here.
  { method: 'GET', pattern: /^\/api\/lipi\/timeline$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,lipiTimeline.query({family:q.get('family')||'',status:q.get('status')||'',q:q.get('q')||'',year:q.get('year'),objects:q.get('objects')==='1',focus:q.get('focus')||''}));} },
  { method: 'GET', pattern: /^\/api\/lipi\/world$/, handler: async (req,res)=>{sendJson(res,200,lipiTimeline.world());} },
  { method: 'GET', pattern: /^\/api\/lipi\/kosh$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,lipiKosh.search({q:q.get('q')||'',kind:q.get('kind')||'',cat:q.get('cat')||''}));} },
  { method: 'GET', pattern: /^\/api\/lipi\/share$/, handler: async (_req,res)=>sendJson(res,200,lipiShare.status()) },
  { method: 'POST', pattern: /^\/api\/lipi\/share\/start$/, handler: async (_req,res)=>sendJson(res,200,await lipiShare.start({ audit: e => desktopSecurity.appendAudit(DATA_DIR, e) })) },
  { method: 'POST', pattern: /^\/api\/lipi\/share\/stop$/, handler: async (_req,res)=>{ const st = await lipiShare.stop(); desktopSecurity.appendAudit(DATA_DIR, { action: 'lipi.share.stopped' }); sendJson(res,200,st); } },
  { method: 'POST', pattern: /^\/api\/lipi\/share$/, handler: async (req,res)=>sendJson(res,201,lipiShare.create(await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/lipi\/export$/, handler: async (_req,res)=>sendJson(res,200,lipiExport.status()) },
  { method: 'POST', pattern: /^\/api\/lipi\/export$/, handler: async (req,res)=>{
      const f = lipiExport.exportFile(await readJsonBody(req));
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.body.length, 'Content-Disposition': `attachment; filename="${f.filename}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Lipi-Outlines': f.outlines ? '1' : '0', 'X-Lipi-Missing': encodeURIComponent((f.missing || []).join(' ')) });
      res.end(f.body);
    } },
  { method: 'POST', pattern: /^\/api\/lipi\/namebook$/, handler: async (req,res)=>{
      const f = lipiNameBook.nameBook(await readJsonBody(req));
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.body.length, 'Content-Disposition': `attachment; filename="${f.filename}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Lipi-Pages': String(f.pages) });
      res.end(f.body);
    } },
  { method: 'GET', pattern: /^\/api\/lipi\/indus$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,lipiIndus.board({group:q.get('group')||''}));} },
  { method: 'GET', pattern: /^\/api\/lipi\/indus\/([a-z0-9-]+)$/, handler: async (_req,res,m)=>sendJson(res,200,lipiIndus.object(m[0])) },
  { method: 'GET', pattern: /^\/api\/lipi\/ocr$/, handler: async (_req,res)=>sendJson(res,200,lipiOcr.status()) },
  { method: 'POST', pattern: /^\/api\/lipi\/ocr\/read$/, handler: async (req,res)=>sendJson(res,200,await lipiOcr.read(await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/lipi\/brahmi-report$/, handler: async (_req,res)=>sendJson(res,200,lipiOcr.report()) },
  { method: 'GET', pattern: /^\/api\/lipi\/brahmi-report\/([a-z0-9-]+)$/, handler: async (_req,res,m)=>sendJson(res,200,lipiOcr.report(m[0])) },
  { method: 'GET', pattern: /^\/api\/lipi\/brahmi-gallery$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,lipiGallery.gallery({variant:q.get('variant')||'',q:q.get('q')||''}));} },
  { method: 'GET', pattern: /^\/api\/lipi\/brahmi-gallery\/([a-z0-9-]+)$/, handler: async (_req,res,m)=>sendJson(res,200,lipiGallery.item(m[0])) },
  { method: 'GET', pattern: /^\/api\/lipi\/os$/, handler: async (_req,res)=>sendJson(res,200,heritage.overview()) },
  { method: 'GET', pattern: /^\/api\/lipi\/registry$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,heritage.registry({q:q.get('q')||'',tier:q.get('tier')||''}));} },
  { method: 'GET', pattern: /^\/api\/lipi\/learning$/, handler: async (_req,res)=>sendJson(res,200,heritage.learning()) },
  { method: 'GET', pattern: /^\/api\/lipi\/chronology$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,heritage.chronology({continent:q.get('continent')||'',category:q.get('category')||'',from:q.get('from'),to:q.get('to')}));} },
  { method: 'GET', pattern: /^\/api\/lipi\/newsroom$/, handler: async (_req,res)=>sendJson(res,200,heritage.newsroom()) },
  { method: 'POST', pattern: /^\/api\/lipi\/inspect$/, handler: async (req,res)=>sendJson(res,200,heritage.inspectText((await readJsonBody(req)).text)) },
  { method: 'GET', pattern: /^\/api\/lipi\/readings$/, handler: async (_req,res)=>sendJson(res,200,heritage.readings(store)) },
  { method: 'POST', pattern: /^\/api\/lipi\/readings$/, handler: async (req,res)=>sendJson(res,201,heritage.saveReading(store,await readJsonBody(req))) },
  { method: 'PUT', pattern: /^\/api\/lipi\/readings\/([^/]+)$/, handler: async (req,res,[id])=>sendJson(res,200,heritage.saveReading(store,await readJsonBody(req),decodeURIComponent(id))) },
  { method: 'DELETE', pattern: /^\/api\/lipi\/readings\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,heritage.removeReading(store,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/lipi\/editions$/, handler: async (_req,res)=>sendJson(res,200,heritage.editions(store)) },
  { method: 'POST', pattern: /^\/api\/lipi\/editions$/, handler: async (req,res)=>sendJson(res,201,heritage.saveEdition(store,await readJsonBody(req))) },
  { method: 'PUT', pattern: /^\/api\/lipi\/editions\/([^/]+)$/, handler: async (req,res,[id])=>sendJson(res,200,heritage.saveEdition(store,await readJsonBody(req),decodeURIComponent(id))) },
  { method: 'DELETE', pattern: /^\/api\/lipi\/editions\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,heritage.removeEdition(store,decodeURIComponent(id))) },
  // Rakhigarhi heritage platform (lib/heritage.js): source notes, maps, activities, itinerary drafts, budgets, providers.
  { method: 'GET', pattern: /^\/api\/heritage\/rakhigarhi$/, handler: async (_req,res)=>sendJson(res,200,heritage.rakhigarhi()) },
  { method: 'GET', pattern: /^\/api\/heritage\/budget$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,heritage.budgetModel({adults:q.get('adults'),mealsPerDay:q.get('mealsPerDay'),vehiclePerDay:q.get('vehiclePerDay'),learningPerPerson:q.get('learningPerPerson'),seatsPerVehicle:q.get('seatsPerVehicle')}));} },
  { method: 'GET', pattern: /^\/api\/heritage\/estimate$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;const h=(q.get('headcounts')||'').split(',').map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=20);sendJson(res,200,heritage.fieldVisitEstimate(h.length?{headcounts:h}:{}));} },
  { method: 'GET', pattern: /^\/api\/heritage\/providers\/match$/, handler: async (_req,res)=>sendJson(res,200,heritage.matchProviders(store)) },
  { method: 'GET', pattern: /^\/api\/heritage\/itineraries$/, handler: async (_req,res)=>sendJson(res,200,heritage.itineraries(store)) },
  { method: 'POST', pattern: /^\/api\/heritage\/itineraries$/, handler: async (req,res)=>sendJson(res,201,heritage.saveItinerary(store,await readJsonBody(req))) },
  { method: 'PUT', pattern: /^\/api\/heritage\/itineraries\/([^/]+)$/, handler: async (req,res,[id])=>sendJson(res,200,heritage.saveItinerary(store,await readJsonBody(req),decodeURIComponent(id))) },
  { method: 'DELETE', pattern: /^\/api\/heritage\/itineraries\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,heritage.removeItinerary(store,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/heritage\/providers$/, handler: async (_req,res)=>sendJson(res,200,heritage.providers(store)) },
  { method: 'POST', pattern: /^\/api\/heritage\/providers$/, handler: async (req,res)=>sendJson(res,201,heritage.saveProvider(store,await readJsonBody(req))) },
  { method: 'PUT', pattern: /^\/api\/heritage\/providers\/([^/]+)$/, handler: async (req,res,[id])=>sendJson(res,200,heritage.saveProvider(store,await readJsonBody(req),decodeURIComponent(id))) },
  { method: 'DELETE', pattern: /^\/api\/heritage\/providers\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,heritage.removeProvider(store,decodeURIComponent(id))) },
  // HKDM script tensor T(α, β, γ, δ) (lib/hkdm-tensor.js): read-only views of the sourced records.
  { method: 'GET', pattern: /^\/api\/hkdm$/, handler: async (req,res)=>sendJson(res,200,hkdm.summary(hkdmOpts(req))) },
  { method: 'GET', pattern: /^\/api\/hkdm\/projection$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,hkdm.project({rows:q.get('rows')||'alpha',cols:q.get('cols')||'beta',filter:hkdmFilter(q),...hkdmOpts(req)}));} },
  { method: 'GET', pattern: /^\/api\/hkdm\/cell$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,hkdm.cell(hkdmFilter(q),hkdmOpts(req)));} },
  { method: 'GET', pattern: /^\/api\/hkdm\/export\/tensor$/, handler: async (req,res)=>{res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="hkdm-tensor.json"'});res.end(JSON.stringify(hkdm.exportTensor(hkdmOpts(req))));} },
  { method: 'GET', pattern: /^\/api\/hkdm\/export\/records\.csv$/, handler: async (req,res)=>{res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="hkdm-records.csv"'});res.end(hkdm.exportCsv(hkdmOpts(req)));} },
  { method: 'GET', pattern: /^\/api\/aai\/evidence$/, handler: async (req,res)=>{const q=new URL(req.url,'http://x').searchParams;sendJson(res,200,aaiEvidence.list(store,{limit:q.get('limit'),kind:q.get('kind')}));} },
  { method: 'POST', pattern: /^\/api\/aai\/evidence\/verify$/, handler: async (req,res)=>sendJson(res,200,aaiEvidence.verifyBundle(await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/aai\/evidence\/([^/]+)\/bundle$/, handler: async (_req,res,[id])=>{const b=aaiEvidence.bundle(store,DATA_DIR,decodeURIComponent(id));res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="aai-evidence-${b.contract.evidence.seq}.json"`});res.end(JSON.stringify(b,null,2));} },
  { method: 'POST', pattern: /^\/api\/aai\/evidence\/([^/]+)\/replay$/, handler: async (_req,res,[id])=>sendJson(res,200,await aaiEvidence.replay(store,aai,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/aai\/evidence\/([^/]+)$/, handler: async (_req,res,[id])=>sendJson(res,200,aaiEvidence.get(store,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/panini$/, handler: async (_req,res)=>sendJson(res,200,panini.info()) },
  { method: 'GET', pattern: /^\/api\/panini\/sutras$/, handler: async (req,res)=>{const u=new URL(req.url,'http://x');sendJson(res,200,panini.search(u.searchParams.get('q')||'',{script:u.searchParams.get('script')||'devanagari'}));} },
  { method: 'GET', pattern: /^\/api\/panini\/sutras\/([^/]+)$/, handler: async (req,res,[id])=>{const u=new URL(req.url,'http://x'),s=panini.get(decodeURIComponent(id),u.searchParams.get('script')||'devanagari');s?sendJson(res,200,s):sendJson(res,404,{error:`There is no sutra ${decodeURIComponent(id)}.`});} },
  { method: 'GET', pattern: /^\/api\/panini\/dhatus$/, handler: async (req,res)=>{const u=new URL(req.url,'http://x');sendJson(res,200,panini.dhatu(u.searchParams.get('root')||''));} },
  { method: 'POST', pattern: /^\/api\/neuron-factory\/blueprints\/([^/]+)\/approve$/, handler: async (_req,res,[id])=>sendJson(res,200,neuronFactory.approveBlueprint(store,decodeURIComponent(id))) },
  { method: 'POST', pattern: /^\/api\/neuron-factory\/blueprints\/([^/]+)\/train$/, handler: async (_req,res,[id])=>{const job=backgroundJobs.enqueueNeuronTraining(store,decodeURIComponent(id));setImmediate(()=>backgroundJobs.startNeuronWorker(store,job.id));sendJson(res,202,job);} },
  { method: 'POST', pattern: /^\/api\/background-jobs\/([^/]+)\/cancel$/, handler: async (_req,res,[id])=>sendJson(res,200,backgroundJobs.cancel(store,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/neuron-factory\/evaluations$/, handler: async (_req,res)=>sendJson(res,200,store.all('artifactEvaluations').reverse()) },
  { method: 'POST', pattern: /^\/api\/neuron-factory\/artifacts\/([^/]+)\/evaluate$/, handler: async (req,res,[id])=>sendJson(res,200,artifactGovernance.evaluate(store,decodeURIComponent(id),await readJsonBody(req))) },
  { method: 'POST', pattern: /^\/api\/neuron-factory\/artifacts\/([^/]+)\/approve$/, handler: async (_req,res,[id])=>sendJson(res,200,artifactGovernance.approve(store,decodeURIComponent(id))) },
  { method: 'GET', pattern: /^\/api\/connectors$/, handler: async (_req,res)=>sendJson(res,200,prConnectors.listProfiles(store)) },
  { method: 'POST', pattern: /^\/api\/connectors$/, handler: async (req,res)=>sendJson(res,201,prConnectors.saveProfile(store,await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/secrets$/, handler: async (_req,res)=>sendJson(res,200,desktopSecurity.secretMetadata(store)) },
  { method: 'POST', pattern: /^\/api\/secrets$/, handler: async (req,res)=>{const result=desktopSecurity.putSecret(store,DATA_DIR,await readJsonBody(req));desktopSecurity.appendAudit(DATA_DIR,{action:'secret.stored',secretId:result.id,connectorId:result.connectorId});sendJson(res,201,result);} },
  { method: 'GET', pattern: /^\/api\/release\/check$/, handler: async (_req,res)=>sendJson(res,200,releaseGates.check(store)) },
  { method: 'POST', pattern: /^\/api\/release\/evidence$/, handler: async (req,res)=>sendJson(res,201,releaseGates.record(store,await readJsonBody(req))) },
  { method: 'GET', pattern: /^\/api\/health$/, handler: async (req, res) => sendJson(res, 200, { ok: true, pid: process.pid, dataDir: DATA_DIR }) },
  { method: 'GET', pattern: /^\/api\/system\/disk$/, handler: async (_req, res) => sendJson(res, 200, systemDisk.diskInfo(DATA_DIR)) },

  { method: 'GET', pattern: /^\/api\/store\/([^/]+)$/, handler: async (req, res, [name]) => sendJson(res, 200, store.all(decodeURIComponent(name))) },
  /* Phase 5: real backend-driven pagination — see Store.page(). Used by the
     Trace and Execution History views instead of fetching every row and
     capping the client's in-memory copy at an arbitrary number. */
  {
    method: 'GET', pattern: /^\/api\/store\/([^/]+)\/page$/, handler: async (req, res, [name]) => {
      const q = new URL(req.url, 'http://localhost').searchParams;
      const limit = Number(q.get('limit')) || 50;
      const before = q.get('before') || null;
      sendJson(res, 200, store.page(decodeURIComponent(name), { limit, beforeUpdatedAt: before }));
    },
  },
  { method: 'PUT', pattern: /^\/api\/store\/([^/]+)$/, handler: async (req, res, [name]) => { const body = await readJsonBody(req),storeName=decodeURIComponent(name); if (['modelQualifications','neuronBlueprints','neuronRuns','neuronArtifacts','devices','executionContracts'].includes(storeName)) return sendJson(res,403,{error:'This store is written only by its validated runtime.'}); sendJson(res, 200, store.put(storeName, body)); } },
  { method: 'DELETE', pattern: /^\/api\/store\/([^/]+)\/([^/]+)$/, handler: async (req, res, [name, id]) => { const storeName=decodeURIComponent(name);if(['modelQualifications','neuronBlueprints','neuronRuns','neuronArtifacts','devices','executionContracts'].includes(storeName)) return sendJson(res,403,{error:'This store is runtime-managed and read-only.'}); store.delete(storeName, decodeURIComponent(id)); sendJson(res, 200, { ok: true }); } },
  { method: 'POST', pattern: /^\/api\/store\/_clear-all$/, handler: async (req, res) => { store.clearAll(); contracts._resetHeads(store); deviceIdentity.ensure(store, DATA_DIR); characters.ensureNova(store); sendJson(res, 200, { ok: true }); } },

  { method: 'GET', pattern: /^\/api\/ollama\/status$/, handler: async (req, res) => sendJson(res, 200, ollamaStatusCache) },
  { method: 'POST', pattern: /^\/api\/models\/examples\/remove$/, handler: async (_req, res) => {
      // Removes the example rows seeded before Ollama was connected, and saved profiles that pointed at them.
      const gone = store.all('models').filter(m => m.example || (m.runtime !== 'ollama' && DEMO_MODEL_IDS.has(m.id)));
      const ids = new Set(gone.map(m => m.id));
      for (const m of gone) store.delete('models', m.id);
      for (const p of store.all('modelProfiles')) if (ids.has(p.modelId)) store.delete('modelProfiles', p.id);
      sendJson(res, 200, { removed: gone.length });
    } },
  { method: 'POST', pattern: /^\/api\/models\/sync$/, handler: async (req, res) => { const models = await syncModelsFromOllama(); sendJson(res, 200, { models, renamed: models.renamed || {} }); } },

  {
    method: 'POST', pattern: /^\/api\/models\/([^/]+)\/load$/, handler: async (req, res, [id]) => {
      const modelId = decodeURIComponent(id);
      await ollama.load(modelId);
      const m = store.get('models', modelId);
      if (m) { m.loaded = true; store.put('models', m); }
      await refreshOllamaStatus();
      sendJson(res, 200, m || { id: modelId, loaded: true });
    },
  },
  {
    method: 'POST', pattern: /^\/api\/models\/([^/]+)\/unload$/, handler: async (req, res, [id]) => {
      const modelId = decodeURIComponent(id);
      await ollama.unload(modelId);
      const m = store.get('models', modelId);
      if (m) { m.loaded = false; store.put('models', m); }
      await refreshOllamaStatus();
      sendJson(res, 200, m || { id: modelId, loaded: false });
    },
  },
  {
    method: 'POST', pattern: /^\/api\/models\/([^/]+)\/benchmark$/, handler: async (req, res, [id]) => {
      const modelId = decodeURIComponent(id);
      const result = await ollama.benchmark(modelId);
      const promptTps = result.prompt_eval_count && result.prompt_eval_duration
        ? +(result.prompt_eval_count / (result.prompt_eval_duration / 1e9)).toFixed(1) : null;
      const genTps = result.eval_count && result.eval_duration
        ? +(result.eval_count / (result.eval_duration / 1e9)).toFixed(1) : null;
      const ttft = (result.total_duration != null && result.eval_duration != null)
        ? Math.round((result.total_duration - result.eval_duration) / 1e6) : null;
      const m = store.get('models', modelId) || { id: modelId, name: modelId, runtime: 'ollama', runtimeKind: 'local' };
      m.promptTps = promptTps; m.genTps = genTps; m.ttft = ttft; m.loaded = true;
      store.put('models', m);
      sendJson(res, 200, { model: m, raw: result });
    },
  },

  {
    method: 'POST', pattern: /^\/api\/chat\/stream$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      const { model, options } = body;
      if (!model || !Array.isArray(body.messages)) { sendJson(res, 400, { error: 'Expected {model, messages[]}' }); return; }
      // Messages may carry mediaIds for attached images; Ollama wants base64 in `images`.
      const hasImages = body.messages.some(m => Array.isArray(m.mediaIds) && m.mediaIds.length);
      if (hasImages) {
        const record = store.get('models', model);
        if (record && Array.isArray(record.capabilities) && record.capabilities.length && !record.capabilities.includes('vision')) {
          sendJson(res, 400, { error: `${model} cannot read images. Choose a vision model such as llava or llama3.2-vision (ollama pull llama3.2-vision), then sync models.` });
          return;
        }
      }
      const messages = body.messages.map(m => {
        const out = { role: m.role, content: m.content };
        if (Array.isArray(m.mediaIds) && m.mediaIds.length) out.images = media.imagesForChat(store, DATA_DIR, m.mediaIds);
        return out;
      });
      const controller = new AbortController();
      req.on('close', () => controller.abort());
      let upstream;
      try {
        upstream = await ollama.chatStream(model, messages, options, controller.signal);
      } catch (e) {
        sendJson(res, 502, { error: e.message });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
      try {
        for await (const chunk of upstream.body) res.write(chunk);
      } catch (e) {
        // client disconnected / aborted — nothing to send a response to
      } finally {
        res.end();
      }
    },
  },

  { method: 'GET', pattern: /^\/api\/telemetry$/, handler: async (req, res) => sendJson(res, 200, { ...(await telemetry.read()), ollama: { reachable: ollamaStatusCache.reachable } }) },

  {
    method: 'POST', pattern: /^\/api\/embeddings$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      if (!body.model || body.input == null) { sendJson(res, 400, { error: 'Expected {model, input}' }); return; }
      const embeddings = await ollama.embed(body.model, body.input);
      sendJson(res, 200, { embeddings });
    },
  },
  {
    method: 'POST', pattern: /^\/api\/knowledge\/ingest$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      const result = await ingestDocument(store, ollama, body);
      // Phase 5: the real event receiver — fires any automation actually
      // watching this collection now that a document has genuinely been
      // added to it. Doesn't block the response; a slow/failed automation
      // run shouldn't turn a successful ingest into a failed request.
      Promise.resolve(scheduler.onDocumentIngested(store, ollama, body.collectionId))
        .catch(e => console.error('[nova-runtime] event dispatch failed', e.message || e));
      sendJson(res, 200, result);
    },
  },
  {
    method: 'POST', pattern: /^\/api\/knowledge\/reindex\/([^/]+)$/, handler: async (req, res, [collectionId]) => {
      sendJson(res, 200, await reindexCollection(store, ollama, decodeURIComponent(collectionId)));
    },
  },
  {
    method: 'POST', pattern: /^\/api\/knowledge\/search$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      sendJson(res, 200, await searchKnowledge(store, ollama, body));
    },
  },
  {
    method: 'DELETE', pattern: /^\/api\/knowledge\/documents\/([^/]+)$/, handler: async (req, res, [id]) => {
      const collection = deleteDocument(store, decodeURIComponent(id));
      sendJson(res, 200, { ok: true, collection });
    },
  },

  /* ---- Phase 3: real MCP connections + approval-gated tool calls ---- */
  {
    method: 'POST', pattern: /^\/api\/mcp\/([^/]+)\/connect$/, handler: async (req, res, [id]) => {
      sendJson(res, 200, await mcpManager.connectServer(store, decodeURIComponent(id)));
    },
  },
  {
    method: 'POST', pattern: /^\/api\/mcp\/([^/]+)\/disconnect$/, handler: async (req, res, [id]) => {
      sendJson(res, 200, mcpManager.disconnectServer(store, decodeURIComponent(id)));
    },
  },
  {
    method: 'POST', pattern: /^\/api\/mcp\/([^/]+)\/call$/, handler: async (req, res, [id]) => {
      const body = await readJsonBody(req);
      if (!body.toolName) { sendJson(res, 400, { error: 'Expected {toolName, arguments}' }); return; }
      const outcome = await mcpManager.gatedCall(store, decodeURIComponent(id), body.toolName, body.arguments, { origin: 'manual' });
      if (outcome && outcome.pending) sendJson(res, 202, outcome);
      else sendJson(res, 200, { status: 'ok', result: outcome });
    },
  },
  { method: 'GET', pattern: /^\/api\/mcp\/approvals$/, handler: async (req, res) => sendJson(res, 200, mcpManager.listPendingApprovals()) },
  {
    method: 'POST', pattern: /^\/api\/mcp\/approvals\/([^/]+)\/approve$/, handler: async (req, res, [aid]) => {
      sendJson(res, 200, await mcpManager.resolveApproval(store, decodeURIComponent(aid), 'approve'));
    },
  },
  {
    method: 'POST', pattern: /^\/api\/mcp\/approvals\/([^/]+)\/reject$/, handler: async (req, res, [aid]) => {
      sendJson(res, 200, await mcpManager.resolveApproval(store, decodeURIComponent(aid), 'reject'));
    },
  },

  /* ---- Phase 4: real agent tool-calling loop ---- */
  {
    method: 'POST', pattern: /^\/api\/agents\/([^/]+)\/run$/, handler: async (req, res, [id]) => {
      const agentId = decodeURIComponent(id);
      const agent = store.get('agents', agentId);
      if (!agent) { sendJson(res, 404, { error: 'Unknown agent: ' + agentId }); return; }
      const body = await readJsonBody(req);
      const instruction = (body.instruction || '').trim();
      if (!instruction) { sendJson(res, 400, { error: 'Expected a non-empty {instruction}' }); return; }

      const wasDraft = agent.status === 'draft';
      agent.status = 'running';
      store.put('agents', agent);
      const startedAt = new Date().toISOString();
      const exec = logExecution(store, 'agent', agent.name + ' · run', 'running', instruction, agent.id);
      try {
        const result = await runAgentLoop(store, ollama, agent, instruction, body.context, wasDraft ? 'agent test' : 'agent');
        const finishedAt = new Date().toISOString();
        Object.assign(agent, store.get('agents', agent.id) || {});   // keep hand-off records written during the run
        agent.status = wasDraft ? 'draft' : 'idle';
        agent.lastRun = finishedAt;
        agent.lastResult = { instruction, content: result.content, toolTrace: result.toolTrace, rounds: result.rounds, plan: result.plan || null, partial: !!result.partial, at: finishedAt };
        store.put('agents', agent);
        if (wasDraft) Object.assign(agent, agentBuilder.recordTest(store, agent.id, { ok: true, instruction, content: String(result.content || '').slice(0, 1000), toolCalls: result.toolTrace.map(t => t.name) }));
        const ex = store.get('executions', exec.id);
        if (ex) { ex.status = 'success'; ex.finishedAt = finishedAt; ex.detail = result.toolTrace.length + ' tool call(s), ' + result.rounds + ' round(s)' + (result.partial ? ', stopped at the round limit (partial answer)' : ''); store.put('executions', ex); }
        sendJson(res, 200, { agent, result, startedAt, finishedAt });
      } catch (e) {
        agent.status = wasDraft ? 'draft' : 'error';
        store.put('agents', agent);
        if (wasDraft) agentBuilder.recordTest(store, agent.id, { ok: false, instruction, error: e.message || String(e) });
        const ex = store.get('executions', exec.id);
        if (ex) { ex.status = 'error'; ex.finishedAt = new Date().toISOString(); ex.detail = e.message || String(e); store.put('executions', ex); }
        throw e;
      }
    },
  },

  /* ---- Builder: draft agents and workflows from a goal; approve, discard ---- */
  { method: 'GET', pattern: /^\/api\/builder\/catalog$/, handler: async (_req, res) => sendJson(res, 200, agentBuilder.catalog(store)) },
  {
    method: 'POST', pattern: /^\/api\/builder\/agents$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      const agent = await agentBuilder.draftAgent(store, ollama, { goal: body.goal, modelId: body.modelId });
      logExecution(store, 'agent', agent.name + ' · drafted', 'success', 'Drafted from goal: ' + String(body.goal || '').slice(0, 200), agent.id);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'agent.drafted', agentId: agent.id });
      sendJson(res, 201, agent);
    },
  },
  {
    method: 'POST', pattern: /^\/api\/builder\/workflows$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      const out = await agentBuilder.draftWorkflow(store, ollama, { goal: body.goal, modelId: body.modelId });
      logExecution(store, 'workflow', out.workflow.name + ' · drafted', 'success', out.workflow.nodes.length + ' step(s), ' + out.agents.length + ' new draft agent(s)', out.workflow.id);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'workflow.drafted', workflowId: out.workflow.id, agentIds: out.agents.map(a => a.id) });
      sendJson(res, 201, out);
    },
  },
  {
    method: 'POST', pattern: /^\/api\/agents\/([^/]+)\/approve$/, handler: async (_req, res, [id]) => {
      const agent = agentBuilder.approveAgent(store, decodeURIComponent(id));
      logExecution(store, 'approval', agent.name + ' · approved', 'approved', 'Draft agent approved', agent.id);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'agent.approved', agentId: agent.id });
      sendJson(res, 200, agent);
    },
  },
  { method: 'POST', pattern: /^\/api\/agents\/([^/]+)\/discard$/, handler: async (_req, res, [id]) => sendJson(res, 200, agentBuilder.discardAgent(store, decodeURIComponent(id))) },
  {
    method: 'POST', pattern: /^\/api\/workflows\/([^/]+)\/approve$/, handler: async (_req, res, [id]) => {
      const wf = agentBuilder.approveWorkflow(store, decodeURIComponent(id));
      logExecution(store, 'approval', wf.name + ' · approved', 'approved', 'Draft workflow approved', wf.id);
      desktopSecurity.appendAudit(DATA_DIR, { action: 'workflow.approved', workflowId: wf.id });
      sendJson(res, 200, wf);
    },
  },
  { method: 'POST', pattern: /^\/api\/workflows\/([^/]+)\/discard$/, handler: async (_req, res, [id]) => sendJson(res, 200, agentBuilder.discardWorkflow(store, decodeURIComponent(id))) },

  /* ---- Phase 4: real, server-driven, restart-resilient workflow runs ---- */
  {
    method: 'POST', pattern: /^\/api\/workflows\/([^/]+)\/run$/, handler: async (req, res, [id]) => {
      const run = workflowEngine.startRun(store, decodeURIComponent(id));
      sendJson(res, 202, run); // stepping continues after the response — see advanceRun below
      workflowEngine.advanceRun(store, ollama, run.id).catch(e => console.error('[nova-runtime] workflow run failed', run.id, e.message || e));
    },
  },
  {
    method: 'POST', pattern: /^\/api\/workflows\/runs\/([^/]+)\/approve$/, handler: async (req, res, [runId]) => {
      const run = workflowEngine.resolveApprovalNode(store, decodeURIComponent(runId), 'approve');
      sendJson(res, 202, run);
      if (run.status === 'running') {
        workflowEngine.advanceRun(store, ollama, run.id).catch(e => console.error('[nova-runtime] workflow run failed', run.id, e.message || e));
      }
    },
  },
  {
    method: 'POST', pattern: /^\/api\/workflows\/runs\/([^/]+)\/reject$/, handler: async (req, res, [runId]) => {
      sendJson(res, 200, workflowEngine.resolveApprovalNode(store, decodeURIComponent(runId), 'reject'));
    },
  },

  /* ---- Phase 3: sandboxed skill runner ---- */
  {
    method: 'POST', pattern: /^\/api\/skills\/([^/]+)\/run$/, handler: async (req, res, [id]) => {
      const skillId = decodeURIComponent(id);
      const body = await readJsonBody(req);
      const skill = store.get('skills', skillId);
      if (!skill) { sendJson(res, 404, { error: 'Unknown skill: ' + skillId }); return; }
      if (!skill.enabled) { sendJson(res, 400, { error: 'Skill "' + skill.name + '" is disabled.' }); return; }
      if (!REAL_SKILL_IDS.has(skillId)) {
        sendJson(res, 501, { error: 'No real sandboxed implementation for "' + skill.name + '" yet.' });
        return;
      }
      if (NETWORK_SKILL_IDS.has(skillId)) {
        const prefs = store.get('preferences', 'default');
        if (!prefs || !prefs.webAccess) {
          const finishedAt = new Date().toISOString();
          skill.audit = skill.audit || [];
          skill.audit.push({ at: finishedAt, action: 'Run blocked', detail: 'Refused — workspace is LOCAL ONLY. Enable Settings > Privacy > "Allow network access" to run this skill.' });
          store.put('skills', skill);
          sendJson(res, 403, { error: 'Blocked by workspace privacy setting: network access is off (LOCAL ONLY). Enable it in Settings > Privacy to run "' + skill.name + '".' });
          return;
        }
      }
      const startedAt = new Date().toISOString();
      try {
        const result = await runSkillSandboxed(skill, body.inputs, async (toolName, args) => {
          const server = mcpManager.findServerForTool(store, toolName);
          if (!server) { const e = new Error('No connected MCP server advertises tool "' + toolName + '"'); e.statusCode = 502; throw e; }
          return mcpManager.gatedCall(store, server.id, toolName, args, { wait: true, origin: 'skill', skillName: skill.name });
        }, buildSkillHost(store, ollama, skill));
        const finishedAt = new Date().toISOString();
        skill.lastRun = finishedAt;
        skill.runCount = (skill.runCount || 0) + 1;
        skill.health = { ok: true, lastCheck: finishedAt, detail: 'Ran successfully.' };
        if (result && typeof result.markdown === 'string') skill.lastOutput = { at: finishedAt, markdown: result.markdown.slice(0, 50000), ...(result.targetLang ? { targetLang: result.targetLang } : {}), ...(result.kind === 'slides' ? { fileName: 'deck.md' } : {}) };
        else if (result && typeof result.summary === 'string') skill.lastOutput = { at: finishedAt, markdown: result.summary };
        skill.audit = skill.audit || [];
        skill.audit.push({ at: finishedAt, action: 'Run', detail: summarizeSkillResult(skillId, result) });
        const output = library.recordSkillOutput(store, skill, body.inputs, result, { startedAt, finishedAt });
        if (output && skill.lastOutput) { skill.lastOutput.outputId = output.id; skill.lastOutput.libraryPath = output.libraryPath; }
        store.put('skills', skill);
        sendJson(res, 200, { skill, result, output, startedAt, finishedAt });
      } catch (e) {
        const finishedAt = new Date().toISOString();
        skill.audit = skill.audit || [];
        skill.audit.push({ at: finishedAt, action: 'Run failed', detail: e.message || String(e) });
        store.put('skills', skill);
        throw e;
      }
    },
  },
  /* ---- Phase 5: real automation runs (was a client Math.random()<0.12
     coin-flip with a jittered sleep()) — the actual pipeline now lives in
     lib/scheduler.js so a manual "Run now" click, a scheduled tick, and a
     real ingest event all share the exact same code path. ---- */
  {
    method: 'POST', pattern: /^\/api\/automations\/([^/]+)\/run$/, handler: async (req, res, [id]) => {
      const autoId = decodeURIComponent(id);
      const result = await scheduler.runAutomation(store, ollama, autoId, { origin: 'manual' });
      sendJson(res, 200, result);
    },
  },
  /* ---- Phase 5 scheduler: create/configure automations with a real
     structured trigger, and expose the ticker's own live status. ---- */
  {
    method: 'POST', pattern: /^\/api\/automations$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      sendJson(res, 201, scheduler.createAutomation(store, body));
    },
  },
  {
    method: 'POST', pattern: /^\/api\/automations\/([^/]+)\/configure$/, handler: async (req, res, [id]) => {
      const body = await readJsonBody(req);
      sendJson(res, 200, scheduler.configureAutomation(store, decodeURIComponent(id), body));
    },
  },
  { method: 'GET', pattern: /^\/api\/scheduler\/status$/, handler: async (req, res) => sendJson(res, 200, scheduler.getSchedulerStatus(store)) },

{ method: 'GET', pattern: /^\/api\/workbench\/resume-passphrase$/, handler: async (_req, res) => sendJson(res, 200, resumePassphrase.status(DATA_DIR)) },
{ method: 'POST', pattern: /^\/api\/workbench\/resume-passphrase$/, handler: async (req, res) => { const b = await readJsonBody(req); sendJson(res, 200, resumePassphrase.set(DATA_DIR, b)); } },
{ method: 'GET', pattern: /^\/api\/workbench\/snapshot$/, handler: async (_req, res) => sendJson(res, 200, new Workbench(store).snapshot())},

{ method: 'GET', pattern: /^\/api\/agents\/team$/, handler: async (_req, res) => {
  const coding = codingAgentRuntime.team();
  const agents = agentRegistry.list({ active: true }).map(agent => ({ id: agent.id, name: agent.name, role: agent.role, description: agent.description, enabled: agent.enabled === 1, revoked: !!agent.revoked_at, supervisor_id: agent.supervisor_id || null, model_preference: safeJson(agent.model_preference_json), allowed_tools: safeJson(agent.allowed_tools_json) || [], created_at: agent.created_at }));
  const codingById = new Map(coding.tasks.map(task => [task.id, task]));
  const tasks = store.agentTasksList({}).slice(0, 100).map(task => codingById.get(task.id) || { ...agentTaskSummary(task), codingStudio: false, rootId: null, modelId: null, batchId: null });
  sendJson(res, 200, { ...coding, agents, tasks, controls: { ...coding.controls, human_result_review_available: false, human_result_review_reason: 'Review actions are scoped to Coding Studio tasks.', codingStudio: { execution_available: coding.controls.execution_available, human_result_review_available: true } } });
}},
{ method: 'GET', pattern: /^\/api\/agents\/tasks\/([^/]+)$/, handler: async (_req, res, [id]) => {
  const decoded = decodeURIComponent(id);
  const task = agentTasks.get(decoded);
  if (task && codingAgentRuntime.isCodingTask(task)) { sendJson(res, 200, codingAgentRuntime.detail(decoded)); return; }
  if (!task) { sendJson(res, 404, { error: 'task not found' }); return; }
  const halted = typeof store.getGlobalHalt === 'function' && store.getGlobalHalt() === '1';
  sendJson(res, 200, { task: { ...agentTaskSummary(task), payload: safeJson(task.payload_json), result: safeJson(task.result_json), error: task.error || null, job_id: task.job_id || null, started_at: task.started_at || null, ended_at: task.ended_at || null, expires_at: task.expires_at || null, codingStudio: false }, events: agentTasks.events(task.id).map(event => ({ id: event.id, kind: event.kind, actor_id: event.actor_id, from_assignee: event.from_assignee, to_assignee: event.to_assignee, reason: event.reason, payload: safeJson(event.payload_json), timestamp: event.timestamp })), controls: { runtime_halted: halted, execution_available: false, execution_reason: 'general_agent_execution_unavailable', human_result_review_available: false, human_result_review_reason: 'generic_task_review_unavailable' } });
}},
{ method: 'POST', pattern: /^\/api\/agents\/coding\/tasks$/, handler: async (req, res) => sendJson(res, 202, await codingAgentRuntime.createTask(await readJsonBody(req))) },
{ method: 'POST', pattern: /^\/api\/agents\/tasks\/([^/]+)\/review$/, handler: async (req, res, [id]) => sendJson(res, 200, await codingAgentRuntime.reviewTask(decodeURIComponent(id), await readJsonBody(req))) },
{ method: 'POST', pattern: /^\/api\/agents\/tasks\/([^/]+)\/retry$/, handler: async (req, res, [id]) => sendJson(res, 202, await codingAgentRuntime.retryTask(decodeURIComponent(id), await readJsonBody(req))) },
{ method: 'POST', pattern: /^\/api\/agents\/tasks\/([^/]+)\/cancel$/, handler: async (_req, res, [id]) => sendJson(res, 200, codingAgentRuntime.cancelTask(decodeURIComponent(id))) },

   { method: 'GET', pattern: /^\/api\/activation$/, handler: async (_req, res) => sendJson(res, 200, new ActivationLadder(store).snapshot()) },

   { method: 'POST', pattern: /^\/api\/workbench\/actions\/quarantine\/resolve$/, handler: async (req, res) => {
       const b = await readJsonBody(req);
       requireFields(b, ['id', 'decision', 'operator']);
       sendJson(res, 200, workbenchActions.resolveQuarantine(b));
     }
   },
   { method: 'POST', pattern: /^\/api\/workbench\/actions\/job\/cancel$/, handler: async (req, res) => {
       const b = await readJsonBody(req);
       requireFields(b, ['id', 'operator']);
       sendJson(res, 200, workbenchActions.cancelJob(b));
     }
   },
   { method: 'POST', pattern: /^\/api\/workbench\/actions\/runtime\/halt$/, handler: async (req, res) => {
       const b = await readJsonBody(req);
       requireFields(b, ['operator', 'reason']);
       sendJson(res, 200, workbenchActions.haltRuntime(b));
     }
   },
   { method: 'POST', pattern: /^\/api\/workbench\/actions\/runtime\/resume$/, handler: async (req, res) => {
       const b = await readJsonBody(req);
       requireFields(b, ['operator', 'reason']);
       sendJson(res, 200, workbenchActions.resumeRuntime(b));
     }
   },
   { method: 'POST', pattern: /^\/api\/workbench\/actions\/policy\/revoke$/, handler: async (req, res) => {
       const b = await readJsonBody(req);
       requireFields(b, ['id', 'operator']);
       sendJson(res, 200, workbenchActions.revokePolicy(b));
     }
   },

   { method: 'POST', pattern: /^\/api\/workbench\/actions\/connector\/approve$/, handler: async (req, res) => {
       const b = await readJsonBody(req);
       requireFields(b, ['id', 'operator']);
       sendJson(res, 200, await workbenchActions.approveConnectorAction(b));
     }
   },
   { method: 'POST', pattern: /^\/api\/workbench\/actions\/connector\/deny$/, handler: async (req, res) => {
       const b = await readJsonBody(req);
       requireFields(b, ['id', 'operator']);
       sendJson(res, 200, workbenchActions.denyConnectorAction(b));
     }
   },
  /* ---- Phase 5: real fixed-benchmark evaluation runs ---- */
  {
    method: 'POST', pattern: /^\/api\/evaluations\/run$/, handler: async (req, res) => {
      const body = await readJsonBody(req);
      if (!body.modelId) { sendJson(res, 400, { error: 'Expected {modelId}' }); return; }
      const exec = logExecution(store, 'inference', 'Evaluation · ' + evalBench.DATASET_NAME, 'running', 'Started', body.modelId);
      try {
        const result = await evalBench.runEvaluation(store, ollama, telemetry, body.modelId);
        const model = store.get('models', body.modelId);
        const label = '#' + (20 + store.all('evaluations').length);
        const row = {
          id: uid('eval'), label, modelId: body.modelId, modelLabel: model ? (model.name + ' ' + model.quant) : body.modelId,
          dataset: result.dataset, temperature: result.temperature,
          accuracy: result.accuracy, grounded: result.grounded, citation: result.citation,
          avgTtft: result.avgTtft, decode: result.decode, peakRam: result.peakRam, peakVram: result.peakVram,
          createdAt: new Date().toISOString(),
        };
        store.put('evaluations', row);
        const exRow = store.get('executions', exec.id);
        if (exRow) { exRow.status = 'success'; exRow.finishedAt = new Date().toISOString(); exRow.detail = result.accuracy + '% accuracy over ' + evalBench.BENCH_SET.length + ' fixed item(s)'; store.put('executions', exRow); }
        sendJson(res, 200, { evaluation: row, perItem: result.perItem });
      } catch (e) {
        const exRow = store.get('executions', exec.id);
        if (exRow) { exRow.status = 'error'; exRow.finishedAt = new Date().toISOString(); exRow.detail = e.message || String(e); store.put('executions', exRow); }
        throw e;
      }
    },
  },
];

// Skills with a real sandboxed entrypoint under skills/ (Phase 3, +webfetch
// in Phase 5). Anything else still runs on the frontend's pre-existing
// simulated path — labeled as such in the UI — rather than faking a real
// run here.
const REAL_SKILL_IDS = new Set(['skl_codelint', 'skl_filesearch', 'skl_webfetch', 'skl_summarize', 'skl_treatment', 'skl_shotlist', 'skl_callsheet', 'skl_translate', 'skl_pptx']);

// Skills that genuinely reach the network when they run — gated below by
// the workspace's own privacy preference, not just a descriptive UI label.
// Real enforcement: this refuses to even start the sandboxed worker when
// Settings > Privacy > "Allow network access" is off, so toggling that
// setting actually determines whether the request happens, the same way
// the frontend's computePrivacyState() describes it as happening.
const NETWORK_SKILL_IDS = new Set(['skl_webfetch']);

// Turns a real skill result into a short audit-trail summary carrying the
// actual numbers, matching the house style of the pre-existing seed audit
// entries (e.g. "Linted 6 files, 2 findings") instead of a canned string
// that would be identical whether the run found anything or not.
function summarizeSkillResult(skillId, result) {
  if (skillId === 'skl_codelint' && result && typeof result === 'object') {
    return 'Real sandboxed run — scanned ' + (result.filesScanned || 0) + ' file(s), ' +
      ((result.findings || []).length) + ' finding(s).';
  }
  if (skillId === 'skl_filesearch' && result && typeof result === 'object') {
    return 'Real sandboxed run — ' + ((result.matches || []).length) + ' match(es) for "' + (result.query || '') + '".';
  }
  if (skillId === 'skl_webfetch' && result && typeof result === 'object') {
    return 'Real fetch — HTTP ' + result.statusCode + ' from ' + result.url + ' (' + result.bytesRead + ' byte(s)' + (result.truncated ? ', truncated' : '') + ').';
  }
  if (skillId === 'skl_summarize' && result && typeof result === 'object') {
    return 'Real summary — ' + result.wordCount + ' word(s), ' + ((result.citations || []).length) + ' citation(s) from ' +
      (result.source ? result.source.segments : 0) + ' passage(s) via ' + (result.model || 'local model') + ' (' + result.strategy + ').';
  }
  if (['skl_treatment', 'skl_shotlist', 'skl_callsheet'].includes(skillId) && result && typeof result === 'object') {
    return 'Real ' + result.kind + ' via ' + (result.model || 'local model') + (result.repaired ? ' (repaired once)' : '') + (result.sourceTruncated ? ', source truncated' : '') + '.';
  }
  return 'Real sandboxed run completed.';
}

/** Pass one request on to Ollama and stream its answer back (chat replies arrive a line at a time). */
function proxyToOllama(req, res, upstreamPath) {
  let target;
  try { target = new URL(ollama.host); } catch { sendJson(res, 502, { error: 'Ollama address is not valid' }); return; }
  const headers = { ...req.headers, host: target.host };
  if (headers.origin) headers.origin = target.origin;
  delete headers.referer;
  const up = http.request({ hostname: target.hostname, port: target.port || 80, method: req.method, path: upstreamPath, headers }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on('error', (e) => { if (!res.headersSent) sendJson(res, 502, { error: 'Ollama is not reachable: ' + e.message }); else res.end(); });
  res.on('close', () => { if (!res.writableFinished) up.destroy(); });
  req.pipe(up);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  const denied = checkLocalAccess(req, server.address().port);
  if (denied) { sendJson(res, 403, { error: denied }); return; }
  let pathname;
  try {
    const url = new URL(req.url, 'http://localhost');
    pathname = decodeURI(url.pathname);
  } catch {
    sendJson(res, 400, { error: 'Malformed request URL' });
    return;
  }

  // The MAATAA chat calls Workstation at /nova/… and Ollama at /ollama/… (the same paths its own
  // desktop app and dev server forward). Served from here, /nova/ is this server and /ollama/ is
  // passed on to Ollama.
  if (pathname.startsWith('/nova/')) {
    req.url = req.url.slice('/nova'.length);
    pathname = pathname.slice('/nova'.length);
  } else if (pathname.startsWith('/ollama/api/')) {
    proxyToOllama(req, res, req.url.slice('/ollama'.length));
    return;
  }

  if (pathname.startsWith('/api/') || pathname.startsWith('/browser/')) {
    for (const route of routes) {
      if (route.method !== req.method) continue;
      const match = pathname.match(route.pattern);
      if (!match) continue;
      try {
        await route.handler(req, res, match.slice(1));
      } catch (e) {
        sendError(res, e);
      }
      return;
    }
    sendJson(res, 404, { error: 'No such API route: ' + req.method + ' ' + pathname });
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    // Conjunct fonts rebuilt in the shape editor live in the data folder and replace the shipped ones.
    const edited = lipiConjuncts.editedFont(pathname);
    if (edited) {
      fs.readFile(edited, (err, data) => {
        if (err) { serveStatic(req, res, pathname); return; }
        res.writeHead(200, { 'Content-Type': 'font/woff2', 'Content-Length': data.length, 'Cache-Control': 'no-cache' });
        res.end(req.method === 'HEAD' ? undefined : data);
      });
      return;
    }
    if (pathname === '/console') { serveStatic(req, res, '/'); return; }
    if (pathname === '/console/') { res.writeHead(302, { Location: '/console' }); res.end(); return; }
    if (pathname === '/chat') { res.writeHead(302, { Location: '/chat/' }); res.end(); return; }
    if (pathname.startsWith('/chat/')) {
      if (!fs.existsSync(path.join(chatDir(), 'index.html'))) { sendJson(res, 404, { error: 'The MAATAA chat is not installed. Run launchers/Update Maataa chat.' }); return; }
      const rest = pathname.slice('/chat'.length);
      // Paths the chat routes itself (no file extension) get its page.
      serveStatic(req, res, path.extname(rest) ? rest : '/', chatDir());
      return;
    }
    if (pathname === '/' && chatInstalled()) { res.writeHead(302, { Location: '/chat/' }); res.end(); return; }
    serveStatic(req, res, pathname);
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Maataa Workstation listening on http://127.0.0.1:${server.address().port}`);
  try { codingAgentRuntime.start(); console.log('  coding studio: bounded Ollama drafts with human review'); }
  catch (error) { console.error('  coding studio unavailable:', error.message); }
  console.log(`  data dir:    ${DATA_DIR}`);
  console.log(`  ollama host: ${ollama.host}`);
  console.log(`  stores:      ${STORE_NAMES.join(', ')}`);
  const interruptedRuns=workspaceRunner.recoverInterrupted(store);
  if(interruptedRuns)console.log(`  recovered:   ${interruptedRuns} interrupted workspace run(s)`);
  const lib=library.configure(store);console.log('  library: '+(lib.enabled?lib.dir:'off'));
  const addedSkills=ensureFirstPartySkills(store);
  if(mcpManager.ensureBrowserServer(store))console.log('  mcp: Browser Automation now uses the real browser server (needs network access on)');
  if(addedSkills)console.log(`  skills:      added ${addedSkills} new first-party skill(s)`);
  const interruptedMedia=transcriber.recoverInterrupted(store)+imageGen.recoverInterrupted(store);
  if(interruptedMedia)console.log(`  recovered:   ${interruptedMedia} interrupted media job(s)`);
  const interruptedLoops=devLoop.recoverInterrupted(store);
  appBuilder.recoverInterrupted(store);
  if(interruptedLoops)console.log(`  recovered:   ${interruptedLoops} interrupted development loop(s)`);
  const interruptedCollectors=collectorWorkflows.recoverInterrupted(store);
  if(interruptedCollectors)console.log(`  recovered:   ${interruptedCollectors} interrupted collector run(s)`);
  const interruptedJobs=backgroundJobs.recoverInterrupted(store);
  if(interruptedJobs)console.log(`  recovered:   ${interruptedJobs} interrupted background job(s)`);
  // A real child MCP server process never survives a restart — reconcile
  // any stale 'connected' status in the DB to 'disconnected' before
  // anything tries to resume work that might depend on one (below).
  const reconciled = mcpManager.reconcileOnStartup(store);
  if (reconciled) console.log(`  reconciled:  ${reconciled} MCP server row(s) marked disconnected (no process survives a restart)`);
  // Phase 4: any workflow run left 'running' from before this process
  // started (crash, restart, redeploy) resumes from its last persisted
  // node rather than being silently abandoned.
  const resumed = workflowEngine.resumeInFlightRuns(store, ollama);
  if (resumed) console.log(`  resumed:     ${resumed} in-flight workflow run(s)`);
  // Phase 5: the real automations scheduler + event receiver — starts
  // ticking immediately, independent of any browser tab being open.
  comfyManager.boot().then(() => console.log('  comfyui:     ' + comfyManager.status().state + (comfyManager.prefs().autoStart ? ' (Maataa starts it when needed)' : ''))).catch(() => {});
  const schedStatus = scheduler.startScheduler(store, ollama);
  console.log(`  scheduler:   ticking every ${schedStatus.tickMs / 1000}s` +
    (schedStatus.lastCatchUp ? ` (rescheduled ${schedStatus.lastCatchUp.rescheduled} overdue automation(s) from startup)` : ''));
});

function shutdown() {
  console.log('\nShutting down Maataa Workstation...');
  codingAgentRuntime.stop();
  mcpManager.shutdownAll(); // real child MCP server processes — close them, don't orphan
  workspaceRunner.stopAll(); // dev servers and commands run in their own process groups
  try { radheya.shutdown(); } catch (_) {}
  const closing = Promise.all([browser.shutdown().catch(() => {}), comfyManager.shutdown().catch(() => {})]); // agent browser windows, Maataa's own ComfyUI
  const timer = setTimeout(() => process.exit(0), 12000);
  closing.finally(() => server.close(() => { clearTimeout(timer); process.exit(0); }));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { server };
