#!/usr/bin/env node
'use strict';
// Clean-install check for a packed Maataa Workstation app, as close to a fresh Mac as one machine
// allows: the app is unpacked into an empty folder and started with its own bundled Node, an empty
// home and data folder, and a PATH with no Homebrew, Node or repo on it. Writes a JSON report.
//   node scripts/clean-install-check.js --app-zip dist/X.app.zip --out dist/X-clean-install.json
// Options: --app-dir <unpacked .app> instead of --app-zip; --node <path> to use another Node (tests).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { sha256File } = require('../lib/release-evidence');

function arg(name) { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : null; }
function get(url) {
  return new Promise(resolve => {
    const req = http.get(url, { timeout: 10000 }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', () => resolve(0)); req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}
function findApp(dir) {
  if (dir.endsWith('.app') && fs.existsSync(path.join(dir, 'Contents'))) return dir;
  for (const e of fs.readdirSync(dir)) if (e.endsWith('.app')) return path.join(dir, e);
  return null;
}

async function main() {
  const zip = arg('app-zip'), out = arg('out');
  if (!out || (!zip && !arg('app-dir'))) { console.error('Usage: clean-install-check.js (--app-zip Z | --app-dir D) --out report.json [--node N]'); process.exit(2); }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'maataa-clean-'));
  const checks = []; const add = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`); };
  let child = null;
  try {
    let app = arg('app-dir') ? path.resolve(arg('app-dir')) : null;
    if (zip) {
      const into = path.join(work, 'Applications'); fs.mkdirSync(into);
      const r = process.platform === 'darwin' ? spawnSync('ditto', ['-x', '-k', zip, into]) : spawnSync('unzip', ['-q', zip, '-d', into]);
      add('unpacks into an empty folder', r.status === 0, r.status === 0 ? '' : String(r.stderr || '').slice(0, 300));
      app = findApp(into);
    }
    add('app bundle found', !!app, app ? path.basename(app) : 'no .app inside');
    if (!app) throw new Error('stop');
    const res = path.join(app, 'Contents', 'Resources');
    const needed = ['server.js', 'package.json', 'lib', 'skills', 'public/index.html'];
    const absent = needed.filter(f => !fs.existsSync(path.join(res, f)));
    add('server, libraries, skills and pages are inside the app', !absent.length, absent.length ? 'missing: ' + absent.join(', ') : '');
    const bundledNode = path.join(res, 'node', 'bin', 'node');
    add('carries its own Node', fs.existsSync(bundledNode), fs.existsSync(bundledNode) ? '' : 'Contents/Resources/node/bin/node is missing');
    // MAATAA_CLEAN_INSTALL_TEST=1: the unit test links a development Node in, which may use Homebrew libraries.
    if (process.platform === 'darwin' && fs.existsSync(bundledNode) && process.env.MAATAA_CLEAN_INSTALL_TEST !== '1') {
      const o = spawnSync('otool', ['-L', bundledNode], { encoding: 'utf8' });
      const foreign = String(o.stdout || '').split('\n').slice(1).map(s => s.trim()).filter(s => s && !/^\/(usr\/lib|System)\//.test(s));
      add('bundled Node needs no Homebrew libraries', o.status === 0 && !foreign.length, foreign.join(', '));
      const g = spawnSync('spctl', ['-a', '-vv', app], { encoding: 'utf8' });
      checks.push({ name: 'Gatekeeper (information only)', ok: g.status === 0, info: true, detail: String(g.stderr || g.stdout || '').trim().slice(0, 300) });
      console.log('· Gatekeeper: ' + (g.status === 0 ? 'accepted' : 'not accepted (expected until Developer ID signing and notarization)'));
    }
    const node = arg('node') || bundledNode;
    const home = path.join(work, 'home'), data = path.join(work, 'data');
    fs.mkdirSync(home); fs.mkdirSync(data);
    const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home, DATA_DIR: data, PORT: '0', NOVA_LIBRARY_DIR: path.join(data, 'library'), LANG: 'en_US.UTF-8', TMPDIR: path.join(work, 'tmp'), NOVA_KEYCHAIN: '0' };
    fs.mkdirSync(env.TMPDIR);
    child = spawn(node, ['--no-warnings', 'server.js'], { cwd: res, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    const port = await new Promise(resolve => {
      const t = setTimeout(() => resolve(null), 60000);
      const on = b => { log += b; const m = log.match(/listening on http:\/\/127\.0\.0\.1:(\d+)/); if (m) { clearTimeout(t); resolve(Number(m[1])); } };
      child.stdout.on('data', on); child.stderr.on('data', on); child.on('exit', () => { clearTimeout(t); resolve(null); });
    });
    add('starts with an empty home, empty data folder and no Homebrew on PATH', !!port, port ? 'port ' + port : 'did not start within 60 s: ' + log.slice(-400));
    if (port) {
      const health = await get(`http://127.0.0.1:${port}/api/health`);
      add('health check answers', health === 200, 'HTTP ' + health);
      const page = await get(`http://127.0.0.1:${port}/`);
      add('opening page loads', page >= 200 && page < 400, 'HTTP ' + page);
    }
    const madeData = fs.readdirSync(data).length > 0;
    add('keeps its data in the data folder it was given', madeData, madeData ? fs.readdirSync(data).slice(0, 6).join(', ') : 'data folder still empty');
  } catch (e) {
    if (e.message !== 'stop') add('check ran to the end', false, e.message);
  } finally {
    if (child && child.exitCode === null) { child.kill('SIGTERM'); await new Promise(r => setTimeout(r, 500)); if (child.exitCode === null) child.kill('SIGKILL'); }
    fs.rmSync(work, { recursive: true, force: true });
  }
  const failed = checks.filter(c => !c.ok && !c.info);
  const report = { schema: 1, kind: 'clean-install', ok: failed.length === 0, app: zip ? path.basename(zip) : arg('app-dir'), appSha256: zip ? sha256File(zip) : null,
    platform: `${process.platform}-${process.arch}`, macos: process.platform === 'darwin' ? spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout.trim() : null,
    method: 'Unpacked into an empty folder; started with its bundled Node, an empty HOME and data folder, PATH without Homebrew or Node. Same Mac, not a separate clean machine.',
    checks, checkedAt: new Date().toISOString() };
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  console.log(report.ok ? 'Clean-install check passed.' : `Clean-install check failed (${failed.length}).`);
  process.exit(report.ok ? 0 : 1);
}
main();
