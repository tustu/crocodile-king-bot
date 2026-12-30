'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const bm = require('../src/blackmarket');
const setup = require('../src/setup');
const { buildCommands } = require('../src/deploy-commands');
function fakeCtx(bucks = 5000) {
  const data = { users: {} };
  return { store: { data, user: (id) => (data.users[id] = data.users[id] || { userId: id, swampBucks: bucks }), save() {} },
    config: {}, isAdmin: true, isMod: true };
}
const ix = (customId, extra = {}) => ({ customId, user: { id: 'u1', username: 'Test' }, guild: null, member: null,
  isStringSelectMenu: () => false, isUserSelectMenu: () => false, isModalSubmit: () => false,
  reply: async (p) => p, ...extra });

test('setup panel has Swamp Store channel pick + page', () => {
  assert.ok(setup.SETUP_FIELDS.some(f => f.key === 'storeChannelId' && f.page === 'store'));
  assert.ok(setup.PANEL_PAGES.some(p => p.id === 'store'));
  assert.ok(setup.buildPanel(setup.mergeHomeConfig({}, {}), 'store').components.length <= 5);
});
test('panel: 3 owner images in order, 9 menu buttons, featured buy, <=5 rows', () => {
  const p = bm.panelPayload(new Date('2026-12-16T12:00:00Z'));
  assert.equal(p.embeds.length, 3);
  assert.deepEqual(p.files.map(f => f.name), ['storefront.jpg', 'featured-drops.jpg', 'shopping-menu.jpg']);
  assert.match(p.embeds[0].data.title, /BLACK MARKET/);
  assert.match(p.embeds[1].data.title, /Featured Drops/);
  assert.match(p.embeds[2].data.title, /Shopping Menu/);
  const ids = p.components.flatMap(r => r.components).map(b => b.data.custom_id);
  for (const [id] of bm.MENU) assert.ok(ids.includes(`bm:${id}`), id);
  assert.equal(ids.filter(i => i.startsWith('bm:view:')).length, 3);
  assert.ok(p.components.length <= 5);
  for (const f of ['storefront.jpg', 'featured-drops.jpg', 'shopping-menu.jpg'])
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'blackmarket', f)), f);
});
test('catalog: all 10 departments stocked from existing bot inventory', () => {
  assert.equal(bm.DEPARTMENTS.length, 10);
  for (const d of bm.DEPARTMENTS) assert.ok(bm.byDept(d.id).length > 0, d.id);
  assert.ok(bm.CATALOG.length > 200);
  assert.ok(bm.productById('card:queen-kb')); // queens
  assert.ok(bm.productById('card:king-lucky')); // kings
  assert.ok(bm.productById('box:stirring')); // mystery
  assert.ok(bm.productById('throne-style:voodoo'));
  assert.ok(bm.productById('sound:dog-bark'));
  assert.ok(!bm.CATALOG.some(p => p.id.startsWith('card:clan-'))); // clan-only never sold
});
test('daily deals + featured rotate by Halifax date, deterministic', () => {
  const a = bm.dailyDeals(new Date('2026-12-16T15:00:00Z'));
  const b = bm.dailyDeals(new Date('2026-12-16T20:00:00Z'));
  assert.deepEqual(a.map(d => d.product.id), b.map(d => d.product.id));
  assert.equal(a.length, 6);
  assert.ok(a.every(d => d.dealPrice < d.product.price));
  assert.equal(bm.featured(new Date('2026-12-16T15:00:00Z')).length, 3);
});
test('purchase: charges via bridge, delivers card, history recorded', async () => {
  const ctx = fakeCtx();
  let adjusted = 0;
  ctx.bucksBridge = { adjust: async (rec, delta) => { adjusted += delta; rec.swampBucks += delta; } };
  const product = bm.productById('card:queen-aria');
  const r = await bm.purchase(ctx, ix('x'), product);
  assert.equal(r.ok, true);
  assert.equal(adjusted, -r.price);
  const rec = ctx.store.data.users.u1;
  assert.equal(rec.rewards.queens.aria, 1);
  assert.equal(rec.market.history.length, 1);
});
test('purchase: insufficient + already-owned refused, no charge', async () => {
  const ctx = fakeCtx(10);
  const r = await bm.purchase(ctx, ix('x'), bm.productById('card:queen-kb'));
  assert.equal(r.ok, false);
  assert.equal(ctx.store.data.users.u1.swampBucks, 10);
  const ctx2 = fakeCtx();
  await bm.purchase(ctx2, ix('x'), bm.productById('sound:dog-bark'));
  const bal = ctx2.store.data.users.u1.swampBucks;
  const r2 = await bm.purchase(ctx2, ix('x'), bm.productById('sound:dog-bark'));
  assert.equal(r2.ok, false);
  assert.equal(ctx2.store.data.users.u1.swampBucks, bal);
});
test('gift: payer pays, target inventory gets it, service items not giftable', async () => {
  const ctx = fakeCtx();
  const r = await bm.purchase(ctx, ix('x'), bm.productById('box:royal'), { giftToId: 'u2' });
  assert.equal(r.ok, true);
  assert.equal(ctx.store.data.users.u2.rewards.boxes.royal, 1);
  assert.ok(ctx.store.data.users.u1.swampBucks < 5000);
  const feast = bm.CATALOG.find(p => p.id === 'shop:xp-feast');
  assert.equal((await bm.purchase(ctx, ix('x'), feast, { giftToId: 'u2' })).ok, false);
});
test('panel silent when store channel unset; re-run edits in place', async () => {
  const ctx = fakeCtx();
  let sent = 0;
  const guild = { channels: { cache: new Map([['x', { send: async () => { sent++; } }]]) } };
  assert.equal(await bm.postMarket(ctx, guild, { content: 'hi' }), null);
  assert.equal(sent, 0);
  // panel command with unset channel: ephemeral notice, posts nowhere
  const out = await bm.handleStorePanel(ctx, { ...ix('x'), guild, options: { getSubcommand: () => 'panel' } });
  assert.match(out.content, /Set the Swamp Store channel/);
  assert.equal(sent, 0);
});
test('browse/dept/preview/wishlist/balance/inventory/history private views', async () => {
  const ctx = fakeCtx();
  const rec = ctx.store.user('u1');
  assert.equal(bm.browsePayload(rec).ephemeral, true);
  assert.equal(bm.deptPayload('vault', rec).ephemeral, true);
  const prev = bm.previewPayload(bm.productById('card:queen-kb'), rec);
  assert.equal(prev.ephemeral, true);
  assert.ok(prev.components[0].components.some(b => b.data.custom_id === 'bm:buy:card:queen-kb'));
  await bm.handleMarketComponent(ctx, ix('bm:wish:card:queen-kb'));
  assert.ok(rec.market.wishlist.includes('card:queen-kb'));
  const bal = await bm.handleMarketComponent(ctx, ix('bm:balance'));
  assert.match(bal.content, /5000/);
  assert.match(bm.inventoryText(rec), /My Inventory/);
});
test('redeem code: staff creates, member redeems once', async () => {
  const ctx = fakeCtx();
  const mkOpts = (vals) => ({ getSubcommand: () => 'code-create', getString: () => vals.code,
    getInteger: (k) => (k === 'bucks' ? vals.bucks : vals.max) });
  await bm.handleStoreCode(ctx, { ...ix('x'), options: mkOpts({ code: 'SWAMP50', bucks: 50, max: 1 }) });
  const modalIx = { ...ix('bm:modal:redeem'), isModalSubmit: () => true,
    fields: { getTextInputValue: () => 'swamp50' } };
  const out = await bm.handleMarketComponent(ctx, modalIx);
  assert.match(out.content, /redeemed/);
  assert.equal(ctx.store.data.users.u1.swampBucks, 5050);
  const again = await bm.handleMarketComponent(ctx, modalIx);
  assert.match(again.content, /already redeemed/);
});
test('/store keeps old subs + panel/code subs, 90 commands total', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 94); // 91 + /showcasebumprewards
  const store = cmds.find(c => c.name === 'store');
  const subs = store.options.map(o => o.name);
  for (const s of ['panel', 'open', 'post', 'show', 'buy', 'sell', 'code-create', 'code-list'])
    assert.ok(subs.includes(s), s);
});
