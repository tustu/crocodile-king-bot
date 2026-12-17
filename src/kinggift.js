'use strict';
/** King gift grants: pending Swamp Bucks by Discord username.
 *  For members whose IDs are not in the books yet. A grant sits in
 *  store.data.kingGifts.pending until that username is seen active
 *  (message / interaction / join / reaction / voice), then it is
 *  claimed exactly once: reserved synchronously before any await,
 *  credited via bucksBridge, announced once in the rewards channel
 *  (announce channel fallback, silent if neither is set, pinging
 *  only the recipient). No DMs, no chat-channel fallback. */
const panelPost = require('./panelpost');

const SEED_KEY = 'king-gift-2026-12-16';
const SEED_AMOUNT = 2000;
const SEED_USERNAMES = [
  'irish_tanker', 'anmytn', 'whoreu',
  'wild.free.king', 'real_tanka', 'redapting',
];
const SEED_REASON = 'for starting the server - a gift from the King';

function normalizeUsername(raw) {
  return String(raw || '').trim().replace(/^@+/, '').toLowerCase();
}

function ensureState(store) {
  if (!store.data || typeof store.data !== 'object') store.data = {};
  let s = store.data.kingGifts;
  if (!s || typeof s !== 'object' || Array.isArray(s)) {
    s = { seeds: {}, pending: [], claimed: [] };
    store.data.kingGifts = s;
  }
  if (!s.seeds || typeof s.seeds !== 'object' || Array.isArray(s.seeds)) s.seeds = {};
  if (!Array.isArray(s.pending)) s.pending = [];
  if (!Array.isArray(s.claimed)) s.claimed = [];
  return s;
}

/** Seed the six founder gifts once, ever. The seed marker lives in
 *  the books, so claimed gifts are never re-seeded on restart or
 *  after a books import. Returns true if anything changed. */
function ensureSeeded(store, now = Date.now()) {
  const s = ensureState(store);
  if (s.seeds[SEED_KEY]) return false;
  for (const username of SEED_USERNAMES) {
    s.pending.push({
      id: `${SEED_KEY}:${username}`,
      username,
      amount: SEED_AMOUNT,
      reason: SEED_REASON,
      seedKey: SEED_KEY,
      createdAt: now,
      createdBy: 'king',
    });
  }
  s.seeds[SEED_KEY] = { seededAt: now, usernames: [...SEED_USERNAMES], amount: SEED_AMOUNT };
  return true;
}

function addGrant(store, { username, amount, reason, createdBy } = {}, now = Date.now()) {
  const name = normalizeUsername(username);
  const amt = Math.floor(Number(amount) || 0);
  if (!name || /\s/.test(name)) return { ok: false, error: 'Give a Discord username (no spaces, @ optional).' };
  if (amt < 1 || amt > 1000000) return { ok: false, error: 'Amount must be between 1 and 1,000,000 Swamp Bucks.' };
  const s = ensureState(store);
  const grant = {
    id: `kinggift-${now}-${Math.random().toString(36).slice(2, 8)}`,
    username: name,
    amount: amt,
    reason: String(reason || 'a gift from the King').slice(0, 200),
    createdAt: now,
    createdBy: createdBy || null,
  };
  s.pending.push(grant);
  return { ok: true, grant };
}

function hasPending(store, username) {
  const name = normalizeUsername(username);
  if (!name) return false;
  // Seeding here too: books imported after boot may predate the seed.
  if (ensureSeeded(store) && typeof store.save === 'function') store.save();
  return ensureState(store).pending.some(g => normalizeUsername(g.username) === name);
}

function userRecord(store, userId) {
  if (typeof store.user === 'function') return store.user(userId);
  if (!store.data.users || typeof store.data.users !== 'object') store.data.users = {};
  if (!store.data.users[userId]) store.data.users[userId] = { userId, swampBucks: 0 };
  return store.data.users[userId];
}

/** Announce a claim once: rewards channel, else announce channel,
 *  else silent. Only the recipient is pinged. Never throws. */
async function announceClaim(ctx, guild, user, grants, total) {
  const channelId = (ctx.config && (ctx.config.rewardsChannelId || ctx.config.announceChannelId)) || null;
  if (!guild || !channelId) return { announced: false, reason: 'no channel set' };
  const reasons = [...new Set(grants.map(g => g.reason).filter(Boolean))];
  const content = `👑🐊 <@${user.id}> - the King has a gift for you: **${total.toLocaleString('en-US')} Swamp Bucks**`
    + `${reasons.length ? ` (${reasons.join('; ')})` : ''}. Credited to your book. Long live the swamp.`;
  const { msg, error } = await panelPost.postPanel(guild, channelId, {
    content,
    allowedMentions: { users: [String(user.id)] },
  }, 'king-gift');
  return { announced: !!msg, error: error || null };
}

