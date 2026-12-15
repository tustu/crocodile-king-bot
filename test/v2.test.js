'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const xp = require('../src/xp');
const factions = require('../src/factions');
const loot = require('../src/loot');
const titles = require('../src/titles');
const questgen = require('../src/questgen');

const WED_NOON = new Date('2026-11-04T16:00:00Z');
const base = { now: WED_NOON, isWeekend: false, isNightOwl: false };

/* ---------- xp: timed VIP pass flag ---------- */
test('xp: hasPass alone gives the x1.5 line under the pass key', () => {
  const r = xp.computeMultiplier({ ...base, hasPass: true });
  assert.equal(r.multiplier, 1.5);
  assert.equal(r.breakdown.length, 1);
  assert.equal(r.breakdown[0].key, 'pass');
});
test('xp: hasPass + isRoyalty never double-counts (still x1.5, royalty label wins)', () => {
  const r = xp.computeMultiplier({ ...base, hasPass: true, isRoyalty: true });
  assert.equal(r.multiplier, 1.5);
  assert.equal(r.breakdown.filter(b => b.factor === 1.5).length, 1);
  assert.equal(r.breakdown[0].key, 'royalty');
});
test('xp: passLabel is used for the pass line', () => {
  const r = xp.computeMultiplier({ ...base, hasPass: true, passLabel: 'VIP Pass (timed)' });
  assert.equal(r.breakdown[0].label, 'VIP Pass (timed)');
});
test('xp: pass stacks with other bonuses like royalty does', () => {
  const r = xp.computeMultiplier({ ...base, hasPass: true, isVerified: true });
  assert.equal(r.multiplier, 1.875);
});

/* ---------- factions ---------- */
test('factions: the three banners exist with King-flavoured names', () => {
  assert.deepEqual(factions.FACTIONS.map(f => f.name), ["King's Court", 'Cypress Clan', 'Glowshroom Circle']);
  assert.equal(factions.resolveFaction('cypress-clan').name, 'Cypress Clan');
  assert.equal(factions.resolveFaction("King's Court").id, 'kings-court');
});
test('factions: isoWeekKey is sane and stable', () => {
  assert.equal(factions.isoWeekKey(new Date('2026-11-04T12:00:00Z')), '2026-W45');
  assert.equal(factions.isoWeekKey(new Date('2026-11-09T12:00:00Z')), '2026-W46');
  assert.equal(factions.isoWeekKey(new Date('2026-01-01T12:00:00Z')), '2026-W01');
});
test('factions: weekly pool math - base XP lands in week + all-time, weeks stay separate', () => {
  const data = {};
  factions.addFactionXp(data, 'kings-court', 100, new Date('2026-11-04T12:00:00Z'));
  factions.addFactionXp(data, 'kings-court', 50, new Date('2026-11-05T12:00:00Z'));
  factions.addFactionXp(data, 'cypress-clan', 70, new Date('2026-11-05T12:00:00Z'));
  factions.addFactionXp(data, 'kings-court', 10, new Date('2026-11-09T12:00:00Z')); // next week
  const s = factions.standings(data, new Date('2026-11-05T12:00:00Z'));
  assert.equal(s.weekKey, '2026-W45');
  assert.equal(s.week.find(r => r.name === "King's Court").xp, 150);
  assert.equal(s.week.find(r => r.name === 'Cypress Clan').xp, 70);
  assert.equal(s.allTime.find(r => r.name === "King's Court").xp, 160);
  assert.equal(s.week[0].name, "King's Court"); // sorted desc
  const s2 = factions.standings(data, new Date('2026-11-09T12:00:00Z'));
  assert.equal(s2.week.find(r => r.name === "King's Court").xp, 10);
});
test('factions: no faction / zero amount is a no-op', () => {
  const data = {};
  assert.equal(factions.addFactionXp(data, null, 100), null);
  assert.equal(factions.addFactionXp(data, 'kings-court', 0), null);
});
test('factions: first join free, switch costs 50 with 7-day cooldown, clears nothing', () => {
  const rec = { faction: null, swampBucks: 100, factionLastSwitchAt: 0, factionJoinedAt: null };
  assert.deepEqual(
    (({ ok, cost, isSwitch }) => ({ ok, cost, isSwitch }))(factions.checkFactionChange(rec, 'kings-court')),
    { ok: true, cost: 0, isSwitch: false });
  rec.faction = 'kings-court'; rec.factionLastSwitchAt = Date.now();
  const cool = factions.checkFactionChange(rec, 'cypress-clan');
  assert.equal(cool.ok, false); assert.match(cool.reason, /cooldown/);
  rec.factionLastSwitchAt = Date.now() - 8 * 24 * 3600 * 1000;
  rec.swampBucks = 10;
  const broke = factions.checkFactionChange(rec, 'cypress-clan');
  assert.equal(broke.ok, false); assert.match(broke.reason, /50 Swamp Bucks/);
  rec.swampBucks = 100;
  assert.equal(factions.checkFactionChange(rec, 'cypress-clan').ok, true);
  assert.equal(factions.checkFactionChange(rec, 'kings-court').ok, false); // already in it
});
test('rep: rank thresholds', () => {
  assert.equal(factions.repRankFor(0), 'Unknown');
  assert.equal(factions.repRankFor(10), 'Known in the Murk');
  assert.equal(factions.repRankFor(30), 'Swamp Trusted');
  assert.equal(factions.repRankFor(75), "King's Favourite");
  assert.equal(factions.repRankFor(150), 'Legend of THE SWAMP');
  assert.equal(factions.repRankFor(999), 'Legend of THE SWAMP');
});

