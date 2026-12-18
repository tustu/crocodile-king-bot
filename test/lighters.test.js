'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const bm = require('../src/blackmarket');
const rewards = require('../src/rewards');
const carousel = require('../src/carousel');
const rb = require('../src/rewardsboard');

const EXPECTED = [
  ['mire-king', 'Mire King', 'SW • 001 / 003', false],
  ['glowshroom', 'Glowshroom', 'SW • 002 / 003', false],
  ['hex-stitch', 'Hex Stitch', 'SW • 003 / 003', false],
  ['what-you-doin', 'What You Doin?', 'SW-004', true],
  ['voodoo-rabbit', 'Voodoo Rabbit', 'SW-005', true],
  ['swamp-queens', 'Swamp Queens', 'SW-006', true],
];
function fakeStore() {
  return { data: { users: {} }, save() {},
    user(id) { if (!this.data.users[id]) this.data.users[id] = { userId: id, swampBucks: 50000 }; return this.data.users[id]; } };
}
const fakeCtx = (store) => ({ store, config: {}, isAdmin: true, isMod: true });
const ix = (customId, extra = {}) => ({ customId, user: { id: 'u1', username: 'Test' }, guild: null, member: null,
  isStringSelectMenu: () => false, isUserSelectMenu: () => false, isModalSubmit: () => false,
  reply: async (p) => p, update: async (p) => p, ...extra });
const allIds = (payload) => (payload.components || []).flatMap(r => r.components.map(b => b.data.custom_id));
const flipIds = (payload) => allIds(payload).filter(id => id.startsWith('bm:flip:lighter:'));
const allFlipIds = rewards.LIGHTERS.map(l => `bm:flip:lighter:${l.key}:back`);
const organFlipIds = rewards.ORGANS.map(o => `bm:flip:organ:${o.key}:back`);
function assertRowsOk(payload, label) {
  assert.ok((payload.components || []).length <= 5, `${label} rows`);
  assert.ok((payload.components || []).every(r => r.components.length <= 5), `${label} row width`);
  const ids = allIds(payload);
  assert.equal(new Set(ids).size, ids.length, `${label} no duplicate custom_ids`);
}

test('art + registry: 6 lighters exact names/numbers, front+back files', () => {
  assert.equal(rewards.LIGHTERS.length, 6);
  EXPECTED.forEach(([key, name, number, drawnBack], i) => {
    const l = rewards.LIGHTERS[i];
    assert.deepEqual([l.key, l.name, l.number, l.drawnBack, l.kind, l.collection],
      [key, name, number, drawnBack, 'lighter', 'Lighter Collection']);
    assert.equal(rewards.lighterById(`lighter-${key}`), l);
    for (const side of ['front', 'back']) {
      const f = path.join(__dirname, '..', 'assets', 'rewards', 'lighters', `${key}-${side}.jpg`);
      assert.ok(fs.existsSync(f) && fs.statSync(f).size > 10000, `${key}-${side}`);
    }
  });
});

test('denominator + mystery boxes untouched: 102, own bag, duplicates', () => {
  assert.equal(rewards.ALL_CARDS.length, 102);
  assert.ok(!rewards.ALL_CARDS.some(c => c.kind === 'lighter'));
  const u = rewards.ensureUserRewards({});
  for (const l of rewards.LIGHTERS) rewards.grantLighter(u, l);
  rewards.grantLighter(u, rewards.LIGHTERS[0]);
  const s = rewards.collectionStats(u);
  assert.equal(s.totalPossible, 102); assert.equal(s.total, 0); assert.equal(s.percent, 0);
  assert.equal(s.lighters, 6); assert.equal(s.lighterCopies, 7);
  assert.equal(u.lighters['mire-king'], 2);
  // rollCard pools never include lighters
  for (const kind of Object.keys(rewards.COLLECTIONS))
    assert.ok(!rewards.COLLECTIONS[kind].cards.some(c => c.kind === 'lighter'));
});

