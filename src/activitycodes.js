'use strict';
/** Activity-earned Black Market redeem codes (owner order 2026-12-16).
 * Members earn personal codes automatically by server activity and redeem
 * them with the 🏷️ Redeem Code button on THE SWAMP BLACK MARKET storefront.
 * NO DM rule: codes are shown only in ephemeral replies (the earning reply
 * where one exists, 💰 My Balance, and the 🏷️ Redeem Code list) - never
 * posted in a channel, never DM'd. Public announcements only say a code
 * was earned and where to find it, never the code itself.
 * Activity codes are owner-only, once per member, and expire.
 * Thresholds/rewards below are BUILDER PLACEHOLDERS - owner to tune. */
const crypto = require('crypto');

const DAY = 24 * 60 * 60 * 1000;
/* Placeholder thresholds/rewards (builder-set, owner to tune):
 * counting: landing a counting milestone (existing milestoneEvery)
 * streak:   every 7-day daily streak milestone
 * level:    every 5 levels reached
 * quest:    every 5 quest completions (daily + side quests)
 * event:    every 5 event check-ins
 * clan:     5 clan plays in one day
 * booster:  monthly Booster Pack */
const ACTIVITY_REWARDS = {
  counting: { label: 'Counting milestone', bucks: 75, expiryDays: 30 },
  streak:   { label: 'Daily streak milestone', bucks: 100, expiryDays: 30 },
  level:    { label: 'Level milestone', bucks: 150, expiryDays: 30 },
  quest:    { label: 'Quest completions', bucks: 100, expiryDays: 30 },
  event:    { label: 'Event check-ins', bucks: 100, expiryDays: 30 },
  clan:     { label: 'Clan daily plays', bucks: 75, expiryDays: 30 },
  booster:  { label: 'Booster monthly pack', bucks: 250, productId: 'box:royal', expiryDays: 45 },
};
const THRESHOLDS = { streakEvery: 7, levelEvery: 5, questEvery: 5, eventEvery: 5, clanPlaysPerDay: 5 };

function ensureActivity(rec) {
  if (!rec.market || typeof rec.market !== 'object') rec.market = {};
  const m = rec.market;
  if (!Array.isArray(m.earnedCodes)) m.earnedCodes = [];
  if (!Array.isArray(m.activityCodeKeys)) m.activityCodeKeys = [];
  if (!m.activityCounts || typeof m.activityCounts !== 'object') m.activityCounts = {};
  return m;
}
function codesState(ctx) {
  if (!ctx.store.data.blackmarket) ctx.store.data.blackmarket = { panelMessageId: null, panelChannelId: null, codes: {} };
  const s = ctx.store.data.blackmarket;
  if (!s.codes || typeof s.codes !== 'object') s.codes = {};
  return s;
}
function makeCode(codes, rng) {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  for (let tries = 0; tries < 50; tries++) {
    let body = '';
    for (let i = 0; i < 6; i++) {
      const n = rng ? Math.floor(rng() * alphabet.length) : crypto.randomInt(alphabet.length);
      body += alphabet[n % alphabet.length];
    }
    const code = `SWAMP-${body}`;
    if (!codes[code]) return code;
  }
  return `SWAMP-${Date.now().toString(36).toUpperCase()}`;
}
/**
 * Earn a personal activity code. dedupeKey makes each milestone pay once
 * ever (e.g. `level:10`, `streak:14`, `counting:300`, `booster:2026-12`),
 * so re-runs/backfills/setup re-picks never re-issue. Returns the entry
 * {code, ...} or null if already earned / unknown source.
 * Caller saves the store (every hook site already does). */
