'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const kg = require('../src/kinggift');
const { buildCommands } = require('../src/deploy-commands');

function fakeStore() {
  return {
    data: { users: {} },
    saves: 0,
    save() { this.saves++; },
    user(id) {
      if (!this.data.users[id]) this.data.users[id] = { userId: id, swampBucks: 0 };
      return this.data.users[id];
    },
  };
}
function fakeCtx(store, config = {}) {
  const adjusts = [];
  return {
    store, config, isAdmin: true, adjusts,
    bucksBridge: { adjust: async (rec, amt, reason, key) => {
      adjusts.push({ amt, reason, key });
      rec.swampBucks = Math.floor(rec.swampBucks || 0) + amt;
      return { via: 'local', balance: rec.swampBucks };
    } },
  };
}
function fakeGuild(sent) {
  const channel = { send: async (payload) => { sent.push(payload); return { id: 'm1' }; } };
  return { channels: { fetch: async () => channel, cache: new Map() } };
}

test('/kinggift registered admin-only with add/list, 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 94); // 91 + /showcasebumprewards
  const k = cmds.find(c => c.name === 'kinggift');
  assert.ok(k);
  assert.deepEqual(k.options.map(o => o.name), ['add', 'list']);
  const add = k.options[0];
  assert.deepEqual(add.options.map(o => o.name), ['username', 'amount', 'reason']);
  assert.ok(k.default_member_permissions); // Administrator gate
});

test('seed: six founders x2000 once, never re-seeded after claim', async () => {
  const store = fakeStore();
  assert.equal(kg.ensureSeeded(store), true);
  assert.equal(kg.ensureSeeded(store), false);
  const s = kg.ensureState(store);
  assert.equal(s.pending.length, 6);
  assert.deepEqual(s.pending.map(g => g.username), kg.SEED_USERNAMES);
  assert.ok(s.pending.every(g => g.amount === 2000));
  const ctx = fakeCtx(store);
  const r = await kg.claimForUser(ctx, { id: 'u1', username: 'irish_tanker' }, null);
  await r.announcePromise;
  assert.equal(r.total, 2000);
  assert.equal(kg.ensureSeeded(store), false); // marker persists
  assert.equal(s.pending.length, 5);
  assert.ok(!s.pending.some(g => g.username === 'irish_tanker'));
});

test('claim once: case-insensitive, concurrent hooks never double-pay', async () => {
  const store = fakeStore();
  const ctx = fakeCtx(store, { rewardsChannelId: 'r1' });
  const sent = [];
  const user = { id: 'u2', username: 'Wild.Free.King' };
  const [a, b] = await Promise.all([
    kg.claimForUser(ctx, user, fakeGuild(sent)),
    kg.claimForUser(ctx, user, fakeGuild(sent)),
  ]);
  await Promise.all([a.announcePromise, b.announcePromise]);
  assert.equal(a.total + b.total, 2000);
  assert.equal(store.data.users.u2.swampBucks, 2000);
  assert.equal(ctx.adjusts.length, 1);
  assert.match(ctx.adjusts[0].key, /^king-gift:king-gift-2026-12-16:wild\.free\.king:u2$/);
  // later activity: nothing left
  const c = await kg.claimForUser(ctx, user, fakeGuild(sent));
  await c.announcePromise;
  assert.equal(c.total, 0);
  assert.equal(store.data.users.u2.swampBucks, 2000);
  // announced exactly once, pinging only the recipient, gift from the King
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /<@u2>/);
  assert.match(sent[0].content, /2,000 Swamp Bucks/);
  assert.match(sent[0].content, /gift from the King/);
  assert.deepEqual(sent[0].allowedMentions, { users: ['u2'] });
});

test('announce fallback: announce channel if no rewards, silent if neither', async () => {
  const store = fakeStore();
  const sent = [];
  const ctx = fakeCtx(store, { announceChannelId: 'a1' });
  const r = await kg.claimForUser(ctx, { id: 'u3', username: 'anmytn' }, fakeGuild(sent));
  assert.equal((await r.announcePromise).announced, true);
  assert.equal(sent.length, 1);

  const store2 = fakeStore();
  const sent2 = [];
  const ctx2 = fakeCtx(store2, {});
  const r2 = await kg.claimForUser(ctx2, { id: 'u4', username: 'whoreu' }, fakeGuild(sent2));
  assert.equal((await r2.announcePromise).announced, false);
  assert.equal(sent2.length, 0); // silent, no chat fallback
  assert.equal(store2.data.users.u4.swampBucks, 2000); // still credited
});

test('non-recipients and bots claim nothing; seeds still land for founders', async () => {
  const store = fakeStore();
  const ctx = fakeCtx(store);
  assert.equal(kg.hasPending(store, 'someone_else'), false);
  assert.equal(kg.hasPending(store, '@REDAPTING'), true);
  const r = await kg.claimForUser(ctx, { id: 'u5', username: 'real_tanka', bot: true }, null);
  assert.equal(r.total, 0);
  assert.equal(kg.hasPending(store, 'real_tanka'), true);
});

test('/kinggift add + list (admin), validation, future grant claims once', async () => {
  const store = fakeStore();
  const ctx = fakeCtx(store);
  const replies = [];
  const ix = (sub, opts) => ({
    user: { id: 'admin1' },
    options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null },
    reply: async (p) => { replies.push(p); },
  });
  await kg.handleKingGiftCommand(ctx, ix('add', { username: '@New_Founder', amount: 500, reason: 'welcome' }));
  assert.match(replies.at(-1).content, /500 Swamp Bucks.*@new_founder/);
  assert.equal(replies.at(-1).ephemeral, true);
  await kg.handleKingGiftCommand(ctx, ix('add', { username: 'bad name', amount: 5 }));
  assert.match(replies.at(-1).content, /username/);
  await kg.handleKingGiftCommand(ctx, ix('list', {}));
  assert.match(replies.at(-1).content, /Pending \(7\)/); // 6 seeded + 1 added
  assert.match(replies.at(-1).content, /@irish_tanker - \*\*2,000/);
  // non-admin refused
  await kg.handleKingGiftCommand({ ...ctx, isAdmin: false }, ix('list', {}));
  assert.match(replies.at(-1).content, /Admins only/);
  // the added grant claims on activity, once
  const r = await kg.claimForUser(ctx, { id: 'u6', username: 'new_founder' }, null);
  await r.announcePromise;
  assert.equal(r.total, 500);
  assert.equal(store.data.users.u6.swampBucks, 500);
  const r2 = await kg.claimForUser(ctx, { id: 'u6', username: 'new_founder' }, null);
  assert.equal(r2.total, 0);
});
