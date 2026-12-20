'use strict';
/* Full panel audit: every pinned panel posts (fetch-first, cache-miss),
 * pins, edits in place on re-run, refuses unset/non-admin ephemerally,
 * and EVERY button/select/modal on each panel has a working handler
 * that replies privately (throne seat/portrait are public by design). */
const test = require('node:test');
const assert = require('node:assert/strict');
const pp = require('../src/panelpost');
const bm = require('../src/blackmarket');
const qb = require('../src/questboard');
const rb = require('../src/rewardsboard');
const throne = require('../src/throne');
const clan = require('../src/clan');
const boosterwall = require('../src/boosterwall');
const rewards = require('../src/rewards');
const quilt = require('../src/quilt');
const profile = require('../src/profilecard');

function channel(id) {
  const ch = { id, sends: [], pins: 0, edits: 0, msgs: new Map(),
    send: async (p) => { const m = { id: `${id}-m${ch.sends.length + 1}`, channelId: id,
      edit: async () => { ch.edits++; return m; },
      pin: async () => { ch.pins++; } };
      ch.sends.push(p); ch.msgs.set(m.id, m); return m; },
    messages: { fetch: async (mid) => ch.msgs.get(mid) || null,
      delete: async (mid) => { ch.msgs.delete(mid); } } };
  return ch;
}
const err = (code, message) => Object.assign(new Error(message), { code });
const guildOf = (ch) => ({ channels: { cache: new Map(),
  fetch: async (id) => { if (id !== ch.id) throw err(10003, 'Unknown Channel'); return ch; } },
  members: { fetch: async () => new Map(), cache: new Map() } });
function mkCtx(config = {}) {
  const users = {};
  return { store: { data: { users },
      user: (id) => users[id] || (users[id] = { xp: 5000, level: 10, swampBucks: 99999,
        inventory: {}, unlockedTitles: [], faction: 'kings-court' }),
      save() {} },
    config, isAdmin: true, isMod: true, isBooster: () => false,
    dispatched: [], dispatch: async function (fake) { this.dispatched.push([fake.commandName, fake.options.getSubcommand()]); } };
}
function ix(guild, over = {}) {
  return { guild, user: { id: 'u1', username: 'u1', displayAvatarURL: () => null },
    member: null, channelId: 'chan1', replies: [], modals: [], updates: [],
    reply: async function (p) { this.replies.push(p); return p; },
    update: async function (p) { this.updates.push(p); return p; },
    showModal: async function (m) { this.modals.push(m); return m; },
    deferReply: async function () {}, editReply: async function (p) { this.replies.push(p); return p; },
    options: { getSubcommand: () => 'panel', getChannel: () => null, getString: () => null,
      getInteger: () => null, getUser: () => null, getAttachment: () => null },
    isButton: () => true, isStringSelectMenu: () => false,
    isUserSelectMenu: () => false, isModalSubmit: () => false, ...over };
}
const btnIx = (customId, over = {}) => ix(null, { customId, ...over });
const selIx = (customId, values) => btnIx(customId, { values,
  isButton: () => false, isStringSelectMenu: () => true });
const userSelIx = (customId, values) => btnIx(customId, { values,
  isButton: () => false, isUserSelectMenu: () => true });
const modalIx = (customId, fields) => btnIx(customId, {
  isButton: () => false, isModalSubmit: () => true,
  fields: { getTextInputValue: (n) => fields[n] ?? '' } });
function assertPrivate(i, label) {
  const r = i.replies[i.replies.length - 1];
  assert.ok(r || i.modals.length || i.updates.length, `${label}: no reply/modal/update`);
  if (r && typeof r === 'object') {
    assert.equal(r.ephemeral, true, `${label}: reply not ephemeral`);
    assert.deepEqual(pp.validatePayload(r), [], `${label}: reply payload invalid`);
    const text = r.content || '';
    assert.doesNotMatch(text, /hiccuped|not wired/, `${label}: fallback reply: ${text}`);
  }
}

