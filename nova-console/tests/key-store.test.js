'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ks = require('../lib/key-store');

/** A pretend Keychain: `security -i` reads add-generic-password from stdin; find-generic-password -w prints the hex. */
function fakeKeychain({ failWrites = false } = {}) {
  const items = new Map(); const calls = [];
  const fn = (args, input) => {
    calls.push({ args, input });
    if (args[0] === '-i') {
      if (failWrites) return { status: 1, stdout: '' };
      const acct = /-a "([^"]+)"/.exec(input)[1], hex = /-w ([0-9a-f]+)/.exec(input)[1];
      items.set(acct, hex); return { status: 0, stdout: '' };
    }
    if (args[0] === 'find-generic-password') {
      const acct = args[args.indexOf('-a') + 1];
      return items.has(acct) ? { status: 0, stdout: items.get(acct) + '\n' } : { status: 44, stdout: '' };
    }
    return { status: 1, stdout: '' };
  };
  return { fn, items, calls };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ks-'));

test.afterEach(() => ks.setRunner(null));

test('without the Keychain the key stays in a private file', () => {
  ks.setRunner(() => ({ status: 1 }), { enabled: false });
  const d = tmp(), file = path.join(d, 'security', 'secrets.key');
  const k = ks.getKey(d, 'secrets', file);
  assert.equal(k.length, 32);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  ks.setRunner(() => ({ status: 1 }), { enabled: false });
  assert.ok(ks.getKey(d, 'secrets', file).equals(k), 'the same key comes back');
});

test('a new key goes into the Keychain and no file is written; the key never appears in arguments', () => {
  const kc = fakeKeychain(); ks.setRunner(kc.fn);
  const d = tmp(), file = path.join(d, 'secrets.key');
  const k = ks.getKey(d, 'secrets', file);
  assert.equal(fs.existsSync(file), false);
  assert.equal(kc.items.get(ks.account('secrets', d)), k.toString('hex'));
  assert.ok(kc.calls.every(c => !c.args.join(' ').includes(k.toString('hex'))), 'the key is passed on stdin only');
  assert.equal(ks.whereIs(d, 'secrets', file), 'keychain');
});

test('an existing file key moves into the Keychain once it reads back the same', () => {
  const d = tmp(), file = path.join(d, 'secrets.key');
  ks.setRunner(() => ({ status: 1 }), { enabled: false });
  const old = ks.getKey(d, 'secrets', file);
  const kc = fakeKeychain(); ks.setRunner(kc.fn);
  const moved = ks.getKey(d, 'secrets', file);
  assert.ok(moved.equals(old), 'data encrypted earlier still opens');
  assert.equal(fs.existsSync(file), false, 'the file is removed after the Keychain copy checks out');
});

test('if the Keychain refuses, the file key is kept and used', () => {
  const d = tmp(), file = path.join(d, 'secrets.key');
  ks.setRunner(() => ({ status: 1 }), { enabled: false });
  const old = ks.getKey(d, 'secrets', file);
  ks.setRunner(fakeKeychain({ failWrites: true }).fn);
  assert.ok(ks.getKey(d, 'secrets', file).equals(old));
  assert.equal(fs.existsSync(file), true);
});

test('each data folder and key name has its own Keychain entry', () => {
  const kc = fakeKeychain(); ks.setRunner(kc.fn);
  const a = tmp(), b = tmp();
  const ka = ks.getKey(a, 'secrets', path.join(a, 's.key')), kb = ks.getKey(b, 'secrets', path.join(b, 's.key')), kv = ks.getKey(a, 'vault', path.join(a, 'v.key'));
  assert.equal(new Set([ka.toString('hex'), kb.toString('hex'), kv.toString('hex')]).size, 3);
});

test('provider keys saved through desktop security still decrypt after the move', () => {
  const sec = require('../lib/desktop-security');
  const d = tmp(); const rows = new Map();
  const store = { get: (s, id) => rows.get(s + id), put: (s, r) => rows.set(s + r.id, r) };
  ks.setRunner(() => ({ status: 1 }), { enabled: false });
  sec.putSecret(store, d, { id: 'provider-fal', value: 'fal-key-123' });
  ks.setRunner(fakeKeychain().fn);
  assert.equal(sec.getSecret(store, d, 'provider-fal'), 'fal-key-123');
  assert.equal(fs.existsSync(path.join(d, 'security', 'secrets.key')), false);
});

test('data folders in a temporary directory count as throwaway; real ones do not', () => {
  assert.equal(ks.isThrowaway(fs.mkdtempSync(path.join(os.tmpdir(), 'ks-'))), true);
  assert.equal(ks.isThrowaway(path.join(os.homedir(), 'Library', 'Application Support', 'com.brahmini.nova-runtime')), false);
});

test('the Keychain is named explicitly on every call, so macOS never looks for a default one', () => {
  const kc = fakeKeychain(); ks.setRunner(kc.fn);
  const d = tmp(); ks.getKey(d, 'vault', path.join(d, 'v.key'));
  for (const c of kc.calls) {
    if (c.args[0] === '-i') assert.match(c.input, / "login\.keychain-db"\n$/);
    else assert.equal(c.args[c.args.length - 1], 'login.keychain-db');
  }
});
