'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ac = require('../src/activitycodes');
const bm = require('../src/blackmarket');

function fakeCtx(bucks = 1000) {
  const data = { users: {} };
  return { store: { data, user: (id) => (data.users[id] = data.users[id] || { userId: id, swampBucks: bucks }), save() {} },
    config: {}, isAdmin: true, isMod: true };
}
const ix = (customId, extra = {}) => ({ customId, user: { id: 'u1', username: 'Test' }, guild: null, member: null,
  isStringSelectMenu: () => false, isUserSelectMenu: () => false, isModalSubmit: () => false,
  reply: async (p) => p, showModal: async (m) => m, ...extra });
const modalIx = (code, userId = 'u1') => ({ ...ix('bm:modal:redeem'), user: { id: userId },
  isModalSubmit: () => true, fields: { getTextInputValue: () => code } });

test('earn: personal code issued once per milestone, dedupe holds', () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1');
  const e = ac.earnActivityCode(ctx, rec, 'u1', 'level', 10);
  assert.match(e.code, /^SWAMP-[A-Z0-9]{6}$/);
  assert.equal(e.bucks, ac.ACTIVITY_REWARDS.level.bucks);
  assert.equal(e.ownerId, 'u1');
  assert.ok(e.expiresAt > Date.now());
  assert.equal(ac.earnActivityCode(ctx, rec, 'u1', 'level', 10), null); // re-run/setup never re-issues
  assert.ok(ac.earnActivityCode(ctx, rec, 'u1', 'level', 15));
  assert.equal(ac.readyCodes(ctx, rec, 'u1').length, 2);
});

test('all 7 activity sources earn with placeholder rewards', () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1');
  for (const src of ['counting', 'streak', 'level', 'quest', 'event', 'clan', 'booster'])
    assert.ok(ac.earnActivityCode(ctx, rec, 'u1', src, 'x1'), src);
  assert.equal(ac.readyCodes(ctx, rec, 'u1').length, 7);
  assert.equal(ac.earnActivityCode(ctx, rec, 'u1', 'nope', 'x'), null);
});

test('countActivity: quest/event thresholds pay on the Nth, not before', () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1');
  for (let i = 0; i < 4; i++) assert.equal(ac.countActivity(ctx, rec, 'u1', 'quest', 5), null);
  assert.ok(ac.countActivity(ctx, rec, 'u1', 'quest', 5));
  for (let i = 0; i < 4; i++) assert.equal(ac.countActivity(ctx, rec, 'u1', 'quest', 5), null);
  assert.ok(ac.countActivity(ctx, rec, 'u1', 'quest', 5)); // 10th pays again, new code
  assert.equal(ac.readyCodes(ctx, rec, 'u1').length, 2);
});

test('redeem via button: bucks land once, second try refused', async () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1');
  const e = ac.earnActivityCode(ctx, rec, 'u1', 'streak', 7);
  const out = await bm.handleMarketComponent(ctx, ix(`bm:redeemcode:${e.code}`));
  assert.match(out.content, /redeemed/);
  assert.equal(rec.swampBucks, 1000 + e.bucks);
  const again = await bm.handleMarketComponent(ctx, ix(`bm:redeemcode:${e.code}`));
  assert.match(again.content, /already redeemed/);
  assert.equal(rec.swampBucks, 1000 + e.bucks);
  assert.equal(ac.listEarnedCodes(ctx, rec, 'u1')[0].status, 'redeemed');
});

test('redeem via modal: activity code works, other member refused', async () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1'); ctx.store.user('u2');
  const e = ac.earnActivityCode(ctx, rec, 'u1', 'counting', 300);
  const thief = await bm.handleMarketComponent(ctx, modalIx(e.code, 'u2'));
  assert.match(thief.content, /another member/);
  assert.equal(ctx.store.data.users.u2.swampBucks, 1000);
  const out = await bm.handleMarketComponent(ctx, modalIx(e.code.toLowerCase()));
  assert.match(out.content, /redeemed/);
  assert.equal(rec.swampBucks, 1000 + e.bucks);
});

test('expiry: expired code refused + listed expired', async () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1');
  const past = Date.now() - 100 * 24 * 60 * 60 * 1000;
  const e = ac.earnActivityCode(ctx, rec, 'u1', 'event', 'total:5', { now: past });
  assert.equal(ac.listEarnedCodes(ctx, rec, 'u1')[0].status, 'expired');
  const out = await bm.handleMarketComponent(ctx, ix(`bm:redeemcode:${e.code}`));
  assert.match(out.content, /expired/);
  assert.equal(rec.swampBucks, 1000);
});

test('booster code also delivers its mystery box product', async () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1');
  const e = ac.earnActivityCode(ctx, rec, 'u1', 'booster', '2026-12');
  const out = await bm.handleMarketComponent(ctx, ix(`bm:redeemcode:${e.code}`));
  assert.match(out.content, /redeemed/);
  assert.equal(rec.swampBucks, 1000 + e.bucks);
  assert.equal(rec.rewards.boxes.royal, 1);
});

test('staff codes keep working: no owner, no expiry, max-uses', async () => {
  const ctx = fakeCtx();
  const mkOpts = { getSubcommand: () => 'code-create', getString: () => 'STAFF50',
    getInteger: (k) => (k === 'bucks' ? 50 : 0) };
  await bm.handleStoreCode(ctx, { ...ix('x'), options: mkOpts });
  const out = await bm.handleMarketComponent(ctx, modalIx('staff50', 'u9'));
  assert.match(out.content, /redeemed/);
  assert.equal(ctx.store.data.users.u9.swampBucks, 1050);
  // staff list never leaks personal activity codes
  const rec = ctx.store.user('u1');
  const e = ac.earnActivityCode(ctx, rec, 'u1', 'clan', '2026-12-16');
  const list = await bm.handleStoreCode(ctx, { ...ix('x'), options: { getSubcommand: () => 'code-list' } });
  assert.ok(!list.content.includes(e.code));
  assert.match(list.content, /Activity codes issued/);
});

test('private delivery: balance + redeem list show codes ephemerally, public note never does', async () => {
  const ctx = fakeCtx(); const rec = ctx.store.user('u1');
  const e = ac.earnActivityCode(ctx, rec, 'u1', 'quest', 'total:5');
  const bal = await bm.handleMarketComponent(ctx, ix('bm:balance'));
  assert.ok(bal.content.includes(e.code));
  assert.equal(bal.ephemeral, true);
  const list = await bm.handleMarketComponent(ctx, ix('bm:redeem'));
  assert.equal(list.ephemeral, true);
  assert.ok(list.embeds[0].data.description.includes(e.code));
  const ids = list.components.flatMap(r => r.components).map(b => b.data.custom_id);
  assert.ok(ids.includes(`bm:redeemcode:${e.code}`));
  assert.ok(ids.includes('bm:redeemform'));
  assert.ok(!ac.publicNote(e).includes(e.code)); // channel announcements: no code, no DM
  assert.ok(ac.privateNote(e).includes(e.code));
});