/* ---------- panel post / pin / edit-in-place / unset / non-admin ---------- */
const PANELS = [
  ['store', 'storeChannelId', (c, i) => bm.handleStorePanel(c, i)],
  ['quest', 'questChannelId', (c, i) => qb.handleQuestPanelCommand(c, i)],
  ['rewards', 'rewardsChannelId', (c, i) => rb.handleRewardsPanelCommand(c, i)],
  ['throne', 'throneChannelId', (c, i) => throne.handleThroneCommand(c, i)],
  ['clan', 'clanChannelId', (c, i) => clan.handleClanCommand(c, i)],
];
for (const [name, key, run] of PANELS) {
  test(`panel ${name}: cache-miss post+pin, re-run edits in place, unset/non-admin ephemeral`, async () => {
    const ch = channel(`${name}1`);
    const c = mkCtx({ [key]: ch.id });
    const i1 = ix(guildOf(ch));
    await run(c, i1);
    assert.equal(ch.sends.length, 1, `${name} sends`);
    assert.equal(ch.pins, 1, `${name} pins`);
    assert.deepEqual(pp.validatePayload(ch.sends[0]), [], `${name} payload`);
    assertPrivate(i1, `${name} post reply`);
    const i2 = ix(guildOf(ch));
    await run(c, i2);
    assert.equal(ch.sends.length, 1, `${name} re-run must not duplicate`);
    assert.equal(ch.edits, 1, `${name} re-run edits in place`);
    assertPrivate(i2, `${name} re-run reply`);
    // unset: ephemeral, posts nowhere
    const c2 = mkCtx({});
    const i3 = ix(guildOf(ch));
    await run(c2, i3);
    assert.equal(ch.sends.length, 1, `${name} unset posts nowhere`);
    assertPrivate(i3, `${name} unset reply`);
    // non-admin
    const c3 = mkCtx({ [key]: ch.id }); c3.isAdmin = false; c3.isMod = false;
    const i4 = ix(guildOf(ch));
    await run(c3, i4);
    assert.equal(ch.sends.length, 1, `${name} non-admin posts nowhere`);
    assertPrivate(i4, `${name} non-admin reply`);
  });
}

test('panel boosterwall: setup posts header, refresh edits, non-admin refused', async () => {
  const ch = channel('wall1');
  const c = mkCtx();
  const i = ix(guildOf(ch), { options: { getSubcommand: () => 'setup',
    getChannel: () => ch, getInteger: () => null } });
  await boosterwall.handleBoosterWall(c, i);
  assert.equal(ch.sends.length, 1);
  assert.deepEqual(pp.validatePayload(ch.sends[0]), []);
  const i2 = ix(guildOf(ch), { options: { getSubcommand: () => 'refresh',
    getChannel: () => null, getInteger: () => null } });
  await boosterwall.handleBoosterWall(c, i2);
  assert.equal(ch.sends.length, 1, 'refresh edits header, no duplicate');
  assert.equal(ch.edits, 1);
  const c2 = mkCtx(); c2.isAdmin = false;
  const i3 = ix(guildOf(ch), { options: { getSubcommand: () => 'setup',
    getChannel: () => ch, getInteger: () => null } });
  await boosterwall.handleBoosterWall(c2, i3);
  assert.equal(i3.replies[0].ephemeral, true);
});

