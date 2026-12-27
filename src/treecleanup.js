'use strict';
/** One-time Christmas Tree removal cleanup (owner order 2026-12-27).
 * The tree feature is gone; this only deletes the bot's own pinned
 * 'THE SWAMP Christmas Tree' posts from the set Swamp Art channel and
 * clears the saved tree state. Runs on boot + after books import,
 * idempotent, never posts, never touches any other message/channel.
 * State clears FIRST and every fetch/delete is timeout-raced, so a
 * hung Discord call can never block the cleanup or the bot. */

let inFlight = null;
const TIMEOUT_MS = 5000;

function withTimeout(promise, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${TIMEOUT_MS}ms`)), TIMEOUT_MS);
    if (timer.unref) timer.unref();
  });
  return Promise.race([Promise.resolve(promise), timeout])
    .finally(() => clearTimeout(timer));
}

function isTreePost(msg, botId) {
  if (!msg || !msg.author || msg.author.id !== botId) return false;
  return (msg.embeds || []).some(e => e && typeof e.title === 'string'
    && e.title.includes('THE SWAMP Christmas Tree'));
}

async function cleanupChristmasTree(ctx) {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    let deleted = 0;
    let cleared = false;
    try {
      // State first: saved tree data is gone even if Discord hangs.
      if (ctx.store && ctx.store.data) {
        if ('christmasTree' in ctx.store.data) { delete ctx.store.data.christmasTree; cleared = true; }
        if ('christmasTrees' in ctx.store.data) { delete ctx.store.data.christmasTrees; cleared = true; }
        if (cleared && ctx.store.save) ctx.store.save();
      }
      const artChannelId = ctx.config && ctx.config.artChannelId;
      const botId = ctx.client && ctx.client.user && ctx.client.user.id;
      if (artChannelId && botId) {
        let guild = null;
        if (ctx.config.guildId && ctx.client.guilds) {
          guild = ctx.client.guilds.cache.get(ctx.config.guildId) || null;
          if (!guild && ctx.client.guilds.fetch)
            guild = await withTimeout(ctx.client.guilds.fetch(ctx.config.guildId), 'guild fetch').catch(() => null);
        }
        if (!guild && ctx.client.guilds && ctx.client.guilds.cache)
          guild = ctx.client.guilds.cache.first() || null;
        let channel = null;
        if (guild && guild.channels) {
          if (guild.channels.fetch)
            channel = await withTimeout(guild.channels.fetch(artChannelId), 'channel fetch').catch(() => null);
          if (!channel && guild.channels.cache)
            channel = guild.channels.cache.get(artChannelId) || null;
        }
        if (channel && channel.messages) {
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
            if (!isTreePost(msg, botId)) continue;
            try { await withTimeout(msg.delete(), 'delete'); deleted++; }
            catch (e) { console.warn('[tree-cleanup] delete failed:', e.message); }
          }
        }
      }
      console.log(`[tree-cleanup] removed ${deleted} Christmas Tree post(s) from Swamp Art, state ${cleared ? 'cleared' : 'already clear'}`);
      return { deleted, cleared };
    } catch (e) {
      console.warn('[tree-cleanup] failed:', e.message);
      return { deleted, cleared };
    } finally { inFlight = null; }
  })();
  return inFlight;
}

module.exports = { cleanupChristmasTree, isTreePost, withTimeout, TIMEOUT_MS };
