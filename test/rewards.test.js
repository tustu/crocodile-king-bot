'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const rewards = require('../src/rewards');
const setupLib = require('../src/setup');
const { buildCommands } = require('../src/deploy-commands');

/* ---------- fakes ---------- */
function fakeMember(id, extra = {}) {
  const roles = new Set();
  return {
    id, premiumSince: null, ...extra,
    roles: {
      cache: { has: (r) => roles.has(r) },
      add: async (r) => { roles.add(r); },
      remove: async (r) => { roles.delete(r); },
      _set: roles,
    },
  };
}
function fakeCtx() {
  const users = {};
  const ctx = {
    tz: 'America/Halifax', isMod: true, isAdmin: true,
    config: {
      guildId: 'guild1', countingChannelId: 'count1', rewardsChannelId: 'rewards1',
      modChannelId: 'mod1', vipLoungeChannelId: 'vip1',
      rewardRoleIds: { 'voodoo-vip': 'role-vip', 'mystery-box': 'role-box', 'vip-access': 'role-vipaccess' },
    },
    store: {
      data: { users },
      user(id) {
        if (!users[id]) users[id] = { swampBucks: 0, xp: 0, unlockedTitles: [] };
        return users[id];
      },
      save() {},
      setConfig(patch) {
        for (const [k, v] of Object.entries(patch)) {
          if (k === 'rewardRoleIds') ctx.config.rewardRoleIds = { ...ctx.config.rewardRoleIds, ...v };
          else ctx.config[k] = v;
        }
      },
    },
    bucksBridge: { adjust: async (rec, amount) => { rec.swampBucks += amount; } },
    isBooster: (m) => !!m.premiumSince,
    applyConfig() {},
    client: null,
  };
  return ctx;
}
function fakeGuild(members = {}) {
  const sent = [];
  const channel = {
    id: 'rewards1', name: 'rewards',
    isTextBased: () => true, isVoiceBased: () => false,
    send: async (payload) => { sent.push(payload); return { id: `msg${sent.length}`, pin: async () => {} }; },
  };
  return {
    id: 'guild1', sent, channel,
    members: { fetch: async (id) => members[id] || fakeMember(id), cache: new Map() },
    channels: {
      fetch: async () => channel,
      cache: { find: () => null, filter: () => ({ first: () => null }) },
    },
    roles: { cache: { find: () => null } },
  };
}
function fakeInteraction(ctx, guild, { command, sub, userId = 'u1', member, options = {} }) {
  const replies = [];
  return {
    commandName: command, guild, member: member || fakeMember(userId),
    user: { id: userId, username: `user-${userId}` },
    channelId: 'rewards1', replies, replied: false, deferred: false,
    options: {
      getSubcommand: () => sub,
      getString: (n) => options[n] ?? null,
      getInteger: (n) => options[n] ?? null,
      getBoolean: (n) => options[n] ?? null,
      getUser: (n) => options[n] ?? null,
      getChannel: (n) => options[n] ?? null,
      getRole: (n) => options[n] ?? null,
      getAttachment: (n) => options[n] ?? null,
    },
    reply: async function (p) { this.replied = true; replies.push(p); return p; },
    followUp: async function (p) { replies.push(p); return p; },
  };
}
const textOf = (replies) => JSON.stringify(replies);