test('panel showcase: publish posts+pins both, refresh edits; games pin edits', async () => {
  const ch = channel('rew1');
  const c = mkCtx({ rewardsChannelId: 'rew1', miniGamesChannelId: 'rew1' });
  const g = guildOf(ch);
  const r1 = await rewards.publishShowcases(c, g, 'rew1');
  assert.equal(r1.ok, true, r1.reason);
  assert.equal(ch.sends.length, 2); assert.equal(ch.pins, 2);
  ch.sends.forEach((p, n) => assert.deepEqual(pp.validatePayload(p), [], `showcase ${n}`));
  const r2 = await rewards.publishShowcases(c, g, 'rew1');
  assert.equal(r2.ok, true);
  assert.equal(ch.sends.length, 2, 'refresh edits in place');
  assert.equal(ch.edits, 2);
  // games pin via admin handler
  const gi = ix(g, { commandName: 'showcase',
    options: { getSubcommand: () => 'games', getChannel: () => null } });
  await rewards.handleRewardsCommand(c, gi);
  assert.equal(ch.sends.length, 3);
  const gi2 = ix(g, { commandName: 'showcase',
    options: { getSubcommand: () => 'games', getChannel: () => null } });
  await rewards.handleRewardsCommand(c, gi2);
  assert.equal(ch.sends.length, 3, 'games re-run edits in place');
});

test('mini-games ensure: posts+pins once, edits existing, deletes duplicates, idempotent', async () => {
  const mkMsg = (ch, id, title, pinned=false, authorId='bot1') => {
    const m = { id, channelId: ch.id, pinned, author: { id: authorId },
      embeds: [{ title }], deleted: false,
      edit: async (payload) => { ch.edits++; m.embeds = payload.embeds.map(e => e.data || e); return m; },
      pin: async () => { ch.pins++; m.pinned = true; },
      delete: async () => { m.deleted = true; ch.msgs.delete(id); } };
    ch.msgs.set(id, m); return m;
  };
  const richChannel = (id) => {
    const ch = channel(id);
    ch.messages.fetch = async (arg) => {
      if (arg && typeof arg === 'object') return new Map(ch.msgs);
      return ch.msgs.get(arg) || null;
    };
    ch.messages.fetchPinned = async () => new Map([...ch.msgs].filter(([, m]) => m.pinned));
    const origSend = ch.send;
    ch.send = async (p) => { const m = await origSend(p);
      m.author = { id: 'bot1' }; m.embeds = p.embeds.map(e => e.data || e);
      m.pinned = false; const pin = m.pin; m.pin = async () => { await pin(); m.pinned = true; };
      m.delete = async () => { ch.msgs.delete(m.id); };
      const edit = m.edit; m.edit = async (pl) => { await edit(pl); m.embeds = pl.embeds.map(e => e.data || e); return m; };
      return m; };
    return ch;
  };
  const guildBot = (ch) => { const g = guildOf(ch); g.members.me = { id: 'bot1' }; return g; };

  // none exists: post+pin exactly one, saved ids, second run edits only
  const ch = richChannel('mini1');
  const c = mkCtx({ miniGamesChannelId: 'mini1' });
  assert.equal(await rewards.ensureMiniGamesShowcase(c, guildBot(ch)), true);
  assert.equal(ch.sends.length, 1); assert.equal(ch.pins, 1);
  const st = rewards.ensureRewardsState(c.store.data);
  assert.equal(st.showcase.gamesChannelId, 'mini1');
  assert.ok(st.showcase.gamesMessageId);
  assert.match(ch.sends[0].embeds[0].data.description, /The Bayou Aftertaste/);
  assert.equal(await rewards.ensureMiniGamesShowcase(c, guildBot(ch)), true);
  assert.equal(ch.sends.length, 1, 'idempotent: no second post');

  // existing old pin + duplicate + other-bot lookalike: edit keeper, delete dup only
  const ch2 = richChannel('mini2');
  const keeper = mkMsg(ch2, 'k1', '🎮 THE SWAMP Mini Games', true);
  const dup = mkMsg(ch2, 'd1', '🎮 THE SWAMP Mini Games');
  const other = mkMsg(ch2, 'o1', '🎮 THE SWAMP Mini Games', false, 'someone-else');
  const c2 = mkCtx({ miniGamesChannelId: 'mini2' });
  assert.equal(await rewards.ensureMiniGamesShowcase(c2, guildBot(ch2)), true);
  assert.equal(ch2.sends.length, 0, 'no new post when one exists');
  assert.match(keeper.embeds[0].description, /\/playbayouaftertaste/);
  assert.equal(dup.deleted, true, 'bot duplicate deleted');
  assert.equal(other.deleted, false, 'other author untouched');
  assert.equal(rewards.ensureRewardsState(c2.store.data).showcase.gamesMessageId, 'k1');

  // unset channel: posts nowhere
  const ch3 = richChannel('mini3');
  assert.equal(await rewards.ensureMiniGamesShowcase(mkCtx({}), guildBot(ch3)), false);
  assert.equal(ch3.sends.length, 0);
});

