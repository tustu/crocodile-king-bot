'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const bm = require('../src/blackmarket');
const rewards = require('../src/rewards');
const carousel = require('../src/carousel');

const EXPECTED = [
  ['cypress-bellows', 'Cypress Bellows', 'LUNGS', 'They breathe mist across the marsh.', 32, 7, 'Fog Veil', 'Deal 6 damage. Block 3 damage this round.'],
  ['blackwater-kidney', 'Blackwater Kidney', 'KIDNEY', 'It sifts stray heartbeats from the silt.', 34, 7, 'Marsh Siphon', 'Deal 6 damage. Heal for damage dealt.'],
  ['moonshine-filter', 'Moonshine Filter', 'LIVER', 'It drinks the poison from the blackwater.', 38, 6, 'Bitter Cure', 'Heal 8 HP and clear one lingering effect.'],
  ['glowshroom-cortex', 'Glowshroom Cortex', 'BRAIN', 'Its buried thoughts light the mushroom rings.', 30, 8, 'Spore Shock', 'Deal 7 damage and drain 1 charge.'],
];
function fakeStore() {
  return { data: { users: {} }, save() {},
    user(id) { if (!this.data.users[id]) this.data.users[id] = { userId: id, swampBucks: 50000 }; return this.data.users[id]; } };
}
const fakeCtx = (store) => ({ store, config: {}, isAdmin: true, isMod: true });
const ix = (customId, extra = {}) => ({ customId, user: { id: 'u1', username: 'Test' }, guild: null, member: null,
  isStringSelectMenu: () => false, isUserSelectMenu: () => false, isModalSubmit: () => false,
  reply: async (p) => p, update: async (p) => p, ...extra });
const flipIds = (payload) => (payload.components || []).flatMap(r => r.components.map(b => b.data.custom_id))
  .filter(id => id.startsWith('bm:flip:organ:'));
const allFlipIds = rewards.ORGANS.map(o => `bm:flip:organ:${o.key}:back`);

test('art + registry: 4 new organs exact stats/lore/special, singular files', () => {
  assert.equal(rewards.ORGANS.length, 5);
  assert.equal(rewards.ORGANS[0].key, 'mireheart'); // existing card untouched, still first
  for (const [key, name, type, lore, hp, attack, special, desc] of EXPECTED) {
    const o = rewards.organById(`organ-${key}`);
    assert.ok(o, key);
    assert.deepEqual([o.name, o.organType, o.lore, o.hp, o.attack, o.level, o.xp, o.special.name, o.special.charge, o.special.desc],
      [name, type, lore, hp, attack, 1, '0/100', special, 3, desc]);
    for (const side of ['front', 'back', 'sheet'])
      assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'rewards', 'organs', `${key}-${side}.jpg`)), `${key}-${side}`);
  }
});

test('denominator untouched: 102, organs own bag, duplicates count', () => {
  assert.equal(rewards.ALL_CARDS.length, 102);
  const u = rewards.ensureUserRewards({});
  for (const o of rewards.ORGANS) rewards.grantOrgan(u, o);
  rewards.grantOrgan(u, rewards.ORGANS[1]);
  const s = rewards.collectionStats(u);
  assert.equal(s.totalPossible, 102); assert.equal(s.total, 0);
  assert.equal(s.organs, 5); assert.equal(s.organCopies, 6);
  assert.equal(u.organs['cypress-bellows'], 2);
});