/** Claim every pending grant for this username, exactly once.
 *  Reservation is synchronous (pending -> claimed before any await)
 *  so concurrent message+interaction hooks can never double-pay.
 *  Returns { claimed: [grants], total, announcePromise }. */
async function claimForUser(ctx, user, guild, now = Date.now()) {
  const none = { claimed: [], total: 0, announcePromise: Promise.resolve({ announced: false }) };
  if (!user || user.bot || !user.id) return none;
  const name = normalizeUsername(user.username);
  if (!name) return none;
  const store = ctx.store;
  ensureSeeded(store, now);
  const s = ensureState(store);
  const mine = [];
  s.pending = s.pending.filter(g => {
    if (normalizeUsername(g.username) === name) { mine.push(g); return false; }
    return true;
  });
  if (!mine.length) return none;
  const claimed = mine.map(g => ({
    ...g, status: 'claiming', claimedBy: String(user.id),
    claimedUsername: name, claimedAt: now, announcedAt: null,
  }));
  s.claimed.push(...claimed);
  if (typeof store.save === 'function') store.save(); // reservation durable before credit

  const rec = userRecord(store, String(user.id));
  let total = 0;
  for (const g of claimed) {
    try {
      if (ctx.bucksBridge && typeof ctx.bucksBridge.adjust === 'function')
        await ctx.bucksBridge.adjust(rec, g.amount, `king gift: ${g.reason}`, `king-gift:${g.id}:${user.id}`);
      else rec.swampBucks = Math.floor(rec.swampBucks || 0) + g.amount;
    } catch (e) {
      // The gift must land: fall back to the local book.
      rec.swampBucks = Math.floor(rec.swampBucks || 0) + g.amount;
      g.creditError = e && e.message ? e.message : String(e);
    }
    g.status = 'claimed';
    total += g.amount;
  }
  if (typeof store.save === 'function') store.save();

  // Announce in the background so interaction acks never wait on it;
  // announcedAt is stamped before sending, so it can only fire once.
  for (const g of claimed) g.announcedAt = Date.now();
  if (typeof store.save === 'function') store.save();
  const announcePromise = announceClaim(ctx, guild, user, claimed, total)
    .then(r => {
      for (const g of claimed) { g.announced = r.announced; if (r.error) g.announceError = r.error; }
      if (typeof store.save === 'function') store.save();
      return r;
    })
    .catch(e => ({ announced: false, error: e && e.message ? e.message : String(e) }));
  return { claimed, total, announcePromise };
}

function listText(store) {
  ensureSeeded(store);
  const s = ensureState(store);
  const lines = ['👑 **King gifts**'];
  lines.push(s.pending.length
    ? `**Pending (${s.pending.length}):**\n` + s.pending.map(g =>
      `• @${g.username} - **${g.amount.toLocaleString('en-US')} Swamp Bucks** (${g.reason})`).join('\n')
    : '**Pending:** none');
  const recent = s.claimed.slice(-10).reverse();
  lines.push(recent.length
    ? `**Claimed (latest ${recent.length} of ${s.claimed.length}):**\n` + recent.map(g =>
      `• @${g.username} - **${g.amount.toLocaleString('en-US')} Swamp Bucks** → <@${g.claimedBy}>`).join('\n')
    : '**Claimed:** none yet');
  return lines.join('\n\n').slice(0, 1900);
}

/** /kinggift add|list - admin only, ephemeral replies. */
async function handleKingGiftCommand(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true, allowedMentions: { parse: [] } });
  if (!ctx.isAdmin) return eph('Admins only - gifts from the King are crown business.');
  const sub = interaction.options.getSubcommand();
  if (sub === 'add') {
    const r = addGrant(ctx.store, {
      username: interaction.options.getString('username'),
      amount: interaction.options.getInteger('amount'),
      reason: interaction.options.getString('reason') || undefined,
      createdBy: interaction.user && interaction.user.id,
    });
    if (!r.ok) return eph(r.error);
    if (typeof ctx.store.save === 'function') ctx.store.save();
    return eph(`👑 Queued: **${r.grant.amount.toLocaleString('en-US')} Swamp Bucks** for @${r.grant.username} (${r.grant.reason}). `
      + 'It lands automatically the next time they are active in the server, announced once in the rewards channel.');
  }
  return eph(listText(ctx.store));
}

module.exports = {
  SEED_KEY, SEED_AMOUNT, SEED_USERNAMES, SEED_REASON,
  normalizeUsername, ensureState, ensureSeeded, addGrant,
  hasPending, claimForUser, announceClaim, listText, handleKingGiftCommand,
};