test('panel quilt: start posts+pins, re-start edits, payload valid, buttons work', async () => {
  const ch = channel('art1');
  const c = mkCtx();
  const g = guildOf(ch);
  const i = ix(g, { channelId: 'art1',
    options: { getSubcommand: () => 'start', getString: () => null, getAttachment: () => null } });
  await quilt.handleQuiltCommand(c, i);
  assert.equal(ch.sends.length, 1); assert.equal(ch.pins, 1);
  assert.deepEqual(pp.validatePayload(ch.sends[0]), []);
  assertPrivate(i, 'quilt start reply');
  const i2 = ix(g, { channelId: 'art1',
    options: { getSubcommand: () => 'start', getString: () => null, getAttachment: () => null } });
  await quilt.handleQuiltCommand(c, i2);
  assert.equal(ch.sends.length, 1, 'quilt re-start edits in place');
  assert.equal(ch.edits, 1);
  for (const id of ['quilt:add', 'quilt:flat']) {
    const b = btnIx(id, { channelId: 'art1' });
    await quilt.handleQuiltComponent(c, b);
    assertPrivate(b, id);
  }
  const s = selIx('quilt:square', ['A1']); s.channelId = 'art1';
  await quilt.handleQuiltComponent(c, s);
  assert.equal(s.updates.length, 1);
  const t = selIx('quilt:thread', ['hot-pink']); t.channelId = 'art1';
  await quilt.handleQuiltComponent(c, t);
  assert.equal(t.updates.length, 1);
});

test('panel profile: button pages valid, every id parses to a route', () => {
  for (const owner of [true, false]) for (let pg = 1; pg <= 3; pg++) {
    const rows = profile.buildProfileButtons('u1', owner, pg, { likes: [] });
    assert.deepEqual(pp.validatePayload({ components: rows }), [], `profile p${pg}`);
    for (const id of pp.collectCustomIds({ components: rows }))
      assert.ok(profile.parseCustomId(id), `unrouted profile id ${id}`);
  }
  for (const id of [profile.wallNoteId('u1'), profile.wallListId('u1'),
    profile.wallSubmitId('u1'), profile.saveId('u1'),
    ...['preset', 'pet', 'bio', 'badges'].map(f => profile.layoutId(f, 'u1'))])
    assert.ok(profile.parseCustomId(id), `unrouted ${id}`);
  const prof = profile.ensureProfile({});
  assert.deepEqual(pp.validatePayload({ components: profile.buildLayoutControls('u1', prof.layout) }), []);
});

