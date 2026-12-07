'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ev = require('../lib/release-evidence');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'relev-')); }

test('artifact manifest lists the packed files with their checksums', () => {
  const d = tmp(); const name = 'Maataa-Workstation-0.1.0-abc-mac-arm64';
  fs.writeFileSync(path.join(d, name + '.app.zip'), 'zip'); fs.writeFileSync(path.join(d, name + '-portable.tar.gz'), 'tar');
  fs.writeFileSync(path.join(d, 'other.dmg'), 'x');
  const m = ev.artifactManifest(d, name, { version: '0.1.0', commit: 'abc' });
  assert.deepEqual(m.artifacts.map(a => a.file), [name + '.app.zip', name + '-portable.tar.gz']);
  assert.equal(m.artifacts[0].sha256, ev.sha256File(path.join(d, name + '.app.zip')));
  assert.throws(() => ev.artifactManifest(d, 'nothing-here'), /No packed files/);
});

test('tests summary accepts only a log with tests and no failures', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'ok.log'), 'ok 1 - a\n# tests 2\n# pass 2\n# fail 0\n');
  fs.writeFileSync(path.join(d, 'bad.log'), 'not ok 1 - a\n# tests 2\n# pass 1\n# fail 1\n');
  fs.writeFileSync(path.join(d, 'empty.log'), '# tests 0\n# pass 0\n# fail 0\n');
  assert.equal(ev.testsSummary(path.join(d, 'ok.log')).ok, true);
  assert.equal(ev.testsSummary(path.join(d, 'bad.log')).ok, false);
  assert.equal(ev.testsSummary(path.join(d, 'empty.log')).ok, false);
});

test('update manifest signature verifies, and fails after any change or with another key', () => {
  const d = tmp();
  const key = ev.loadOrCreateSigningKey(path.join(d, 'keys'));
  assert.equal(fs.statSync(key.file).mode & 0o077, 0, 'private key is readable only by its owner');
  assert.equal(ev.loadOrCreateSigningKey(path.join(d, 'keys')).publicPem, key.publicPem, 'the same key is reused');
  const signed = ev.signManifest(ev.updateManifest([{ file: 'a.zip', size: 3, sha256: 'ab' }], { version: '0.1.0' }), key.privateKey);
  assert.equal(ev.verifySignedManifest(signed, key.publicPem), true);
  const reordered = { signature: signed.signature, manifest: Object.fromEntries(Object.entries(signed.manifest).reverse()) };
  assert.equal(ev.verifySignedManifest(reordered, key.publicPem), true, 'key order does not matter');
  const changed = JSON.parse(JSON.stringify(signed)); changed.manifest.artifacts[0].sha256 = 'cd';
  assert.equal(ev.verifySignedManifest(changed, key.publicPem), false);
  const other = ev.loadOrCreateSigningKey(path.join(d, 'other'));
  assert.equal(ev.verifySignedManifest(signed, other.publicPem), false);
  assert.equal(ev.verifySignedManifest({ manifest: {} }, key.publicPem), false);
});

test('release-evidence script records tests, manifest, clean install and update manifest', () => {
  const d = tmp(); const dist = path.join(d, 'dist'); fs.mkdirSync(dist);
  const name = 'Maataa-Workstation-0.1.0-abc-mac-arm64';
  fs.writeFileSync(path.join(dist, name + '.app.zip'), 'zip');
  fs.writeFileSync(path.join(dist, name + '-tests.log'), '# tests 5\n# pass 5\n# fail 0\n');
  fs.writeFileSync(path.join(dist, name + '-clean-install.json'), JSON.stringify({ ok: true, appSha256: ev.sha256File(path.join(dist, name + '.app.zip')), method: 'test' }));
  const pub = path.join(__dirname, '..', 'packaging', 'update-public-key.pem');
  const before = fs.existsSync(pub) ? fs.readFileSync(pub) : null;
  try {
    const r = spawnSync(process.execPath, ['scripts/release-evidence.js', '--dist', dist, '--name', name, '--version', '0.1.0', '--commit', 'abc'],
      { cwd: path.join(__dirname, '..'), env: { ...process.env, DATA_DIR: path.join(d, 'data'), MAATAA_RELEASE_KEY_DIR: path.join(d, 'keys') }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✓ tests/); assert.match(r.stdout, /✓ artifact-manifest/); assert.match(r.stdout, /✓ clean-install/); assert.match(r.stdout, /✓ update-manifest/);
    assert.match(r.stdout, /Still needed for a public release: codesign, notarization\./);
    const signed = JSON.parse(fs.readFileSync(path.join(dist, name + '-update.json'), 'utf8'));
    assert.equal(ev.verifySignedManifest(signed, fs.readFileSync(pub, 'utf8')), true);
  } finally { if (before) fs.writeFileSync(pub, before); else fs.rmSync(pub, { force: true }); }
});

test('clean-install check starts an unpacked app with an empty home and data folder', { timeout: 90000 }, () => {
  const d = tmp(); const res = path.join(d, 'Maataa Workstation.app', 'Contents', 'Resources');
  fs.mkdirSync(path.join(res, 'node', 'bin'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(res, 'node', 'bin', 'node'));
  const root = path.join(__dirname, '..');
  for (const e of ['server.js', 'package.json', 'lib', 'skills', 'public', 'mcp-servers', 'comfy']) if (fs.existsSync(path.join(root, e))) fs.symlinkSync(path.join(root, e), path.join(res, e));
  const out = path.join(d, 'report.json');
  const r = spawnSync(process.execPath, ['scripts/clean-install-check.js', '--app-dir', path.join(d, 'Maataa Workstation.app'), '--out', out], { cwd: root, encoding: 'utf8', timeout: 85000 });
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(report.ok, true, r.stdout + r.stderr);
  assert.ok(report.checks.some(c => c.name === 'health check answers' && c.ok));
});