test('store: each new organ vault 1200 placeholder, giftable, new, preview flip first', async () => {
  const store = fakeStore(); const ctx = fakeCtx(store); const rec = store.user('u1');
  for (const [key, name, type, lore, hp, attack, special, desc] of EXPECTED) {
    const p = bm.productById(`organ:${key}`);
    assert.ok(p && p.dept === 'vault' && p.price === 1200 && p.giftable && p.isNew, key);
    assert.ok(bm.byDept('vault').includes(p) && bm.newArrivals().includes(p), key);
    const prev = bm.previewPayload(p, rec);
    assert.deepEqual(prev.files.map(f => f.name), [`${key}-front.jpg`]);
    const text = prev.embeds[0].data.description;
    for (const bit of [type, lore, `HP ${hp}`, `ATTACK ${attack}`, 'LEVEL 1', 'XP 0/100', 'SPECIAL • 3 CHARGE', special, desc])
      assert.ok(text.includes(bit), `${key}: ${bit}`);
    assert.equal(prev.components[0].components[0].data.custom_id, `bm:flip:organ:${key}:back`, 'flip first');
    assert.ok(flipIds(bm.previewPayload(p, rec, 'u2')).includes(`bm:flip:organ:${key}:back`), 'gift preview');
    const back = await bm.handleMarketComponent(ctx, ix(`bm:flip:organ:${key}:back`));
    assert.deepEqual(back.files.map(f => f.name), [`${key}-back.jpg`]);
    assert.ok(flipIds(back).includes(`bm:flip:organ:${key}:front`));
    const front = await bm.handleMarketComponent(ctx, ix(`bm:flip:organ:${key}:front`));
    assert.deepEqual(front.files.map(f => f.name), [`${key}-front.jpg`]);
    // buy twice: duplicates count, confirm carries flip
    const bought = await bm.handleMarketComponent(ctx, ix(`bm:buy:organ:${key}`));
    assert.ok(flipIds(bought).includes(`bm:flip:organ:${key}:back`), 'buy confirm flip');
    const r2 = await bm.purchase(ctx, ix('x'), p);
    assert.equal(r2.ok, true);
    assert.equal(store.data.users.u1.rewards.organs[key], 2);
    assert.match(bm.inventoryText(rec), new RegExp(`${name} ×2`));
  }
});

test('carousel: all 5 organs, inspect flip-still + 3D flip GIF both ways each new card', async () => {
  const store = fakeStore(); const ctx = fakeCtx(store);
  EXPECTED.forEach(([key, name], i) => {
    const p = carousel.carouselPayload(ctx, 'u1', 'organs', i + 1, false);
    assert.equal(p.card.key, key);
    assert.match(p.embeds[0].data.title, new RegExp(`Swamp Organs Collection - ${i + 2}/5`));
    assert.equal(p.fileName, `${key}-front.jpg`);
    assert.ok(p.embeds[0].data.description.includes(name));
  });
  for (let i = 1; i < 5; i++) {
    let last = null;
    const cap = (id) => ix(id, { reply: async (p) => { last = p; return p; },
      update: async (p) => { last = p; return p; } });
    await carousel.handleCarouselComponent(ctx, cap(`carousel:inspect:organs:${i}:0`));
    assert.deepEqual(last.files.map(f => f.name), [`${EXPECTED[i - 1][0]}-front.jpg`]);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flipstill:organs:${i}:0`));
    assert.deepEqual(last.files.map(f => f.name), [`${EXPECTED[i - 1][0]}-back.jpg`]);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flipstill:organs:${i}:1`));
    assert.deepEqual(last.files.map(f => f.name), [`${EXPECTED[i - 1][0]}-front.jpg`]);
    const organ = rewards.ORGANS[i];
    const toBack = await carousel.flipGif(organ, true);
    const toFront = await carousel.flipGif(organ, false);
    assert.equal(toBack.subarray(0, 6).toString(), 'GIF89a');
    assert.equal(toFront.subarray(0, 6).toString(), 'GIF89a');
    assert.notDeepEqual(toFront, toBack);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flip:organs:${i}:0`));
    assert.deepEqual(last.files.map(f => f.name), ['card-flip.gif']);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:flip:organs:${i}:1`));
    assert.deepEqual(last.files.map(f => f.name), ['card-flip.gif']);
    await carousel.handleCarouselComponent(ctx, cap(`carousel:showcase:organs:${i}:0`));
    assert.ok(last.components[0].components[0].data.custom_id.startsWith('carousel:flipstill:organs:'), 'showcase flip');
    await carousel.handleCarouselComponent(ctx, cap(`carousel:sound:organs:${i}:0`));
    assert.deepEqual(flipIds(last), [`bm:flip:organ:${organ.key}:back`], 'sound flip');
  }
});