/* ---------- every button handler smoke ---------- */
test('store: every panel button + select + modal handled privately', async () => {
  const ids = pp.collectCustomIds(bm.panelPayload());
  assert.ok(ids.length >= 15);
  for (const id of ids) {
    const c = mkCtx(); const i = btnIx(id);
    await bm.handleMarketComponent(c, i);
    assertPrivate(i, id);
  }
  for (const [id, vals] of [['bm:sel:dept', ['royal']],
    ['bm:sel:product', [bm.CATALOG[0].id]], ['bm:sel:giftitem', [bm.CATALOG[0].id]]]) {
    const c = mkCtx(); const i = selIx(id, vals);
    await bm.handleMarketComponent(c, i);
    assertPrivate(i, id);
  }
  const c = mkCtx(); c.store.user('u1').market = undefined;
  const gift = userSelIx('bm:sel:giftwho', ['u2']);
  await bm.handleMarketComponent(c, gift); assertPrivate(gift, 'bm giftwho');
  const modal = modalIx('bm:modal:redeem', { code: 'NOPE' });
  await bm.handleMarketComponent(mkCtx(), modal); assertPrivate(modal, 'bm redeem modal');
  // preview buttons: buy / wish / dept (insufficient-funds path is private too)
  const prev = bm.previewPayload(bm.CATALOG[0], { swampBucks: 0, inventory: {}, unlockedTitles: [] });
  for (const id of pp.collectCustomIds(prev)) {
    const i = btnIx(id);
    await bm.handleMarketComponent(mkCtx(), i);
    assertPrivate(i, `preview ${id}`);
  }
});

test('quest board: every button dispatches or replies privately', async () => {
  for (const [id] of qb.ACTIONS) {
    const c = mkCtx(); const i = btnIx(`questboard:${id}`);
    await qb.handleQuestBoardComponent(c, i);
    if (qb.DISPATCH[id]) assert.deepEqual(c.dispatched, [qb.DISPATCH[id]], id);
    else assertPrivate(i, `questboard:${id}`);
  }
  for (const [menu, subs] of Object.entries(qb.SUBMENUS))
    for (const [cmd, sub] of subs) {
      const c = mkCtx(); const i = btnIx(`questboard:sub:${cmd}:${sub}`);
      await qb.handleQuestBoardComponent(c, i);
      assert.deepEqual(c.dispatched, [[cmd, sub]], `${menu} ${cmd} ${sub}`);
    }
  const who = userSelIx('questboard:givexp-who', ['u2']);
  await qb.handleQuestBoardComponent(mkCtx(), who);
  assert.equal(who.modals.length, 1);
  assert.deepEqual(pp.validatePayload(who.modals[0]), []);
  const c = mkCtx();
  const modal = modalIx('questboard:givexp:u2', { amount: '50' });
  modal.guild = { members: { fetch: async () => null } };
  await qb.handleQuestBoardComponent(c, modal);
  assert.deepEqual(c.dispatched, [['givexp', null]]);
});

test('rewards board: every button dispatches or replies privately', async () => {
  for (const [id] of rb.ACTIONS) {
    const c = mkCtx(); const i = btnIx(`rewardsboard:${id}`);
    await rb.handleRewardsBoardComponent(c, i);
    if (rb.DIRECT[id]) assert.deepEqual(c.dispatched, [rb.DIRECT[id]], id);
    else assertPrivate(i, `rewardsboard:${id}`);
  }
  for (const subs of Object.values(rb.SUBMENUS))
    for (const [cmd, sub] of subs) {
      const c = mkCtx();
      await rb.handleRewardsBoardComponent(c, btnIx(`rewardsboard:sub:${cmd}:${sub}`));
      assert.deepEqual(c.dispatched, [[cmd, sub]], `${cmd} ${sub}`);
    }
  for (const [v] of rb.CAROUSELS) {
    const c = mkCtx();
    await rb.handleRewardsBoardComponent(c, btnIx(`rewardsboard:carousel:${v}`));
    assert.deepEqual(c.dispatched, [['carousel', 'open']], v);
  }
  for (const id of ['rewardsboard:wishlist-add', 'rewardsboard:wishlist-remove',
    'rewardsboard:gift', 'rewardsboard:trade-offer']) {
    const i = btnIx(id);
    await rb.handleRewardsBoardComponent(mkCtx(), i);
    assertPrivate(i, id);
  }
  for (const id of ['rewardsboard:gift-who', 'rewardsboard:trade-who']) {
    const i = userSelIx(id, ['u2']);
    await rb.handleRewardsBoardComponent(mkCtx(), i);
    assert.equal(i.modals.length, 1, id);
  }
  for (const [id, want] of [['rewardsboard:wishlist-add', ['wishlist', 'add']],
    ['rewardsboard:wishlist-remove', ['wishlist', 'remove']],
    ['rewardsboard:gift:u2', ['gift', 'card']],
    ['rewardsboard:trade-offer:u2', ['trade', 'offer']]]) {
    const c = mkCtx();
    const i = modalIx(id, { item: 'queen:kb' });
    i.guild = { members: { fetch: async () => null } };
    await rb.handleRewardsBoardComponent(c, i);
    assert.deepEqual(c.dispatched, [want], id);
  }
});

