'use strict';
/** Daily SWAMP REMINDER DM - narrow owner-ordered exception (2026-12-17).
 * ONLY Lucky + Dillon, ONLY this reminder, 7:30 AM America/New_York.
 * No channel posts, no other DMs. Per-date per-recipient stamp is saved
 * in the books BEFORE sending, so deploy/import/restart never repeats.
 * If the bot was down at 7:30, it sends once later the same Eastern day. */
const path = require('path');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');

const RECIPIENTS = ['lucky', 'dillon'];
const TZ = 'America/New_York';
const IMAGE = path.join(__dirname, '..', 'assets', 'reminders', 'swamp-reminder.png');
const GOLD = 0xd4a017;

function easternParts(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
function isDue(now = new Date()) { return easternParts(now).minutes >= 7 * 60 + 30; }

function ensure(store) {
  if (!store.data.reminders || typeof store.data.reminders !== 'object') store.data.reminders = {};
  const r = store.data.reminders;
  if (!r.recipients || typeof r.recipients !== 'object') r.recipients = {};
  if (!r.sent || typeof r.sent !== 'object') r.sent = {};
  return r;
}
function matches(member, name) {
  const n = name.toLowerCase();
  const vals = [member.user && member.user.username, member.user && member.user.globalName, member.displayName, member.nickname];
  return vals.some(v => typeof v === 'string' && v.toLowerCase() === n);
}
async function resolveRecipients(store, guild) {
  const r = ensure(store);
  const missing = RECIPIENTS.filter(name => !r.recipients[name] || !r.recipients[name].userId);
  if (missing.length && guild) {
    let members = guild.members && guild.members.cache ? [...guild.members.cache.values()] : [];
    const find = (name) => members.find(m => matches(m, name));
    if (missing.some(name => !find(name)) && guild.members && guild.members.fetch) {
      try { const fetched = await guild.members.fetch(); members = [...fetched.values()]; } catch { /* cache only */ }
    }
    for (const name of missing) {
      const m = find(name);
      if (m) r.recipients[name] = { userId: m.id || m.user.id, username: m.user.username, resolvedAt: Date.now() };
    }
    if (missing.some(name => r.recipients[name])) store.save();
  }
  return r.recipients;
}
function reminderPayload(name) {
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle('🟢 SWAMP REMINDER 🟢')
    .setDescription([
      `Morning, **${name === 'lucky' ? 'Lucky' : 'Dillon'}** — daily swamp duties:`,
      '',
      '🟢 Do your daily faction stuff',
      '🟢 Check to see who needs verified',
      '🟢 Bump the server daily',
      '',
      '@irish_tanker @redapting',
    ].join('\n'))
    .setImage('attachment://swamp-reminder.png')
    .setFooter({ text: 'THE SWAMP · daily 7:30 AM EST' });
  return { embeds: [embed], files: [new AttachmentBuilder(IMAGE, { name: 'swamp-reminder.png' })] };
}
/** deps: { store, guild, now?, fetchUser?, log? } fetchUser(id)->{send} */
async function reminderSweep({ store, guild, now = new Date(), fetchUser, log = console }) {
  if (!isDue(now)) return [];
  const { date } = easternParts(now);
  const r = ensure(store);
  const pending = RECIPIENTS.filter(name => !r.sent[`${date}:${name}`]);
  if (!pending.length) return [];
  const recipients = await resolveRecipients(store, guild);
  const done = [];
  for (const name of pending) {
    const rec = recipients[name];
    if (!rec || !rec.userId) continue; // unresolved: no stamp, try again later today
    const key = `${date}:${name}`;
    r.sent[key] = { at: Date.now(), userId: rec.userId, status: 'claimed' };
    store.save(); // stamp BEFORE send - never repeats
    try {
      let target = null;
      const member = guild && guild.members && guild.members.cache && guild.members.cache.get(rec.userId);
      if (member) target = member;
      else if (fetchUser) target = await fetchUser(rec.userId);
      else if (guild && guild.members && guild.members.fetch) target = await guild.members.fetch(rec.userId);
      if (!target || !target.send) throw new Error('recipient not reachable');
      await target.send(reminderPayload(name));
      r.sent[key].status = 'sent';
    } catch (e) {
      r.sent[key].status = 'failed';
      r.sent[key].error = String(e && e.message || e).slice(0, 200);
      if (log && log.warn) log.warn(`[reminder] DM to ${name} failed (no retry, no channel fallback):`, r.sent[key].error);
    }
    store.save();
    done.push(name);
  }
  return done;
}
module.exports = { RECIPIENTS, TZ, IMAGE, easternParts, isDue, matches, resolveRecipients, reminderPayload, reminderSweep };