/* ---------- catalogue ---------- */
test('26 cards: 13 queens + 13 dolls, owner names and rarities', () => {
  assert.equal(rewards.QUEENS.length, 13);
  assert.equal(rewards.DOLLS.length, 13);
  assert.deepEqual(rewards.QUEENS.map(c => c.name),
    ['Aria', 'Ivy', 'Merf', 'Raven', 'Nyx', 'Ember', 'Venom', 'Yuki', 'Vexx', 'Hexx', 'Lilith', 'KB', 'Voodoll']);
  assert.equal(rewards.findCard('queen', 'kb').rarity, 'legendary');
  assert.equal(rewards.findCard('doll', 'voodoll').rarity, 'mythical');
  assert.equal(rewards.findCard('queen', 'aria').rarity, 'common');
  for (const card of rewards.ALL_CARDS) {
    assert.ok(rewards.assetExists(card.file), `card art on disk: ${card.file}`);
    assert.ok(card.assetId.length > 3);
  }
});
test('box art + animated reveal GIFs exist', () => {
  for (const b of rewards.BOX_DESIGNS) assert.ok(rewards.assetExists(b.file), b.file);
  for (const gif of ['boxes/mystery-box-stirring.gif', 'boxes/reveal.gif',
    'boxes/reveal-legendary.gif', 'boxes/reveal-mythical.gif']) {
    assert.ok(rewards.assetExists(gif), gif);
  }
});
test('rarity odds are the spec odds and sum to 100', () => {
  const odds = rewards.oddsFor(null);
  assert.deepEqual(odds.map(o => o.chance), [50, 30, 15, 4, 1]);
  assert.equal(odds.reduce((a, o) => a + o.chance, 0), 100);
  assert.equal(rewards.rollRarity(null, () => 0), 'common');
  assert.equal(rewards.rollRarity(null, () => 0.999), 'mythical');
  const card = rewards.rollCard('queen', null, () => 0.999);
  assert.equal(card.name, 'Voodoll');
});
test('the 15 roles to make, exact names', () => {
  assert.deepEqual(rewards.REWARD_ROLES.map(r => r.name), [
    'Voodoo VIP', 'Bayou Legend', 'Midnight Legend', 'Midnight Royalty',
    'Cursed Collector', 'Golden Gingerbread', 'Event Champion',
    'Frostbite Gator', 'Swamp Host', 'Swamp Royalty', 'Mystery Box Holder',
    'Master Collector', 'Voodoo Master', 'Mythical Collector', 'VIP Access',
  ]);
});

/* ---------- command surface vs spec ---------- */
test('every spec command group + subcommand is registered', () => {
  const cmds = Object.fromEntries(buildCommands().map(c => [c.name, c]));
  const subs = (name) => (cmds[name].options || []).filter(o => o.type === 1).map(o => o.name);
  const expect = {
    mysterybox: ['claim', 'reveal', 'collection', 'showcase', 'rarity', 'history', 'winners', 'remaining', 'inspect'],
    queens: ['showcase', 'collection', 'missing', 'inspect', 'rare', 'download', 'favourite', 'progress'],
    voodoodolls: ['showcase', 'collection', 'missing', 'inspect', 'rare', 'download', 'favourite', 'progress'],
    collection: ['view', 'member', 'complete', 'missing', 'duplicates', 'rare', 'stats', 'leaderboard', 'inventory', 'privacy'],
    trade: ['offer', 'accept', 'decline', 'cancel', 'browse', 'wishlist', 'history'],
    gift: ['card', 'box'],
    wishlist: ['add', 'remove', 'view'],
    daily: ['claim', 'streak'],
    weekly: ['claim'],
    drop: ['claim', 'active', 'countdown', 'history', 'winners'],
    reward: ['redeem', 'history', 'showcase', 'download'],
    booster: ['vault', 'claim', 'perks', 'collection', 'mysterybox', 'status', 'voicechannel', 'permissions', 'customise', 'walloffame', 'anniversary'],
    artwork: ['showcase', 'collection', 'download'],
    pfp: ['claim', 'animated'],
    banner: ['claim', 'animated'],
    sticker: ['collection', 'download', 'claim'],
    emoji: ['collection', 'download', 'claim'],
    customdoll: ['claim', 'status'],
    roles: ['showcase', 'owned', 'redeem', 'colour'],
    titles: ['showcase', 'owned', 'equip', 'unequip'],
    achievements: ['view', 'missing', 'leaderboard'],
    vip: ['claim', 'status', 'perks', 'lounge', 'history'],
    host: ['apply', 'schedule', 'volunteer', 'cancel', 'profile', 'rewards', 'claim', 'leaderboard', 'history', 'walloffame', 'start', 'finish'],
    event: ['calendar', 'today', 'upcoming', 'join', 'leave', 'checkin', 'rewards', 'claim', 'leaderboard', 'hosts', 'suggest', 'vote'],
    season: ['showcase', 'claim', 'collection', 'countdown', 'limited', 'archive'],
    christmas: ['showcase', 'collection', 'mysterybox'],
    gingerbread: ['collection'],
    bunny: ['collection'],
    counting: ['stats', 'leaderboard', 'next', 'rewards', 'record', 'history', 'rules'],
    rewardadmin: ['grant', 'revoke', 'create', 'edit', 'stock', 'rarity', 'upload', 'audit', 'backup', 'restore', 'setup', 'counting'],
    dropadmin: ['start', 'schedule', 'end', 'cancel'],
    boxadmin: ['spawn', 'schedule', 'odds', 'test', 'role'],
    hostadmin: ['approve', 'remove', 'reward'],
    eventadmin: ['create', 'assign', 'cancel'],
    showcase: ['publish', 'refresh', 'configure'],
  };
  for (const [name, wanted] of Object.entries(expect)) {
    assert.ok(cmds[name], `/${name} registered`);
    for (const s of wanted) assert.ok(subs(name).includes(s), `/${name} ${s}`);
    assert.ok(subs(name).length <= 25, `/${name} within Discord subcommand limit`);
  }
  for (const name of ['swamphelp', 'swamprewards', 'swampprofile', 'swampstats', 'swampnotifications', 'swampsupport']) {
    assert.ok(cmds[name], `/${name} registered`);
  }
  assert.ok(buildCommands().length <= 100, 'within Discord guild command limit');
});
test('no DM path anywhere in the rewards engine', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'rewards.js'), 'utf8');
  assert.ok(!/createDM|\.user\.send|member\.send\(/.test(src));
});

