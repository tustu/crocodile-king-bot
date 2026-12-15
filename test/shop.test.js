'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const shop = require('../src/shop');
const loot = require('../src/loot');
const titles = require('../src/titles');
const xp = require('../src/xp');
const avatar = require('../src/avatarframe');
const backgrounds = require('../src/backgrounds');
const { Store } = require('../src/store');
const Jimp = require('jimp');

const TODAY = '2026-11-07';
const YESTERDAY = '2026-11-06';
const NOW = Date.parse('2026-11-07T16:00:00Z');
const ctx = (over = {}) => ({ now: NOW, todayKey: TODAY, rng: loot.mulberry32(7), premium: false, actionCap: 5, ...over });
const rec = (over = {}) => ({ userId: 'u-shop', xp: 0, swampBucks: 0, inventory: {}, ...over });

/* ---------- catalogue ---------- */
test('shop: the shelf carries exactly the set prices (Bucks, set by the King)', () => {
  const prices = Object.fromEntries(shop.SHOP_ITEMS.map(i => [i.id, i.price]));
  assert.deepEqual(prices, {
    'raid-pass': 150, 'mystery-loot': 75, 'title-shuffle': 50, 'firefly-tonic': 40,
    'fresh-scroll': 30, 'xp-feast': 200, 'day-pass': 500, 'golden-glowshroom': 1000,
    'cypress-vine': 200, 'glowshroom-ring': 250, 'gator-tooth-ring': 300,
    'crown-frame': 750, 'murk-royalty': 1500,
    'neon-bayou': 350, 'murk-hollow': 350, 'kings-throne-room': 500,
    'streak-shield': 180, 'double-down': 120, 'event-lure': 250,
  });
  assert.deepEqual(shop.SELL_PRICES, {
    'Glowshroom': 20, 'Gator Tooth': 35, 'Swamp Pearl': 60,
    'Cypress Charm': 45, 'Firefly Jar': 55, 'Golden Glowshroom': 400,
  });
});

/* ---------- buy: shelf goods ---------- */
test('shop: buy Raid Pass - balance math and item granted', () => {
  const r0 = rec({ swampBucks: 200 });
  const r = shop.buy(r0, 'raid-pass', ctx());
  assert.equal(r.ok, true);
  assert.equal(r0.swampBucks, 50);
  assert.equal(loot.countItem(r0, 'Raid Pass'), 1);
});
test('shop: insufficient funds - no charge, no item, nothing mutates', () => {
  const r0 = rec({ swampBucks: 100, inventory: { Glowshroom: 1 } });
  const before = JSON.stringify(r0);
  const r = shop.buy(r0, 'raid-pass', ctx());
  assert.equal(r.ok, false);
  assert.match(r.reason, /150 Swamp Bucks/);
  assert.match(r.reason, /100/); // the King shows their balance in the refusal
  assert.equal(JSON.stringify(r0), before);
});
test('shop: mystery loot grants exactly one item, revealed', () => {
  const r0 = rec({ swampBucks: 75 });
  const r = shop.buy(r0, 'mystery-loot', ctx({ rng: loot.mulberry32(3) }));
  assert.equal(r.ok, true);
  assert.equal(r.revealed, true);
  assert.ok(loot.lootItem(r.grantedItem));
  assert.equal(loot.inventoryCount(r0), 1);
  assert.equal(r0.swampBucks, 0);
});
test('shop: golden glowshroom at full price lands in the bag', () => {
  const r0 = rec({ swampBucks: 1500 });
  const r = shop.buy(r0, 'golden-glowshroom', ctx());
  assert.equal(r.ok, true);
  assert.equal(loot.countItem(r0, 'Golden Glowshroom'), 1);
  assert.equal(r0.swampBucks, 500);
});
test('shop: XP Feast hands back a FLAT 100 xpToGrant and touches no XP itself', () => {
  const r0 = rec({ swampBucks: 200, xp: 40 });
  const r = shop.buy(r0, 'xp-feast', ctx());
  assert.equal(r.ok, true);
  assert.equal(r.xpToGrant, 100); // index.js grants via awardXp with a x1 multiplier object - never bonused
  assert.equal(r0.xp, 40);
  assert.equal(r0.swampBucks, 0);
});
test('shop: Fresh Scroll clears a side quest, refuses (free) without one', () => {
  const r0 = rec({ swampBucks: 100, sideQuest: { label: 'Do a thing', type: 'messages', target: 5, progress: 2 } });
  const r = shop.buy(r0, 'fresh-scroll', ctx());
  assert.equal(r.ok, true);
  assert.equal(r0.sideQuest, null);
  assert.equal(r0.swampBucks, 70);
  const broke = rec({ swampBucks: 100 });
  const r2 = shop.buy(broke, 'fresh-scroll', ctx());
  assert.equal(r2.ok, false);
  assert.equal(broke.swampBucks, 100);
});