/* ---------- loot ---------- */
test('loot: table has all 7 items incl. Raid Pass and Golden Glowshroom, weights sum 100', () => {
  const names = loot.LOOT_TABLE.map(i => i.name);
  for (const n of ['Glowshroom', 'Gator Tooth', 'Swamp Pearl', 'Cypress Charm', 'Firefly Jar', 'Raid Pass', 'Golden Glowshroom']) {
    assert.ok(names.includes(n), n);
  }
  assert.equal(loot.TOTAL_WEIGHT, 100);
});
test('loot: seeded RNG makes rolls deterministic and in-table', () => {
  const a = loot.rollLootMany(25, loot.mulberry32(42));
  const b = loot.rollLootMany(25, loot.mulberry32(42));
  assert.deepEqual(a, b);
  for (const name of a) assert.ok(loot.lootItem(name), name);
});
test('loot: extreme RNG values hit the ends of the table', () => {
  assert.equal(loot.rollLoot(() => 0), 'Glowshroom'); // first item
  assert.equal(loot.rollLoot(() => 0.999999), 'Golden Glowshroom'); // last, rarest item
});
test('loot: Raid Pass is reachable by roll and inventory helpers behave', () => {
  // weight: Raid Pass band starts at 94/100
  assert.equal(loot.rollLoot(() => 0.95), 'Raid Pass');
  const rec = {};
  assert.equal(loot.countItem(rec, 'Raid Pass'), 0);
  loot.addItem(rec, 'Raid Pass', 2);
  assert.equal(loot.countItem(rec, 'Raid Pass'), 2);
  assert.equal(loot.consumeItem(rec, 'Raid Pass'), true);
  assert.equal(loot.countItem(rec, 'Raid Pass'), 1);
  assert.equal(loot.consumeItem(rec, 'Raid Pass', 5), false);
  assert.equal(loot.addItem(rec, 'Not A Real Item'), false);
  assert.equal(loot.inventoryCount(rec), 1);
});

/* ---------- booster pack month gate ---------- */
test('booster: month key is YYYY-MM in Halifax', () => {
  assert.equal(loot.monthKeyInHalifax(new Date('2026-11-07T16:00:00Z')), '2026-11');
  // 2026-12-01T02:00:00Z is still Nov 30 in Halifax (AST, UTC-4)
  assert.equal(loot.monthKeyInHalifax(new Date('2026-12-01T02:00:00Z')), '2026-11');
  assert.equal(loot.monthKeyInHalifax(new Date('2026-12-01T05:00:00Z')), '2026-12');
  assert.equal(loot.monthNameInHalifax(new Date('2026-11-07T16:00:00Z')), 'November');
});
test('booster: first boost pays, same month never double-pays', () => {
  const rec = { lastBoostPackMonth: null };
  const nov = new Date('2026-11-07T16:00:00Z');
  assert.equal(loot.boosterPackEligible(rec, true, nov), true);
  rec.lastBoostPackMonth = loot.monthKeyInHalifax(nov); // pack paid
  assert.equal(loot.boosterPackEligible(rec, true, new Date('2026-11-20T16:00:00Z')), false);
  assert.equal(loot.boosterPackEligible(rec, true, nov), false);
});
test('booster: next month pays again while boosting', () => {
  const rec = { lastBoostPackMonth: '2026-11' };
  assert.equal(loot.boosterPackEligible(rec, true, new Date('2026-12-02T16:00:00Z')), true);
});
test('booster: lapse pays nothing, return in a later month pays again', () => {
  const rec = { lastBoostPackMonth: '2026-11' };
  // December: boost lapsed -> not boosting -> no pack even though month differs
  assert.equal(loot.boosterPackEligible(rec, false, new Date('2026-12-02T16:00:00Z')), false);
  // January: boost returns -> pays
  assert.equal(loot.boosterPackEligible(rec, true, new Date('2027-01-05T16:00:00Z')), true);
  // ...but a return in the SAME month the last pack paid does not double-pay
  const rec2 = { lastBoostPackMonth: '2026-11' };
  assert.equal(loot.boosterPackEligible(rec2, false, new Date('2026-11-10T16:00:00Z')), false);
  assert.equal(loot.boosterPackEligible(rec2, true, new Date('2026-11-12T16:00:00Z')), false);
});
test('booster: Swamp Booster title exists in the achievement list', () => {
  assert.equal(titles.ACHIEVEMENT_TITLES.booster.name, 'Swamp Booster');
});