function earnActivityCode(ctx, rec, userId, source, dedupeKey, opts = {}) {
  const reward = ACTIVITY_REWARDS[source];
  if (!reward || !userId || !dedupeKey) return null;
  const m = ensureActivity(rec);
  const key = `${source}:${dedupeKey}`;
  if (m.activityCodeKeys.includes(key)) return null;
  const s = codesState(ctx);
  const now = opts.now || Date.now();
  const code = makeCode(s.codes, opts.rng);
  const entry = {
    bucks: reward.bucks, productId: reward.productId || null,
    maxUses: 1, usedBy: [], createdBy: 'activity', at: now,
    source, sourceLabel: reward.label, ownerId: userId,
    expiresAt: now + reward.expiryDays * DAY,
  };
  s.codes[code] = entry;
  m.activityCodeKeys.push(key);
  m.earnedCodes.push({ code, source, at: now, expiresAt: entry.expiresAt });
  return { code, ...entry };
}
/** Count an activity; earn when the running total hits the threshold. */
function countActivity(ctx, rec, userId, source, every, opts = {}) {
  const m = ensureActivity(rec);
  m.activityCounts[source] = (m.activityCounts[source] || 0) + 1;
  const total = m.activityCounts[source];
  if (every > 0 && total % every === 0)
    return earnActivityCode(ctx, rec, userId, source, `total:${total}`, opts);
  return null;
}
/** Member's earned codes with live status, newest first. */
function listEarnedCodes(ctx, rec, userId, now = Date.now()) {
  const m = ensureActivity(rec);
  const s = codesState(ctx);
  return m.earnedCodes.slice().reverse().map(e => {
    const entry = s.codes[e.code] || {};
    const redeemed = !!(entry.usedBy && entry.usedBy.includes(userId));
    const expired = !redeemed && entry.expiresAt && now > entry.expiresAt;
    return { code: e.code, source: e.source, sourceLabel: entry.sourceLabel || (ACTIVITY_REWARDS[e.source] || {}).label || e.source,
      bucks: entry.bucks || 0, productId: entry.productId || null,
      at: e.at, expiresAt: entry.expiresAt || e.expiresAt || null,
      status: redeemed ? 'redeemed' : expired ? 'expired' : 'ready' };
  });
}
function readyCodes(ctx, rec, userId, now = Date.now()) {
  return listEarnedCodes(ctx, rec, userId, now).filter(c => c.status === 'ready');
}
/** Validate a redemption. Returns error text or null. Staff codes
 *  (no ownerId / no expiry) keep working exactly as before. */
function redeemError(entry, userId, now = Date.now()) {
  if (!entry) return '🏷️ That code is not in the King\'s book.';
  if (entry.ownerId && entry.ownerId !== userId)
    return '🏷️ That is another member\'s activity code - yours live under 🏷️ Redeem Code / 💰 My Balance.';
  if (entry.usedBy && entry.usedBy.includes(userId)) return '🏷️ You already redeemed that code.';
  if (entry.expiresAt && now > entry.expiresAt) return '🏷️ That code expired - earn a fresh one through server activity.';
  if (entry.maxUses && (entry.usedBy || []).length >= entry.maxUses) return '🏷️ That code is spent.';
  return null;
}
/** Private line for an ephemeral reply: shows the code (only they see it). */
function privateNote(earned) {
  if (!earned) return '';
  const reward = earned.productId ? `**${earned.bucks} Swamp Bucks** + a mystery box` : `**${earned.bucks} Swamp Bucks**`;
  return `\n🏷️ **Activity code earned** (${earned.sourceLabel}): \`${earned.code}\` - redeem it for ${reward} with the 🏷️ Redeem Code button at THE SWAMP BLACK MARKET before <t:${Math.floor(earned.expiresAt / 1000)}:D>. Only you can see this.`;
}
/** Public line for channel announcements: NEVER includes the code. */
function publicNote(earned) {
  if (!earned) return '';
  return `\n🏷️ An activity redeem code was earned - find it privately under 💰 My Balance / 🏷️ Redeem Code at THE SWAMP BLACK MARKET.`;
}
function balanceCodesText(ctx, rec, userId, now = Date.now()) {
  const ready = readyCodes(ctx, rec, userId, now);
  if (!ready.length)
    return '\n🏷️ Activity codes: none waiting - earn them by counting milestones, daily streaks, level-ups, quests, event check-ins, clan plays and boosting.';
  return '\n🏷️ **Your activity codes** (only you see this):\n' + ready.map(c =>
    `• \`${c.code}\` - ${c.sourceLabel}: **${c.bucks} SB**${c.productId ? ' + mystery box' : ''}, expires <t:${Math.floor(c.expiresAt / 1000)}:D>`).join('\n')
    + '\nRedeem with the 🏷️ Redeem Code button on the storefront.';
}

module.exports = {
  ACTIVITY_REWARDS, THRESHOLDS, ensureActivity, codesState,
  earnActivityCode, countActivity, listEarnedCodes, readyCodes,
  redeemError, privateNote, publicNote, balanceCodesText,
};