test('store: vault 1200 placeholder, giftable, new, preview flip first + number', async () => {
  const store = fakeStore(); const ctx = fakeCtx(store); const rec = store.user('u1');
  for (const [key, name, number] of EXPECTED) {
    const p = bm.productById(`lighter:${key}`);
    assert.ok(p && p.dept === 'vault' && p.price === 1200 && p.giftable && p.isNew, key);
    assert.ok(bm.byDept('vault').includes(p) && bm.newArrivals().includes(p), key);
    const prev = bm.previewPayload(p, rec);
    assert.deepEqual(prev.files.map(f => f.name), [`${key}-front.jpg`]);
    assert.ok(prev.embeds[0].data.description.includes(number), `${key} number`);
    assert.ok(prev.embeds[0].data.description.includes('Lighter Collection'), key);
    assert.equal(prev.components[0].components[0].data.custom_id, `bm:flip:lighter:${key}:back`, 'flip first');
    assert.ok(flipIds(bm.previewPayload(p, rec, 'u2')).includes(`bm:flip:lighter:${key}:back`), 'gift preview');
    const back = await bm.handleMarketComponent(ctx, ix(`bm:flip:lighter:${key}:back`));
    assert.deepEqual(back.files.map(f => f.name), [`${key}-back.jpg`]);
    assert.ok(flipIds(back).includes(`bm:flip:lighter:${key}:front`));
    const front = await bm.handleMarketComponent(ctx, ix(`bm:flip:lighter:${key}:front`));
    assert.deepEqual(front.files.map(f => f.name), [`${key}-front.jpg`]);
    const bought = await bm.handleMarketComponent(ctx, ix(`bm:buy:lighter:${key}`));
    assert.ok(flipIds(bought).includes(`bm:flip:lighter:${key}:back`), 'buy confirm flip');
    const r2 = await bm.purchase(ctx, ix('x'), p);
    assert.equal(r2.ok, true);
    assert.equal(store.data.users.u1.rewards.lighters[key], 2);
    assert.match(bm.inventoryText(rec), new RegExp(`${name.replace('?', '\\?')} ${number.replace(/[•/]/g, '.')} ×2`));
  }
});