/* ---------- counting ---------- */
test('counting: correct number pays Bucks + Voodoo VIP, wrong number never resets', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const member = fakeMember('u1');
  const msg = (content, authorId = 'u1', m = member) => ({
    content, channelId: 'count1', guild, member: m,
    author: { id: authorId, bot: false },
    reactions: [], react: async function (e) { this.reactions.push(e); },
    channel: { send: async () => {} },
  });
  assert.equal(await rewards.handleCountingMessage(ctx, msg('hello')), false);
  assert.equal(await rewards.handleCountingMessage(ctx, msg('5')), true); // baseline: server already counting, never wrong
  const first = msg('6');
  assert.equal(await rewards.handleCountingMessage(ctx, first), true);
  assert.deepEqual(first.reactions, ['✅']);
  const rec = ctx.store.user('u1');
  assert.equal(rec.swampBucks, 4);
  assert.ok(member.roles._set.has('role-vip'), 'Voodoo VIP granted on first count');
  assert.ok(rewards.ensureUserRewards(rec).rolesOwned.includes('voodoo-vip'));
  // other channel: untouched
  const other = msg('2'); other.channelId = 'chat1';
  assert.equal(await rewards.handleCountingMessage(ctx, other), false);
});

/* ---------- mystery box win ---------- */
test('winning a box grants Holder role + queen, doll, king, mens doll, relic, sticker, sealed box kept', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const member = fakeMember('u1');
  const rec = ctx.store.user('u1');
  const result = await rewards.winBox(ctx, guild, member, rec, 'royal', 'test');
  const u = rewards.ensureUserRewards(rec);
  assert.equal(u.boxes.royal, 1);
  assert.equal(u.boxesWon, 1);
  for (const c of result.won) assert.equal(rewards.ownedCount(u, c), 1, c.id);
  assert.deepEqual(result.won.map(c => c.kind), ['queen', 'doll', 'king', 'mendoll', 'relic', 'sticker']);
  assert.ok(member.roles._set.has('role-box'), 'Mystery Box Holder role on win');
  assert.ok(rec.unlockedTitles.includes('Mystery Box Holder'));
  const stats = rewards.collectionStats(u);
  assert.equal(stats.total, 6);
  assert.equal(stats.totalPossible, 102);
});
test('spawned box claim reveals animated cards and cannot double-claim', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const spawn = await rewards.spawnBox(ctx, guild, 'stirring', 1, { createdBy: 'staff' });
  assert.equal(guild.sent.length, 1, 'spawn announced in rewards channel only');
  const member = fakeMember('u1');
  const ix = fakeInteraction(ctx, guild, { command: 'mysterybox', sub: 'claim', member });
  await rewards.handleRewardsCommand(ctx, ix);
  assert.match(textOf(ix.replies), /Mystery Box won/);
  assert.match(textOf(ix.replies), /Collectibles revealed/);
  assert.ok(member.roles._set.has('role-box'));
  const again = fakeInteraction(ctx, guild, { command: 'mysterybox', sub: 'claim', member });
  await rewards.handleRewardsCommand(ctx, again);
  assert.match(textOf(again.replies), /No Mystery Box is up/);
  assert.equal(spawn.stock, 0);
});