test('throne: every panel button + select + modal handled', async () => {
  const ids = pp.collectCustomIds(throne.panelPayload(mkCtx()));
  assert.equal(ids.length, 14);
  for (const id of ids) {
    const c = mkCtx(); const i = btnIx(id);
    await throne.handleThroneComponent(c, i);
    const r = i.replies[i.replies.length - 1];
    assert.ok(r || i.modals.length, `${id}: no reply`);
    if (r) {
      assert.deepEqual(pp.validatePayload(r), [], `${id} payload`);
      if (!['throne:seat', 'throne:portrait'].includes(id))
        assert.equal(r.ephemeral, true, `${id} not ephemeral`);
    }
  }
  // mythrone sub-button + selects + modals
  const plaqueBtn = btnIx('throne:plaque');
  await throne.handleThroneComponent(mkCtx(), plaqueBtn);
  assert.equal(plaqueBtn.modals.length, 1);
  for (const [id, vals] of [['throne:sel:drink', [throne.DRINKS[0]]],
    ['throne:sel:company', ['KB']], ['throne:sel:companion', ['baby-gator']],
    ['throne:sel:style', ['royal']], ['throne:sel:decorate', ['candle-cluster']],
    ['throne:sel:giftitem', ['candle-cluster']]]) {
    const i = selIx(id, vals);
    await throne.handleThroneComponent(mkCtx(), i);
    assertPrivate(i, id);
  }
  const c = mkCtx();
  const who = userSelIx('throne:sel:giftwho', ['u2']);
  who.guild = guildOf(channel('throne1'));
  await throne.handleThroneComponent(c, who);
  assertPrivate(who, 'throne giftwho (no pending gift)');
  for (const [id, fields] of [['throne:modal:mark', { mark: 'hi' }],
    ['throne:modal:plaque', { plaque: 'KING' }]]) {
    const i = modalIx(id, fields);
    i.guild = guildOf(channel('throne1'));
    await throne.handleThroneComponent(mkCtx({ throneChannelId: 'throne1' }), i);
    assertPrivate(i, id);
  }
});

test('clan: every panel button + play choices handled privately', async () => {
  const c0 = mkCtx();
  const ids = pp.collectCustomIds(clan.panelPayload(c0));
  assert.ok(ids.includes('clan:factions'), 'factions leaderboard button on panel');
  for (const id of ids) {
    const c = mkCtx(); c.store.user('u1');
    const i = btnIx(id);
    i.guild = guildOf(channel('clan1'));
    await clan.handleClanComponent(c, i);
    assertPrivate(i, id);
  }
  for (const id of pp.collectCustomIds(clan.playPayload(mkCtx()))) {
    const c = mkCtx(); c.store.user('u1');
    const i = btnIx(id);
    await clan.handleClanComponent(c, i);
    assertPrivate(i, id);
  }
  const f = btnIx('clan:factions');
  await clan.handleClanComponent(mkCtx(), f);
  assert.match(f.replies[0].embeds[0].data.title, /FACTIONS LEADERBOARD/);
});

test('showcase buttons: every collection button handled privately', async () => {
  for (const id of ['queens', 'dolls', 'boxes', 'missing', 'rare', 'trade',
    'leaderboard', 'savecards']) {
    const c = mkCtx(); const i = btnIx(`rewards:${id}`);
    const ok = await rewards.handleComponent(c, i);
    assert.equal(ok, true, id);
    assertPrivate(i, `rewards:${id}`);
  }
});

