'use strict';
/* ===========================================================================
 * NOVA Runtime — real agent tool-calling loop (Phase 4)
 *
 * This ports the *shape* of the multi-provider agent router already built
 * for the separate Maataa project this session (india-scraper-next/lib/
 * agent-router.ts: a capped round-trip loop, system prompt + skills-as-
 * tools + MCP-tools-as-tools, a full tool trace) — not its code, since that
 * file is explicitly off-limits to modify and targets a different local
 * stack (multi-provider chain: OpenAI/Anthropic/DeepSeek/Gemini adapters).
 * NOVA only has one real local provider, so the loop below runs against
 * Ollama directly, and every tool it can call is one of this project's own
 * real pieces: Phase 3's sandboxed skill runner for skills-as-tools, and
 * Phase 3's approval-gated gatedCall() for MCP-tools-as-tools. An agent's
 * tool call — skill or MCP — goes through the exact same gate a human
 * clicking "Call" in the MCP view goes through; nothing here bypasses
 * approval policy, and a skill with no real implementation still runs its
 * honestly-labeled simulated path rather than being silently skipped.
 * ========================================================================= */
const mcpManager = require('./mcp-manager');
const { runSkillSandboxed } = require('./skill-runner');
const { buildSkillHost, modelThinks } = require('./skill-host');

const MAX_TOOL_ROUNDS = 6;
// How deep hand-offs may go: an agent (depth 0) may hand off to a delegate
// (depth 1), which may hand off once more (depth 2), and no further.
const MAX_HANDOFF_DEPTH = Math.max(0, Math.min(4, Number(process.env.NOVA_AGENT_MAX_DEPTH || 2)));

// Skills with a real sandboxed entrypoint (Phase 3) — mirrors server.js's
// own REAL_SKILL_IDS. Anything else is still offered to the model as a
// tool (an agent may legitimately have it configured), but calling it
// returns an honestly-labeled simulated result instead of pretending to
// run code that doesn't exist.
const REAL_SKILL_IDS = new Set(['skl_codelint', 'skl_filesearch', 'skl_summarize', 'skl_treatment', 'skl_shotlist', 'skl_callsheet', 'skl_translate', 'skl_pptx']);

function jsonSchemaFromManifestInputs(inputNames) {
  const properties = {};
  for (const name of inputNames || []) properties[name] = { type: 'string' };
  return { type: 'object', properties };
}

// The fs/git MCP servers (mcp-servers/*.js) declare a flat
// {argName: 'string'} inputSchema rather than full JSON Schema — translate
// it into the {type:'object', properties:{...}} shape Ollama's tools field
// expects, same idea as jsonSchemaFromManifestInputs above.
// A server that already sends full JSON Schema ({type:'object', properties, required}) is passed
// through as it is: reading its keys as argument names would turn `required: []` into an
// argument whose schema is an array, which Ollama refuses ("cannot unmarshal array into
// api.ToolProperty") for every call that offers the tool.
function toJsonSchema(inputSchema) {
  const schema = inputSchema || {};
  if (schema.type === 'object' || (schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties))) {
    const out = { type: 'object', properties: {} };
    for (const [k, v] of Object.entries(schema.properties || {})) {
      out.properties[k] = typeof v === 'string' ? { type: v } : v;
    }
    if (Array.isArray(schema.required) && schema.required.length) out.required = schema.required.filter(r => typeof r === 'string');
    return out;
  }
  const properties = {};
  for (const [k, v] of Object.entries(schema)) {
    properties[k] = typeof v === 'string' ? { type: v } : v;
  }
  return { type: 'object', properties };
}

/** Builds the Ollama-shaped tool specs for everything one agent may call
 *  right now: each enabled skill in agent.skills becomes one tool, and
 *  each tool a *connected* server in agent.mcpServers currently advertises
 *  becomes one tool, namespaced "mcp__<serverId>__<toolName>" so two
 *  servers' same-named tools can't collide. A server that isn't connected
 *  contributes no tools — an agent can't call what isn't live, exactly
 *  like the manual Call button in the MCP view. */