/* ---------- titles ---------- */
test('titles: generation is deterministic per member and well-formed', () => {
  const t1 = titles.generateTitle('user-123');
  const t2 = titles.generateTitle('user-123');
  assert.equal(t1, t2);
  const [adj, ...rest] = t1.split(' ');
  assert.ok(titles.ADJECTIVES.includes(adj), t1);
  assert.ok(titles.NOUNS.includes(rest.join(' ')), t1);
});
test('titles: different members usually mint different titles (spread over combos)', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(titles.generateTitle('member-' + i));
  assert.ok(seen.size >= 8, `only ${seen.size} distinct titles from 40 members`);
});
test('titles: mint at level 5 only once; re-roll once per level', () => {
  const rec = { userId: 'u1' };
  assert.equal(titles.mintGeneratedTitle(rec, 4), null);
  const minted = titles.mintGeneratedTitle(rec, 5);
  assert.ok(minted);
  assert.equal(titles.mintGeneratedTitle(rec, 6), null); // already minted
  const sameLevel = titles.regenerateTitle(rec, 5);
  assert.equal(sameLevel.ok, false); // minted AT 5 counts as this level's roll
  const next = titles.regenerateTitle(rec, 6);
  assert.equal(next.ok, true);
  assert.equal(titles.regenerateTitle(rec, 6).ok, false); // once per level
});
test('titles: achievement unlocks are once-only and set active when empty', () => {
  const rec = { userId: 'u2' };
  const first = titles.unlockAchievement(rec, 'firstQuest');
  assert.equal(first, titles.ACHIEVEMENT_TITLES.firstQuest.name);
  assert.equal(rec.activeTitle, first);
  assert.equal(titles.unlockAchievement(rec, 'firstQuest'), null);
  assert.ok(titles.ownedTitles(rec).includes(first));
  assert.equal(titles.unlockAchievement(rec, 'no-such-key'), null);
});

/* ---------- quest generator ---------- */
test('questgen: only tracked activity types, targets and rewards inside documented ranges', () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const level of [1, 5, 12, 30]) {
      const q = questgen.generateSideQuest({ level, seed });
      assert.ok(questgen.TYPES.includes(q.type), q.type);
      const spec = questgen.TYPE_SPECS[q.type];
      assert.ok(q.target >= spec.min && q.target <= spec.max, `${q.type} target ${q.target} out of ${spec.min}-${spec.max} at level ${level}`);
      assert.ok(q.rewardXp >= q.target * spec.xpPerUnit, 'reward scales with target');
      assert.ok(q.rewardBucks >= 5);
      assert.ok(q.label.includes(q.theme.slice(0, 12)) || q.label.length > 10);
    }
  }
});
test('questgen: seeded generation is deterministic', () => {
  const a = questgen.generateSideQuest({ level: 7, seed: 99 });
  const b = questgen.generateSideQuest({ level: 7, seed: 99 });
  assert.deepEqual(a, b);
});
test('questgen: higher level trends to bigger targets on average', () => {
  const avg = (level) => {
    let total = 0; const n = 40;
    for (let s = 1; s <= n; s++) total += questgen.generateSideQuest({ level, seed: s * 7, type: 'messages' }).target;
    return total / n;
  };
  assert.ok(avg(20) > avg(1), `lvl20 ${avg(20)} should exceed lvl1 ${avg(1)}`);
});