/* ---------- trade / gift / wishlist ---------- */
test('trade needs both sides + verified ownership; gift moves the card', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const a = ctx.store.user('u1'); const b = ctx.store.user('u2');
  rewards.grantCard(rewards.ensureUserRewards(a), rewards.findCard('queen', 'kb'));
  rewards.grantCard(rewards.ensureUserRewards(b), rewards.findCard('doll', 'nyx'));
  const offer = fakeInteraction(ctx, guild, {
    command: 'trade', sub: 'offer',
    options: { user: { id: 'u2', username: 'user-u2' }, item: 'queen:kb', want: 'doll:nyx' },
  });
  await rewards.handleRewardsCommand(ctx, offer);
  const accept = fakeInteraction(ctx, guild, { command: 'trade', sub: 'accept', userId: 'u2' });
  await rewards.handleRewardsCommand(ctx, accept);
  assert.match(textOf(accept.replies), /Trade complete/);
  assert.equal(rewards.ownedCount(rewards.ensureUserRewards(a), rewards.findCard('doll', 'nyx')), 1);
  assert.equal(rewards.ownedCount(rewards.ensureUserRewards(b), rewards.findCard('queen', 'kb')), 1);
  // offering what you do not own is refused
  const bad = fakeInteraction(ctx, guild, {
    command: 'trade', sub: 'offer',
    options: { user: { id: 'u2', username: 'x' }, item: 'queen:voodoll' },
  });
  await rewards.handleRewardsCommand(ctx, bad);
  assert.match(textOf(bad.replies), /don't own/);
  // gift
  const gift = fakeInteraction(ctx, guild, {
    command: 'gift', sub: 'card', userId: 'u2',
    options: { user: { id: 'u1', username: 'user-u1' }, item: 'queen:kb' },
  });
  await rewards.handleRewardsCommand(ctx, gift);
  assert.equal(rewards.ownedCount(rewards.ensureUserRewards(a), rewards.findCard('queen', 'kb')), 1);
  // wishlist
  const wish = fakeInteraction(ctx, guild, {
    command: 'wishlist', sub: 'add', options: { item: 'queen:voodoll' },
  });
  await rewards.handleRewardsCommand(ctx, wish);
  assert.match(textOf(wish.replies), /Voodoll.*wishlist/);
});

/* ---------- weekly / VIP / achievements ---------- */
test('weekly pays once per week', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const ix1 = fakeInteraction(ctx, guild, { command: 'weekly', sub: 'claim' });
  await rewards.handleRewardsCommand(ctx, ix1);
  assert.equal(ctx.store.user('u1').swampBucks, 100);
  const ix2 = fakeInteraction(ctx, guild, { command: 'weekly', sub: 'claim' });
  await rewards.handleRewardsCommand(ctx, ix2);
  assert.match(textOf(ix2.replies), /already claimed/);
  assert.equal(ctx.store.user('u1').swampBucks, 100);
});
test('VIP redeem grants role + pass, sweep expires it', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const member = fakeMember('u1');
  const rec = ctx.store.user('u1');
  const u = rewards.ensureUserRewards(rec);
  u.items['vip-24h'] = 1;
  const ix = fakeInteraction(ctx, guild, { command: 'vip', sub: 'claim', member });
  await rewards.handleRewardsCommand(ctx, ix);
  assert.ok(member.roles._set.has('role-vipaccess'));
  assert.ok(u.vipUntil > Date.now());
  assert.ok(rec.passUntil > Date.now());
  // expire + sweep
  u.vipUntil = Date.now() - 1000;
  ctx.client = { guilds: { fetch: async () => ({ ...guild, members: { fetch: async () => member } }) } };
  await rewards.rewardsSweep(ctx);
  assert.equal(u.vipUntil, 0);
  assert.ok(!member.roles._set.has('role-vipaccess'), 'VIP role auto-removed on expiry');
});
test('achievements unlock titles + roles from real stats', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const member = fakeMember('u1');
  const rec = ctx.store.user('u1');
  const u = rewards.ensureUserRewards(rec);
  for (const c of rewards.QUEENS) rewards.grantCard(u, c);
  const fresh = await rewards.checkAchievements(ctx, guild, member, rec);
  const titles = fresh.map(f => f.title);
  assert.ok(titles.includes('Master Collector'));
  assert.ok(titles.includes('Cursed Collector'));
  assert.ok(titles.includes('Mythical Collector'));
});

