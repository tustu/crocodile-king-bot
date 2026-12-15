'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const sf = require('../src/storefront');
const shop = require('../src/shop');

/* ---------- stateless customIds ---------- */
test('storefront: customId encode/decode round-trips for every action', () => {
  assert.deepEqual(sf.parseCustomId(sf.navId('loot')), { action: 'nav', arg: 'loot' });
  assert.deepEqual(sf.parseCustomId(sf.pickId('decor')), { action: 'pick', arg: 'decor' });
  assert.deepEqual(sf.parseCustomId(sf.buyId('murk-royalty')), { action: 'buy', arg: 'murk-royalty' });
  assert.deepEqual(sf.parseCustomId(sf.sellId('Gator Tooth')), { action: 'sell', arg: 'gator-tooth' });
  assert.deepEqual(sf.parseCustomId(sf.sellId('Golden Glowshroom')), { action: 'sell', arg: 'golden-glowshroom' });
});
test('storefront: foreign, malformed and noop ids are not routed', () => {
  assert.equal(sf.parseCustomId('sf:noop:page'), null); // the disabled page-label button
  assert.equal(sf.parseCustomId('other:buy:raid-pass'), null);
  assert.equal(sf.parseCustomId('sf:buy:'), null);
  assert.equal(sf.parseCustomId('sf:teleport:loot'), null);
  assert.equal(sf.parseCustomId(''), null);
  assert.equal(sf.parseCustomId(undefined), null);
  assert.equal(sf.parseCustomId(42), null);
});
test('storefront: page ring wraps both ways', () => {
  const first = sf.PAGES[0].id;
  const last = sf.PAGES[sf.PAGES.length - 1].id;
  assert.equal(sf.neighbourPageId(first, -1), last);
  assert.equal(sf.neighbourPageId(last, 1), first);
  assert.equal(sf.neighbourPageId(first, 1), sf.PAGES[1].id);
});

/* ---------- page coverage ---------- */
test('storefront: pages cover every shop item exactly once', () => {
  const paged = sf.allPagedItemIds();
  const shelf = shop.SHOP_ITEMS.map(i => i.id);
  assert.equal(new Set(paged).size, paged.length, 'no item on two pages');
  assert.deepEqual([...paged].sort(), [...shelf].sort(), 'paged set == shelf set');
  for (const p of sf.PAGES) assert.ok(p.itemIds.length > 0, `${p.id} is not empty`);
});
test('storefront: the sell-back page carries exactly the sellable loot', () => {
  const lootPage = sf.pageById('loot');
  assert.equal(lootPage.sell, true);
  for (const p of sf.PAGES) if (p.id !== 'loot') assert.equal(p.sell, false);
  // every sellable name survives the kebab round-trip the buttons use
  for (const name of shop.SELLABLE) {
    assert.equal(shop.resolveLootName(sf.kebab(name)), name);
  }
  assert.equal(shop.resolveLootName(sf.kebab('Raid Pass')), 'Raid Pass'); // resolvable...
  assert.equal(shop.SELL_PRICES['Raid Pass'], undefined); // ...but never sellable
});