/* ---------- day pass ---------- */
test('shop: 1-Day Pass sets passUntil exactly 24h out', () => {
  const r0 = rec({ swampBucks: 600, passUntil: 0 });
  const r = shop.buy(r0, 'day-pass', ctx());
  assert.equal(r.ok, true);
  assert.equal(r0.passUntil, NOW + 24 * 60 * 60 * 1000);
  assert.equal(r0.swampBucks, 100);
});
test('shop: day-pass stacking refused - royalty/premium ctx and live pass both block, no charge', () => {
  const royal = rec({ swampBucks: 600, passUntil: 0 });
  const r1 = shop.buy(royal, 'day-pass', ctx({ premium: true }));
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /already running/);
  assert.equal(royal.swampBucks, 600);
  assert.equal(royal.passUntil, 0);
  const live = rec({ swampBucks: 600, passUntil: NOW + 60000 });
  const r2 = shop.buy(live, 'day-pass', ctx());
  assert.equal(r2.ok, false);
  assert.equal(live.swampBucks, 600);
  assert.equal(live.passUntil, NOW + 60000);
});

/* ---------- firefly tonic ---------- */
test('shop: tonic refills to the cap and the 1-per-day gate holds', () => {
  const r0 = rec({ swampBucks: 100, actionDayKey: TODAY, actionPoints: 2 });
  const r = shop.buy(r0, 'firefly-tonic', ctx());
  assert.equal(r.ok, true);
  assert.equal(r0.actionPoints, 5);
  assert.equal(r0.swampBucks, 60);
  const again = shop.buy(r0, 'firefly-tonic', ctx());
  assert.equal(again.ok, false); // one per day
  assert.equal(r0.swampBucks, 60);
  assert.equal(r0.actionPoints, 5);
});
test('shop: tonic respects the pass-holder cap of 8 and refuses a pointless full refill', () => {
  const r0 = rec({ swampBucks: 100, actionDayKey: TODAY, actionPoints: 3 });
  const r = shop.buy(r0, 'firefly-tonic', ctx({ premium: true, actionCap: 8 }));
  assert.equal(r.ok, true);
  assert.equal(r0.actionPoints, 8);
  const full = rec({ swampBucks: 100, actionDayKey: TODAY, actionPoints: 5 });
  const r2 = shop.buy(full, 'firefly-tonic', ctx());
  assert.equal(r2.ok, false);
  assert.equal(full.swampBucks, 100);
});

/* ---------- title shuffle ---------- */
test('shop: Title Shuffle rolls BEYOND the per-level re-roll without consuming it', () => {
  const level = 6;
  const r0 = rec({ swampBucks: 50, xp: xp.totalXpForLevel(level), generatedTitle: titles.generateTitle('u-shop'), titleGenLevel: level });
  assert.equal(titles.regenerateTitle(r0, level).ok, false); // the free path is spent at this level...
  const r = shop.buy(r0, 'title-shuffle', ctx({ rng: () => 0.5 }));
  assert.equal(r.ok, true); // ...but the shop shuffle still works
  assert.equal(r.newTitle, titles.generateTitle(`u-shop:shop:${NOW}:${Math.floor(0.5 * 1e9)}`));
  assert.equal(r0.generatedTitle, r.newTitle);
  assert.equal(r0.titleGenLevel, level); // free re-roll bookkeeping untouched
  assert.equal(r0.swampBucks, 0);
});
test('shop: Title Shuffle refuses below Level 5, no charge', () => {
  const r0 = rec({ swampBucks: 500, xp: 0 });
  const r = shop.buy(r0, 'title-shuffle', ctx());
  assert.equal(r.ok, false);
  assert.equal(r0.swampBucks, 500);
});

