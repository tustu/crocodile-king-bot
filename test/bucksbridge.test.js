'use strict';
/* Swamp Bucks Bridge: link codes, fallback rules, idempotent sync.
 * The fake website below implements the exact contract the real
 * Swampology routes implement (secret header, balance, adjust with
 * idempotency keys, link-code intake), so these tests exercise the
 * bridge the way the live pair will behave. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CODE_ALPHABET, LINK_CODE_TTL_MS,
  generateLinkCode, pruneLinkCodes, issueLinkCode, newIdempotencyKey,
  createBridge,
} = require('../src/bucksbridge');
const { blankUser, blankStore } = require('../src/store');

const BASE = 'https://swampology.example';
const SECRET = 'test-secret-value';

/** A minimal in-memory stand-in for the website side of the contract. */
function fakeWebsite() {
  const state = {
    accounts: new Map(), // discordId -> { userId, bucks }
    ledger: new Map(),   // idempotencyKey -> balanceAfter
    codes: new Map(),    // code -> { discordId, seedBucks, expiresAt }
    calls: [],
    down: false,
  };
  const fetchImpl = async (url, init = {}) => {
    state.calls.push({ url, init });
    if (state.down) throw new Error('network down');
    const headers = init.headers || {};
    if (headers['x-swamp-bucks-secret'] !== SECRET) {
      return { ok: false, status: 401, json: async () => ({ error: 'bad secret' }) };
    }
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : {};
    if (u.pathname === '/api/swamp-bucks/link-code' && init.method === 'POST') {
      state.codes.set(body.code, { discordId: body.discordId, seedBucks: body.bucks, expiresAt: body.expiresAt });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (u.pathname === '/api/swamp-bucks/balance') {
      const acc = state.accounts.get(u.searchParams.get('discordId'));
      if (!acc) return { ok: false, status: 404, json: async () => ({ error: 'not linked' }) };
      return { ok: true, status: 200, json: async () => ({ bucks: acc.bucks, userId: acc.userId }) };
    }
    if (u.pathname === '/api/swamp-bucks/adjust' && init.method === 'POST') {
      if (state.ledger.has(body.idempotencyKey)) {
        return { ok: true, status: 200, json: async () => ({ bucks: state.ledger.get(body.idempotencyKey), duplicate: true }) };
      }
      const acc = state.accounts.get(body.discordId);
      if (!acc) return { ok: false, status: 404, json: async () => ({ error: 'not linked' }) };
      acc.bucks = Math.max(0, acc.bucks + body.delta);
      state.ledger.set(body.idempotencyKey, acc.bucks);
      return { ok: true, status: 200, json: async () => ({ bucks: acc.bucks }) };
    }
    return { ok: false, status: 404, json: async () => ({ error: 'no route' }) };
  };
  return { state, fetchImpl };
}

function linkedRec(bucks = 100) {
  const rec = blankUser('111');
  rec.swampBucks = bucks;
  rec.websiteUserId = 'site-user-1';
  return rec;
}

/* ---------------- link codes ---------------- */

test('link codes are 6 chars from the unambiguous alphabet', () => {
  for (let i = 0; i < 200; i++) {
    const code = generateLinkCode();
    assert.equal(code.length, 6);
    for (const ch of code) assert.ok(CODE_ALPHABET.includes(ch), `bad char ${ch}`);
    assert.ok(!/[01IOL-]/.test(code), 'no confusable or dash characters');
  }
});

test('issueLinkCode stores a 15 minute code with the balance seed, one live code per member', () => {
  const data = blankStore();
  const rec = blankUser('111');
  rec.swampBucks = 77;
  const now = 1000000;
  const a = issueLinkCode(data, rec, now);
  assert.equal(data.linkCodes[a.code].discordId, '111');
  assert.equal(data.linkCodes[a.code].seedBucks, 77);
  assert.equal(a.expiresAt, now + LINK_CODE_TTL_MS);
  assert.equal(rec.pendingLinkCode, a.code);
  assert.equal(rec.pendingLinkAt, now);
  const b = issueLinkCode(data, rec, now + 1000);
  assert.equal(data.linkCodes[a.code], undefined, 'old code replaced');
  assert.ok(data.linkCodes[b.code]);
});

test('pruneLinkCodes drops expired codes only', () => {
  const data = blankStore();
  data.linkCodes = {
    OLD111: { discordId: '1', seedBucks: 0, expiresAt: 500, createdAt: 0 },
    NEW222: { discordId: '2', seedBucks: 0, expiresAt: 5000, createdAt: 0 },
  };
  assert.equal(pruneLinkCodes(data, 1000), 1);
  assert.deepEqual(Object.keys(data.linkCodes), ['NEW222']);
});

/* ---------------- bridge off / unlinked: pure local ---------------- */

test('bridge with no env is off and adjust stays local, no fetch attempted', async () => {
  let calls = 0;
  const bridge = createBridge({ base: '', secret: '', fetchImpl: async () => { calls++; throw new Error('must not be called'); } });
  assert.equal(bridge.enabled, false);
  const rec = linkedRec(50);
  const r = await bridge.adjust(rec, 20, 'daily');
  assert.equal(r.via, 'local');
  assert.equal(rec.swampBucks, 70);
  assert.equal(rec.bucksOutbox.length, 0);
  assert.equal(calls, 0);
});

test('unlinked member stays local even with the bridge on', async () => {
  const { state, fetchImpl } = fakeWebsite();
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = blankUser('222');
  rec.swampBucks = 10;
  const r = await bridge.adjust(rec, 5, 'daily');
  assert.equal(r.via, 'local');
  assert.equal(rec.swampBucks, 15);
  assert.equal(state.calls.length, 0, 'no website traffic for unlinked members');
});

/* ---------------- linked: website owns the balance ---------------- */

test('linked adjust posts with the secret header and mirrors the website answer', async () => {
  const { state, fetchImpl } = fakeWebsite();
  state.accounts.set('111', { userId: 'site-user-1', bucks: 130 });
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = linkedRec(100);
  const r = await bridge.adjust(rec, 25, 'daily');
  assert.equal(r.via, 'website');
  assert.equal(rec.swampBucks, 155, 'mirror follows the website, not the local guess');
  const call = state.calls.find(c => c.url.includes('/adjust'));
  assert.equal(call.init.headers['x-swamp-bucks-secret'], SECRET);
  const sent = JSON.parse(call.init.body);
  assert.equal(sent.discordId, '111');
  assert.equal(sent.delta, 25);
  assert.ok(sent.idempotencyKey.startsWith('bk_111_daily_'));
});

test('a refused spend still floors at zero on the website answer', async () => {
  const { state, fetchImpl } = fakeWebsite();
  state.accounts.set('111', { userId: 'site-user-1', bucks: 10 });
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = linkedRec(10);
  const r = await bridge.adjust(rec, -50, 'faction switch');
  assert.equal(r.via, 'website');
  assert.equal(rec.swampBucks, 0);
});

test('website down: change applies locally and queues with a stable idempotency key', async () => {
  const { state, fetchImpl } = fakeWebsite();
  state.accounts.set('111', { userId: 'site-user-1', bucks: 100 });
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = linkedRec(100);
  state.down = true;
  const r = await bridge.adjust(rec, 40, 'daily quest claim');
  assert.equal(r.via, 'queued');
  assert.equal(rec.swampBucks, 140);
  assert.equal(rec.bucksOutbox.length, 1);
  const key = rec.bucksOutbox[0].idempotencyKey;
  assert.ok(key.startsWith('bk_111_daily_quest_claim_'));
  // Website returns: sync replays with the SAME key, then pulls truth.
  state.down = false;
  const s = await bridge.syncRecord(rec);
  assert.equal(s.replayed, 1);
  assert.equal(rec.bucksOutbox.length, 0);
  assert.equal(state.accounts.get('111').bucks, 140);
  assert.equal(rec.swampBucks, 140);
  // Idempotency: posting the same key again changes nothing.
  const dup = await bridge.postAdjust('111', 40, 'daily quest claim', key);
  assert.equal(dup.ok, true);
  assert.equal(state.accounts.get('111').bucks, 140);
});

test('settleDelta posts only the net of a synchronous local change', async () => {
  const { state, fetchImpl } = fakeWebsite();
  state.accounts.set('111', { userId: 'site-user-1', bucks: 200 });
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = linkedRec(200);
  rec.swampBucks = 50; // shop.js already deducted 150 locally
  const r = await bridge.settleDelta(rec, 200, 'store buy');
  assert.equal(r.via, 'website');
  assert.equal(r.delta, -150);
  assert.equal(state.accounts.get('111').bucks, 50);
  assert.equal(rec.swampBucks, 50);
  const noop = await bridge.settleDelta(rec, 50, 'store buy');
  assert.equal(noop.via, 'noop');
});

/* ---------------- link discovery + registration ---------------- */

test('registerLinkCode pushes the code with the seed balance', async () => {
  const { state, fetchImpl } = fakeWebsite();
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const r = await bridge.registerLinkCode('111', 'ABC234', 9999, 88);
  assert.equal(r.ok, true);
  assert.deepEqual(state.codes.get('ABC234'), { discordId: '111', seedBucks: 88, expiresAt: 9999 });
});

test('syncRecord discovers a redeemed link and adopts the website balance', async () => {
  const { state, fetchImpl } = fakeWebsite();
  state.accounts.set('111', { userId: 'site-user-9', bucks: 64 });
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = blankUser('111');
  rec.swampBucks = 64;
  rec.pendingLinkCode = 'ABC234';
  rec.pendingLinkAt = Date.now();
  const s = await bridge.syncRecord(rec);
  assert.equal(s.linked, true);
  assert.equal(rec.websiteUserId, 'site-user-9');
  assert.equal(rec.pendingLinkCode, null);
  assert.equal(rec.swampBucks, 64);
});

test('syncRecord with no redemption yet stays local and silent', async () => {
  const { state, fetchImpl } = fakeWebsite();
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = blankUser('111');
  rec.swampBucks = 30;
  rec.pendingLinkAt = Date.now();
  const s = await bridge.syncRecord(rec);
  assert.equal(s.linked, false);
  assert.equal(rec.websiteUserId, null);
  assert.equal(rec.swampBucks, 30);
});

test('a link deleted on the website side falls back to the local book', async () => {
  const { fetchImpl } = fakeWebsite(); // no account over there
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = linkedRec(45);
  rec.bucksOutbox.push({ delta: 5, reason: 'daily', idempotencyKey: 'bk_x', at: 0 });
  const s = await bridge.syncRecord(rec);
  assert.equal(s.linked, false);
  assert.equal(rec.websiteUserId, null);
  assert.equal(rec.bucksOutbox.length, 0);
  assert.equal(rec.swampBucks, 45);
});

test('idempotency keys are unique per call', () => {
  const a = newIdempotencyKey('111', 'daily');
  const b = newIdempotencyKey('111', 'daily');
  assert.notEqual(a, b);
  assert.ok(a.startsWith('bk_111_daily_'));
});

test('syncRecord discovers a website-side link with no pending code, throttled', async () => {
  const { state, fetchImpl } = fakeWebsite();
  state.accounts.set('222', { userId: 'site-user-2', bucks: 500 });
  const bridge = createBridge({ base: BASE, secret: SECRET, fetchImpl });
  const rec = blankUser('222'); rec.swampBucks = 10; // no pendingLinkAt at all
  const s = await bridge.syncRecord(rec, 1000000);
  assert.equal(s.linked, true);
  assert.equal(rec.websiteUserId, 'site-user-2');
  assert.equal(rec.swampBucks, 500); // website book adopted, nothing reset
  // Unlinked member: probe once, then throttle inside 10 minutes.
  const rec2 = blankUser('333'); rec2.swampBucks = 7;
  const callsBefore = state.calls.length;
  await bridge.syncRecord(rec2, 1000000);
  await bridge.syncRecord(rec2, 1000000 + 60 * 1000);
  assert.equal(state.calls.length, callsBefore + 1);
  assert.equal(rec2.swampBucks, 7);
});