function buildToolSpecs(store, agent, opts = {}) {
  const specs = [];
  const owners = new Map();
  const depth = opts.depth || 0;
  const chain = opts.chain || [agent.id];

  for (const skillId of agent.skills || []) {
    const skill = store.get('skills', skillId);
    if (!skill || !skill.enabled) continue;
    const name = 'skill__' + skillId.replace(/^skl_/, '');
    const inputs = (skill.manifest && skill.manifest.inputs) || [];
    specs.push({
      type: 'function',
      function: {
        name,
        description: skill.description + (REAL_SKILL_IDS.has(skillId) ? '' : ' (simulated — no real implementation yet)'),
        parameters: jsonSchemaFromManifestInputs(inputs),
      },
    });
    owners.set(name, { kind: 'skill', skillId });
  }

  for (const serverId of agent.mcpServers || []) {
    const server = store.get('mcpServers', serverId);
    if (!server || server.status !== 'connected') continue;
    for (const t of server.tools || []) {
      const name = 'mcp__' + serverId + '__' + t.name;
      specs.push({
        type: 'function',
        function: { name, description: t.description || (t.name + ' on ' + server.name), parameters: toJsonSchema(t.inputSchema) },
      });
      owners.set(name, { kind: 'mcp', serverId, toolName: t.name });
    }
  }

  // Hand-offs: each approved delegate becomes a tool, while depth allows.
  // An agent already in this chain is never offered again (no loops), and
  // a draft agent is never offered (drafts need a person's approval first).
  if (depth < MAX_HANDOFF_DEPTH) {
    for (const delegateId of agent.delegates || []) {
      const d = store.get('agents', delegateId);
      if (!d || d.status === 'draft' || chain.includes(d.id)) continue;
      const name = 'agent__' + d.id.replace(/[^A-Za-z0-9_]/g, '_');
      specs.push({
        type: 'function',
        function: {
          name,
          description: 'Hand a task to the agent "' + d.name + '" (' + (d.role || 'General') + '): ' + String(d.systemPrompt || '').slice(0, 200) + ' It replies with its result.',
          parameters: { type: 'object', properties: { instruction: { type: 'string', description: 'What ' + d.name + ' should do' }, context: { type: 'string', description: 'Anything it needs to know' } }, required: ['instruction'] },
        },
      });
      owners.set(name, { kind: 'agent', agentId: d.id });
    }
  }

  // Drafting: an agent allowed to (canDraftAgents) may propose a new agent.
  // The result is a DRAFT: it cannot run, be delegated to or join an
  // approved workflow until a person tests and approves it.
  if (agent.canDraftAgents && agent.status !== 'draft') {
    specs.push({
      type: 'function',
      function: {
        name: 'nova__draft_agent',
        description: 'Propose a new agent for a task no available agent covers. It is saved as a draft that a person must test and approve before anyone can use it.',
        parameters: { type: 'object', properties: { goal: { type: 'string', description: 'What the new agent should do, in a sentence or two' } }, required: ['goal'] },
      },
    });
    owners.set('nova__draft_agent', { kind: 'draft' });
  }
  return { specs, owners };
}

/** Same simulated path the Skills view itself falls back to for the two
 *  skills with no real sandboxed entrypoint — invoked here so an agent
 *  calling them as a tool gets the same honest behavior, not a different
 *  fake. */
async function runSimulatedSkill(skill) {
  await new Promise(r => setTimeout(r, 300 + Math.random() * 250));
  if (skill.id === 'skl_translate') return { text: '(simulated) Translated text.' };
  return { note: '(simulated) No real implementation for this skill yet.' };
}

