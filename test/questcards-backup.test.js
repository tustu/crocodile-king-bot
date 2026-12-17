'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CARDS, cardFile, withCard } = require('../src/questcards');
const { handleBackupHttp, sha256 } = require('../src/backup');
const { Store } = require('../src/store');

test('all 18 owner quest/claim cards on disk', () => {
  assert.strictEqual(Object.keys(CARDS).length, 18);
  for (const k of Object.keys(CARDS)) assert.ok(cardFile(k), k);
});
test('withCard preserves text/ephemeral/buttons, appends card', () => {
  const p = withCard({ content: 'hi', ephemeral: true, components: ['row'] }, 'quest-show');
  assert.strictEqual(p.content, 'hi'); assert.strictEqual(p.ephemeral, true);
  assert.deepStrictEqual(p.components, ['row']);
  assert.strictEqual(p.embeds.length, 1); assert.strictEqual(p.files.length, 1);
  assert.strictEqual(withCard('x', 'nope'), 'x');
  assert.strictEqual(withCard('x', 'daily-claim').content, 'x');
});
function mockRes() {
  return { code: 0, body: '', writeHead(c) { this.code = c; }, end(b) { this.body = b; } };
}
async function* bodyChunks(s) { yield Buffer.from(s); }
test('backup disabled + auth rejection', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-'));
  const store = new Store(path.join(dir, 'store.json'));
  let res = mockRes();
  await handleBackupHttp(store, '', { method: 'GET', headers: {} }, res, '/backup/export');
  assert.strictEqual(res.code, 503);
  res = mockRes();
  await handleBackupHttp(store, 's3cret', { method: 'GET', headers: { 'x-backup-secret': 'wrong' } }, res, '/backup/export');
  assert.strictEqual(res.code, 401);
  res = mockRes();
  await handleBackupHttp(store, 's3cret', { method: 'GET', headers: {} }, res, '/backup/export');
  assert.strictEqual(res.code, 401);
});
test('backup export/import roundtrip + hash validation + snapshot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-'));
  const store = new Store(path.join(dir, 'store.json'));
  store.user('111').swampBucks = 777; store.save();
  const hdr = { 'x-backup-secret': 's3cret' };
  let res = mockRes();
  await handleBackupHttp(store, 's3cret', { method: 'GET', headers: hdr }, res, '/backup/export');
  assert.strictEqual(res.code, 200);
  const exp = JSON.parse(res.body);
  assert.strictEqual(exp.sha256, sha256(JSON.stringify(exp.data)));
  assert.strictEqual(exp.data.users['111'].swampBucks, 777);
  // tampered hash rejected, books untouched
  const bad = JSON.stringify({ sha256: 'deadbeef', data: { users: {} } });
  res = mockRes();
  const reqBad = { method: 'POST', headers: hdr, [Symbol.asyncIterator]: () => bodyChunks(bad) };
  await handleBackupHttp(store, 's3cret', reqBad, res, '/backup/import');
  assert.strictEqual(res.code, 400);
  assert.strictEqual(store.data.users['111'].swampBucks, 777);
  // good import into a fresh store
  const store2 = new Store(path.join(dir, 'store2.json'));
  const payload = JSON.stringify({ sha256: exp.sha256, data: exp.data });
  res = mockRes();
  const req = { method: 'POST', headers: hdr, [Symbol.asyncIterator]: () => bodyChunks(payload) };
  await handleBackupHttp(store2, 's3cret', req, res, '/backup/import');
  assert.strictEqual(res.code, 200);
  assert.strictEqual(store2.data.users['111'].swampBucks, 777);
  assert.ok(JSON.parse(res.body).snapshot.startsWith('store.pre-import-'));
  assert.ok(fs.existsSync(path.join(dir, JSON.parse(res.body).snapshot)));
  // persisted to disk
  const store3 = new Store(path.join(dir, 'store2.json'));
  assert.strictEqual(store3.data.users['111'].swampBucks, 777);
});
test('backup import refreshes live config via onImport (clanChannelId)', async () => {
  const { CONFIG_KEYS } = require('../src/setup');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-'));
  const store = new Store(path.join(dir, 'store.json'));
  // Live config object as index.js holds it: wiring blank pre-import.
  const config = {};
  const applyEffectiveConfig = () => { const eff = store.getConfig(); for (const k of CONFIG_KEYS) config[k] = eff[k]; };
  applyEffectiveConfig();
  assert.strictEqual(config.clanChannelId, null);
  const hdr = { 'x-backup-secret': 's3cret' };
  const data = JSON.parse(JSON.stringify(store.data));
  data.config.clanChannelId = '1570505854073962536';
  data.config.storeChannelId = '1582847461712732211';
  const payload = JSON.stringify({ sha256: sha256(JSON.stringify(data)), data });
  // Failed import (bad hash) must not fire the refresh.
  let calls = 0;
  const counting = () => { calls++; applyEffectiveConfig(); };
  let res = mockRes();
  const bad = JSON.stringify({ sha256: 'deadbeef', data });
  await handleBackupHttp(store, 's3cret', { method: 'POST', headers: hdr, [Symbol.asyncIterator]: () => bodyChunks(bad) }, res, '/backup/import', counting);
  assert.strictEqual(res.code, 400); assert.strictEqual(calls, 0);
  assert.strictEqual(config.clanChannelId, null);
  // Good import: callback fires, live config reflects imported wiring.
  res = mockRes();
  await handleBackupHttp(store, 's3cret', { method: 'POST', headers: hdr, [Symbol.asyncIterator]: () => bodyChunks(payload) }, res, '/backup/import', counting);
  assert.strictEqual(res.code, 200);
  assert.strictEqual(JSON.parse(res.body).configRefreshed, true);
  assert.strictEqual(calls, 1);
  assert.strictEqual(config.clanChannelId, '1570505854073962536');
  assert.strictEqual(config.storeChannelId, '1582847461712732211');
  // Export does not fire it; a throwing refresh does not fail the import.
  res = mockRes();
  await handleBackupHttp(store, 's3cret', { method: 'GET', headers: hdr }, res, '/backup/export', counting);
  assert.strictEqual(res.code, 200); assert.strictEqual(calls, 1);
  res = mockRes();
  await handleBackupHttp(store, 's3cret', { method: 'POST', headers: hdr, [Symbol.asyncIterator]: () => bodyChunks(payload) }, res, '/backup/import', () => { throw new Error('boom'); });
  assert.strictEqual(res.code, 200);
  assert.strictEqual(JSON.parse(res.body).configRefreshed, false);
});
