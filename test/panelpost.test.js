'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const pp = require('../src/panelpost');
const bm = require('../src/blackmarket');
const throne = require('../src/throne');
const clan = require('../src/clan');
const qb = require('../src/questboard');
const rb = require('../src/rewardsboard');
const setup = require('../src/setup');
const profile = require('../src/profilecard');
const carousel = require('../src/carousel');
const storefront = require('../src/storefront');
const rewards = require('../src/rewards');
const boosterwall = require('../src/boosterwall');

function channel(id, over = {}) {
  const ch = { id, sends: 0, pins: 0, msgs: new Map(),
    send: async (p) => { ch.sends++; const m = { id: `${id}-m${ch.sends}`, channelId: id,
      edit: async () => m, pin: async () => { ch.pins++; } }; ch.msgs.set(m.id, m); return m; },
    messages: { fetch: async (mid) => ch.msgs.get(mid) || null }, ...over };
  return ch;
}
const err = (code, message) => Object.assign(new Error(message), { code });
/* New channel: NOT in cache, only reachable via fetch. */
const cacheMissGuild = (ch) => ({ channels: {
  cache: new Map(),
  fetch: async (id) => { if (id !== ch.id) throw err(10003, 'Unknown Channel'); return ch; } } });
const ctx = (config) => ({ store: { data: { users: {} }, user: (id) => ({}), save() {} },
  config, isAdmin: true, isMod: true });
const ix = (guild) => ({ guild, user: { id: 'u1', username: 'u1' }, replies: [],
  reply: async function (p) { this.replies.push(p); return p; },
  options: { getSubcommand: () => 'panel' } });

test('cache-miss: store panel posts via fetch (new #swamp-black-market)', async () => {
  const ch = channel('store1');
  const c = ctx({ storeChannelId: 'store1' });
  const out = await bm.handleStorePanel(c, ix(cacheMissGuild(ch)));
  assert.equal(ch.sends, 1); assert.equal(ch.pins, 1);
  assert.match(out.content, /posted \+ pinned/);
});
test('cache-miss: throne, clan, quest panels post via fetch', async () => {
  const t = channel('throne1');
  const tc = ctx({ throneChannelId: 'throne1' });
  const tout = await throne.handleThroneCommand(tc, ix(cacheMissGuild(t)));
  assert.equal(t.sends, 1); assert.match(tout.content, /posted \+ pinned/);

  const cl = channel('clan1');
  const cc = ctx({ clanChannelId: 'clan1' }); cc.store.data.users = {};
  const cout = await clan.handleClanCommand(cc, { ...ix(cacheMissGuild(cl)),
    options: { getSubcommand: () => 'panel' } });
  assert.equal(cl.sends, 1); assert.match(cout.content, /posted \+ pinned/);

  const q = channel('quest1');
  const qc = ctx({ questChannelId: 'quest1' });
  const qix = ix(cacheMissGuild(q));
  await qb.handleQuestPanelCommand(qc, qix);
  assert.equal(q.sends, 1); assert.match(qix.replies[0].content, /posted \+ pinned/);
});
test('error surfacing: missing access / permissions / unknown channel in ephemeral reply', async () => {
  for (const [code, msg, re] of [
    [50001, 'Missing Access', /missing access/],
    [50013, 'Missing Permissions', /missing permissions.*Send Messages/],
    [10003, 'Unknown Channel', /unknown channel.*re-pick/],
  ]) {
    const guild = { channels: { cache: new Map(), fetch: async () => { throw err(code, msg); } } };
    const out = await bm.handleStorePanel(ctx({ storeChannelId: 'x' }), ix(guild));
    assert.match(out.content, /Could not post in the set Swamp Store channel:/);
    assert.match(out.content, re);
    assert.equal(out.ephemeral, true);
  }
  // send-time permission failure also surfaces, not swallowed
  const ch = channel('store2', { send: async () => { throw err(50013, 'Missing Permissions'); } });
  const out = await bm.handleStorePanel(ctx({ storeChannelId: 'store2' }), ix(cacheMissGuild(ch)));
  assert.match(out.content, /missing permissions/);
});
test('fetch fails but cache has channel: falls back to cache', async () => {
  const ch = channel('store3');
  const guild = { channels: { cache: new Map([['store3', ch]]),
    fetch: async () => { throw err(50001, 'Missing Access'); } } };
  const r = await pp.postPanel(guild, 'store3', { content: 'hi' }, 'test');
  assert.ok(r.msg); assert.equal(ch.sends, 1);
});
test('payload limits validated before send', async () => {
  assert.deepEqual(pp.validatePayload(bm.panelPayload()), []);
  assert.deepEqual(pp.validatePayload(qb.panelPayload()), []);
  assert.ok(pp.validatePayload({ content: 'x'.repeat(2001) }).length);
  assert.ok(pp.validatePayload({ components: Array(6).fill({ components: [] }) }).length);
  assert.ok(pp.validatePayload({ embeds: [{ data: { description: 'x'.repeat(4097) } }] }).length);
  const ch = channel('store4');
  const r = await pp.postPanel(cacheMissGuild(ch), 'store4', { content: 'x'.repeat(2001) }, 'test');
  assert.equal(r.msg, null); assert.match(r.error, /invalid payload/); assert.equal(ch.sends, 0);
});
test('describeError maps Discord codes', () => {
  assert.match(pp.describeError(err(50035, 'Invalid Form Body')), /invalid payload/);
  assert.match(pp.describeError(err(99999, 'Boom')), /Discord 99999: Boom/);
});