test('edit failure (not gone) never duplicates the panel', async () => {
  const ch = channel('store9');
  const c = mkCtx({ storeChannelId: 'store9' });
  await bm.handleStorePanel(c, ix(guildOf(ch)));
  assert.equal(ch.sends.length, 1);
  const msg = [...ch.msgs.values()][0];
  msg.edit = async () => { throw err(50013, 'Missing Permissions'); };
  const i = ix(guildOf(ch));
  await bm.handleStorePanel(c, i);
  assert.equal(ch.sends.length, 1, 'no duplicate post on edit failure');
  assert.match(i.replies[0].content, /Could not refresh.*missing permissions/);
  // gone message (10008) does repost
  msg.edit = async () => { throw err(10008, 'Unknown Message'); };
  await bm.handleStorePanel(c, ix(guildOf(ch)));
  assert.equal(ch.sends.length, 2, 'deleted panel reposts');
});

test('config read live: channel pick change takes effect without restart', async () => {
  const a = channel('questA'); const b = channel('questB');
  const guild = { channels: { cache: new Map(),
    fetch: async (id) => ({ questA: a, questB: b }[id] || (() => { throw err(10003, 'Unknown Channel'); })()) },
    members: { fetch: async () => new Map(), cache: new Map() } };
  const c = mkCtx({ questChannelId: 'questA' });
  await qb.handleQuestPanelCommand(c, ix(guild));
  assert.equal(a.sends.length, 1);
  c.config.questChannelId = 'questB'; // setup pick / books import refresh
  await qb.handleQuestPanelCommand(c, ix(guild));
  assert.equal(b.sends.length, 1, 'posts to newly picked channel');
  assert.equal(a.sends.length, 1);
});

test('fakeCommand: defer+edit and reply+followUp never double-reply', async () => {
  const calls = [];
  const real = { user: { id: 'u1' }, member: null, guild: null, channelId: 'c',
    reply: async (p) => calls.push(['reply', p.ephemeral]),
    deferReply: async (p) => calls.push(['defer', p.ephemeral]),
    editReply: async () => calls.push(['edit']),
    followUp: async (p) => calls.push(['followUp', p.ephemeral]) };
  const f1 = qb.fakeCommand(real, 'daily', 'claim');
  await f1.deferReply({ ephemeral: true });
  assert.equal(f1.deferred, true);
  await f1.editReply('done');
  await f1.followUp('extra');
  assert.deepEqual(calls, [['defer', true], ['edit'], ['followUp', true]]);
  calls.length = 0;
  const f2 = qb.fakeCommand(real, 'daily', 'claim');
  await f2.reply('hi');
  await f2.reply('again');
  assert.deepEqual(calls, [['reply', true], ['followUp', true]]);
});

test('validator: select/field limits flagged', () => {
  const bad = { components: [{ components: [{ custom_id: 'x',
    placeholder: 'p'.repeat(151), options: [{ label: 'l'.repeat(101), value: 'v' }] }] }] };
  const problems = pp.validatePayload(bad).join(';');
  assert.match(problems, /placeholder/); assert.match(problems, /option label/);
  assert.match(pp.validatePayload({ embeds: [{ data: { fields: [{ name: 'n', value: 'v'.repeat(1025) }] } }] }).join(';'), /field value/);
});

test('clan turf + inventory buttons give real replies', async () => {
  for (const [id, re] of [['clan:turf', /Turf Wars/], ['clan:inventory', /Clan Inventory/]]) {
    const c = mkCtx(); c.store.user('u1');
    const i = btnIx(id);
    await clan.handleClanComponent(c, i);
    assert.match(i.replies[0].content, re);
    assert.equal(i.replies[0].ephemeral, true);
  }
});