test('flip buttons for EVERY organ on every generic surface', async () => {
  const store = fakeStore(); const ctx = fakeCtx(store); const rec = store.user('u1');
  const panel = bm.panelPayload();
  assert.deepEqual(flipIds(panel).sort(), [...allFlipIds].sort(), 'storefront panel');
  const panelIds = panel.components.flatMap(r => r.components.map(c => c.data.custom_id));
  assert.equal(new Set(panelIds).size, panelIds.length, 'panel no duplicate custom_ids');
  assert.ok(panel.components.length <= 5 && panel.components.every(r => r.components.length <= 5));
  assert.deepEqual(flipIds(bm.browsePayload(rec)).sort(), [...allFlipIds].sort(), 'browse');
  assert.deepEqual(flipIds(bm.inventoryPayload(rec)).sort(), [...allFlipIds].sort(), 'inventory');
  // dept list: union across vault pages covers every organ flip
  const vaultPages = Math.ceil(bm.byDept('vault').length / 25);
  const deptFlips = new Set();
  for (let pg = 0; pg < vaultPages; pg++) flipIds(bm.deptPayload('vault', rec, pg)).forEach(id => deptFlips.add(id));
  assert.deepEqual([...deptFlips].sort(), [...allFlipIds].sort(), 'dept list');
  for (const id of ['bm:new', 'bm:gift']) {
    const p = await bm.handleMarketComponent(ctx, ix(id));
    assert.deepEqual(flipIds(p).sort(), [...allFlipIds].sort(), id);
  }
  const deals = await bm.handleMarketComponent(ctx, ix('bm:deals'));
  for (const d of bm.dailyDeals().filter(d => d.product.kind === 'organ'))
    assert.ok(flipIds(deals).includes(`bm:flip:${d.product.id}:back`), 'deals flip');
  for (const o of rewards.ORGANS) await bm.handleMarketComponent(ctx, ix(`bm:wish:organ:${o.key}`));
  assert.deepEqual(flipIds(await bm.handleMarketComponent(ctx, ix('bm:wishlist'))).sort(), [...allFlipIds].sort(), 'wishlist');
  for (const o of rewards.ORGANS) await bm.handleMarketComponent(ctx, ix(`bm:buy:organ:${o.key}`));
  assert.deepEqual(flipIds(await bm.handleMarketComponent(ctx, ix('bm:history'))).sort(), [...allFlipIds].sort(), 'history');
  assert.deepEqual(flipIds(await bm.handleMarketComponent(ctx, ix('bm:inventory'))).sort(), [...allFlipIds].sort(), 'inventory handler');
  // collection surfaces
  const col = await rewards.collectionPayload(ctx, null, { username: 'Test' }, rec, 'u1');
  assert.deepEqual(flipIds(col).sort(), [...allFlipIds].sort(), 'collection view');
  for (const sub of ['missing', 'duplicates', 'rare', 'stats', 'inventory']) {
    let last = null;
    await rewards.handleRewardsCommand(ctx, ix('x', { commandName: 'collection',
      reply: async (p) => { last = p; return p; },
      options: { getSubcommand: () => sub, getUser: () => ({ id: 'u1', username: 'Test' }), getBoolean: () => null } }));
    assert.deepEqual(flipIds(last).sort(), [...allFlipIds].sort(), `collection ${sub}`);
  }
  for (const o of rewards.ORGANS) {
    assert.deepEqual(flipIds(rewards.cardEmbed(o, 1, 'front')), [`bm:flip:organ:${o.key}:back`]);
    assert.deepEqual(flipIds(rewards.cardEmbed(o, 1, 'back')), [`bm:flip:organ:${o.key}:front`]);
  }
  // carousel collection + rewards board picker
  let last = null;
  await carousel.handleCarouselComponent(ctx, ix('carousel:collection:organs:0:0',
    { reply: async (p) => { last = p; return p; } }));
  assert.deepEqual(flipIds(last).sort(), [...allFlipIds].sort(), 'carousel collection');
  const rb = require('../src/rewardsboard');
  let rbLast = null;
  await rb.handleRewardsBoardComponent(ctx, ix('rewardsboard:carousel',
    { reply: async (p) => { rbLast = p; return p; } }));
  assert.deepEqual(flipIds(rbLast).sort(), [...allFlipIds].sort(), 'rewards picker');
});
