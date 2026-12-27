'use strict';
/** Swamp Art Challenge - First Light of 2027 (owner order 2026-12-27).
 * ONE post only, ever: pinned in the set Swamp Art channel
 * (artChannelId) with the owner's exact image + exact text. Runs on
 * boot + after books import. Dedupe follows the announces pattern:
 * the stamp is claimed and saved in the books BEFORE sending, so a
 * restart, redeploy or books import can never repost it. Before
 * posting it also scans the bot's own pinned + recent posts in that
 * channel for the challenge title - if the post is already there
 * (e.g. books older than the post were restored) it stamps and pins
 * that post instead of posting a second one. Unset channel = posts
 * nowhere and stays unstamped, so wiring it later still gets the
 * one post. Never posts anywhere else, never touches anything else. */
const path = require('path');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const announces = require('./announces');
const panelpost = require('./panelpost');
const { withTimeout } = require('./treecleanup');

const ANNOUNCE_KEY = 'swamp-art-challenge:first-light-2027';
const TITLE = '🎨 Swamp Art Challenge • First Light of 2027';
const BODY = [
  'The fireworks woke something up in the bayou. At sunrise, you find a party crown floating beside the dock and one wet footprint on the boards. What left it? 🐊',
  '',
  'Draw it, paint it, photograph it, or make an edit. Drop your piece in #swamp-art and give it a name. Rough sketches count. I wanna see who gives us a genuine swamp nightmare and who draws a hungover frog looking for his crown. 👑',
].join('\n');
const TEXT = `${TITLE}\n\n${BODY}`;
const GOLD = 0xd4a017;
const asset = () => path.join(__dirname, '..', 'assets', 'swampart', 'first-light-2027.jpg');

let inFlight = null;

function payload() {
  return { embeds: [new EmbedBuilder().setColor(GOLD)
    .setTitle(TITLE)
    .setDescription(BODY)
    .setImage('attachment://first-light-2027.jpg')],
    files: [new AttachmentBuilder(asset(), { name: 'first-light-2027.jpg' })] };
}

function isChallengePost(msg, botId) {
  if (!msg || !msg.author || msg.author.id !== botId) return false;
  const inEmbed = (msg.embeds || []).some(e => e && typeof e.title === 'string'
    && e.title.includes('Swamp Art Challenge') && e.title.includes('First Light of 2027'));
  const inContent = typeof msg.content === 'string' && msg.content.includes(TITLE);
  return inEmbed || inContent;
}

async function resolveGuild(ctx) {
  if (!ctx.client || !ctx.client.guilds) return null;
  let guild = null;
  if (ctx.config && ctx.config.guildId) {
    guild = ctx.client.guilds.cache.get(ctx.config.guildId) || null;
    if (!guild && ctx.client.guilds.fetch)
      guild = await withTimeout(ctx.client.guilds.fetch(ctx.config.guildId), 'guild fetch').catch(() => null);
  }
  if (!guild && ctx.client.guilds.cache && ctx.client.guilds.cache.first)
    guild = ctx.client.guilds.cache.first() || null;
  return guild;
}

async function ensurePinned(msg) {
  if (!msg || msg.pinned || typeof msg.pin !== 'function') return !!msg && !!msg.pinned;
  try { await withTimeout(msg.pin(), 'pin'); return true; }
  catch (e) { console.warn('[swamp-art-challenge] pin failed:', e.message); return false; }
}

async function postSwampArtChallenge(ctx) {
  if (inFlight) return inFlight;
  const run = (async () => {
    try {
      if (!ctx.store || !ctx.store.data) return { posted: false, already: false };
      if (announces.hasAnnounced(ctx.store, ANNOUNCE_KEY))
        return { posted: false, already: true };
      const artChannelId = ctx.config && ctx.config.artChannelId;
      const botId = ctx.client && ctx.client.user && ctx.client.user.id;
      if (!artChannelId || !botId) return { posted: false, already: false }; // nowhere, unstamped
      const guild = await resolveGuild(ctx);
      if (!guild) return { posted: false, already: false }; // unstamped, retry next boot/import
      const { channel } = await withTimeout(
        panelpost.resolveChannel(guild, artChannelId, 'swamp-art-challenge'), 'channel resolve')
        .catch(() => ({ channel: null }));
      if (!channel || !channel.messages || typeof channel.send !== 'function')
        return { posted: false, already: false }; // unstamped, retry next boot/import
      // Already posted? Scan own pinned + recent posts for the title.
      const seen = new Map();
      const collect = (coll) => {
        if (!coll) return;
        const vals = typeof coll.values === 'function' ? coll.values() : coll;
        for (const m of vals) if (m && m.id) seen.set(m.id, m);
      };
      if (channel.messages.fetchPinned)
        collect(await withTimeout(channel.messages.fetchPinned(), 'fetchPinned').catch(() => null));
      collect(await withTimeout(channel.messages.fetch({ limit: 100 }), 'messages fetch').catch(() => null));
      for (const msg of seen.values()) {
        if (!isChallengePost(msg, botId)) continue;
        announces.claimAnnounce(ctx.store, ANNOUNCE_KEY,
          { channelId: artChannelId, messageId: msg.id, existing: true });
        const pinned = await ensurePinned(msg);
        console.log(`[swamp-art-challenge] already posted in Swamp Art (${msg.id}), stamped, pinned=${pinned}, not reposting`);
        return { posted: false, already: true, pinned, messageId: msg.id };
      }
      // Stamp BEFORE send (announces pattern): never a second post,
      // even if the send hangs, fails, or the bot redeploys mid-send.
      if (!announces.claimAnnounce(ctx.store, ANNOUNCE_KEY, { channelId: artChannelId }))
        return { posted: false, already: true };
      let msg;
      try {
        msg = await withTimeout(channel.send(payload()), 'send');
      } catch (e) {
        console.warn('[swamp-art-challenge] send failed (stamp kept, never reposting):', e.message);
        return { posted: false, already: true, error: e.message };
      }
      const pinned = await ensurePinned(msg);
      const stamp = announces.ensureAnnounces(ctx.store)[ANNOUNCE_KEY];
      if (stamp && msg && msg.id) { stamp.messageId = msg.id; ctx.store.save(); }
      console.log(`[swamp-art-challenge] posted once in Swamp Art (${msg && msg.id}), pinned=${pinned}`);
      return { posted: true, already: false, pinned, messageId: msg && msg.id };
    } catch (e) {
      console.warn('[swamp-art-challenge] failed:', e.message);
      return { posted: false, already: announces.hasAnnounced(ctx.store, ANNOUNCE_KEY), error: e.message };
    }
  })();
  // Assign before awaiting, clear after: synchronous return paths
  // (already stamped / unset channel) complete before an assignment
  // inside the IIFE could be cleared, which would poison the guard
  // with a stale resolved promise and block the post-import run.
  inFlight = run;
  try { return await run; }
  finally { if (inFlight === run) inFlight = null; }
}

module.exports = { postSwampArtChallenge, isChallengePost, payload, ANNOUNCE_KEY, TITLE, BODY, TEXT };
