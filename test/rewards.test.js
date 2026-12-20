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
  await rewards.handleCountingMessage(ctx, msg('4815')); // skip-ahead = right number, green check
  assert.deepEqual(reactions, ['✅', '✅', '✅']);
});

test('counting: stale books right number gets green check, repeat/backwards/far jump get NO reaction (never red X)', async () => {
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

test('counting: restarted count judged by visible channel sequence (books ahead at 430, channel 17 -> 18)', async () => {
  const rewards = require('../src/rewards');
  const store = { data: {}, save() {}, user: (id) => (store.data[id] ||= {}) };
  const paid = [];
  const ctx = { store, config: { countingChannelId: 'count-chan-restart' },
    bucksBridge: { adjust: async (r, a) => { paid.push(a); r.swampBucks = (r.swampBucks || 0) + a; } } };
  const st = rewards.ensureRewardsState(store.data);
  st.counting.current = 430; st.counting.totalCorrect = 430; st.counting.highest = 430;
  const reactions = [];
  // Visible channel run restarted: ...14, 15, 16, 17 (newest last).
  const history = ['14', '15', '16', '17'].map((content, i) => ({
    id: String(1000 + i), content, createdTimestamp: (i + 1) * 1000,
  }));
  const channel = { send: async () => {},
    messages: { fetch: async () => new Map(history.map(m => [m.id, m])) } };
  const msg = (content, id) => ({ id, channelId: 'count-chan-restart', content,
    author: { id: 'u9' }, member: null, guild: null, channel,
    react: async (e) => reactions.push([content, e]) });
  await rewards.handleCountingMessage(ctx, msg('18', '2000'));
  assert.deepEqual(reactions, [['18', '✅']], 'King green check on restarted 18, never red X');
  assert.equal(st.counting.current, 18, 'resynced to the visible run');
  assert.equal(st.counting.highest, 430, 'record not lowered');
  assert.equal(paid.length, 1, 'Bucks paid as normal');
  // Repeat/backwards against the channel: no reaction, no pay.
  history.push({ id: '2000', content: '18', createdTimestamp: 5000 });
  await rewards.handleCountingMessage(ctx, msg('18', '2001')); // repeat of visible 18
  await rewards.handleCountingMessage(ctx, msg('17', '2002')); // backwards vs visible 18
  assert.deepEqual(reactions, [['18', '✅']], 'repeat/backwards vs channel: no reaction');
  assert.equal(paid.length, 1, 'repeat/backwards not paid');
  assert.equal(st.counting.current, 18, 'count not reset by wrong numbers');
  // Next in the visible run keeps working.
  await rewards.handleCountingMessage(ctx, msg('19', '2003'));
  assert.deepEqual(reactions, [['18', '✅'], ['19', '✅']]);
  assert.equal(st.counting.current, 19);
});

test('counting: sweep adds King green to correct counts, other green left, own blue + X off', async () => {
  const rewards = require('../src/rewards');
  const removed = []; const reacted = [];
  const reaction = (id, emoji, own) => ({ me: false, emoji: { name: emoji },
    users: { cache: new Map(),
      fetch: async () => new Map(own ? [['bot1', { id: 'bot1' }]] : [['otherbot', { id: 'otherbot' }]]),
      remove: async (uid) => removed.push([id, emoji, uid]) } });
  const mkMsg = (id, content, entries) => ({ id, content, createdTimestamp: Number(id) * 1000,
    reactions: { cache: new Map(entries.map(([key, emoji, own]) => [key, reaction(id, emoji, own)])) },
    react: async (e) => { reacted.push([id, e]); } });
  // counts 1..11 with the OTHER bot's green; King X on two; stale
  // King blue on two; 11 already has King's green.
  // No run limit: a green repeat and a green gap-jump also get King's green.
  // Chat with green and a plain number without green get none.
  const msgs = new Map();
  for (let n = 1; n <= 11; n++) {
    const es = [['✅', '✅', n === 11]]; // other bot green; 11 already King's too
    if (n === 7 || n === 8) es.push(['❌', '❌', true]);
    if (n === 5 || n === 11) es.push(['☑️', '☑️', true]); // King's stale blue
    msgs.set(String(n), mkMsg(String(n), String(n), es));
  }
  msgs.set('20', mkMsg('20', '3', [['✅', '✅', false]])); // repeat, green-checked
  msgs.set('21', mkMsg('21', '99', [['✅', '✅', false]])); // gap, green-checked
  msgs.set('22', mkMsg('22', '50', [])); // plain number, no green
  msgs.set('99', mkMsg('99', 'hello', [['✅', '✅', false]])); // chat, not a count
  let fetchLimit = null;
  const channel = { messages: { fetch: async (o) => { fetchLimit = o.limit; return msgs; } } };
  const ctx = { config: { countingChannelId: 'count-chan' },
    client: { user: { id: 'bot1' }, channels: { fetch: async () => channel, cache: new Map() } } };
  assert.deepEqual(await rewards.sweepCountingXReactions(ctx),
    { scanned: 15, xRemoved: 2, blueRemoved: 2, greenAdded: 12 });
  assert.equal(fetchLimit, 100);
  assert.deepEqual(reacted.map(r => r[0]),
    ['1','2','3','4','5','6','7','8','9','10','20','21'],
    'King green on every green plain-number count 1-10 + repeat/gap, 11 already his');
  assert.ok(reacted.every(([, e]) => e === '✅'));
  assert.deepEqual(removed, [['5', '☑️', 'bot1'], ['7', '❌', 'bot1'], ['8', '❌', 'bot1'], ['11', '☑️', 'bot1']], 'only King blue + X removed, other green untouched');
  const noChan = { config: {}, client: { user: { id: 'bot1' }, channels: { fetch: async () => channel } } };
  assert.equal(await rewards.sweepCountingXReactions(noChan), null, 'unset channel: sweep nowhere');
  // green react fails: sweep pending for retry, blue kept, other green untouched
  const msg2 = mkMsg('2', '2', [['✅', '✅', false], ['☑️', '☑️', true]]);
  msg2.react = async () => { throw new Error('missing perms'); };
  const channel2 = { messages: { fetch: async () => new Map([['2', msg2]]) } };
  const ctx2 = { config: { countingChannelId: 'count-chan-greenfail' },
    client: { user: { id: 'bot1' }, channels: { fetch: async () => channel2, cache: new Map() } } };
  assert.equal(await rewards.sweepCountingXReactions(ctx2), null, 'green react failed: retries');
  assert.deepEqual(removed.filter(r => r[1] === '☑️' && r[0] === '2'), [], 'blue kept until green lands');
  assert.deepEqual(removed.filter(r => r[1] === '✅'), [], 'green never removed');
});

test('counting: X sweep retries until channel wired (boot before books import), then no-ops; force re-runs', async () => {
  const rewards = require('../src/rewards');
  const removed = [];
  const greenRemoved = [];
  const mkMsg = (id) => ({ id, reactions: { cache: new Map([
    ['❌', { me: true, users: { remove: async (uid) => removed.push([id, uid]) } }],
    ['✅', { me: false, users: { remove: async (uid) => greenRemoved.push([id, uid]) } }],
  ]) }, react: async () => { throw new Error('not a plain-number count: no green add'); } });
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

test('counting: green check ✅ always, no custom emoji created, never red X', async () => {
  const rewards = require('../src/rewards');
  assert.equal(rewards.COUNTING_CHECK, '✅');
  assert.equal(rewards.countingCheckEmoji(), '✅');
  assert.equal(rewards.countingCheckEmoji({ guild: null }), '✅');
  assert.equal(rewards.ensurePurpleCheckEmoji, undefined, 'no custom emoji creation path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'rewards.js'), 'utf8');
  const indexSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.ok(!/emojis\.create|purple_check|maybeEnsurePurple/.test(src + indexSrc), 'no custom emoji ensure/create anywhere');
  // even with a purple custom emoji in the guild: green check, create never called
  let createCalled = false;
  const guild = { id: 'g-blue', emojis: {
    cache: new Map([['111', { id: '111', name: 'purple_check' }]]),
    create: async () => { createCalled = true; },
  } };
  const store = { data: {}, save() {}, user: (id) => (store.data[id] ||= {}) };
  const ctx = { store, config: { countingChannelId: 'count-chan' }, bucksBridge: { adjust: async () => {} } };
  const reactions = [];
  await rewards.handleCountingMessage(ctx, {
    channelId: 'count-chan', content: '1', author: { id: 'u1' }, member: null, guild,
    channel: { send: async () => {} }, react: async (e) => reactions.push(e),
  });
  assert.deepEqual(reactions, ['✅'], 'future counts get King green check, not blue/purple');
  assert.equal(createCalled, false);
  assert.ok(!reactions.includes('❌'));
});
