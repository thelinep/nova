'use strict';

// Release evidence that this machine can produce by itself: an artifact manifest (every packed
// file with its checksum), a signed update manifest, and a check of the tests log. Codesign and
// notarization need Apple's Developer ID and stay with the release operator (lib/release-gates.js).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function sha256File(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

/** Stable JSON: keys sorted at every level, so a signature does not depend on key order. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

/** The files a build put in dist for this name (app zip, dmg, portable pack), each with size and sha256. */
function artifactManifest(distDir, name, meta = {}) {
  const suffixes = ['.app.zip', '.dmg', '-portable.tar.gz'];
  const artifacts = suffixes.map(s => name + s).filter(f => fs.existsSync(path.join(distDir, f)))
    .map(file => { const full = path.join(distDir, file); return { file, size: fs.statSync(full).size, sha256: sha256File(full) }; });
  if (!artifacts.length) throw new Error(`No packed files named ${name}.* in ${distDir}.`);
  return { schema: 1, kind: 'artifact-manifest', name, version: meta.version || null, commit: meta.commit || null, builtAt: meta.builtAt || new Date().toISOString(), artifacts };
}

/** Reads the TAP log the build wrote; returns { ok, tests, pass, fail } and refuses a log with failures. */
function testsSummary(logFile) {
  const text = fs.readFileSync(logFile, 'utf8');
  const n = k => { const m = text.match(new RegExp('^# ' + k + ' (\\d+)', 'm')); return m ? Number(m[1]) : null; };
  const out = { tests: n('tests'), pass: n('pass'), fail: n('fail') };
  out.ok = out.tests > 0 && out.fail === 0 && !/^not ok /m.test(text);
  return out;
}

/** The signing key lives outside the repo; it is made once (Ed25519) and only the public half is shared. */
function loadOrCreateSigningKey(keyDir) {
  const priv = path.join(keyDir, 'update-signing-key.pem');
  if (!fs.existsSync(priv)) {
    fs.mkdirSync(keyDir, { recursive: true, mode: 0o700 });
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  }
  const privateKey = crypto.createPrivateKey(fs.readFileSync(priv));
  const publicPem = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' });
  return { privateKey, publicPem, file: priv };
}

function updateManifest(artifacts, meta = {}) {
  return { schema: 1, kind: 'update-manifest', product: 'Maataa Workstation', version: meta.version || null, commit: meta.commit || null,
    platform: meta.platform || null, minimumSystem: meta.minimumSystem || null, releasedAt: meta.releasedAt || new Date().toISOString(),
    notes: String(meta.notes || '').slice(0, 2000), artifacts: artifacts.map(a => ({ file: a.file, size: a.size, sha256: a.sha256 })) };
}
function signManifest(manifest, privateKey) {
  return { manifest, signature: { alg: 'ed25519', value: crypto.sign(null, Buffer.from(canonical(manifest)), privateKey).toString('base64') } };
}
/** True only when the signature matches this public key and the manifest was not changed. */
function verifySignedManifest(signed, publicPem) {
  try {
    if (!signed || !signed.manifest || !signed.signature || signed.signature.alg !== 'ed25519') return false;
    return crypto.verify(null, Buffer.from(canonical(signed.manifest)), crypto.createPublicKey(publicPem), Buffer.from(signed.signature.value, 'base64'));
  } catch { return false; }
}

module.exports = { sha256File, canonical, artifactManifest, testsSummary, loadOrCreateSigningKey, updateManifest, signManifest, verifySignedManifest };