/* ---------- admin setup adoption + panel ---------- */
test('/rewardadmin setup adopts roles by exact name, reports missing', async () => {
  const ctx = fakeCtx();
  ctx.config.rewardRoleIds = {};
  const guild = fakeGuild();
  const roleMap = new Map(rewards.REWARD_ROLES.slice(0, 8).map(r => [r.name, { id: `id-${r.key}`, name: r.name }]));
  guild.roles.cache = { find: (fn) => [...roleMap.values()].find(fn) || null };
  guild.channels.cache = { find: () => null };
  const ix = fakeInteraction(ctx, guild, { command: 'rewardadmin', sub: 'setup' });
  await rewards.handleRewardsCommand(ctx, ix);
  assert.equal(Object.keys(ctx.config.rewardRoleIds).length, 8);
  assert.match(textOf(ix.replies), /Still missing/);
  assert.match(textOf(ix.replies), /Mystery Box Holder/);
});
test('setup panel rewards pages stay within 5 component rows', () => {
  for (const page of ['rewards', 'rwd1', 'rwd2', 'rwd3', 'rwd4']) {
    const view = setupLib.buildPanel(setupLib.blankHomeConfig(), page);
    assert.ok(view.components.length <= 5, `${page}: ${view.components.length} rows`);
  }
  const parsed = setupLib.parseSetupCustomId('setup:rwd:voodoo-vip');
  assert.deepEqual(setupLib.patchForPick(parsed, '123'), { rewardRoleIds: { 'voodoo-vip': '123' } });
  const summary = setupLib.setupSummary(setupLib.blankHomeConfig());
  assert.match(summary, /Reward roles wired/);
});
test('backup export carries collections + audit', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const rec = ctx.store.user('u1');
  rewards.grantCard(rewards.ensureUserRewards(rec), rewards.findCard('queen', 'kb'));
  const ix = fakeInteraction(ctx, guild, { command: 'rewardadmin', sub: 'backup' });
  await rewards.handleRewardsCommand(ctx, ix);
  assert.equal(ix.replies[0].files.length, 1);
  assert.equal(ix.replies[0].ephemeral, true);
});

test('counting: first seen count is the baseline, never marked wrong', async () => {
  const rewards = require('../src/rewards');
  const store = { data: {}, save() {}, user: (id) => (store.data[id] ||= {}) };
  const ctx = { store, config: { countingChannelId: 'count-chan' }, bucksBridge: { adjust: async () => {} } };
  const reactions = [];
  const msg = (content) => ({ channelId: 'count-chan', content, author: { id: 'u1' }, member: null, guild: null,
    channel: { send: async () => {} }, react: async (e) => reactions.push(e) });
  await rewards.handleCountingMessage(ctx, msg('4,812'));
  assert.deepEqual(reactions, ['✅']);
  await rewards.handleCountingMessage(ctx, msg('4813'));
  assert.deepEqual(reactions, ['✅', '✅']);
  await rewards.handleCountingMessage(ctx, msg('4815')); // skip-ahead = right number, green
  assert.deepEqual(reactions, ['✅', '✅', '✅']);
});

test('counting: stale books right number gets green, repeat/backwards/far jump get NO reaction (never red X)', async () => {
  const rewards = require('../src/rewards');
  const store = { data: {}, save() {}, user: (id) => (store.data[id] ||= {}) };
  const ctx = { store, config: { countingChannelId: 'count-chan' }, bucksBridge: { adjust: async (r,a) => { r.swampBucks=(r.swampBucks||0)+a; } } };
  const st = rewards.ensureRewardsState(store.data);
  st.counting.current = 236; st.counting.totalCorrect = 50; // restored snapshot behind channel at 240
  const reactions = [];
  const msg = (content, id) => ({ id, channelId: 'count-chan', content, author: { id: 'u1' }, member: null, guild: null,
    channel: { send: async () => {} }, react: async (e) => reactions.push(e) });
  await rewards.handleCountingMessage(ctx, msg('241','m1')); // right number, books stale
  assert.deepEqual(reactions, ['✅']);
  assert.equal(st.counting.current, 241);
  await rewards.handleCountingMessage(ctx, msg('241','m2')); // repeat
  await rewards.handleCountingMessage(ctx, msg('240','m3')); // backwards
  await rewards.handleCountingMessage(ctx, msg('999999','m4')); // absurd far jump
  assert.deepEqual(reactions, ['✅'], 'wrong numbers: no reaction, no red X ever');
  assert.equal(st.counting.current, 241, 'wrong numbers never move/reset count');
  await rewards.handleCountingMessage(ctx, msg('242','m5'));
  await rewards.handleCountingMessage(ctx, msg('242','m5')); // duplicate delivery
  assert.deepEqual(reactions, ['✅','✅'], 'duplicate not double-reacted');
  assert.equal(store.data.u1.swampBucks, 4, 'only two correct counts paid');
});

