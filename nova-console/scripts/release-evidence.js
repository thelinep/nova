#!/usr/bin/env node
'use strict';
// Writes and records the release evidence one Mac can produce for a build in packaging/dist:
// tests (the build's TAP log), artifact-manifest, clean-install (report from clean-install-check.js)
// and a signed update-manifest. Codesign and notarization are left for Apple's Developer ID.
//   node scripts/release-evidence.js --dist packaging/dist --name Maataa-Workstation-0.1.0-abc-mac-arm64 --version 0.1.0 --commit abc
// Evidence is recorded in DATA_DIR (default nova-console/data), where `npm run release:check` reads it.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ev = require('../lib/release-evidence');
const releaseGates = require('../lib/release-gates');
const { openDb, Store } = require('../lib/db');

function arg(name) { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : null; }
const dist = path.resolve(arg('dist') || path.join(__dirname, '..', 'packaging', 'dist'));
const name = arg('name');
if (!name) { console.error('--name is required'); process.exit(2); }
const meta = { version: arg('version'), commit: arg('commit'), platform: name.replace(/^.*-mac-/, 'darwin-'), minimumSystem: arg('min-system') || null, notes: arg('notes') || '' };
const keyDir = process.env.MAATAA_RELEASE_KEY_DIR || path.join(os.homedir(), '.maataa-release');
const publicKeyFile = process.env.MAATAA_UPDATE_PUBLIC_KEY || path.join(__dirname, '..', 'packaging', 'update-public-key.pem');
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

const results = [];
const { db } = openDb(dataDir);
const store = new Store(db);
function record(kind, file, note) { releaseGates.record(store, { kind, file, note }); results.push(`✓ ${kind}: ${path.basename(file)}`); }
function skip(kind, why) { results.push(`✗ ${kind}: ${why}`); }
try {
  const testsLog = path.join(dist, name + '-tests.log');
  if (!fs.existsSync(testsLog)) skip('tests', 'no tests log');
  else { const t = ev.testsSummary(testsLog); t.ok ? record('tests', testsLog, `${t.pass}/${t.tests} pass, ${t.fail} fail`) : skip('tests', `${t.fail} failing in ${path.basename(testsLog)}`); }

  const manifest = ev.artifactManifest(dist, name, meta);
  const manifestFile = path.join(dist, name + '-manifest.json');
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  record('artifact-manifest', manifestFile, manifest.artifacts.map(a => a.file).join(', '));

  const cleanFile = path.join(dist, name + '-clean-install.json');
  if (!fs.existsSync(cleanFile)) skip('clean-install', 'no clean-install report (run scripts/clean-install-check.js)');
  else {
    const c = JSON.parse(fs.readFileSync(cleanFile, 'utf8'));
    const zip = manifest.artifacts.find(a => a.file.endsWith('.app.zip'));
    if (!c.ok) skip('clean-install', 'the report shows failed checks');
    else if (zip && c.appSha256 && c.appSha256 !== zip.sha256) skip('clean-install', 'the report is for a different app zip');
    else record('clean-install', cleanFile, c.method);
  }

  const key = ev.loadOrCreateSigningKey(keyDir);
  if (!fs.existsSync(publicKeyFile) || fs.readFileSync(publicKeyFile, 'utf8') !== key.publicPem) fs.writeFileSync(publicKeyFile, key.publicPem);
  const signed = ev.signManifest(ev.updateManifest(manifest.artifacts, meta), key.privateKey);
  if (!ev.verifySignedManifest(signed, fs.readFileSync(publicKeyFile, 'utf8'))) throw new Error('The update manifest did not verify with packaging/update-public-key.pem.');
  const updateFile = path.join(dist, name + '-update.json');
  fs.writeFileSync(updateFile, JSON.stringify(signed, null, 2) + '\n');
  record('update-manifest', updateFile, 'ed25519, public key packaging/update-public-key.pem');

  const gate = releaseGates.check(store);
  console.log(results.join('\n'));
  console.log(`Still needed for a public release: ${gate.missing.join(', ') || 'nothing'}${gate.staleOrChanged.length ? '; changed since recorded: ' + gate.staleOrChanged.join(', ') : ''}.`);
} finally { db.close(); }
