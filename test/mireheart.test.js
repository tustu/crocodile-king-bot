'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const bm = require('../src/blackmarket');
const rewards = require('../src/rewards');
const carousel = require('../src/carousel');
const og = require('../src/organgift');
const { buildCommands } = require('../src/deploy-commands');

function fakeStore() {
  return {
    data: { users: {} },
    save() {},
    user(id) {
      if (!this.data.users[id]) this.data.users[id] = { userId: id, swampBucks: 5000 };
      return this.data.users[id];
    },
  };
}
const fakeCtx = (store, config = {}) => ({ store, config, isAdmin: true, isMod: true });
const ix = (customId, extra = {}) => ({ customId, user: { id: 'u1', username: 'Test' },
  guild: null, member: null,
  isStringSelectMenu: () => false, isUserSelectMenu: () => false, isModalSubmit: () => false,
  reply: async (p) => p, update: async (p) => p, ...extra });
function fakeGuild(sent) {
  const channel = { send: async (payload) => { sent.push(payload); return { id: 'm1' }; } };
  return { channels: { fetch: async () => channel, cache: new Map() } };
}

test('art: singular front/back crops + sheet exist', () => {
  for (const f of ['mireheart-front.jpg', 'mireheart-back.jpg', 'mireheart-sheet.jpg'])
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'rewards', 'organs', f)), f);
  const organ = rewards.organById('organ-mireheart');
  assert.equal(organ.name, 'THE MIREHEART');
  assert.equal(organ.powerXp, 850);
  assert.match(organ.lore, /oldest cypress/);
  assert.equal(organ.superpower.name, 'BLACKWATER PULSE');
});

test('denominator untouched: 102 collectibles, organs separate bag', () => {
  assert.equal(rewards.ALL_CARDS.length, 102);
  const u = rewards.ensureUserRewards({});
  rewards.grantOrgan(u, rewards.ORGANS[0]);
  const stats = rewards.collectionStats(u);
  assert.equal(stats.totalPossible, 102);
  assert.equal(stats.total, 0);
  assert.equal(stats.organs, 1);
  assert.equal(stats.organCopies, 1);
});

test('store: Mireheart in Collectible Vault at legendary placeholder 1200', () => {
  const p = bm.productById('organ:mireheart');
  assert.ok(p);
  assert.equal(p.dept, 'vault');
  assert.equal(p.price, bm.CARD_PRICE.legendary);
  assert.equal(p.price, 1200);
  assert.ok(bm.byDept('vault').includes(p));
  assert.ok(bm.newArrivals().includes(p));
});

test('store preview: front art + lore/power, flip button toggles back still', async () => {
  const store = fakeStore();
  const ctx = fakeCtx(store);
  const rec = store.user('u1');
  const prev = bm.previewPayload(bm.productById('organ:mireheart'), rec);
  assert.deepEqual(prev.files.map(f => f.name), ['mireheart-front.jpg']);
  assert.match(prev.embeds[0].data.description, /Power XP 850/);
  assert.match(prev.embeds[0].data.description, /BLACKWATER PULSE/);
  assert.match(prev.embeds[0].data.description, /oldest cypress/);
  const ids = prev.components[0].components.map(b => b.data.custom_id);
  assert.ok(ids.includes('bm:flip:organ:mireheart:back'));
  const back = await bm.handleMarketComponent(ctx, ix('bm:flip:organ:mireheart:back'));
  assert.deepEqual(back.files.map(f => f.name), ['mireheart-back.jpg']);
  const front = await bm.handleMarketComponent(ctx, ix('bm:flip:organ:mireheart:front'));
  assert.deepEqual(front.files.map(f => f.name), ['mireheart-front.jpg']);
});

test('purchase: delivers organ, duplicates count, inventory shows it', async () => {
  const store = fakeStore();
  const ctx = fakeCtx(store);
  const product = bm.productById('organ:mireheart');
  const r1 = await bm.purchase(ctx, ix('x'), product);
  assert.equal(r1.ok, true);
  assert.equal(store.data.users.u1.rewards.organs.mireheart, 1);
  const r2 = await bm.purchase(ctx, ix('x'), product);
  assert.equal(r2.ok, true); // repeatable, never "already owned" refused
  assert.equal(store.data.users.u1.rewards.organs.mireheart, 2);
  assert.match(r2.note, /copy ×2/);
  assert.match(bm.inventoryText(store.data.users.u1), /THE MIREHEART ×2/);
});

