'use strict';

// Where Maataa keeps its 32-byte encryption keys (for API keys and other secrets).
// On a Mac they live in the login Keychain, so copying the data folder does not copy the keys.
// Elsewhere — and when the Keychain cannot be used — they stay in a 0600 file in the data folder,
// as before. A key already in a file is moved into the Keychain once: stored, read back,
// compared, and only then is the file removed. Each data folder gets its own Keychain entry.
// The key is passed to `security` on its standard input (`security -i`), never on the command
// line, so other programs cannot see it in the process list.
// NOVA_KEYCHAIN=0 turns the Keychain off; it is also off under `node --test` unless a test
// installs its own runner with setRunner(), and when this HOME has no login Keychain.
// Test servers and the clean-install check set NOVA_KEYCHAIN=0 so throwaway data folders never
// leave entries in the person's Keychain.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const SERVICE = 'Maataa Workstation';
const KEY_LEN = 32;
const cache = new Map();

function defaultRunner(args, input) {
  const r = spawnSync('/usr/bin/security', args, { input, encoding: 'utf8', timeout: 15000 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}
let runner = defaultRunner, forced = null;
/** Tests: replace the `security` command (fn(args, stdin) → { status, stdout }) and force the Keychain on or off. */
function setRunner(fn, { enabled = true } = {}) { runner = fn || defaultRunner; forced = fn ? enabled : null; cache.clear(); }

// The person's login Keychain file. Only that Keychain is used, named explicitly, so macOS never
// has to look for a default one (with a stand-in HOME it would ask "Keychain Not Found").
function loginKeychain() {
  if (forced !== null) return 'login.keychain-db';
  const dir = path.join(os.homedir(), 'Library', 'Keychains');
  for (const f of ['login.keychain-db', 'login.keychain']) if (fs.existsSync(path.join(dir, f))) return path.join(dir, f);
  return null;
}

function keychainEnabled() {
  if (forced !== null) return forced;
  return process.platform === 'darwin' && process.env.NOVA_KEYCHAIN !== '0' && !process.env.NODE_TEST_CONTEXT
    && fs.existsSync('/usr/bin/security') && !!loginKeychain();
}

/** A data folder in a temporary directory belongs to a test or check run; its keys stay in files. */
function isThrowaway(dataDir) {
  const real = p => { try { return fs.realpathSync(p); } catch (_) { return path.resolve(p); } };
  const d = real(dataDir);
  return [os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'].some(t => { const r = real(t); return d === r || d.startsWith(r + path.sep); });
}

function account(name, dataDir) { return `${name}:${crypto.createHash('sha256').update(path.resolve(dataDir)).digest('hex').slice(0, 16)}`; }
const quote = s => '"' + String(s).replace(/["\\]/g, '\\$&') + '"';

function readKeychain(acct) {
  const r = runner(['find-generic-password', '-s', SERVICE, '-a', acct, '-w', loginKeychain()]);
  if (r.status !== 0) return null;
  const hex = r.stdout.trim();
  return /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, 'hex') : null;
}
function writeKeychain(acct, key, label) {
  const cmd = `add-generic-password -U -s ${quote(SERVICE)} -a ${quote(acct)} -l ${quote(label)} -w ${key.toString('hex')} ${quote(loginKeychain())}\n`;
  const r = runner(['-i'], cmd);
  return r.status === 0;
}

function readFileKey(file) {
  const key = fs.readFileSync(file);
  if (key.length !== KEY_LEN) throw Object.assign(new Error(`Local key ${path.basename(file)} is invalid.`), { statusCode: 500 });
  return key;
}
function writeFileKey(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try { fs.writeFileSync(file, crypto.randomBytes(KEY_LEN), { mode: 0o600, flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  try { fs.chmodSync(file, 0o600); } catch (_) {}
  return readFileKey(file);
}

/**
 * The key called `name` for this data folder. `file` is where it lives when the Keychain is not used
 * (and where an older key is picked up from). Returns a 32-byte Buffer.
 */
function getKey(dataDir, name, file) {
  const id = name + '\0' + path.resolve(dataDir);
  if (cache.has(id)) return cache.get(id);
  let key = null;
  if (keychainEnabled() && (forced !== null || !isThrowaway(dataDir))) {
    const acct = account(name, dataDir);
    key = readKeychain(acct);
    if (!key) {
      const candidate = fs.existsSync(file) ? readFileKey(file) : crypto.randomBytes(KEY_LEN);
      if (writeKeychain(acct, candidate, `${SERVICE} ${name} key`)) {
        const back = readKeychain(acct);
        if (back && back.equals(candidate)) {
          key = candidate;
          if (fs.existsSync(file)) { try { fs.unlinkSync(file); } catch (_) { /* the Keychain copy is what counts now */ } }
        }
      }
    } else if (fs.existsSync(file)) {
      // A file left beside a Keychain key: keep the Keychain one if they match, else keep the file's
      // (the file is what encrypted data written without the Keychain used) and say nothing.
      const fileKey = readFileKey(file);
      if (fileKey.equals(key)) { try { fs.unlinkSync(file); } catch (_) {} } else key = fileKey;
    }
  }
  if (!key) key = fs.existsSync(file) ? readFileKey(file) : writeFileKey(file);
  cache.set(id, key);
  return key;
}

/** Where a key is kept right now, for Settings: 'keychain' or 'file'. */
function whereIs(dataDir, name, file) {
  if (keychainEnabled() && (forced !== null || !isThrowaway(dataDir)) && readKeychain(account(name, dataDir)) && !fs.existsSync(file)) return 'keychain';
  return 'file';
}

module.exports = { getKey, whereIs, setRunner, keychainEnabled, isThrowaway, account, SERVICE };
