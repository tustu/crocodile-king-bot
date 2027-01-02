'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rewards = require('../src/rewards');

function member(id) {
  const roles = new Set();
  return { id, roles: { cache: { has: r => roles.has(r) }, add: async r => roles.add(r), _set: roles } };
}
test('counting milestone: earned, posted to rewards only, never counting', async () => {
  const users = {}; const sentRewards = []; const sentCounting = [];
  const rewardsChannel = { id: 'rewards1', name: '🏅rewards', messages: {}, send: async p => { sentRewards.push(p); return { id: `r${sentRewards.length}`, pin: async () => {} }; } };
  const guild = {
    id: 'g1', members: { fetch: async id => member(id), cache: new Map() },
    channels: { fetch: async id => (id === 'rewards1' ? rewardsChannel : null), cache: new Map([['rewards1', rewardsChannel]]) },
    roles: { cache: { find: () => null } },
  };
  const ctx = {
    tz: 'America/Halifax',
    config: { guildId: 'g1', countingChannelId: 'count1', rewardsChannelId: 'rewards1', throneChannelId: 'throne1', rewardRoleIds: { 'voodoo-vip': 'role-vip' } },
    store: { data: { users }, user(id) { if (!users[id]) users[id] = { swampBucks: 0, xp: 0, unlockedTitles: [] }; return users[id]; }, save() {} },
    bucksBridge: { syncRecord: async () => {}, adjust: async (rec, amt) => { rec.swampBucks += amt; } },
    client: null,
  };
  const state = rewards.ensureRewardsState(ctx.store.data);
  state.counting.current = 99; state.counting.totalCorrect = 99; state.counting.milestoneEvery = 100; state.counting.milestoneBucks = 50; state.counting.bucksPerCount = 2;
  const m = member('u1');
  const msg = { id: 'm100', content: '100', channelId: 'count1', guild, member: m, author: { id: 'u1', bot: false },
    reactions: { cache: new Map() }, react: async function (e) { this.reacted = e; },
    channel: { id: 'count1', send: async p => { sentCounting.push(p); } } };
  assert.equal(await rewards.handleCountingMessage(ctx, msg), true);
  assert.equal(sentCounting.length, 0, 'nothing posted in counting');
  assert.ok(sentRewards.some(p => String(p.content || '').includes('Milestone count')), 'milestone post in rewards');
  assert.ok(sentRewards.some(p => p.embeds), 'mystery box spawn in rewards');
  assert.equal(ctx.store.user('u1').swampBucks, 52, 'per-count + milestone Bucks still earned');
  assert.ok(m.roles._set.has('role-vip'), 'Voodoo VIP still earned');
});
test('sweep deletes only King reward posts in counting', async () => {
  const deleted = [];
  const mk = (id, authorId, content, embeds = []) => ({ id, author: { id: authorId }, content, embeds, delete: async () => deleted.push(id) });
  const msgs = [
    mk('a', 'king', '🔢 **100!** Milestone count by <@u1>: +50 Swamp Bucks'),
    mk('b', 'king', '', [{ title: '🎁 A Mystery Box appeared!' }]),
    mk('c', 'u1', '100'),
    mk('d', 'otherbot', '🔢 **100!** Milestone count by <@u1>'),
    mk('e', 'king', '101'),
    // 2027-01-02 screenshot: collection embed still in counting
    { id: 'f', author: { id: 'king' }, content: '', delete: async () => deleted.push('f'),
      embeds: [{ data: { description: '🧸 **Lucky Doll** - Legendary (Men\'s Voodoo Dolls)\n🎁 The sealed **Mystery Box** is in your collection too - it never gets opened. Flip them in /carousel open. See everything with /collection view.',
        footer: { text: 'THE SWAMP 18+ • Crocodile Bot Rewards' } } }],
      components: [{ components: [
        { data: { custom_id: 'rewards:queens', label: '👑 Swamp Queens' } },
        { data: { custom_id: 'rewards:savecards', label: '📥 Save Individual Cards' } },
      ] }] },
    { id: 'g', author: { id: 'king' }, content: '', embeds: [], delete: async () => deleted.push('g'),
      components: [{ components: [{ data: { label: '🏆 Collection Leaderboard' } }] }] },
    mk('h', 'u1', 'Crocodile Bot Rewards'),
  ];
  const channel = { id: 'count1', messages: { fetch: async () => new Map(msgs.map(m => [m.id, m])) } };
  const ctx = { config: { countingChannelId: 'count1' }, client: { user: { id: 'king' }, channels: { fetch: async () => channel } } };
  const r = await rewards.sweepCountingRewardSpam(ctx);
  assert.deepEqual(r.deleted.sort(), ['a', 'b', 'f', 'g']);
  assert.deepEqual(deleted.sort(), ['a', 'b', 'f', 'g']);
});