test('carousel: organs collection, payload, inspect flip-still toggle', async () => {
  assert.deepEqual(carousel.parseCarouselId('carousel:flip:organs:0:0'),
    { action: 'flip', collection: 'organs', index: 0, flipped: false });
  const store = fakeStore();
  const ctx = fakeCtx(store);
  const p = carousel.carouselPayload(ctx, 'u1', 'organs', 0, false);
  assert.equal(p.card.name, 'THE MIREHEART');
  assert.match(p.embeds[0].data.title, /Swamp Organs Collection - 1\/1/);
  assert.match(p.embeds[0].data.description, /Power XP 850/);
  assert.equal(p.fileName, 'mireheart-front.jpg');
  const cmds = buildCommands();
  const open = cmds.find(c => c.name === 'carousel').options[0];
  const choices = open.options[0].choices.map(c => c.value);
  assert.ok(choices.includes('organs'));
  // inspect -> flip still button -> back still -> front still
  const insp = await carousel.handleCarouselComponent(ctx, ix('carousel:inspect:organs:0:0'));
  assert.equal(insp, true);
  let last = null;
  const capture = (id) => ix(id, { reply: async (payload) => { last = payload; return payload; } });
  await carousel.handleCarouselComponent(ctx, capture('carousel:inspect:organs:0:0'));
  assert.deepEqual(last.files.map(f => f.name), ['mireheart-front.jpg']);
  assert.equal(last.components[0].components[0].data.custom_id, 'carousel:flipstill:organs:0:0');
  await carousel.handleCarouselComponent(ctx, capture('carousel:flipstill:organs:0:0'));
  assert.deepEqual(last.files.map(f => f.name), ['mireheart-back.jpg']);
  assert.match(last.embeds[0].data.title, /\(back\)/);
  await carousel.handleCarouselComponent(ctx, capture('carousel:flipstill:organs:0:1'));
  assert.deepEqual(last.files.map(f => f.name), ['mireheart-front.jpg']);
});

test('carousel flip: 3D GIF front->real back and back->front', async () => {
  const organ = rewards.ORGANS[0];
  const toBack = await carousel.flipGif(organ, true);
  assert.equal(toBack.subarray(0, 6).toString(), 'GIF89a');
  assert.ok(toBack.length > 10000);
  const toFront = await carousel.flipGif(organ, false);
  assert.equal(toFront.subarray(0, 6).toString(), 'GIF89a');
  assert.notDeepEqual(toFront, toBack);
  // component flip swaps to the GIF payload both ways
  const store = fakeStore();
  const ctx = fakeCtx(store);
  let last = null;
  const capture = (id) => ix(id, { update: async (payload) => { last = payload; return payload; } });
  await carousel.handleCarouselComponent(ctx, capture('carousel:flip:organs:0:0'));
  assert.deepEqual(last.files.map(f => f.name), ['card-flip.gif']);
  await carousel.handleCarouselComponent(ctx, capture('carousel:flip:organs:0:1'));
  assert.deepEqual(last.files.map(f => f.name), ['card-flip.gif']);
});

test('free grant: seed once for whoreu/irish_tanker/anmytn, claim once, announce once', async () => {
  const store = fakeStore();
  assert.equal(og.ensureSeeded(store), true);
  assert.equal(og.ensureSeeded(store), false);
  const s = og.ensureState(store);
  assert.deepEqual(s.pending.map(g => g.username), ['whoreu', 'irish_tanker', 'anmytn']);
  assert.ok(s.pending.every(g => g.organId === 'organ-mireheart'));
  const sent = [];
  const ctx = fakeCtx(store, { rewardsChannelId: 'r1' });
  const user = { id: 'u9', username: 'WhoreU' };
  const [a, b] = await Promise.all([
    og.claimForUser(ctx, user, fakeGuild(sent)),
    og.claimForUser(ctx, user, fakeGuild(sent)),
  ]);
  await Promise.all([a.announcePromise, b.announcePromise]);
  assert.equal(a.claimed.length + b.claimed.length, 1);
  assert.equal(store.data.users.u9.rewards.organs.mireheart, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /<@u9>/);
  assert.match(sent[0].content, /THE MIREHEART/);
  assert.deepEqual(sent[0].allowedMentions, { users: ['u9'] });
  assert.deepEqual(sent[0].files.map(f => f.name), ['mireheart-front.jpg']);
  assert.equal(sent[0].components[0].components[0].data.custom_id, 'bm:flip:organ:mireheart:back');
  // never re-seeded, others still pending
  assert.equal(og.ensureSeeded(store), false);
  assert.deepEqual(og.ensureState(store).pending.map(g => g.username), ['irish_tanker', 'anmytn']);
  const again = await og.claimForUser(ctx, user, fakeGuild(sent));
  await again.announcePromise;
  assert.equal(again.claimed.length, 0);
  assert.equal(store.data.users.u9.rewards.organs.mireheart, 1);
});

