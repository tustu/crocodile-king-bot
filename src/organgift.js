'use strict';
/** Swamp Organ gift grants: pending organ cards by Discord username.
 *  Owner order 2026-12-17: THE MIREHEART free, instantly, to
 *  @whoreu @irish_tanker @anmytn. Same pattern as kinggift.js: the
 *  grant sits in store.data.organGifts.pending until that username
 *  is seen active, then it is claimed exactly once (reserved
 *  synchronously before any await), the organ lands in their
 *  collection (duplicates count - already owning one still grants),
 *  announced once in the rewards channel (announce fallback, silent
 *  if neither set, pinging only the recipient). No DMs. */
const path = require('path');
const { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const panelPost = require('./panelpost');
const rewards = require('./rewards');
const { normalizeUsername } = require('./kinggift');

const SEED_KEY = 'mireheart-gift-2026-12-17';
const SEED_ORGAN_ID = 'organ-mireheart';
const SEED_USERNAMES = ['whoreu', 'irish_tanker', 'anmytn'];
const SEED_REASON = 'a gift from the King';

function ensureState(store) {
  if (!store.data || typeof store.data !== 'object') store.data = {};
  let s = store.data.organGifts;
  if (!s || typeof s !== 'object' || Array.isArray(s)) {
    s = { seeds: {}, pending: [], claimed: [] };
    store.data.organGifts = s;
  }
  if (!s.seeds || typeof s.seeds !== 'object' || Array.isArray(s.seeds)) s.seeds = {};
  if (!Array.isArray(s.pending)) s.pending = [];
  if (!Array.isArray(s.claimed)) s.claimed = [];
  return s;
}

/** Seed the three Mireheart gifts once, ever. Marker lives in the
 *  books, so claimed gifts never re-seed on restart/books import. */
function ensureSeeded(store, now = Date.now()) {
  const s = ensureState(store);
  if (s.seeds[SEED_KEY]) return false;
  for (const username of SEED_USERNAMES) {
    s.pending.push({
      id: `${SEED_KEY}:${username}`,
      username,
      organId: SEED_ORGAN_ID,
      reason: SEED_REASON,
      seedKey: SEED_KEY,
      createdAt: now,
      createdBy: 'king',
    });
  }
  s.seeds[SEED_KEY] = { seededAt: now, usernames: [...SEED_USERNAMES], organId: SEED_ORGAN_ID };
  return true;
}

function hasPending(store, username) {
  const name = normalizeUsername(username);
  if (!name) return false;
  if (ensureSeeded(store) && typeof store.save === 'function') store.save();
  return ensureState(store).pending.some(g => normalizeUsername(g.username) === name);
}

function userRecord(store, userId) {
  if (typeof store.user === 'function') return store.user(userId);
  if (!store.data.users || typeof store.data.users !== 'object') store.data.users = {};
  if (!store.data.users[userId]) store.data.users[userId] = { userId, swampBucks: 0 };
  return store.data.users[userId];
}

/** Announce a claim once: rewards channel, else announce, else
 *  silent. Only the recipient is pinged. Never throws. */
async function announceClaim(ctx, guild, user, grants) {
  const channelId = (ctx.config && (ctx.config.rewardsChannelId || ctx.config.announceChannelId)) || null;
  if (!guild || !channelId) return { announced: false, reason: 'no channel set' };
  const organ = rewards.organById(grants[0].organId) || rewards.ORGANS[0];
  const content = `👑🫀 <@${user.id}> - the King has a gift for you: **${organ.name}** `
    + `(${organ.collection}, Power XP ${organ.powerXp}) - free, ${grants[0].reason}. `
    + 'It is in your collection now. Long live the swamp.';
  const files = [];
  const artPath = path.join(__dirname, '..', 'assets', 'rewards', organ.file);
  const e = new EmbedBuilder().setColor(0x8e0e1e)
    .setTitle(`🫀 ${organ.name} - ${organ.collection}`)
    .setDescription(`**Power XP ${organ.powerXp}**\n\n*Organ Lore:* ${organ.lore}\n\n`
      + `**Superpower - ${organ.superpower.name}:** ${organ.superpower.desc}`);
  try {
    const f = new AttachmentBuilder(artPath, { name: path.basename(organ.file) });
    e.setImage(`attachment://${path.basename(organ.file)}`);
    files.push(f);
  } catch { /* art is decoration; the grant already landed */ }
  const { msg, error } = await panelPost.postPanel(guild, channelId, {
    content, embeds: [e], files,
    components: [new ActionRowBuilder().addComponents(new ButtonBuilder()
      .setCustomId(`bm:flip:organ:${organ.key}:back`)
      .setLabel('🔄 Flip Mireheart to Back').setStyle(ButtonStyle.Primary))],
    allowedMentions: { users: [String(user.id)] },
  }, 'organ-gift');
  return { announced: !!msg, error: error || null };
}

/** Claim every pending organ grant for this username, exactly once.
 *  Duplicates count: already owning the organ still grants a copy.
 *  Returns { claimed: [grants], announcePromise }. */
async function claimForUser(ctx, user, guild, now = Date.now()) {
  const none = { claimed: [], announcePromise: Promise.resolve({ announced: false }) };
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
  if (typeof store.save === 'function') store.save(); // reservation durable before grant

  const rec = userRecord(store, String(user.id));
  const u = rewards.ensureUserRewards(rec);
  for (const g of claimed) {
    const organ = rewards.organById(g.organId) || rewards.ORGANS[0];
    g.copiesAfter = rewards.grantOrgan(u, organ);
    g.status = 'claimed';
  }
  if (typeof store.save === 'function') store.save();

  for (const g of claimed) g.announcedAt = Date.now();
  if (typeof store.save === 'function') store.save();
  const announcePromise = announceClaim(ctx, guild, user, claimed)
    .then(r => {
      for (const g of claimed) { g.announced = r.announced; if (r.error) g.announceError = r.error; }
      if (typeof store.save === 'function') store.save();
      return r;
    })
    .catch(e => ({ announced: false, error: e && e.message ? e.message : String(e) }));
  return { claimed, announcePromise };
}

module.exports = {
  SEED_KEY, SEED_ORGAN_ID, SEED_USERNAMES, SEED_REASON,
  ensureState, ensureSeeded, hasPending, claimForUser, announceClaim,
};