test('counting: sweep ensures purple first, removes own X + own green, adds purple to own-green counts only', async () => {
  const rewards = require('../src/rewards');
  const order = [];
  const removed = [];
  const reacted = [];
  const purple = { id: '111', name: 'purple_check' };
  const reaction = (id, emoji, own) => ({ me: own, emoji: { name: emoji },
    users: { cache: new Map(own ? [['bot1', {}]] : []),
      remove: async (uid) => removed.push([id, emoji, uid]) } });
  const mkMsg = (id, entries) => ({ id,
    reactions: { cache: new Map(entries.map(([key, emoji, own]) => [key, reaction(id, emoji, own)])) },
    react: async (e) => { order.push(`react:${id}`); reacted.push([id, e]); } });
  const msgs = new Map([
    ['a', mkMsg('a', [['❌', '❌', true], ['✅', '✅', true]])],          // own X + own green -> purple, both off
    ['b', mkMsg('b', [['✅', '✅', true]])],                              // own green only -> purple, green off
    ['c', mkMsg('c', [['❌', '❌', true]])],                              // own X only -> X off, no purple
    ['d', mkMsg('d', [['❌', '❌', false], ['✅', '✅', false]])],        // someone else's -> untouched
    ['e', mkMsg('e', [['✅', '✅', true], ['111', 'purple_check', true]])], // already purple -> green off, no re-react
  ]);
  let fetchLimit = null;
  const guild = { id: 'g-sweep', emojis: { cache: new Map(),
    fetch: async () => { order.push('ensure-emoji'); return new Map([[purple.id, purple]]); } } };
  const channel = { guild, messages: { fetch: async (o) => { order.push('fetch-messages'); fetchLimit = o.limit; return msgs; } } };
  const ctx = { config: { countingChannelId: 'count-chan' },
    client: { user: { id: 'bot1' }, channels: { fetch: async () => channel, cache: new Map() } } };
  assert.deepEqual(await rewards.sweepCountingXReactions(ctx),
    { scanned: 5, xRemoved: 2, greenRemoved: 3, purpleAdded: 2 });
  assert.equal(fetchLimit, 100);
  assert.ok(order.indexOf('ensure-emoji') < order.indexOf('fetch-messages'), 'purple_check ensured before sweeping');
  assert.deepEqual(reacted, [['a', purple], ['b', purple]], 'purple only where bot green was, never re-added');
  assert.deepEqual(removed, [
    ['a', '❌', 'bot1'], ['a', '✅', 'bot1'],
    ['b', '✅', 'bot1'],
    ['c', '❌', 'bot1'],
    ['e', '✅', 'bot1'],
  ], 'own X and own green only, nobody else touched');
  const noChan = { config: {}, client: { user: { id: 'bot1' }, channels: { fetch: async () => channel } } };
  assert.equal(await rewards.sweepCountingXReactions(noChan), null, 'unset channel: sweep nowhere, not marked done');
  // purple cannot be ensured (no guild): own X still stripped, own green KEPT, sweep pending
  const removed2 = [];
  const msg2 = { id: 'z', reactions: { cache: new Map([
    ['❌', { me: true, users: { remove: async (uid) => removed2.push(['❌', uid]) } }],
    ['✅', { me: true, users: { remove: async (uid) => removed2.push(['✅', uid]) } }],
  ]) }, react: async () => { throw new Error('must not react without purple'); } };
  const channel2 = { messages: { fetch: async () => new Map([['z', msg2]]) } };
  const ctx2 = { config: { countingChannelId: 'count-chan-nopurple' },
    client: { user: { id: 'bot1' }, channels: { fetch: async () => channel2, cache: new Map() } } };
  assert.equal(await rewards.sweepCountingXReactions(ctx2), null, 'no purple: not marked done, retries');
  assert.deepEqual(removed2, [['❌', 'bot1']], 'X off, green kept until purple exists');
});