/* Duplicate custom_id audit: Discord 50035 COMPONENT_CUSTOM_ID_DUPLICATED
 * killed the store panel (bm:browse in MENU + dept row). Every panel /
 * board / submenu payload in src is built here and must carry unique
 * custom_ids; validatePayload must flag duplicates before send. */
const assertUnique = (name, payload) =>
  assert.deepEqual(pp.duplicateCustomIds(payload), [], `${name}: duplicate custom_ids`);
const captureIx = (customId) => ({ customId, user: { id: 'u1', username: 'u1' },
  member: null, guild: null, replies: [], modals: [],
  reply: async function (p) { this.replies.push(p); return p; },
  showModal: async function (m) { this.modals.push(m); return m; },
  isButton: () => true, isStringSelectMenu: () => false,
  isUserSelectMenu: () => false, isModalSubmit: () => false });
const boardCtx = () => { const users = {};
  return { store: { data: { users }, user: (id) => users[id] || (users[id] = { swampBucks: 9999, inventory: {}, unlockedTitles: [] }), save() {} },
    config: {}, isAdmin: true, isMod: true, dispatch: async () => {} }; };

test('duplicate custom_id: validator flags it, postPanel refuses before send', async () => {
  const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
  const row = () => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('bm:browse').setLabel('x').setStyle(ButtonStyle.Primary));
  const bad = { components: [row(), row()] };
  assert.deepEqual(pp.duplicateCustomIds(bad), ['bm:browse']);
  assert.match(pp.validatePayload(bad).join(';'), /duplicate custom_id "bm:browse"/);
  // plain-JSON components too
  assert.deepEqual(pp.duplicateCustomIds({ components: [{ type: 1, components: [
    { custom_id: 'a' }, { custom_id: 'a' }] }] }), ['a']);
  const ch = channel('store-dup');
  const r = await pp.postPanel(cacheMissGuild(ch), 'store-dup', bad, 'test');
  assert.equal(r.msg, null); assert.match(r.error, /duplicate custom_id/); assert.equal(ch.sends, 0);
});

test('store panel: bm:browse once, Flip Lighters picker, old bm:browse:all still handled', async () => {
  const payload = bm.panelPayload();
  assertUnique('store panel', payload);
  assert.deepEqual(pp.validatePayload(payload), []);
  const ids = pp.collectCustomIds(payload);
  assert.equal(ids.filter(id => id === 'bm:browse').length, 1);
  assert.ok(ids.includes('bm:fliplighters')); // lighter flips picker (5-row panel)
  assert.ok(!ids.includes('bm:browse:all'));
  for (const id of ['bm:browse', 'bm:browse:all']) {
    const c = boardCtx(); const i = captureIx(id);
    await bm.handleMarketComponent(c, i);
    assert.match(i.replies[0].embeds[0].data.title, /Browse THE SWAMP BLACK MARKET/);
    assertUnique(`store ${id} reply`, i.replies[0]);
  }
  const rec = { swampBucks: 9999, inventory: {}, unlockedTitles: [] };
  assertUnique('store browse', bm.browsePayload(rec));
  for (const d of bm.DEPARTMENTS)
    for (let pg = 0; pg < 3; pg++) assertUnique(`store dept ${d.id} p${pg}`, bm.deptPayload(d.id, rec, pg));
  assertUnique('store preview', bm.previewPayload(bm.CATALOG[0], rec));
  assertUnique('store preview gift', bm.previewPayload(bm.CATALOG[0], rec, 'u2'));
  for (const id of ['bm:deals', 'bm:new', 'bm:gift', 'bm:wishlist', 'bm:redeem']) {
    const c = boardCtx(); const i = captureIx(id);
    await bm.handleMarketComponent(c, i);
    assertUnique(`store ${id}`, i.replies[0]);
  }
});