/* ---------- sell ---------- */
test('shop: sell success - one item out, price in', () => {
  const r0 = rec({ swampBucks: 0 });
  loot.addItem(r0, 'Glowshroom', 2);
  const r = shop.sell(r0, 'Glowshroom');
  assert.equal(r.ok, true);
  assert.equal(r.price, 20);
  assert.equal(r0.swampBucks, 20);
  assert.equal(loot.countItem(r0, 'Glowshroom'), 1);
});
test('shop: sell resolves kebab spellings (storefront ids)', () => {
  const r0 = rec({ swampBucks: 0 });
  loot.addItem(r0, 'Gator Tooth', 1);
  const r = shop.sell(r0, 'gator-tooth');
  assert.equal(r.ok, true);
  assert.equal(r0.swampBucks, 35);
});
test('shop: selling what you do not own is refused, balance untouched', () => {
  const r0 = rec({ swampBucks: 33 });
  const r = shop.sell(r0, 'Swamp Pearl');
  assert.equal(r.ok, false);
  assert.equal(r0.swampBucks, 33);
});
test('shop: Raid Pass is NOT sellable even when owned', () => {
  const r0 = rec({ swampBucks: 0 });
  loot.addItem(r0, 'Raid Pass', 1);
  const r = shop.sell(r0, 'raid-pass');
  assert.equal(r.ok, false);
  assert.match(r.reason, /does not buy back/);
  assert.equal(loot.countItem(r0, 'Raid Pass'), 1);
  assert.equal(r0.swampBucks, 0);
});
test('shop: Golden Glowshroom sells back at 400', () => {
  const r0 = rec({ swampBucks: 0 });
  loot.addItem(r0, 'Golden Glowshroom', 1);
  const r = shop.sell(r0, 'Golden Glowshroom');
  assert.equal(r.ok, true);
  assert.equal(r0.swampBucks, 400);
});

/* ---------- frames: wardrobe ---------- */
test('frames: buy grants the wardrobe entry and charges exactly once', () => {
  const r0 = rec({ swampBucks: 200 });
  const r = shop.buy(r0, 'cypress-vine', ctx());
  assert.equal(r.ok, true);
  assert.equal(r0.swampBucks, 0);
  assert.equal(avatar.ownsFrame(r0, 'cypress-vine'), true);
  const again = shop.buy(r0, 'cypress-vine', ctx());
  assert.equal(again.ok, false); // already owned: refused...
  assert.equal(r0.swampBucks, 0); // ...and never double-charged
  assert.deepEqual(r0.frames, ['cypress-vine']);
});
test('frames: apply gate - equip requires ownership', () => {
  const r0 = rec({});
  assert.equal(avatar.ownsFrame(r0, 'murk-royalty'), false);
  assert.equal(avatar.equipFrame(r0, 'murk-royalty'), false); // /avatarframe apply refuses on this
  assert.equal(r0.equippedFrame, null);
  avatar.grantFrame(r0, 'murk-royalty');
  assert.equal(avatar.equipFrame(r0, 'murk-royalty'), true);
  assert.equal(avatar.equippedFrame(r0).name, 'Murk Royalty Frame');
});
test('frames + backgrounds: wardrobe persists in store.json across a reload', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swamp-store-'));
  const file = path.join(dir, 'store.json');
  const s1 = new Store(file);
  const u = s1.user('u-persist');
  u.swampBucks = 5000;
  assert.equal(shop.buy(u, 'murk-royalty', ctx()).ok, true);
  assert.equal(shop.buy(u, 'neon-bayou', ctx()).ok, true);
  assert.equal(shop.buy(u, 'kings-throne-room', ctx()).ok, true);
  assert.equal(u.equippedBackground, 'kings-throne-room'); // newest owned is worn
  s1.save();
  const s2 = new Store(file);
  const back = s2.user('u-persist');
  assert.equal(avatar.ownsFrame(back, 'murk-royalty'), true);
  assert.deepEqual(back.backgrounds, ['neon-bayou', 'kings-throne-room']);
  assert.equal(backgrounds.equippedBackground(back).name, "King's Throne Room");
  fs.rmSync(dir, { recursive: true, force: true });
});
test('backgrounds: re-buying an owned background is refused without charge', () => {
  const r0 = rec({ swampBucks: 1000 });
  assert.equal(shop.buy(r0, 'neon-bayou', ctx()).ok, true);
  assert.equal(r0.swampBucks, 650);
  const again = shop.buy(r0, 'neon-bayou', ctx());
  assert.equal(again.ok, false);
  assert.equal(r0.swampBucks, 650);
  assert.deepEqual(r0.backgrounds, ['neon-bayou']);
});

