'use strict';
/** Daily SWAMP REMINDER DM - narrow owner-ordered exception (2026-12-17).
 * ONLY Lucky + Dillon, ONLY this reminder, 7:30 AM America/New_York.
 * No channel posts, no other DMs. Per-date per-recipient stamp is saved
 * in the books BEFORE sending, so deploy/import/restart never repeats.
 * If the bot was down at 7:30, it sends once later the same Eastern day. */
const path = require('path');
const { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const RECIPIENTS = ['lucky', 'dillon'];
const TZ = 'America/New_York';
const IMAGE = path.join(__dirname, '..', 'assets', 'reminders', 'swamp-reminder.png');
const GOLD = 0xd4a017;
const CLAIM_BUCKS = 1000;
const CLAIM_XP = 100;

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
  if (!r.claims || typeof r.claims !== 'object') r.claims = {};
  return r;
}
function normalizeName(value) {
  return String(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}
function nameTokens(value) {
  const raw = String(value).normalize('NFKD').replace(/\p{M}/gu, '');
  const tokens = [];
  for (const chunk of raw.match(/[\p{L}\p{N}]+/gu) || []) {
    // Split decorations glued to the name: lucky123, 123lucky, LuckyDog.
    const split = chunk
      .replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, '$1 $2')
      .replace(/([\p{Lu}]+)([\p{Lu}][\p{Ll}])/gu, '$1 $2')
      .replace(/([\p{L}])([\p{N}])/gu, '$1 $2')
      .replace(/([\p{N}])([\p{L}])/gu, '$1 $2');
    tokens.push(...split.toLowerCase().split(/\s+/).filter(Boolean));
  }
  return tokens;
}
function valueMatches(value, name) {
  if (typeof value !== 'string' || !value) return false;
  const n = normalizeName(name);
  if (nameTokens(value).includes(n)) return true;
  const compact = normalizeName(value).replace(/[^\p{L}\p{N}]/gu, '');
  // Common username decoration, e.g. xXluckyXx / xxdillon. This is still
  // boundary-anchored: unlucky and luckyy do not match.
  return new RegExp(`^x+${n}x*$|^${n}x+$`).test(compact);
}
function matches(member, name) {
  const vals = [member.user && member.user.username, member.user && member.user.globalName, member.displayName, member.nickname];
  return vals.some(v => valueMatches(v, name));
}
function memberList(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection;
  if (typeof collection.values === 'function') return [...collection.values()];
  return [];
}
async function resolveRecipients(store, guild) {
  const r = ensure(store);
  const missing = RECIPIENTS.filter(name => !r.recipients[name] || !r.recipients[name].userId);
  if (missing.length && guild && guild.members) {
    const byId = new Map();
    const add = (members) => {
      for (const m of memberList(members)) {
        const id = m && (m.id || (m.user && m.user.id));
        if (id) byId.set(String(id), m);
      }
    };
    add(guild.members.cache);
    if (typeof guild.members.search === 'function') {
      for (const name of missing) {
        try { add(await guild.members.search({ query: name, limit: 10 })); } catch { /* cache/fetch below */ }
      }
    }
    if (typeof guild.members.fetch === 'function') {
      try { add(await guild.members.fetch()); } catch { /* cache/search only */ }
    }
    const members = [...byId.values()];
    const candidates = {};
    for (const name of missing) candidates[name] = members.filter(m => matches(m, name));
    let changed = false;
    for (const name of missing) {
      if (candidates[name].length !== 1) continue; // ambiguous or absent: resolve nobody
      const m = candidates[name][0];
      const userId = String(m.id || m.user.id);
      // One account matching both names is ambiguous too.
      if (missing.some(other => other !== name && candidates[other].some(x => String(x.id || x.user.id) === userId))) continue;
      r.recipients[name] = { userId, username: m.user && m.user.username, resolvedAt: Date.now() };
      changed = true;
    }
    if (changed) store.save();
  }
  return r.recipients;
}
function claimCustomId(date, name) { return `reminder:claim:${date}:${name}`; }
function parseClaimCustomId(customId) {
  const m = /^reminder:claim:(\d{4}-\d{2}-\d{2}):(lucky|dillon)$/.exec(String(customId || ''));
  return m ? { date: m[1], name: m[2] } : null;
}
function reminderPayload(name, date = easternParts().date) {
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
      '',
      `🟢 Follow through, then tap **✅ Done** below — **${CLAIM_BUCKS.toLocaleString('en-US')} Swamp Bucks + ${CLAIM_XP} XP**, once today.`,
    ].join('\n'))
    .setImage('attachment://swamp-reminder.png')
    .setFooter({ text: 'THE SWAMP · daily 7:30 AM EST' });
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder()
    .setCustomId(claimCustomId(date, name))
    .setLabel(`✅ Done — Claim ${CLAIM_BUCKS.toLocaleString('en-US')} SB + ${CLAIM_XP} XP`)
    .setStyle(ButtonStyle.Success));
  return { embeds: [embed], files: [new AttachmentBuilder(IMAGE, { name: 'swamp-reminder.png' })], components: [row] };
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
      await target.send(reminderPayload(name, date));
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

/** ✅ Done claim from the reminder DM. Only that recipient, once per
 * Eastern date: stamp saved BEFORE granting, so no double-pay ever.
 * deps: { store, bucksBridge, awardXp } - awardXp(userId, xp). */
async function handleReminderClaim({ store, bucksBridge, awardXp }, interaction) {
  const parsed = parseClaimCustomId(interaction && interaction.customId);
  if (!parsed) return false;
  const { date, name } = parsed;
  const r = ensure(store);
  const rec = r.recipients[name];
  const reply = (content) => interaction.reply({ content, ephemeral: true }).catch(() => {});
  if (!rec || !rec.userId || String(interaction.user && interaction.user.id) !== String(rec.userId)) {
    await reply('🟢 That claim button belongs to the other reminder recipient.');
    return true;
  }
  const key = `${date}:${name}`;
  if (r.claims[key]) {
    await reply(`🟢 Already claimed for ${date} — ${CLAIM_BUCKS.toLocaleString('en-US')} Swamp Bucks + ${CLAIM_XP} XP was paid once.`);
    return true;
  }
  r.claims[key] = { at: Date.now(), userId: rec.userId, status: 'claimed' };
  store.save(); // stamp BEFORE grant - never double-pays
  const userRec = store.user(rec.userId);
  await bucksBridge.adjust(userRec, CLAIM_BUCKS, 'reminder follow-through', `reminder-claim:${date}:${name}`);
  await awardXp(rec.userId, CLAIM_XP);
  r.claims[key].status = 'paid';
  store.save();
  await reply(`✅ Done! **+${CLAIM_BUCKS.toLocaleString('en-US')} Swamp Bucks + ${CLAIM_XP} XP** for following through today. 🐊`);
  return true;
}
module.exports = { CLAIM_BUCKS, CLAIM_XP, claimCustomId, parseClaimCustomId, handleReminderClaim, RECIPIENTS, TZ, IMAGE, easternParts, isDue, matches, valueMatches, resolveRecipients, reminderPayload, reminderSweep };