test('every panel payload: unique custom_ids', async () => {
  const c = boardCtx();
  const panels = [
    ['quest board', qb.panelPayload()],
    ['rewards board', rb.panelPayload()],
    ['croc throne', throne.panelPayload(c)],
    ['clan panel', clan.panelPayload(c)],
    ['clan play', clan.playPayload(c)],
  ];
  for (const [name, payload] of panels) {
    assertUnique(name, payload);
    assert.deepEqual(pp.validatePayload(payload), [], `${name} payload problems`);
  }
  // setup: every page
  for (const page of setup.PANEL_PAGES) {
    const payload = setup.buildPanel({}, page.id);
    assertUnique(`setup ${page.id}`, payload);
    assert.deepEqual(pp.validatePayload(payload), [], `setup ${page.id} payload problems`);
  }
  // profile: every button page, owner + visitor, layout controls
  for (const owner of [true, false])
    for (let pg = 1; pg <= 3; pg++)
      assertUnique(`profile owner=${owner} p${pg}`,
        { components: profile.buildProfileButtons('u1', owner, pg, { likes: [] }) });
  const prof = profile.ensureProfile({});
  assertUnique('profile layout', { components: profile.buildLayoutControls('u1', prof.layout) });
  // carousel: every card in every collection (dog cards included)
  for (const key of Object.keys(carousel.COLLECTION_KEYS)) {
    const kind = carousel.COLLECTION_KEYS[key];
    const cards = kind === 'organ' ? rewards.ORGANS : kind === 'lighter' ? rewards.LIGHTERS : rewards.COLLECTIONS[kind].cards;
    for (let i = 0; i < cards.length; i++)
      assertUnique(`carousel ${key} ${i}`, carousel.carouselPayload(c, 'u1', key, i));
  }
  // old storefront pages
  const rec = { swampBucks: 9999, inventory: {} };
  for (const page of storefront.PAGES) assertUnique(`storefront ${page.id}`, storefront.buildStorefront(page.id, rec));
});

test('board submenus + throne selects: unique custom_ids', async () => {
  for (const id of Object.keys(qb.SUBMENUS).concat('give-xp')) {
    const i = captureIx(`questboard:${id}`);
    await qb.handleQuestBoardComponent(boardCtx(), i);
    assertUnique(`questboard ${id}`, i.replies[0]);
  }
  for (const id of Object.keys(rb.SUBMENUS).concat('carousel', 'gift')) {
    const i = captureIx(`rewardsboard:${id}`);
    await rb.handleRewardsBoardComponent(boardCtx(), i);
    assertUnique(`rewardsboard ${id}`, i.replies[0]);
  }
  for (const id of ['wishlist-add', 'wishlist-remove']) {
    const i = captureIx(`rewardsboard:${id}`);
    await rb.handleRewardsBoardComponent(boardCtx(), i);
    assertUnique(`rewardsboard ${id} modal`, i.modals[0]);
  }
  for (const action of ['drink', 'company', 'companion', 'styles', 'shop', 'decorate', 'gift', 'mythrone']) {
    const i = captureIx(`throne:${action}`);
    await throne.handleThroneComponent(boardCtx(), i);
    assertUnique(`throne ${action}`, i.replies[0]);
  }
  for (const action of ['mark', 'plaque']) {
    const i = captureIx(`throne:${action}`);
    await throne.handleThroneComponent(boardCtx(), i);
    assertUnique(`throne ${action} modal`, i.modals[0]);
  }
});

test('showcase + booster wall payloads: unique custom_ids', async () => {
  const sent = [];
  const ch = channel('rewards1', { send: async (p) => { sent.push(p);
    return { id: `m${sent.length}`, channelId: 'rewards1', pin: async () => {}, edit: async () => null }; } });
  const c = boardCtx(); c.config = { rewardsChannelId: 'rewards1' };
  const res = await rewards.publishShowcases(c, cacheMissGuild(ch), 'rewards1');
  assert.equal(res.ok, true); assert.equal(sent.length, 2);
  sent.forEach((p, i) => assertUnique(`showcase ${i}`, p));

  const wallSent = [];
  const wallCh = channel('wall1', { send: async (p) => { wallSent.push(p);
    return { id: 'header1', channelId: 'wall1', pin: async () => {}, edit: async () => null }; } });
  const wc = boardCtx(); wc.isBooster = () => false;
  wc.store.data.boosterWall = { channelId: 'wall1', headerMessageId: null, plaques: {} };
  const guild = { ...cacheMissGuild(wallCh),
    members: { fetch: async () => {}, cache: new Map() } };
  const wall = await boosterwall.syncWall(wc, guild);
  assert.equal(wall.ok, true);
  wallSent.forEach((p, i) => assertUnique(`booster wall ${i}`, p));
});