test('counting: X sweep retries until channel wired (boot before books import), then no-ops; force re-runs', async () => {
  const rewards = require('../src/rewards');
  const removed = [];
  const greenRemoved = [];
  const mkMsg = (id) => ({ id, reactions: { cache: new Map([
    ['❌', { me: true, users: { remove: async (uid) => removed.push([id, uid]) } }],
    ['✅', { me: false, users: { remove: async (uid) => greenRemoved.push([id, uid]) } }],
  ]) }, react: async () => { throw new Error('no own green: no purple'); } });
  let fetches = 0;
  let failFetch = true;
  const channel = { messages: { fetch: async () => { fetches += 1; return new Map([['x1', mkMsg('x1')]]); } } };
  const ctx = { config: {}, // wiped instance at boot: counting channel unset
    client: { user: { id: 'bot1' }, channels: {
      fetch: async () => { if (failFetch) throw new Error('not ready'); return channel; },
      cache: new Map(),
    } } };
  assert.equal(await rewards.maybeSweepCountingX(ctx), false, 'unwired: no sweep, stays pending');
  ctx.config.countingChannelId = 'count-chan-retry'; // books import wires it
  assert.equal(await rewards.maybeSweepCountingX(ctx), false, 'fetch failing: stays pending');
  assert.deepEqual(removed, []);
  failFetch = false;
  assert.equal(await rewards.maybeSweepCountingX(ctx), true, 'next tick sweeps');
  assert.deepEqual(removed, [['x1', 'bot1']], 'own X removed');
  assert.deepEqual(greenRemoved, [], "someone else's green check untouched");
  const afterSuccess = fetches;
  assert.equal(await rewards.maybeSweepCountingX(ctx), false, 'already swept: tick no-ops');
  assert.equal(fetches, afterSuccess, 'no refetch once swept');
  assert.equal(await rewards.maybeSweepCountingX(ctx, { force: true }), true, 'post-import force re-runs');
  assert.equal(fetches, afterSuccess + 1);
});

