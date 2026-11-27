'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { diskInfo } = require('../lib/system-disk');

test('reports free and total space for the data folder', () => {
  const d = diskInfo(os.tmpdir());
  assert.equal(d.dataDir, os.tmpdir());
  assert.ok(Number.isFinite(d.freeBytes) && d.freeBytes >= 0);
  assert.ok(Number.isFinite(d.totalBytes) && d.totalBytes > 0);
  assert.ok(d.freeBytes <= d.totalBytes);
});

test('a missing folder is an error, not a made-up number', () => {
  assert.throws(() => diskInfo('/no/such/folder/for/nova'));
});
