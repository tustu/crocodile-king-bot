'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const xp = require('../src/xp');

// A fixed Wednesday midday in Halifax (2026-11-04 was a Wednesday) - not weekend, not night owl.
const WED_NOON = new Date('2026-11-04T16:00:00Z');

test('no bonuses = x1', () => {
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false });
  assert.equal(r.multiplier, 1);
  assert.equal(r.breakdown.length, 0);
  assert.equal(r.capped, false);
});

test('verified = x1.25', () => {
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, isVerified: true });
  assert.equal(r.multiplier, 1.25);
});

test('booster = x2', () => {
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, isBooster: true });
  assert.equal(r.multiplier, 2);
});

test('royalty = x1.5', () => {
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, isRoyalty: true });
  assert.equal(r.multiplier, 1.5);
});

test('new member (<7 days) = x1.5, old member = none', () => {
  const joined = new Date(WED_NOON.getTime() - 2 * xp.DAY_MS);
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, joinedAt: joined });
  assert.equal(r.multiplier, 1.5);
  const old = new Date(WED_NOON.getTime() - 30 * xp.DAY_MS);
  const r2 = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, joinedAt: old });
  assert.equal(r2.multiplier, 1);
});

test('7+ day streak = x1.2, 6 days = none', () => {
  assert.equal(xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, streak: 7 }).multiplier, 1.2);
  assert.equal(xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, streak: 6 }).multiplier, 1);
});

test('weekend override = x2 and stacks with verified (x2.5)', () => {
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: true, isNightOwl: false, isVerified: true });
  assert.equal(r.multiplier, 2.5);
});

test('weekend auto-detects Saturday in America/Halifax', () => {
  // 2026-11-07 is a Saturday; 16:00Z = 12:00 AST
  const sat = new Date('2026-11-07T16:00:00Z');
  assert.equal(xp.isWeekendInHalifax(sat), true);
  assert.equal(xp.isWeekendInHalifax(WED_NOON), false);
  const r = xp.computeMultiplier({ now: sat });
  assert.ok(r.breakdown.some(b => b.key === 'weekend'));
});

test('night owl override = x1.25 and auto-detects 00:00-04:00 Halifax', () => {
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: true });
  assert.equal(r.multiplier, 1.25);
  // 2026-11-04T05:30:00Z = 01:30 AST -> night owl; 16:00Z = 12:00 AST -> not
  assert.equal(xp.isNightOwlInHalifax(new Date('2026-11-04T05:30:00Z')), true);
  assert.equal(xp.isNightOwlInHalifax(WED_NOON), false);
});

test('event bonus = x2', () => {
  const r = xp.computeMultiplier({ now: WED_NOON, isWeekend: false, isNightOwl: false, eventActive: true });
  assert.equal(r.multiplier, 2);
});

test('CAP: everything stacked caps at x3, raw reported honestly', () => {
  const r = xp.computeMultiplier({
    now: WED_NOON, isWeekend: true, isNightOwl: true, eventActive: true,
    isVerified: true, isBooster: true, isRoyalty: true, streak: 14,
    joinedAt: new Date(WED_NOON.getTime() - xp.DAY_MS),
  });
  assert.equal(r.multiplier, 3);
  assert.equal(r.capped, true);
  assert.ok(r.rawMultiplier > 3);
});

test('applyMultiplier floors and never gives 0 for positive base', () => {
  assert.equal(xp.applyMultiplier(10, 1.25), 12);
  assert.equal(xp.applyMultiplier(1, 1.2), 1);
  assert.equal(xp.applyMultiplier(0, 3), 0);
});

test('level curve: documented values', () => {
  assert.equal(xp.xpForNextLevel(1), 100);
  assert.equal(xp.xpForNextLevel(2), 282);
  assert.equal(xp.xpForNextLevel(3), 519);
  assert.equal(xp.xpForNextLevel(10), 3162);
  assert.equal(xp.totalXpForLevel(1), 0);
  assert.equal(xp.totalXpForLevel(2), 100);
  assert.equal(xp.totalXpForLevel(3), 382);
});

test('levelFromXp round-trips the curve', () => {
  assert.deepEqual(
    (({ level, xpIntoLevel }) => ({ level, xpIntoLevel }))(xp.levelFromXp(0)),
    { level: 1, xpIntoLevel: 0 });
  assert.equal(xp.levelFromXp(99).level, 1);
  assert.equal(xp.levelFromXp(100).level, 2);
  assert.equal(xp.levelFromXp(382).level, 3);
  const at = xp.levelFromXp(xp.totalXpForLevel(20) + 5);
  assert.equal(at.level, 20);
  assert.equal(at.xpIntoLevel, 5);
});

test('bucks for level up = 10 x new level', () => {
  assert.equal(xp.bucksForLevel(2), 20);
  assert.equal(xp.bucksForLevel(50), 500);
});
