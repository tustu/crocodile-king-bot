'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rewards = require('../src/rewards');
const clan = require('../src/clan');
const throne = require('../src/throne');
const boosterwall = require('../src/boosterwall');

function member(id, roleIds = []) {
  const set = new Set(roleIds);
  return { id, user: { id, username: id, bot: false },
    roles: { cache: { has: (r) => set.has(r) }, add: async (r) => set.add(r), _set: set } };
}
function channel(id) {
  const ch = { id, sends: 0, edits: 0, pins: 0, msgs: new Map(),
    isTextBased: () => true, isVoiceBased: () => false, name: id,
    send: async (payload) => { ch.sends++; const m = { id: `${id}-m${ch.sends}`, channelId: id,
      edit: async () => { ch.edits++; return m; }, pin: async () => { ch.pins++; } };
      ch.msgs.set(m.id, m); return m; },
    messages: { fetch: async (mid) => ch.msgs.get(mid) || null, delete: async () => {} } };
  return ch;
}
function store() {
  const data = { users: {} };
  return { data, user: (id) => (data.users[id] ||= {}), save() {},
    setConfig(patch) { Object.assign(this.cfg, patch); }, cfg: {} };
}

test('setup re-run: /rewardadmin setup twice = zero channel announcements', async () => {
  const st = store();
  const ctx = { store: st, config: { rewardRoleIds: {} }, isMod: true, isAdmin: true,
    bucksBridge: { adjust: async () => {} } };
  st.cfg = ctx.config;
  const ch = channel('rewards');
  const guild = { roles: { cache: { find: (fn) => rewards.REWARD_ROLES.map(r => ({ id: `id-${r.key}`, name: r.name })).find(fn) || null } },
    channels: { cache: { find: () => null, get: () => ch } } };
  const ix = () => ({ commandName: 'rewardadmin', guild, user: { id: 'admin' }, member: member('admin'),
    options: { getSubcommand: () => 'setup' }, replies: [],
    reply: async function (p) { this.replies.push(p); } });
  await rewards.handleRewardsCommand(ctx, ix());
  const afterFirst = ch.sends;
  await rewards.handleRewardsCommand(ctx, ix());
  assert.equal(ch.sends, afterFirst, 'second setup sent nothing to any channel');
  assert.equal(Object.keys(ctx.config.rewardRoleIds).length, 15);
});

test('counting: member already holding Voodoo VIP is never re-announced', async () => {
  const st = store();
  const ctx = { store: st, config: { countingChannelId: 'count', rewardRoleIds: { 'voodoo-vip': 'role-vip' } },
    bucksBridge: { adjust: async () => {} } };
  const m = member('u1', ['role-vip']); // role already set before setup re-ran
  let sends = 0;
  const msg = (content) => ({ content, channelId: 'count', guild: { roles: { cache: { find: () => null } } },
    member: m, author: { id: 'u1' }, react: async () => {}, channel: { send: async () => { sends++; } } });
  await rewards.handleCountingMessage(ctx, msg('101'));
  await rewards.handleCountingMessage(ctx, msg('102'));
  assert.equal(sends, 0, 'no Voodoo VIP announcement for already-set role');
  const u = rewards.ensureUserRewards(st.user('u1'));
  assert.ok(u.rolesAnnounced.includes('voodoo-vip'));
});

test('clan + throne panel re-run edits in place, no duplicate posts/pins', async () => {
  for (const [mod, key, cmd] of [[clan, 'clanChannelId', 'handleClanCommand'],
                                 [throne, 'throneChannelId', 'handleThroneCommand']]) {
    const st = store();
    const ch = channel('chan1');
    const ctx = { store: st, config: { [key]: 'chan1' }, isAdmin: true, isMod: true };
    const guild = { channels: { cache: new Map([['chan1', ch]]) } };
    const ix = () => ({ guild, user: { id: 'admin' }, options: { getSubcommand: () => 'panel' },
      reply: async () => {} });
    await mod[cmd](ctx, ix());
    await mod[cmd](ctx, ix());
    assert.equal(ch.sends, 1, `${key} panel posted once`);
    assert.equal(ch.pins, 1, `${key} pinned once`);
    assert.equal(ch.edits, 1, `${key} refreshed in place`);
  }
});

test('booster wall setup/sync re-run posts no duplicate plaques', async () => {
  const st = store();
  const ch = channel('wall');
  const booster = member('b1'); booster.premiumSince = new Date();
  const guild = { channels: { cache: new Map([['wall', ch]]), fetch: async () => ch },
    members: { fetch: async () => {}, cache: new Map([['b1', booster]]) } };
  const ctx = { store: st, config: {}, isAdmin: true, isBooster: () => true };
  st.data.boosterWall = { channelId: 'wall', headerMessageId: null, plaques: {} };
  await boosterwall.syncWall(ctx, guild);
  const sendsAfterFirst = ch.sends;
  await boosterwall.syncWall(ctx, guild);
  assert.equal(ch.sends, sendsAfterFirst, 'second sync sent nothing new');
});