/* ---------- specials: consumables ---------- */
test('specials: max-own gates - shield 2, double-down 3, then refused free', () => {
  const r0 = rec({ swampBucks: 5000 });
  assert.equal(shop.buy(r0, 'streak-shield', ctx()).ok, true);
  assert.equal(shop.buy(r0, 'streak-shield', ctx()).ok, true);
  const third = shop.buy(r0, 'streak-shield', ctx());
  assert.equal(third.ok, false);
  assert.equal(shop.countConsumable(r0, 'streak-shield'), 2);
  assert.equal(shop.buy(r0, 'double-down', ctx()).ok, true);
  assert.equal(shop.buy(r0, 'double-down', ctx()).ok, true);
  assert.equal(shop.buy(r0, 'double-down', ctx()).ok, true);
  assert.equal(shop.buy(r0, 'double-down', ctx()).ok, false);
  assert.equal(shop.countConsumable(r0, 'double-down'), 3);
  assert.equal(r0.swampBucks, 5000 - 2 * 180 - 3 * 120);
});
test('specials: Streak Shield saves the streak exactly once', () => {
  const r0 = rec({ streak: 5, lastDailyKey: '2026-11-04', consumables: { 'streak-shield': 1 } });
  const saved = shop.resolveDailyStreak(r0, TODAY, YESTERDAY); // missed 11-05 and 11-06
  assert.equal(saved.shieldUsed, true);
  assert.equal(saved.streak, 6); // kept AND today counts
  assert.equal(shop.countConsumable(r0, 'streak-shield'), 0);
  const next = shop.resolveDailyStreak(r0, '2026-11-09', '2026-11-08'); // miss again, no shield left
  assert.equal(next.shieldUsed, false);
  assert.equal(next.streak, 1);
});
test('specials: shield is NOT spent on a normal yesterday claim or a fresh start', () => {
  const r0 = rec({ streak: 3, lastDailyKey: YESTERDAY, consumables: { 'streak-shield': 1 } });
  const r = shop.resolveDailyStreak(r0, TODAY, YESTERDAY);
  assert.equal(r.streak, 4);
  assert.equal(r.shieldUsed, false);
  assert.equal(shop.countConsumable(r0, 'streak-shield'), 1);
  const fresh = rec({ streak: 0, lastDailyKey: null, consumables: { 'streak-shield': 1 } });
  assert.equal(shop.resolveDailyStreak(fresh, TODAY, YESTERDAY).streak, 1);
  assert.equal(shop.countConsumable(fresh, 'streak-shield'), 1);
});
test('specials: Double-Down doubles Bucks only, on the next claim, then it is gone', () => {
  const r0 = rec({ consumables: { 'double-down': 1 } });
  const first = shop.applyDoubleDown(r0, 50);
  assert.deepEqual(first, { bucks: 100, used: true });
  assert.equal(shop.countConsumable(r0, 'double-down'), 0);
  const second = shop.applyDoubleDown(r0, 50);
  assert.deepEqual(second, { bucks: 50, used: false }); // XP never passes through here at all
});
test('specials: event cooldown - 30 minute channel rule, shared by /raid and /event lure', () => {
  const data = { channelRaidLastAt: { chan1: NOW - 10 * 60 * 1000 } };
  const cd = shop.eventCooldown(data, 'chan1', NOW);
  assert.equal(cd.onCooldown, true);
  assert.equal(Math.round(cd.waitMs / 60000), 20);
  assert.equal(shop.eventCooldown({ channelRaidLastAt: { chan1: NOW - 40 * 60 * 1000 } }, 'chan1', NOW).onCooldown, false);
  assert.equal(shop.eventCooldown({}, 'chanX', NOW).onCooldown, false);
  assert.equal(shop.eventCooldown(null, 'chanX', NOW).onCooldown, false);
});
test('specials: Event Lure is a pocket consumable from the shelf', () => {
  const r0 = rec({ swampBucks: 250 });
  const r = shop.buy(r0, 'event-lure', ctx());
  assert.equal(r.ok, true);
  assert.equal(shop.countConsumable(r0, 'event-lure'), 1);
  assert.equal(shop.consumeConsumable(r0, 'event-lure'), true);
  assert.equal(shop.consumeConsumable(r0, 'event-lure'), false);
});

/* ---------- compositing ---------- */
test('frames: compositing puts the avatar in the ring at 1024x1024', async () => {
  const avatarBuf = await new Jimp(512, 512, 0xff2244ff).getBufferAsync(Jimp.MIME_PNG);
  const out = await avatar.compositeFramedAvatar(avatarBuf, 'cypress-vine');
  const img = await Jimp.read(out);
  assert.equal(img.bitmap.width, 1024);
  assert.equal(img.bitmap.height, 1024);
  const centre = Jimp.intToRGBA(img.getPixelColor(512, 512));
  assert.ok(centre.r > 200 && centre.g < 100, `centre should be the red avatar, got ${JSON.stringify(centre)}`);
  const ring = Jimp.intToRGBA(img.getPixelColor(512, 30));
  assert.equal(ring.a, 255); // ring art is present and opaque near the top
  assert.ok(ring.r < 120, 'ring pixel is frame art, not avatar red');
});

/* ---------- board ---------- */
test('shop: board shows balance, all sections and sell prices', () => {
  const text = shop.boardText(123, rec({}));
  assert.match(text, /123 Swamp Bucks/);
  assert.match(text, /Avatar Decorations/);
  assert.match(text, /Profile Backgrounds/);
  assert.match(text, /Swamp Specials/);
  assert.match(text, /Golden Glowshroom 400/);
  assert.match(text, /not money, cannot be bought with money, and nothing here has any cash value/);
});