test('carousel: Lighter Collection choice, inspect flip-still + 3D flip GIF', async () => {
  const store = fakeStore(); const ctx = fakeCtx(store);
  assert.equal(carousel.COLLECTION_KEYS.lighters, 'lighter');
  assert.deepEqual(carousel.parseCarouselId('carousel:flip:lighters:0:0'),
    { action: 'flip', collection: 'lighters', index: 0, flipped: false });
  const cmds = require('../src/rewards-commands');
  const json = JSON.stringify(cmds.buildRewardsCommands().map(c => c.toJSON()));
  assert.ok(json.includes('Lighter Collection') && json.includes('lighters'), 'slash choice');
  EXPECTED.forEach(([key, name, number], i) => {
    const p = carousel.carouselPayload(ctx, 'u1', 'lighters', i, false);
    assert.equal(p.card.key, key);
    assert.match(p.embeds[0].data.title, new RegExp(`Lighter Collection - ${i + 1}/6`));
    assert.equal(p.fileName, `${key}-front.jpg`);
    assert.ok(p.embeds[0].data.description.includes(name));
    assert.ok(p.embeds[0].data.description.includes(number));
  });
  for (let i = 0; i < 6; i++) {
    let last = null;
    const cap = (id) => ix(id, { reply: async (p) => { last = p; return p; },
      update: async (p) => { last = p; return p; } });
    await carousel.handleCarouselComponent(ctx, cap(`carousel:inspect:lighters:${i}:0`));
    assert.deepEqual(last.files.map(f => f.name), [`${EXPECTED[i][0]}-front.jpg`]);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flipstill:lighters:${i}:0`));
    assert.deepEqual(last.files.map(f => f.name), [`${EXPECTED[i][0]}-back.jpg`]);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flipstill:lighters:${i}:1`));
    assert.deepEqual(last.files.map(f => f.name), [`${EXPECTED[i][0]}-front.jpg`]);
    const lighter = rewards.LIGHTERS[i];
    const toBack = await carousel.flipGif(lighter, true);
    const toFront = await carousel.flipGif(lighter, false);
    assert.equal(toBack.subarray(0, 6).toString(), 'GIF89a');
    assert.equal(toFront.subarray(0, 6).toString(), 'GIF89a');
    assert.notDeepEqual(toFront, toBack);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flip:lighters:${i}:0`));
    assert.deepEqual(last.files.map(f => f.name), ['card-flip.gif']);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flip:lighters:${i}:1`));
    assert.deepEqual(last.files.map(f => f.name), ['card-flip.gif']);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:showcase:lighters:${i}:0`));
    assert.ok(last.content.includes('Lighter Collection'), 'showcase collection');
    assert.ok(last.components[0].components[0].data.custom_id.startsWith('carousel:flipstill:lighters:'), 'showcase flip');
    await carousel.handleCarouselComponent(ctx, cap(`carousel:sound:lighters:${i}:0`));
    assert.deepEqual(flipIds(last), [`bm:flip:lighter:${lighter.key}:back`], 'sound flip');
  }
});

test('flip buttons for EVERY lighter (organs kept) on every generic surface', async () => {
  const store = fakeStore(); const ctx = fakeCtx(store); const rec = store.user('u1');
  const panel = bm.panelPayload();
  assertRowsOk(panel, 'panel');
  assert.deepEqual(allIds(panel).filter(id => id.startsWith('bm:flip:organ:')).sort(), [...organFlipIds].sort(), 'panel organ flips kept');
  assert.ok(allIds(panel).includes('bm:fliplighters'), 'panel Flip Lighters picker');
  const picker = await bm.handleMarketComponent(ctx, ix('bm:fliplighters'));
  assert.deepEqual(flipIds(picker).sort(), [...allFlipIds].sort(), 'panel lighter flips');
  assertRowsOk(picker, 'picker');
  for (const [label, payload] of [['browse', bm.browsePayload(rec)], ['inventory', bm.inventoryPayload(rec)]]) {
    assert.deepEqual(flipIds(payload).sort(), [...allFlipIds].sort(), label);
    assertRowsOk(payload, label);
  }
  const vaultPages = Math.ceil(bm.byDept('vault').length / 25);
  const deptFlips = new Set();
  for (let pg = 0; pg < vaultPages; pg++) {
    const payload = bm.deptPayload('vault', rec, pg);
    assertRowsOk(payload, `vault p${pg}`);
    flipIds(payload).forEach(id => deptFlips.add(id));
  }
  assert.deepEqual([...deptFlips].sort(), [...allFlipIds].sort(), 'dept list');
  for (const id of ['bm:new', 'bm:gift']) {
    const p = await bm.handleMarketComponent(ctx, ix(id));
    assert.deepEqual(flipIds(p).sort(), [...allFlipIds].sort(), id);
    assertRowsOk(p, id);
  }
  const deals = await bm.handleMarketComponent(ctx, ix('bm:deals'));
  for (const d of bm.dailyDeals().filter(d => d.product.kind === 'lighter'))
    assert.ok(flipIds(deals).includes(`bm:flip:${d.product.id}:back`), 'deals flip');
  for (const l of rewards.LIGHTERS) await bm.handleMarketComponent(ctx, ix(`bm:wish:lighter:${l.key}`));
  assert.deepEqual(flipIds(await bm.handleMarketComponent(ctx, ix('bm:wishlist'))).sort(), [...allFlipIds].sort(), 'wishlist');
  for (const l of rewards.LIGHTERS) await bm.handleMarketComponent(ctx, ix(`bm:buy:lighter:${l.key}`));
  assert.deepEqual(flipIds(await bm.handleMarketComponent(ctx, ix('bm:history'))).sort(), [...allFlipIds].sort(), 'history');
  assert.deepEqual(flipIds(await bm.handleMarketComponent(ctx, ix('bm:inventory'))).sort(), [...allFlipIds].sort(), 'inventory handler');
  const col = await rewards.collectionPayload(ctx, null, { username: 'Test' }, rec, 'u1');
  assert.deepEqual(flipIds(col).sort(), [...allFlipIds].sort(), 'collection view');
  assertRowsOk(col, 'collection view');
  assert.match(col.embeds[0].data.description, /Lighter Collection: \*\*6\/6\*\*/);
  for (const sub of ['missing', 'duplicates', 'rare', 'stats', 'inventory', 'complete']) {
    let last = null;
    await rewards.handleRewardsCommand(ctx, ix('x', { commandName: 'collection',
      reply: async (p) => { last = p; return p; },
      options: { getSubcommand: () => sub, getUser: () => ({ id: 'u1', username: 'Test' }), getBoolean: () => null } }));
    if (sub !== 'complete') {
      assert.deepEqual(flipIds(last).sort(), [...allFlipIds].sort(), `collection ${sub}`);
      assertRowsOk(last, `collection ${sub}`);
    } else assert.match(last.content, /Lighter Collection - complete/);
    const text = last.content || (last.embeds && last.embeds[0].data.description) || '';
    if (['missing', 'stats', 'inventory'].includes(sub)) assert.match(text, /Lighter Collection/, sub);
  }
  for (const l of rewards.LIGHTERS) {
    assert.deepEqual(flipIds(rewards.cardEmbed(l, 1, 'front')), [`bm:flip:lighter:${l.key}:back`]);
    assert.deepEqual(flipIds(rewards.cardEmbed(l, 1, 'back')), [`bm:flip:lighter:${l.key}:front`]);
    assert.deepEqual(rewards.cardEmbed(l, 1, 'back').files.map(f => f.name), [`${l.key}-back.jpg`]);
  }
  let last = null;
  await carousel.handleCarouselComponent(ctx, ix('carousel:collection:lighters:0:0',
    { reply: async (p) => { last = p; return p; } }));
  assert.deepEqual(flipIds(last).sort(), [...allFlipIds].sort(), 'carousel collection');
  assertRowsOk(last, 'carousel collection');
  assert.ok(rb.CAROUSELS.some(([v, label]) => v === 'lighters' && label.includes('Lighter Collection')));
  let rbLast = null;
  await rb.handleRewardsBoardComponent(ctx, ix('rewardsboard:carousel',
    { reply: async (p) => { rbLast = p; return p; } }));
  assert.deepEqual(flipIds(rbLast).sort(), [...allFlipIds].sort(), 'rewards picker');
  assert.ok(allIds(rbLast).includes('rewardsboard:carousel:lighters'), 'rewards picker button');
  assertRowsOk(rbLast, 'rewards picker');
});
