'use strict';
/* ===========================================================================
 * Lipi OS kiosk: let a visitor take their name home on their phone.
 *
 * Maataa itself listens only on this computer (127.0.0.1). A phone cannot reach that, so when
 * the kiosk's "QR for visitors" is on, this module starts a second, separate server on the local
 * network that can do one thing only: hand out the files made for a visitor (a page, PNG, SVG,
 * PDF) under a random token that expires after 15 minutes. It has no access to the Maataa API,
 * data, settings or any other file; it answers GET and HEAD only; and it is off until the kiosk
 * asks for it (every start is written to the audit log). The phone must be on the same Wi-Fi.
 * ========================================================================= */
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const path = require('node:path');
const lipiExport = require('./lipi-export');
const qrcode = require(path.join(__dirname, '..', 'public', 'vendor', 'qrcode-generator.js'));

const TTL_MS = 15 * 60 * 1000, MAX_ITEMS = 200, MAX_PNG = 6 * 1024 * 1024;
const DEFAULT_PORT = Number(process.env.NOVA_LIPI_SHARE_PORT) || 8790;
const items = new Map();   // token -> { files: { svg, pdf, png }, title, text, expires }
let server = null, port = null, startedAt = null;

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** This computer's address on the local network (Wi-Fi or Ethernet), preferring en0. */
function lanAddress() {
  const nets = os.networkInterfaces();
  const order = Object.keys(nets).sort((a, b) => (b === 'en0') - (a === 'en0'));
  for (const name of order) for (const n of nets[name] || []) {
    if (n.family === 'IPv4' && !n.internal && !/^169\.254\./.test(n.address)) return n.address;
  }
  return null;
}

function sweep() { const now = Date.now(); for (const [t, it] of items) if (it.expires < now) items.delete(t); }

