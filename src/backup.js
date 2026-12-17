'use strict';
/** Authenticated store.json export/import for scripted deploys.
 *  Disabled unless BACKUP_SECRET env is set. Auth: header
 *  x-backup-secret must sha256-match the env secret (timing-safe).
 *  GET  /backup/export  -> { ok, sha256, bytes, data } (data = store object)
 *  POST /backup/import  -> body { sha256, data }; hash validated, current
 *  store snapshotted to data/store.pre-import-<ts>.json first, then the
 *  imported data replaces store.data and is saved atomically. The optional
 *  onImport callback runs after a successful import so the caller can
 *  refresh anything derived from the old store (index.js passes
 *  applyEffectiveConfig - without it the live `config` object keeps the
 *  pre-import wiring, e.g. clanChannelId null, until restart). */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
function authed(req, secret) {
  if (!secret) return false;
  const got = req.headers && req.headers['x-backup-secret'];
  if (!got || typeof got !== 'string') return false;
  const a = Buffer.from(sha256(got));
  const b = Buffer.from(sha256(secret));
  return crypto.timingSafeEqual(a, b);
}
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
async function handleBackupHttp(store, secret, req, res, pathname, onImport) {
  if (!secret) { send(res, 503, { ok: false, reason: 'backup_disabled' }); return true; }
  if (!authed(req, secret)) { send(res, 401, { ok: false, reason: 'unauthorized' }); return true; }
  if (pathname === '/backup/export') {
    if (req.method !== 'GET') { send(res, 405, { ok: false, reason: 'method_not_allowed' }); return true; }
    const json = JSON.stringify(store.data);
    send(res, 200, { ok: true, sha256: sha256(json), bytes: Buffer.byteLength(json), data: store.data });
    return true;
  }
  if (pathname === '/backup/import') {
    if (req.method !== 'POST') { send(res, 405, { ok: false, reason: 'method_not_allowed' }); return true; }
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 20 * 1024 * 1024) { send(res, 413, { ok: false, reason: 'too_large' }); return true; } chunks.push(c); }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { send(res, 400, { ok: false, reason: 'bad_json' }); return true; }
    if (!body || typeof body.data !== 'object' || !body.data || Array.isArray(body.data)) {
      send(res, 400, { ok: false, reason: 'bad_data' }); return true;
    }
    const json = JSON.stringify(body.data);
    if (!body.sha256 || body.sha256 !== sha256(json)) { send(res, 400, { ok: false, reason: 'hash_mismatch' }); return true; }
    // Snapshot current books before replacing them.
    let snapshot = null;
    try {
      const dir = path.dirname(store.path);
      fs.mkdirSync(dir, { recursive: true });
      snapshot = path.join(dir, `store.pre-import-${Date.now()}.json`);
      fs.writeFileSync(snapshot, JSON.stringify(store.data, null, 2));
    } catch { snapshot = null; }
    const { blankStore } = require('./store');
    store.data = Object.assign(blankStore(), body.data);
    store.save();
    // Refresh derived in-memory state (live config) from the new books.
    // Import already landed + saved, so a refresh failure is reported in
    // the response, never turned into a failed import.
    let configRefreshed = false;
    if (typeof onImport === 'function') {
      try { onImport(); configRefreshed = true; }
      catch (e) { console.error('[backup] post-import refresh failed:', e); }
    }
    send(res, 200, { ok: true, sha256: sha256(json), bytes: Buffer.byteLength(json), snapshot: snapshot ? path.basename(snapshot) : null, configRefreshed });
    return true;
  }
  send(res, 404, { ok: false, reason: 'not_found' });
  return true;
}
module.exports = { handleBackupHttp, authed, sha256 };
