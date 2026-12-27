'use strict';
/** Swamp Art Challenge voting + prizes (owner order 2026-12-27).
 * Entries = member image posts in the set Swamp Art channel after the
 * First Light of 2027 challenge post. /swampart panel (admin/mod) posts
 * one pinned voting panel there: challenge image, the 9 prize images
 * grouped 1st/2nd/3rd, Vote button. One vote per member, changeable
 * until close, self-vote blocked. Votes stay open 1 week from the
 * panel's first post (closeAt persisted in the books before sending).
 * On close the 60s sweep tallies once: top 3 distinct members (ties by
 * earliest entry), announced once in Swamp Art pinging only the
 * winners, each winner's 3 prize images attached. Winners + announce
 * stamp are saved BEFORE the send, so it can never re-announce. */
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, AttachmentBuilder } = require('discord.js');
const panelpost = require('./panelpost');
const announces = require('./announces');
const { ANNOUNCE_KEY } = require('./swampartchallenge');
const { withTimeout } = require('./treecleanup');

const GOLD = 0xd4a017;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PLACES = [
  { n: 1, label: '🥇 1st place', files: ['prize-1-1.jpg', 'prize-1-2.jpg', 'prize-1-3.jpg'] },
  { n: 2, label: '🥈 2nd place', files: ['prize-2-1.jpg', 'prize-2-2.jpg', 'prize-2-3.jpg'] },
  { n: 3, label: '🥉 3rd place', files: ['prize-3-1.jpg', 'prize-3-2.jpg', 'prize-3-3.jpg'] },
];
const PANEL_TITLE = '🗳️ Swamp Art Challenge — Voting';
const asset = (f) => path.join(__dirname, '..', 'assets', 'swampart', f);