test('counting: purple check custom emoji when guild has one, green ✅ otherwise, never red X', async () => {
  const rewards = require('../src/rewards');
  const purple = { id: '111', name: 'purple_check' };
  const decoys = [
    { id: '222', name: 'purple_heart' },   // purple, no check
    { id: '333', name: 'green_check' },    // check, no purple
    { id: '444', name: 'checkmark' },
  ];
  const mkCtx = () => {
    const store = { data: {}, save() {}, user: (id) => (store.data[id] ||= {}) };
    return { store, config: { countingChannelId: 'count-chan' }, bucksBridge: { adjust: async () => {} } };
  };
  const mkMsg = (guild, reactions, failFirst) => ({
    channelId: 'count-chan', content: '1', author: { id: 'u1' }, member: null, guild,
    channel: { send: async () => {} },
    react: async (e) => { if (failFirst && e !== '✅') throw new Error('missing perms'); reactions.push(e); },
  });
  // guild has a purple check in cache: that exact emoji, not ✅
  let reactions = [];
  const guildWith = { id: 'g-purple', emojis: { cache: new Map([...decoys, purple].map(e => [e.id, e])) } };
  await rewards.handleCountingMessage(mkCtx(), mkMsg(guildWith, reactions));
  assert.deepEqual(reactions, [purple], 'purple check custom emoji used');
  // name variants match too
  for (const name of ['PurpleCheckmark', 'check_purple', 'PURPLE-CHECK-MARK']) {
    const e = { id: '999', name };
    const g = { id: `g-${name}`, emojis: { cache: new Map([[e.id, e]]) } };
    assert.equal(await rewards.countingCheckEmoji({ guild: g }), e, name);
  }
  // only decoys / no emojis / no guild: green ✅ fallback
  reactions = [];
  const guildDecoys = { id: 'g-decoys', emojis: { cache: new Map(decoys.map(e => [e.id, e])) } };
  await rewards.handleCountingMessage(mkCtx(), mkMsg(guildDecoys, reactions));
  assert.deepEqual(reactions, ['✅'], 'no purple check emoji: green fallback');
  assert.equal(await rewards.countingCheckEmoji({ guild: null }), '✅');
  assert.equal(await rewards.countingCheckEmoji({}), '✅');
  // empty cache + ensure fetch finds/creates it via ctx
  const guildFetch = { id: 'g-fetch', emojis: { cache: new Map(), fetch: async () => new Map([[purple.id, purple]]) } };
  assert.equal(await rewards.countingCheckEmoji({ guild: guildFetch }, { config: {} }), purple, 'ensured via fetch when cache empty');
  // custom react fails (perms): falls back to green, still no X
  reactions = [];
  await rewards.handleCountingMessage(mkCtx(), mkMsg(guildWith, reactions, true));
  assert.deepEqual(reactions, ['✅'], 'custom emoji react failure falls back to green');
  assert.ok(!reactions.includes('❌'));
});
test('counting: purple_check emoji ensured (created from asset), no-perm logs only, asset is 128px', async () => {
  const fs = require('fs');
  const rewards = require('../src/rewards');
  // asset exists, PNG, 128x128
  const buf = fs.readFileSync(rewards.PURPLE_CHECK_ASSET);
  assert.equal(buf.subarray(1, 4).toString(), 'PNG');
  assert.equal(buf.readUInt32BE(16), 128, 'asset width 128');
  assert.equal(buf.readUInt32BE(20), 128, 'asset height 128');
  assert.equal(rewards.PURPLE_CHECK_NAME, 'purple_check');
  const ctx = { config: {}, client: null };
  // missing + Manage Expressions: created once from the bundled asset
  const created = [];
  const guildCreate = {
    id: 'g-create',
    members: { me: { permissions: { has: () => true } } },
    emojis: {
      cache: new Map(),
      fetch: async () => new Map(),
      create: async (opts) => { created.push(opts); const e = { id: '555', name: opts.name }; guildCreate.emojis.cache.set(e.id, e); return e; },
    },
  };
  const emoji = await rewards.ensurePurpleCheckEmoji(ctx, guildCreate, { force: true });
  assert.equal(emoji.name, 'purple_check');
  assert.equal(created.length, 1, 'created exactly once');
  assert.equal(created[0].name, 'purple_check');
  assert.ok(String(created[0].attachment).endsWith('assets/counting/purple-check.png'.replace(/\//g, require('path').sep)), 'created from bundled asset');
  // already exists: no second create
  assert.equal(await rewards.ensurePurpleCheckEmoji(ctx, guildCreate, { force: true }), emoji);
  assert.equal(created.length, 1, 'existing purple_check adopted, not recreated');
  // counting reacts with the ensured purple check, not green, never X
  const reactions = [];
  const store = { data: {}, save() {}, user: (id) => (store.data[id] ||= {}) };
  const cctx = { store, config: { countingChannelId: 'count-chan' }, bucksBridge: { adjust: async () => {} } };
  await rewards.handleCountingMessage(cctx, {
    channelId: 'count-chan', content: '1', author: { id: 'u9' }, member: null, guild: guildCreate,
    channel: { send: async () => {} }, react: async (e) => reactions.push(e),
  });
  assert.deepEqual(reactions, [emoji], 'count reacts purple_check instead of green');
  // no Manage Expressions: no create attempt, null (log only), green fallback
  let createTried = false;
  const guildNoPerm = {
    id: 'g-noperm',
    members: { me: { permissions: { has: () => false } } },
    emojis: { cache: new Map(), fetch: async () => new Map(), create: async () => { createTried = true; } },
  };
  assert.equal(await rewards.ensurePurpleCheckEmoji(ctx, guildNoPerm, { force: true }), null);
  assert.equal(createTried, false, 'no create without Manage Expressions');
  assert.equal(await rewards.countingCheckEmoji({ guild: guildNoPerm }, ctx), '✅', 'green fallback, never X');
  // create throws (e.g. emoji slots full): null, throttled, no throw
  let attempts = 0;
  const guildFull = {
    id: 'g-full',
    members: { me: { permissions: { has: () => true } } },
    emojis: { cache: new Map(), fetch: async () => new Map(), create: async () => { attempts += 1; throw new Error('Maximum number of emojis reached'); } },
  };
  assert.equal(await rewards.ensurePurpleCheckEmoji(ctx, guildFull, { force: true }), null);
  assert.equal(await rewards.ensurePurpleCheckEmoji(ctx, guildFull), null, 'failure throttled on periodic tick');
  assert.equal(attempts, 1, 'no create spam');
  // periodic ensure resolves guild from ctx client cache
  const guildTick = {
    id: 'g-tick',
    members: { me: { permissions: { has: () => true } } },
    emojis: { cache: new Map([['777', { id: '777', name: 'purple_check' }]]) },
  };
  const tickCtx = { config: { guildId: 'g-tick' }, client: { guilds: { cache: new Map([['g-tick', guildTick]]) } } };
  assert.equal((await rewards.maybeEnsurePurpleCheckEmoji(tickCtx)).id, '777');
});