function phonePage(token, it) {
  const mins = Math.max(1, Math.round((it.expires - Date.now()) / 60000));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(it.title)}</title><style>body{margin:0;font:16px/1.45 -apple-system,system-ui,sans-serif;background:#f7f1e4;color:#2a2118;text-align:center}
main{padding:18px}img{max-width:100%;background:#fff;border-radius:12px;box-shadow:0 2px 10px #0002}a{display:block;margin:12px auto;max-width:320px;padding:14px;border-radius:12px;background:#b5741a;color:#fff;text-decoration:none;font-weight:600}
a.alt{background:#fff;color:#2a2118;border:1px solid #d9ccb3}p{color:#7a6b55;font-size:14px}</style></head>
<body><main><h1 style="font-size:22px">${esc(it.title)}</h1><img alt="${esc(it.text)} in historic Indian scripts" src="/s/${token}.svg">
${it.files.png ? `<a href="/s/${token}.png" download="lipi-${token.slice(0, 6)}.png">Save the picture</a>` : ''}<a class="alt" href="/s/${token}.pdf" download="lipi-${token.slice(0, 6)}.pdf">Save as PDF (for printing)</a>
${it.files.book ? `<a href="/s/${token}-book.pdf" download="lipi-name-book-${token.slice(0, 6)}.pdf">Your name book · 8 pages (PDF)</a>` : ''}
<p>Made with Lipi OS. This link works for about ${mins} more minute${mins > 1 ? 's' : ''}.</p></main></body></html>`;
}

function handle(req, res) {
  const head = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'" };
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, head); return res.end(); }
  sweep();
  const m = /^\/s\/([A-Za-z0-9_-]{22})(?:\.(svg|pdf|png)|-(book)\.pdf)?$/.exec(new URL(req.url, 'http://x').pathname);
  const it = m && items.get(m[1]);
  if (!it) { res.writeHead(404, { ...head, 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('This link has expired or does not exist. Make a new one at the kiosk.'); }
  if (m[3]) { const f = it.files.book; if (!f) { res.writeHead(404, head); return res.end(); } res.writeHead(200, { ...head, 'Content-Type': 'application/pdf', 'Content-Length': f.length }); return res.end(req.method === 'HEAD' ? undefined : f); }
  if (!m[2]) { const body = Buffer.from(phonePage(m[1], it)); res.writeHead(200, { ...head, 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length }); return res.end(req.method === 'HEAD' ? undefined : body); }
  const f = it.files[m[2]];
  if (!f) { res.writeHead(404, head); return res.end(); }
  const type = { svg: 'image/svg+xml', pdf: 'application/pdf', png: 'image/png' }[m[2]];
  res.writeHead(200, { ...head, 'Content-Type': type, 'Content-Length': f.length });
  res.end(req.method === 'HEAD' ? undefined : f);
}

/** Starts the share server (idempotent). Resolves its status. */
function start({ audit } = {}) {
  if (server) return Promise.resolve(status());
  const addr = lanAddress();
  if (!addr) return Promise.reject(error('This computer is not on a network, so phones cannot reach it. Connect it to the Wi-Fi the visitors use.', 409));
  return new Promise((resolve, reject) => {
    const s = http.createServer(handle);
    s.once('error', e => reject(error(e.code === 'EADDRINUSE' ? `Port ${DEFAULT_PORT} is in use. Set NOVA_LIPI_SHARE_PORT to another port.` : 'Could not start sharing: ' + e.message, 500)));
    s.listen(DEFAULT_PORT, '0.0.0.0', () => {
      server = s; port = s.address().port; startedAt = new Date().toISOString();
      if (audit) try { audit({ action: 'lipi.share.started', port, address: addr }); } catch (_) {}
      resolve(status());
    });
  });
}
function stop() { return new Promise(r => { if (!server) return r(status()); server.close(() => { server = null; port = null; items.clear(); r(status()); }); }); }
function status() { sweep(); const addr = lanAddress(); return { running: !!server, address: addr, port, base: server && addr ? `http://${addr}:${port}` : null, items: items.size, startedAt, ttlMinutes: TTL_MS / 60000 }; }

/** QR code for a URL, as an SVG (dark modules on white, quiet zone included). */
function qrSvg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), b = 4, size = n + b * 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + b} ${r + b}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** Makes a visitor's files and returns their link and QR. body: { text, codes, title, png: 'data:image/png;base64,…' } */
function create(body = {}) {
  if (!server) throw error('Sharing is off. Turn on "QR for visitors" in the kiosk settings.', 409);
  sweep();
  if (items.size >= MAX_ITEMS) { const oldest = [...items.entries()].sort((a, b) => a[1].expires - b[1].expires)[0]; items.delete(oldest[0]); }
  const spec = { text: body.text, codes: body.codes, title: String(body.title || 'Lipi OS').slice(0, 120), labels: true, roman: true, phonetic: true, page: 'A4', orientation: 'portrait' };
  const svg = lipiExport.exportFile({ ...spec, format: 'svg' }).body;
  let pdf = null; try { pdf = lipiExport.exportFile({ ...spec, format: 'pdf' }).body; } catch (_) { pdf = null; }
  let png = null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.png || ''));
  if (m) { png = Buffer.from(m[1], 'base64'); if (png.length > MAX_PNG || png.subarray(1, 4).toString('latin1') !== 'PNG') png = null; }
  let book = null;   // the eight-page "Your name in Brahmi" booklet, when the kiosk offers it
  if (body.book) { try { book = require('./lipi-namebook').nameBook({ text: body.text, title: body.title }).body; } catch (_) { book = null; } }
  const token = crypto.randomBytes(16).toString('base64url');
  items.set(token, { files: { svg, pdf, png, book }, title: spec.title, text: String(body.text || '').slice(0, 60), expires: Date.now() + TTL_MS });
  const url = `${status().base}/s/${token}`;
  return { url, qr: qrSvg(url), expiresInMinutes: TTL_MS / 60000, files: Object.keys({ svg, ...(pdf ? { pdf } : {}), ...(png ? { png } : {}), ...(book ? { book } : {}) }) };
}

module.exports = { start, stop, status, create, qrSvg, lanAddress, _items: items };
