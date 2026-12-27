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
  const run = (async () => {
    let deleted = 0;
    let cleared = false;
    let scanComplete = false;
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
          let pinnedOk = true;
          if (channel.messages.fetchPinned) {
            const pinned = await withTimeout(channel.messages.fetchPinned(), 'fetchPinned').catch(() => null);
            pinnedOk = pinned != null;
            collect(pinned);
          }
          const recent = await withTimeout(channel.messages.fetch({ limit: 100 }), 'messages fetch').catch(() => null);
          collect(recent);
          let deleteFailed = false;
          for (const msg of seen.values()) {
            if (!isTreePost(msg, botId)) continue;
            try { await withTimeout(msg.delete(), 'delete'); deleted++; }
            catch (e) { deleteFailed = true; console.warn('[tree-cleanup] delete failed:', e.message); }
          }
          // Complete only when the whole scan landed and every tree
          // post found was deleted; anything less retries in 60s.
          scanComplete = pinnedOk && recent != null && !deleteFailed;
        }
      }
      const stateClear = !!(ctx.store && ctx.store.data
        && !('christmasTree' in ctx.store.data) && !('christmasTrees' in ctx.store.data));
      const complete = scanComplete && stateClear;
      console.log(`[tree-cleanup] removed ${deleted} Christmas Tree post(s) from Swamp Art, state ${cleared ? 'cleared' : 'already clear'}${complete ? '' : ', will retry'}`);
      return { deleted, cleared, complete };
    } catch (e) {
      console.warn('[tree-cleanup] failed:', e.message);
      return { deleted, cleared, complete: false };
    }
  })();
  // Assign before awaiting, clear after: on a wiped boot (no art
  // channel wired yet) the IIFE above completes SYNCHRONOUSLY, so a
  // finally inside it would clear inFlight before the assignment
  // lands, poisoning the guard with a stale resolved promise and
  // blocking the post-import run that actually has the tree state.
  inFlight = run;
  try { return await run; }
  finally { if (inFlight === run) inFlight = null; }
}

module.exports = { cleanupChristmasTree, isTreePost, withTimeout, TIMEOUT_MS };