test('free grant: already owned still grants duplicate; silent if no channel', async () => {
  const store = fakeStore();
  const rec = store.user('u7');
  rewards.grantOrgan(rewards.ensureUserRewards(rec), rewards.ORGANS[0]);
  const sent = [];
  const ctx = fakeCtx(store, {});
  const r = await og.claimForUser(ctx, { id: 'u7', username: 'anmytn' }, fakeGuild(sent));
  assert.equal((await r.announcePromise).announced, false);
  assert.equal(sent.length, 0);
  assert.equal(rec.rewards.organs.mireheart, 2); // duplicate counts
  assert.equal(og.hasPending(store, 'someone_else'), false);
  assert.equal(og.hasPending(store, '@IRISH_TANKER'), true);
});

const flipIds = (payload) => (payload.components || []).flatMap(r => r.components.map(b => b.data.custom_id));
const hasFlip = (payload) => flipIds(payload).some(id => /flip/.test(id) && /mireheart|organs/.test(id));

test('flip on EVERY Mireheart surface', async () => {
  const store = fakeStore(); const ctx = fakeCtx(store); const rec = store.user('u1');
  rec.swampBucks = 5000;
  const product = bm.productById('organ:mireheart');
  // store browse / dept list / panel / preview (flip first row)
  assert.ok(hasFlip(bm.browsePayload(rec)), 'browse');
  const vault = bm.byDept('vault'); const page = Math.floor(vault.indexOf(product) / 25);
  assert.ok(hasFlip(bm.deptPayload('vault', rec, page)), 'dept list');
  assert.ok(hasFlip(bm.panelPayload()), 'storefront panel');
  const prev = bm.previewPayload(product, rec);
  assert.equal(prev.components[0].components[0].data.custom_id, 'bm:flip:organ:mireheart:back', 'preview flip first');
  assert.ok(hasFlip(bm.previewPayload(product, rec, 'u2')), 'gift preview');
  assert.ok(hasFlip(bm.inventoryPayload(rec)), 'inventory');
  // deals/new/gift/wishlist/history via handler
  rec.market = rec.market || {}; // ensureMarket shape via handler paths below
  for (const id of ['bm:new', 'bm:gift']) {
    const p = await bm.handleMarketComponent(ctx, ix(id));
    assert.ok(hasFlip(p), id);
  }
  await bm.handleMarketComponent(ctx, ix('bm:wish:organ:mireheart'));
  assert.ok(hasFlip(await bm.handleMarketComponent(ctx, ix('bm:wishlist'))), 'wishlist');
  const deals = await bm.handleMarketComponent(ctx, ix('bm:deals'));
  if (JSON.stringify(deals.embeds[0].data).includes('MIREHEART')) assert.ok(hasFlip(deals), 'deals');
  // buy confirm + history
  const bought = await bm.handleMarketComponent(ctx, ix('bm:buy:organ:mireheart'));
  assert.ok(hasFlip(bought), 'buy confirm');
  assert.ok(hasFlip(await bm.handleMarketComponent(ctx, ix('bm:history'))), 'history');
  assert.ok(hasFlip(await bm.handleMarketComponent(ctx, ix('bm:inventory'))), 'inventory handler');
  // collection surfaces
  const col = await rewards.collectionPayload(ctx, null, { username: 'Test' }, rec, 'u1');
  assert.ok(hasFlip(col), 'collection view');
  assert.ok(hasFlip(rewards.cardEmbed(rewards.ORGANS[0], 1, 'front')), 'cardEmbed front');
  assert.ok(hasFlip(rewards.cardEmbed(rewards.ORGANS[0], 1, 'back')), 'cardEmbed back');
  // carousel open/inspect/showcase/collection
  assert.ok(hasFlip(carousel.carouselPayload(ctx, 'u1', 'organs', 0, false)), 'carousel open');
  let last = null; const cap = (id) => ix(id, { reply: async (p) => { last = p; return p; } });
  await carousel.handleCarouselComponent(ctx, cap('carousel:showcase:organs:0:0'));
  assert.ok(hasFlip(last), 'showcase');
  await carousel.handleCarouselComponent(ctx, cap('carousel:collection:organs:0:0'));
  assert.ok(hasFlip(last), 'carousel collection');
  await carousel.handleCarouselComponent(ctx, cap('carousel:inspect:organs:0:0'));
  assert.ok(hasFlip(last), 'inspect');
  // rewards board carousel picker
  const rb = require('../src/rewardsboard');
  let rbLast = null;
  await rb.handleRewardsBoardComponent(ctx, ix('rewardsboard:carousel', { reply: async (p) => { rbLast = p; return p; } }));
  assert.ok(hasFlip(rbLast), 'rewards board picker');
  // flip works front<->back from universal id
  const back = await bm.handleMarketComponent(ctx, ix('bm:flip:organ:mireheart:back'));
  assert.deepEqual(back.files.map(f => f.name), ['mireheart-back.jpg']);
  assert.ok(flipIds(back).includes('bm:flip:organ:mireheart:front'));
});
