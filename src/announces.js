'use strict';
/** Scheduled-announce dedupe, persisted in store.json (data.announces).
 * Owner 2026-12-17: the daily quest post repeated after every deploy /
 * books import because its dedupe key lived only in memory. Rule now:
 * check the books, stamp the books, save, THEN send - so a restart,
 * redeploy or books import can never re-announce the same key. */
function ensureAnnounces(store) {
  if (!store.data.announces || typeof store.data.announces !== 'object') store.data.announces = {};
  return store.data.announces;
}
/** Claim an announce key once. Returns true only for the first claim;
 * the stamp is saved before the caller sends anything. */
function claimAnnounce(store, key, meta = {}) {
  const a = ensureAnnounces(store);
  if (a[key]) return false;
  a[key] = { at: Date.now(), ...meta };
  store.save();
  return true;
}
function hasAnnounced(store, key) {
  return !!ensureAnnounces(store)[key];
}
/** Daily royal-quest post: once per Halifax day, in the set Quests
 * channel only, silent if unset (and not stamped, so wiring the
 * channel later the same day still gets that day's post - once). */
async function questAnnouncementSweep({ store, config, fetchChannel, today, questLabel, text }) {
  const key = `quest:${today}`;
  if (hasAnnounced(store, key)) return false;
  if (!config.questChannelId) return false;
  const ch = await fetchChannel(config.questChannelId, 'QUEST_CHANNEL_ID');
  if (!ch || !ch.isTextBased()) return false;
  if (!claimAnnounce(store, key, { date: today, channelId: config.questChannelId, quest: questLabel })) return false;
  await ch.send(text).catch(() => {});
  return true;
}
module.exports = { ensureAnnounces, claimAnnounce, hasAnnounced, questAnnouncementSweep };
