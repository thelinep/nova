'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const main = require('../lib/main-model');

test('the main model is qwen3.5:9b at q4_K_M', () => {
  assert.equal(main.MAIN_MODEL, process.env.MAATAA_MAIN_MODEL || 'qwen3.5:9b-q4_K_M');
});

test('other builds of the same model count; other models do not', () => {
  assert.equal(main.isMain('qwen3.5:9b-q4_K_M'), true);
  assert.equal(main.isMain('qwen3.5:9b'), true);
  assert.equal(main.isMain('qwen3.5:9b-q8_0'), true);
  assert.equal(main.isMain('qwen3.5:27b'), false);
  assert.equal(main.isMain('qwen3.5:9b0'), false);
  assert.equal(main.isMain('maataa:latest'), false);
});

test('pick prefers the exact main model, then another build, else nothing', () => {
  assert.equal(main.pick([{ id: 'maataa' }, { id: 'qwen3.5:9b' }, { id: 'qwen3.5:9b-q4_K_M' }]).id, 'qwen3.5:9b-q4_K_M');
  assert.equal(main.pick([{ id: 'maataa' }, { id: 'qwen3.5:9b' }]).id, 'qwen3.5:9b');
  assert.equal(main.pick([{ id: 'maataa' }, { id: 'gemma4:12b' }]), null);
});

test('the helper falls back to the main model when nothing is loaded', () => {
  const helper = require('../lib/helper');
  const models = [{ id: 'maataa', runtime: 'ollama' }, { id: 'qwen3.5:9b-q4_K_M', runtime: 'ollama' }];
  assert.equal(helper.pickModel({ all: () => models }), 'qwen3.5:9b-q4_K_M');
  assert.equal(helper.pickModel({ all: () => [{ ...models[0], loaded: true }, models[1]] }), 'maataa');
  assert.equal(helper.pickModel({ all: () => models }, 'maataa'), 'maataa');
});