function state(ctx) {
  if (!ctx.store.data.swampArtVote)
    ctx.store.data.swampArtVote = { entries: {}, votes: {}, panel: null, winners: null, announcedAt: null };
  const s = ctx.store.data.swampArtVote;
  s.entries = s.entries || {}; s.votes = s.votes || {};
  if (!('panel' in s)) s.panel = null;
  if (!('winners' in s)) s.winners = null;
  if (!('announcedAt' in s)) s.announcedAt = null;
  return s;
}
function challengeMessageId(ctx) {
  const stamp = announces.ensureAnnounces(ctx.store)[ANNOUNCE_KEY];
  return (stamp && stamp.messageId) || null;
}
function afterChallenge(ctx, msgId) {
  const cid = challengeMessageId(ctx);
  if (!cid) return true; // no stamp yet: panel scan still bounded by channel
  try { return BigInt(msgId) > BigInt(cid); } catch { return String(msgId) > String(cid); }
}
function imageAttachment(msg) {
  const atts = msg && msg.attachments;
  if (!atts) return null;
  const vals = typeof atts.values === 'function' ? [...atts.values()] : (Array.isArray(atts) ? atts : []);
  return vals.find(a => a && ((a.contentType || '').startsWith('image/')
    || /\.(png|jpe?g|gif|webp)$/i.test(a.name || a.url || ''))) || null;
}
function isEntry(ctx, msg) {
  if (!msg || !msg.author || msg.author.bot) return false;
  if (!ctx.config || msg.channelId !== ctx.config.artChannelId) return false;
  if (!imageAttachment(msg)) return false;
  return afterChallenge(ctx, msg.id);
}
function recordEntry(ctx, msg) {
  const s = state(ctx);
  if (s.entries[msg.id]) return false;
  const att = imageAttachment(msg);
  s.entries[msg.id] = {
    id: msg.id, authorId: msg.author.id,
    username: msg.author.username || msg.author.id,
    display: (msg.member && msg.member.displayName) || msg.author.globalName || msg.author.username || msg.author.id,
    imageUrl: att ? att.url : null,
    title: String(msg.content || '').trim().slice(0, 120),
    at: msg.createdTimestamp || Date.now(),
    url: msg.url || null,
  };
  ctx.store.save();
  return true;
}
/** Live tracking from MessageCreate. Returns true if it was an entry. */
function trackMessage(ctx, message) {
  try {
    if (!isEntry(ctx, message)) return false;
    recordEntry(ctx, message);
    return true;
  } catch (e) { console.warn('[swamp-art-vote] track failed:', e.message); return false; }
}
async function resolveArtChannel(ctx, guild) {
  const id = ctx.config && ctx.config.artChannelId;
  if (!id || !guild) return null;
  const { channel } = await withTimeout(panelpost.resolveChannel(guild, id, 'swamp-art-vote'), 'channel resolve')
    .catch(() => ({ channel: null }));
  return channel || null;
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
/** Scan recent Swamp Art posts for entries missed while offline. */
async function scanEntries(ctx, channel) {
  if (!channel || !channel.messages || !channel.messages.fetch) return 0;
  const coll = await withTimeout(channel.messages.fetch({ limit: 100 }), 'messages fetch').catch(() => null);
  if (!coll) return 0;
  let added = 0;
  for (const msg of (typeof coll.values === 'function' ? coll.values() : coll)) {
    const m = msg && msg.channelId ? msg : { ...msg, channelId: channel.id };
    if (isEntry(ctx, m) && recordEntry(ctx, m)) added++;
  }
  return added;
}
function entryList(ctx) {
  return Object.values(state(ctx).entries).sort((a, b) => a.at - b.at);
}
function isOpen(ctx, now = Date.now()) {
  const s = state(ctx);
  return !!(s.panel && s.panel.closeAt && now < s.panel.closeAt && !s.announcedAt);
}
function countdownText(ctx, now = Date.now()) {
  const s = state(ctx);
  if (!s.panel || !s.panel.closeAt) return 'Voting opens when the panel is posted.';
  const close = Math.floor(s.panel.closeAt / 1000);
  if (s.announcedAt) return '🏆 Voting is closed — winners announced below.';
  if (now >= s.panel.closeAt) return '⏰ Voting has closed — winners being tallied.';
  return `⏳ Votes close <t:${close}:F> (<t:${close}:R>) — 1 week from the panel post.`;
}
function panelPayload(ctx, now = Date.now()) {
  const open = isOpen(ctx, now);
  const embeds = [new EmbedBuilder().setColor(GOLD)
    .setTitle(PANEL_TITLE)
    .setDescription([
      '🎨 **First Light of 2027** — drop your piece in this channel, then tap **🗳️ Vote** and pick your favourite entry.',
      'One vote per member — you can change it until voting closes. No voting for your own piece.',
      countdownText(ctx, now),
      '',
      '🏆 **Prizes** — 1st, 2nd and 3rd each get their 3 images below, sent automatically when votes close:',
    ].join('\n'))
    .setImage('attachment://first-light-2027.jpg')
    .setFooter({ text: 'THE SWAMP 18+ • Swamp Art Challenge • First Light of 2027' })];
  const files = [new AttachmentBuilder(asset('first-light-2027.jpg'), { name: 'first-light-2027.jpg' })];
  for (const place of PLACES) {
    place.files.forEach((f, i) => {
      embeds.push(new EmbedBuilder().setColor(GOLD)
        .setTitle(`${place.label} prize ${i + 1} of 3`)
        .setImage(`attachment://${f}`));
      files.push(new AttachmentBuilder(asset(f), { name: f }));
    });
  }
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sa:vote').setLabel(open ? 'Vote' : 'Voting closed')
      .setEmoji('🗳️').setStyle(ButtonStyle.Success).setDisabled(!open));
  return { embeds, files, components: [row] };
}
async function postPanel(ctx, interaction, now = Date.now()) {
  const channel = await resolveArtChannel(ctx, interaction.guild);
  if (!channel)
    return interaction.reply({ content: 'No Swamp Art channel is set, so nothing was posted.', ephemeral: true });
  const s = state(ctx);
  if (!s.panel || !s.panel.closeAt) {
    // Persist the 1-week window BEFORE the first send.
    s.panel = { channelId: channel.id, messageId: null, openedAt: now, closeAt: now + WEEK_MS };
    ctx.store.save();
  }
  await scanEntries(ctx, channel);
  const botId = ctx.client && ctx.client.user && ctx.client.user.id;
  const seen = new Map();
  const collect = (coll) => { if (coll) for (const m of (typeof coll.values === 'function' ? coll.values() : coll)) if (m && m.id) seen.set(m.id, m); };
  if (channel.messages && channel.messages.fetchPinned)
    collect(await withTimeout(channel.messages.fetchPinned(), 'fetchPinned').catch(() => null));
  if (channel.messages && channel.messages.fetch)
    collect(await withTimeout(channel.messages.fetch({ limit: 100 }), 'messages fetch').catch(() => null));
  const mine = [...seen.values()].filter(m => m.author && m.author.id === botId
    && (m.embeds || []).some(e => e && typeof e.title === 'string' && e.title.includes('Swamp Art Challenge — Voting')));
  const payload = panelPayload(ctx, now);
  let keeper = mine.find(m => m.id === s.panel.messageId) || mine[0] || null;
  if (keeper) await keeper.edit(payload);
  else keeper = await channel.send(payload);
  for (const dup of mine) if (dup.id !== keeper.id) await dup.delete().catch(() => {});
  s.panel.messageId = keeper.id; s.panel.channelId = channel.id;
  ctx.store.save();
  if (keeper.pin) await keeper.pin().catch(() => {});
  return interaction.reply({ content: `🗳️ Swamp Art voting panel posted in <#${channel.id}> — votes close <t:${Math.floor(s.panel.closeAt / 1000)}:R>.`, ephemeral: true });
}
function votePayload(ctx, voterId, note) {
  const entries = entryList(ctx);
  const mine = state(ctx).votes[voterId];
  const shown = entries.slice(0, 25);
  const lines = shown.map((e, i) =>
    `${i + 1}. **${e.display}** (@${e.username})${e.title ? ` — ${e.title}` : ''}${e.url ? ` · [view entry](${e.url})` : ''}${mine === e.id ? ' ✅ your vote' : ''}`
  ).join('\n') || '_No entries yet — drop your piece in this channel first._';
  const embed = new EmbedBuilder().setColor(GOLD)
    .setTitle('🗳️ Vote — First Light of 2027')
    .setDescription(`${note ? note + '\n\n' : ''}${countdownText(ctx)}\n\n${lines}\n\nPick an entry below. One vote each, changeable until close, no self-vote.`);
  const first = shown.find(e => e.imageUrl);
  if (first) embed.setThumbnail(first.imageUrl);
  const rows = [];
  if (shown.length) rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId('sa:pick').setPlaceholder('Pick an entry to vote for')
    .addOptions(shown.map(e => ({ label: `${e.display} (@${e.username})`.slice(0, 100),
      description: (e.title || 'Swamp Art entry').slice(0, 100),
      value: e.id, default: mine === e.id })))));
  return { embeds: [embed], components: rows, ephemeral: true };
}
async function handleComponent(ctx, interaction, now = Date.now()) {
  const id = String(interaction.customId || '');
  if (id === 'sa:vote') {
    if (!isOpen(ctx, now))
      return interaction.reply({ content: '🗳️ Voting is closed.', ephemeral: true });
    const channel = await resolveArtChannel(ctx, interaction.guild);
    if (channel) await scanEntries(ctx, channel);
    return interaction.reply(votePayload(ctx, interaction.user.id));
  }
  if (id === 'sa:pick') {
    const s = state(ctx);
    if (!isOpen(ctx, now))
      return interaction.update({ content: '🗳️ Voting is closed — your vote was not changed.', embeds: [], components: [] });
    const entry = s.entries[interaction.values[0]];
    if (!entry) return interaction.update(votePayload(ctx, interaction.user.id, 'That entry is gone — pick again.'));
    if (entry.authorId === interaction.user.id)
      return interaction.update(votePayload(ctx, interaction.user.id, '🚫 No self-vote — pick someone else\'s piece.'));
    s.votes[interaction.user.id] = entry.id; // one vote, latest replaces
    ctx.store.save();
    return interaction.update({ embeds: [new EmbedBuilder().setColor(GOLD)
      .setTitle('🗳️ Vote cast')
      .setDescription(`Your vote for **${entry.display}** (@${entry.username}) is in. Tap Vote again any time before close to change it.`)
      .setThumbnail(entry.imageUrl || null)], components: [] });
  }
}
/** Tally: top 3 distinct members, ties by earliest entry. */
function tally(ctx) {
  const s = state(ctx);
  const counts = {};
  for (const entryId of Object.values(s.votes)) counts[entryId] = (counts[entryId] || 0) + 1;
  const ranked = entryList(ctx)
    .map(e => ({ ...e, votes: counts[e.id] || 0 }))
    .filter(e => e.votes > 0)
    .sort((a, b) => b.votes - a.votes || a.at - b.at);
  const winners = []; const seenAuthors = new Set();
  for (const e of ranked) {
    if (seenAuthors.has(e.authorId)) continue;
    seenAuthors.add(e.authorId);
    winners.push({ place: winners.length + 1, authorId: e.authorId, username: e.username,
      display: e.display, entryId: e.id, votes: e.votes, entryAt: e.at });
    if (winners.length === 3) break;
  }
  return { ranked, winners };
}
function winnersPayload(winners) {
  const lines = ['🏆 **Swamp Art Challenge — First Light of 2027 winners!** 🎨', ''];
  const embeds = []; const files = [];
  for (const w of winners) {
    const place = PLACES[w.place - 1];
    lines.push(`${place.label}: <@${w.authorId}> (**${w.display}**, @${w.username}) — ${w.votes} vote${w.votes === 1 ? '' : 's'}. Your 3 prize images are attached below. 👑`);
    embeds.push(new EmbedBuilder().setColor(GOLD)
      .setTitle(`${place.label} — ${w.display} (@${w.username})`)
      .setDescription('Your 3 Swamp Art Winner 2027 prize images are attached to this post.')
      .setImage(`attachment://${place.files[0]}`));
    for (const f of place.files) files.push(new AttachmentBuilder(asset(f), { name: f }));
  }
  if (!winners.length) lines.push('No votes were cast, so no winners this time. 🐊');
  return { content: lines.join('\n'), embeds, files,
    allowedMentions: { users: winners.map(w => w.authorId) } };
}
/** 60s sweep: on close, tally + announce winners exactly once. */
async function closeSweep(ctx, now = Date.now()) {
  const s = state(ctx);
  if (!s.panel || !s.panel.closeAt || now < s.panel.closeAt || s.announcedAt)
    return { closed: false };
  const guild = await resolveGuild(ctx);
  const channel = await resolveArtChannel(ctx, guild);
  if (!channel) return { closed: false }; // unstamped, retry when wired
  await scanEntries(ctx, channel);
  const { winners } = tally(ctx);
  // Stamp winners + announced BEFORE sending: never re-announce,
  // even if the send hangs, fails, or the bot redeploys mid-send.
  s.winners = winners; s.announcedAt = now;
  ctx.store.save();
  try {
    const msg = await withTimeout(channel.send(winnersPayload(winners)), 'winners send');
    console.log(`[swamp-art-vote] votes closed, winners announced once in Swamp Art (${msg && msg.id}): ${winners.map(w => `${w.place}.@${w.username}(${w.votes})`).join(' ') || 'none'}`);
    if (s.panel.messageId && channel.messages && channel.messages.fetch) {
      const panelMsg = await withTimeout(channel.messages.fetch(s.panel.messageId), 'panel fetch').catch(() => null);
      if (panelMsg && panelMsg.edit) await panelMsg.edit(panelPayload(ctx, now)).catch(() => {});
    }
    return { closed: true, winners, messageId: msg && msg.id };
  } catch (e) {
    console.warn('[swamp-art-vote] winners send failed (stamp kept, never re-announcing):', e.message);
    return { closed: true, winners, error: e.message };
  }
}
function resultsText(ctx) {
  const s = state(ctx);
  const { ranked, winners } = tally(ctx);
  const lines = ['🎨 **Swamp Art Challenge — First Light of 2027**',
    countdownText(ctx),
    `Entries: ${entryList(ctx).length} · Votes: ${Object.keys(s.votes).length}`];
  if (winners.length) {
    lines.push('\n**Top 3 (distinct members, ties by earliest entry):**');
    for (const w of winners) lines.push(`${PLACES[w.place - 1].label}: <@${w.authorId}> (@${w.username}) — ${w.votes}`);
  }
  lines.push('\n**All entries:**');
  lines.push(ranked.length ? ranked.map(e => `• **${e.display}** (@${e.username}) — ${e.votes}`).join('\n') : '• no votes yet');
  return lines.join('\n').slice(0, 3900);
}
async function handleCommand(ctx, interaction) {
  if (!ctx.isAdmin && !ctx.isMod)
    return interaction.reply({ content: 'Admin only.', ephemeral: true });
  const sub = interaction.options.getSubcommand();
  if (sub === 'results')
    return interaction.reply({ content: resultsText(ctx), ephemeral: true, allowedMentions: { parse: [] } });
  return postPanel(ctx, interaction);
}
module.exports = { PLACES, PANEL_TITLE, WEEK_MS, state, isEntry, trackMessage,
  scanEntries, entryList, isOpen, countdownText, panelPayload, votePayload,
  tally, winnersPayload, closeSweep, resultsText, handleCommand, handleComponent, postPanel };