/* ---------- built boards ---------- */
test('storefront: every built board only carries routable customIds', () => {
  const recFixture = { userId: 'u-sf', xp: 0, swampBucks: 500, inventory: {}, frames: [], backgrounds: [], consumables: {} };
  for (const p of sf.PAGES) {
    const view = sf.buildStorefront(p.id, recFixture);
    assert.match(view.embeds[0].data.title, /King's Little Store/);
    assert.match(view.embeds[0].data.footer.text, /500 Swamp Bucks/);
    const ids = [];
    for (const row of view.components) for (const c of row.components) ids.push(c.data.custom_id);
    assert.ok(ids.length >= 4, `${p.id} has select + nav controls`);
    for (const id of ids) {
      if (id === 'sf:noop:page') continue; // disabled label button, never fires
      assert.ok(sf.parseCustomId(id), `${p.id}: unroutable customId ${id}`);
    }
    // select options: buys point at this page's items; sells only on the sell page
    const select = view.components[0].components[0];
    const values = select.options.map(o => o.data.value);
    for (const v of values) {
      const [kind, key] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
      if (kind === 'buy') assert.ok(p.itemIds.includes(key), `${p.id}: buy option ${key} belongs to the page`);
      else { assert.equal(kind, 'sell'); assert.equal(p.sell, true); assert.ok(shop.SELLABLE.includes(shop.resolveLootName(key))); }
    }
  }
});
test('storefront: the posted (no-member) board shows no personal balance', () => {
  const view = sf.buildStorefront('decor', null);
  assert.match(view.embeds[0].data.footer.text, /\/store open/);
});

/* ---------- visual boards: every pictured item shows its art ---------- */
test('storefront: the decor board shows every frame and background as a picture', () => {
  const fs = require('node:fs');
  const recFixture = { userId: 'u-sf', xp: 0, swampBucks: 500, inventory: {}, frames: [], backgrounds: [], consumables: {} };
  const view = sf.buildStorefront('decor', recFixture);
  assert.equal(view.embeds.length, 9, 'header + 8 pictured items');
  assert.equal(view.files.length, 8, 'one attached picture per pictured item');
  const attached = new Set(view.files.map(f => f.attachment ? require('node:path').basename(String(f.attachment)) : f.name));
  for (const embed of view.embeds.slice(1)) {
    assert.ok(embed.data.image && embed.data.image.url.startsWith('attachment://'), `${embed.data.title} carries an image`);
    const fileName = embed.data.image.url.replace('attachment://', '');
    assert.ok(attached.has(fileName), `${embed.data.title} image is attached as ${fileName}`);
    const art = sf.itemArt(shop.shopItem(sf.PAGES[0].itemIds[view.embeds.indexOf(embed) - 1]));
    assert.ok(art && fs.existsSync(art.filePath), `${embed.data.title} art exists on disk`);
  }
});
test('storefront: every page stays under the 10-embed cap, files match pictured items', () => {
  const recFixture = { userId: 'u-sf', xp: 0, swampBucks: 500, inventory: {}, frames: [], backgrounds: [], consumables: {} };
  for (const p of sf.PAGES) {
    const view = sf.buildStorefront(p.id, recFixture);
    assert.ok(view.embeds.length <= 10, `${p.id}: ${view.embeds.length} embeds`);
    const pictured = p.itemIds.filter(id => sf.itemArt(shop.shopItem(id))).length;
    assert.equal(view.files.length, pictured, `${p.id}: files == pictured items`);
    assert.equal(view.embeds.length, 1 + pictured, `${p.id}: embeds == header + pictured items`);
  }
});
test('storefront: pick prompts carry the picture when the item has art, and none when it has not', () => {
  const recFixture = { userId: 'u-sf', xp: 0, swampBucks: 2000, inventory: { Glowshroom: 2 }, frames: [], backgrounds: [], consumables: {} };
  const frame = sf.buildPickPrompt('buy', 'cypress-vine', recFixture);
  assert.equal(frame.files.length, 1);
  assert.match(frame.embeds[0].data.image.url, /cypress-vine\.png$/);
  const sell = sf.buildPickPrompt('sell', 'glowshroom', recFixture);
  assert.equal(sell.files.length, 1);
  assert.match(sell.embeds[0].data.image.url, /loot-glowshroom\.png$/);
  const plain = sf.buildPickPrompt('buy', 'firefly-tonic', recFixture);
  assert.equal(plain.files, undefined);
  assert.equal(plain.embeds, undefined);
  assert.match(plain.content, /Firefly Tonic/);
});
test('storefront: pick prompt shows balance and a working buy/sell button', () => {
  const recFixture = { userId: 'u-sf', xp: 0, swampBucks: 90, inventory: { Glowshroom: 2 }, frames: [], backgrounds: [], consumables: {} };
  const buy = sf.buildPickPrompt('buy', 'raid-pass', recFixture);
  assert.match(buy.content, /90 Swamp Bucks/);
  assert.match(buy.content, /60 Swamp Bucks short/); // 150 - 90
  assert.deepEqual(sf.parseCustomId(buy.components[0].components[0].data.custom_id), { action: 'buy', arg: 'raid-pass' });
  const sell = sf.buildPickPrompt('sell', 'glowshroom', recFixture);
  assert.match(sell.content, /You hold: \*\*2\*\*/);
  assert.deepEqual(sf.parseCustomId(sell.components[0].components[0].data.custom_id), { action: 'sell', arg: 'glowshroom' });
  assert.equal(sf.buildPickPrompt('buy', 'not-a-real-item', recFixture), null);
});

/* ---------- the component purchase path ---------- */
test('storefront: a routed Buy tap charges the tapping member only, through shop.js', () => {
  // this is exactly the index.js component path: parse id -> shop.buy(their rec)
  const parsed = sf.parseCustomId(sf.buyId('raid-pass'));
  const tapper = { userId: 'u-tapper', xp: 0, swampBucks: 200, inventory: {} };
  const bystander = { userId: 'u-other', xp: 0, swampBucks: 200, inventory: {} };
  const r = shop.buy(tapper, parsed.arg, { now: Date.now(), todayKey: '2026-11-07' });
  assert.equal(r.ok, true);
  assert.equal(tapper.swampBucks, 50);
  assert.equal(bystander.swampBucks, 200);
  assert.deepEqual(bystander.inventory, {});
});
test('storefront: a routed Buy tap with insufficient funds is refused, balance intact', () => {
  const parsed = sf.parseCustomId(sf.buyId('murk-royalty'));
  const broke = { userId: 'u-broke', xp: 0, swampBucks: 10, inventory: {}, frames: [] };
  const r = shop.buy(broke, parsed.arg, { now: Date.now(), todayKey: '2026-11-07' });
  assert.equal(r.ok, false);
  assert.equal(broke.swampBucks, 10);
  assert.deepEqual(broke.frames, []);
});
test('storefront: a routed Sell tap pays the tapping member through shop.js', () => {
  const parsed = sf.parseCustomId(sf.sellId('Swamp Pearl'));
  const tapper = { userId: 'u-seller', xp: 0, swampBucks: 0, inventory: { 'Swamp Pearl': 1 } };
  const r = shop.sell(tapper, parsed.arg);
  assert.equal(r.ok, true);
  assert.equal(tapper.swampBucks, 60);
});