async function executeTool(store, owners, name, args, origin, runtime = {}) {
  const owner = owners.get(name);
  if (!owner) throw Object.assign(new Error('Tool "' + name + '" is not available to this agent'), { statusCode: 400 });

  if (owner.kind === 'skill') {
    const skill = store.get('skills', owner.skillId);
    if (!skill) throw new Error('Unknown skill: ' + owner.skillId);
    if (REAL_SKILL_IDS.has(owner.skillId)) {
      return runSkillSandboxed(skill, args, async (toolName, toolArgs) => {
        const server = mcpManager.findServerForTool(store, toolName);
        if (!server) throw Object.assign(new Error('No connected MCP server advertises tool "' + toolName + '"'), { statusCode: 502 });
        return mcpManager.gatedCall(store, server.id, toolName, toolArgs, { wait: true, origin, skillName: skill.name });
      }, buildSkillHost(store, runtime.ollama, skill, { modelId: runtime.modelId }));
    }
    return runSimulatedSkill(skill);
  }

  if (owner.kind === 'agent') {
    const target = store.get('agents', owner.agentId);
    if (!target || target.status === 'draft') throw new Error('Agent "' + owner.agentId + '" is not available for hand-off');
    const instruction = String(args.instruction || '').trim();
    if (!instruction) throw new Error('A hand-off needs an instruction');
    const from = runtime.agent;
    const at = new Date().toISOString();
    target.handoffs = [...(target.handoffs || []), { fromAgentId: from && from.id, toAgentId: target.id, reason: instruction.slice(0, 300), at }].slice(-50);
    store.put('agents', target);
    const result = await runAgentLoop(store, runtime.ollama, target, instruction, args.context, origin + ' → ' + (from ? from.name : 'agent'),
      { depth: (runtime.depth || 0) + 1, chain: [...(runtime.chain || []), target.id] });
    return { agent: target.name, content: result.content, toolCalls: result.toolTrace.map(t => t.name), rounds: result.rounds };
  }

  if (owner.kind === 'draft') {
    const builder = require('./agent-builder');
    const from = runtime.agent;
    const draft = await builder.draftAgent(store, runtime.ollama, { goal: String(args.goal || ''), modelId: from && from.modelId, createdBy: 'agent:' + (from ? from.id : '?') });
    return { draftAgentId: draft.id, name: draft.name, skills: draft.skills, mcpServers: draft.mcpServers,
      note: 'Saved as a draft. A person must test and approve it in the Agents view before it can be used.' };
  }

  // owner.kind === 'mcp' — real, approval-gated, waits for a human on 'ask'.
  return mcpManager.gatedCall(store, owner.serverId, owner.toolName, args, { wait: true, origin });
}

function parseToolArgs(call) {
  const raw = call.function && call.function.arguments;
  if (raw == null) return {};
  let args = raw;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch (e) { return {}; }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
  // Small models sometimes wrap the real arguments one level down.
  const keys = Object.keys(args);
  if (keys.length === 1 && (keys[0] === 'arguments' || keys[0] === 'parameters') && args[keys[0]] && typeof args[keys[0]] === 'object') {
    return args[keys[0]];
  }
  return args;
}

