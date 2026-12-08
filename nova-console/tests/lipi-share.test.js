'use strict';
// Kiosk "QR for visitors": the read-only share server on the local network (lib/lipi-share.js).
process.env.NOVA_LIPI_SHARE_PORT = '0';   // any free port
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const share = require('../lib/lipi-share');
const lipiExport = require('../lib/lipi-export');

const get = (url, method = 'GET') => new Promise((resolve, reject) => {
  const r = http.request(url, { method }, res => { const c = []; res.on('data', x => c.push(x)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c) })); });
  r.on('error', reject); r.end();
});
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n'), Buffer.alloc(20)]).toString('base64');

test('nothing is shared until the share server is started', () => {
  assert.equal(share.status().running, false);
  assert.throws(() => share.create({ text: 'Asha', codes: ['Brah+'] }), /Sharing is off/);
});

test('a QR code is an SVG of dark modules with a quiet zone', () => {
  const svg = share.qrSvg('http://192.168.1.20:8790/s/abcdefghijklmnopqrstuv');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 (\d+) \1"/);
  assert.ok((svg.match(/h1v1h-1z/g) || []).length > 100);
});

test('the share server hands out only a visitor\'s own files, by token, read-only, for a limited time', { skip: !share.lanAddress() && 'no network address here' }, async () => {
  const st = await share.start();
  try {
    assert.equal(st.running, true); assert.match(st.base, /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+$/);
    const local = `http://127.0.0.1:${st.port}`;
    const made = share.create({ text: 'Asha', codes: ['Brah+', 'Brah-Taml'], title: 'Lipi OS', png: PNG, book: lipiExport.status().outlines });
    const token = made.url.split('/s/')[1];
    assert.match(token, /^[A-Za-z0-9_-]{22}$/); assert.match(made.qr, /^<svg/);
    const page = await get(`${local}/s/${token}`);
    assert.equal(page.status, 200); assert.match(page.headers['content-security-policy'], /default-src 'none'/);
    assert.match(page.body.toString(), new RegExp(`/s/${token}\\.svg`));
    assert.equal((await get(`${local}/s/${token}.svg`)).headers['content-type'], 'image/svg+xml');
    assert.equal((await get(`${local}/s/${token}.png`)).headers['content-type'], 'image/png');
    if (lipiExport.status().outlines) {
      assert.equal((await get(`${local}/s/${token}.pdf`)).body.subarray(0, 5).toString(), '%PDF-');
      const book = await get(`${local}/s/${token}-book.pdf`);
      assert.equal(book.headers['content-type'], 'application/pdf'); assert.match(book.body.toString('latin1'), /\/Count 8/);
      assert.match(page.body.toString(), /name book/i, 'the phone page offers the book');
    }
    for (const p of ['/', '/api/health', '/api/lipi/scripts', '/s/../server.js', '/fonts/lipi/maataa-lipi-brahmi.woff2', `/s/${'x'.repeat(22)}`]) assert.equal((await get(local + p)).status, 404, p);
    assert.equal((await get(`${local}/s/${token}`, 'POST')).status, 405);
    share._items.get(token).expires = Date.now() - 1;
    assert.equal((await get(`${local}/s/${token}`)).status, 404, 'an expired link is gone');
  } finally { await share.stop(); }
  assert.equal(share.status().running, false);
});