function normalToolName(name) {
  return String(name || '').toLowerCase().replace(/^functions?[.:]/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/** The tool the model meant. Exact name first; then the same name with
 *  different separators or case ("skill_shotlist", "Skill__ShotList");
 *  then the bare tool name without its kind prefix ("shotlist"), but only
 *  when exactly one tool matches. Anything else stays unknown rather than
 *  guessed, and the model is told the real names. */
function resolveToolName(name, owners) {
  if (owners.has(name)) return name;
  const want = normalToolName(name);
  if (!want) return null;
  const names = [...owners.keys()];
  const same = names.filter(n => normalToolName(n) === want);
  if (same.length === 1) return same[0];
  const bare = names.filter(n => { const parts = n.split('__'); return normalToolName(parts[parts.length - 1]) === want; });
  return bare.length === 1 ? bare[0] : null;
}

/** Skills and most MCP tools declare string inputs; small models often send
 *  numbers, booleans or objects there. Turn those into strings so the call
 *  still works. Inputs the schema doesn't type are passed through as they are. */
function coerceArgs(args, parameters) {
  const props = (parameters && parameters.properties) || {};
  const out = {};
  for (const [k, v] of Object.entries(args || {})) {
    const type = props[k] && props[k].type;
    if (type === 'string' && v != null && typeof v !== 'string') out[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
    else out[k] = v;
  }
  return out;
}

function stableKey(name, args) {
  const sort = v => Array.isArray(v) ? v.map(sort) : (v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = sort(v[k]), o), {}) : v);
  return name + ' ' + JSON.stringify(sort(args));
}

function resolveOllamaModel(store, modelId) {
  const m = store.get('models', modelId);
  if (!m) throw Object.assign(new Error('Agent\'s model "' + modelId + '" does not exist'), { statusCode: 400 });
  if (m.runtime !== 'ollama') throw Object.assign(new Error('Agent\'s model "' + modelId + '" is not Ollama-backed — the real agent loop only runs against a real local Ollama model'), { statusCode: 400 });
  return m.id;
}

const MAX_PLAN_STEPS = 5;
const ROUND_LIMIT = 12;

function roundsFor(agent) {
  const n = Number(agent && agent.maxRounds);
  return Number.isFinite(n) && n >= 1 ? Math.min(ROUND_LIMIT, Math.floor(n)) : MAX_TOOL_ROUNDS;
}

function modelOptions(agent) {
  const t = Number(agent && agent.temperature);
  return { temperature: Number.isFinite(t) ? Math.max(0, Math.min(2, t)) : 0.2 };
}

/** One model turn, with the agent's sampling options. A model that cannot
 *  call tools at all is a configuration problem, so it is reported as one
 *  instead of letting the agent answer as if it had used its tools. */
async function callModel(ollama, modelName, messages, specs, extra) {
  extra = extra || {};
  const sent = { options: extra.options };
  if (extra.format) sent.format = extra.format;
  if (extra.think !== undefined) sent.think = extra.think;
  try {
    return (await ollama.chat(modelName, messages, specs, sent)) || { role: 'assistant', content: '' };
  } catch (e) {
    if (specs && specs.length && /does not support tools/i.test(e.message || '')) {
      throw Object.assign(new Error('Model "' + modelName + '" cannot call tools. Pick a tool-capable model for this agent (for example qwen3.5:9b or qwen2.5:7b), or remove its tools.'), { statusCode: 400 });
    }
    if (extra.think !== undefined && /think/i.test(e.message || '')) { // a build that refuses the option still answers
      return callModel(ollama, modelName, messages, specs, { ...extra, think: undefined });
    }
    throw e;
  }
}

/** Thinking models (qwen3.5, deepseek-r1, gpt-oss …) can reason for minutes
 *  on every step. An agent takes many steps, so they are asked to answer
 *  straight away unless the agent sets think:true, the same default the
 *  chat's Think button uses. Models that don't think get no option. */
async function thinkFor(ollama, modelName, agent) {
  if (!(await modelThinks(ollama, modelName))) return undefined;
  const want = !!(agent && agent.think === true);
  return /gpt-oss/i.test(modelName) ? (want ? 'medium' : 'low') : want;
}

/** Plan first, then act (REWOO-style). Small local models wander when they
 *  choose every step on the fly, so before the loop the model writes a
 *  short plan: which tools, in what order, and why. Only real tool names
 *  survive. The plan is guidance, not a script: the loop below still lets
 *  the model change course when a result calls for it. Skipped when there
 *  are fewer than two tools, when the agent sets planFirst:false, or when
 *  the plan can't be read. */
async function makePlan(ollama, modelName, messages, specs, owners, options, think) {
  if (!ollama || specs.length < 2) return null;
  const names = specs.map(s => s.function.name);
  const list = specs.map(s => '- ' + s.function.name + ': ' + String(s.function.description || '').slice(0, 160)).join('\n');
  const format = {
    type: 'object',
    properties: { steps: { type: 'array', maxItems: MAX_PLAN_STEPS, items: { type: 'object', properties: { tool: { type: 'string', enum: [...names, 'answer'] }, why: { type: 'string' } }, required: ['tool', 'why'] } } },
    required: ['steps'],
  };
  const ask = [...messages, { role: 'user', content:
    'Before doing anything, make a short plan. Tools you may use:\n' + list +
    '\n\nReply with JSON only: {"steps":[{"tool":"<tool name, or answer>","why":"<one short line>"}]}. ' +
    'Use at most ' + MAX_PLAN_STEPS + ' steps and only the tools the task needs. The last step is "answer".' }];
  let text = '';
  try {
    const reply = await callModel(ollama, modelName, ask, [], { format, options, think });
    text = (reply && reply.content) || '';
  } catch (e) {
    return null;
  }
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let parsed;
  try { parsed = JSON.parse(m[0]); } catch (e) { return null; }
  const steps = [];
  for (const s of Array.isArray(parsed.steps) ? parsed.steps : []) {
    if (!s || typeof s !== 'object') continue;
    const tool = String(s.tool || '').trim().toLowerCase() === 'answer' ? 'answer' : resolveToolName(s.tool, owners);
    if (!tool) continue;
    steps.push({ tool, why: String(s.why || '').slice(0, 200) });
    if (steps.length >= MAX_PLAN_STEPS) break;
  }
  return steps.length ? steps : null;
}

function planMessage(plan) {
  const lines = plan.map((s, i) => (i + 1) + '. ' + (s.tool === 'answer' ? 'Give the final answer' : s.tool) + (s.why ? ' — ' + s.why : ''));
  return 'Plan (follow it, and change it only if a result shows it is wrong):\n' + lines.join('\n') +
    '\nCall one tool at a time. When you have what you need, give the final answer without calling any tool.';
}

/** The real loop itself — ported from agent-router.ts's completeAsAgent():
 *  a system prompt, a capped round-trip loop against the model, real tool
 *  execution on every tool_call the model asks for, and a full trace of
 *  what was called and what came back. `origin` labels who's driving this
 *  (the Agents view's manual Run button, or a workflow's 'agent' node) so
 *  MCP logs and approval records say so honestly.
 *
 *  Small-model guards: an optional plan first (above); misspelled tool
 *  names mapped to the one real tool they clearly mean; string inputs
 *  coerced; the same call with the same arguments is never run twice (its
 *  earlier result is handed back instead, so nothing with side effects or
 *  an approval prompt repeats); and when the round budget runs out, one
 *  last turn without tools asks for the best answer so far, marked
 *  partial, instead of throwing the whole run away. */
async function runAgentLoop(store, ollama, agent, instruction, context, origin, opts = {}) {
  agent = require('./characters').withPersona(store, agent); // a Voice Studio character, when the agent has one
  const modelName = resolveOllamaModel(store, agent.modelId);
  const depth = opts.depth || 0;
  const chain = opts.chain || [agent.id];
  const { specs, owners } = buildToolSpecs(store, agent, { depth, chain });
  const specByName = new Map(specs.map(s => [s.function.name, s.function]));
  const systemPrompt = agent.systemPrompt || 'You are a helpful workspace agent.';
  const options = modelOptions(agent);
  const maxRounds = roundsFor(agent);

  let messages = [
    { role: 'system', content: systemPrompt },
    ...(context ? [{ role: 'user', content: 'Context from prior steps:\n' + String(context).slice(0, 4000) }] : []),
    { role: 'user', content: instruction },
  ];
  const toolTrace = [];
  const seen = new Map();

  const think = await thinkFor(ollama, modelName, agent);
  const plan = agent.planFirst === false ? null : await makePlan(ollama, modelName, messages, specs, owners, options, think);
  if (plan) messages = [...messages, { role: 'user', content: planMessage(plan) }];

  for (let round = 0; round < maxRounds; round++) {
    const message = await callModel(ollama, modelName, messages, specs, { options, think });
    const calls = message.tool_calls || [];

    if (!calls.length) {
      return { content: message.content || '', toolTrace, rounds: round + 1, plan, partial: false };
    }

    messages = [...messages, { role: 'assistant', content: message.content || '', tool_calls: calls }];

    for (const call of calls) {
      const asked = (call.function && call.function.name) || '';
      const name = resolveToolName(asked, owners);
      const fn = name && specByName.get(name);
      const args = coerceArgs(parseToolArgs(call), fn && fn.parameters);
      const entry = { name: name || asked, arguments: args };
      if (name && name !== asked) entry.askedAs = asked;
      let resultText;
      if (!name) {
        resultText = 'Error: there is no tool called "' + asked + '". Available tools: ' + ([...owners.keys()].join(', ') || 'none') + '.';
      } else if (seen.has(stableKey(name, args))) {
        entry.repeated = true;
        resultText = 'You already called ' + name + ' with these same arguments. Its result was:\n' +
          seen.get(stableKey(name, args)).slice(0, 2000) + '\nDo not call it again; use this result or give the final answer.';
      } else {
        try {
          const result = await executeTool(store, owners, name, args, origin || 'agent', { ollama, modelId: agent.modelId, agent, depth, chain });
          resultText = typeof result === 'string' ? result : JSON.stringify(result);
        } catch (e) {
          resultText = 'Error: ' + (e.message || String(e));
        }
        seen.set(stableKey(name, args), resultText);
      }
      entry.result = resultText;
      toolTrace.push(entry);
      messages = [...messages, { role: 'tool', tool_name: name || asked, content: resultText }];
    }
  }

  const last = await callModel(ollama, modelName, [...messages, { role: 'user', content:
    'You have used all ' + maxRounds + ' tool rounds. Do not call any tool. Give your best final answer from the results above, and say plainly what is still unfinished.' }], [], { options, think });
  const content = String(last.content || '').trim();
  if (!content) {
    throw Object.assign(
      new Error('Agent "' + agent.name + '" did not finish within ' + maxRounds + ' tool-call rounds'),
      { statusCode: 504 }
    );
  }
  return { content, toolTrace, rounds: maxRounds, plan, partial: true };
}

module.exports = { runAgentLoop, buildToolSpecs, toJsonSchema, resolveToolName, coerceArgs, parseToolArgs, MAX_TOOL_ROUNDS, MAX_HANDOFF_DEPTH };
