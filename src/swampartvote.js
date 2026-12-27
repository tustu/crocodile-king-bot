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
const goldenGator = require('./goldengator'); // MEN/WOMEN role groups

const GOLD = 0xd4a017;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PLACES = [
  { n: 1, label: '🥇 1st place', files: ['prize-1-1.jpg', 'prize-1-2.jpg', 'prize-1-3.jpg'], set: 'prize-set-1.jpg', plaque: 'plaque-1.jpg', plate: { y: 0.893, color: '#3a2405' } },
  { n: 2, label: '🥈 2nd place', files: ['prize-2-1.jpg', 'prize-2-2.jpg', 'prize-2-3.jpg'], set: 'prize-set-2.jpg', plaque: 'plaque-2.jpg', plate: { y: 0.853, color: '#2b2135' } },
  { n: 3, label: '🥉 3rd place', files: ['prize-3-1.jpg', 'prize-3-2.jpg', 'prize-3-3.jpg'], set: 'prize-set-3.jpg', plaque: 'plaque-3.jpg', plate: { y: 0.853, color: '#38180a' } },
];
const PANEL_TITLE = '🗳️ Swamp Art Challenge — Voting';
const asset = (f) => path.join(__dirname, '..', 'assets', 'swampart', f);

function state(ctx) {
  if (!ctx.store.data.swampArtVote)
    ctx.store.data.swampArtVote = { entries: {}, votes: {}, panel: null, winners: null, announcedAt: null, plaquesAnnouncedAt: null };
  const s = ctx.store.data.swampArtVote;
  s.entries = s.entries || {}; s.votes = s.votes || {};
  if (!('panel' in s)) s.panel = null;
  if (!('winners' in s)) s.winners = null;
  if (!('announcedAt' in s)) s.announcedAt = null;
  if (!('plaquesAnnouncedAt' in s)) s.plaquesAnnouncedAt = null;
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
    authorRoles: (() => { const c = msg.member && msg.member.roles && msg.member.roles.cache;
      if (!c) return [];
      const vals = typeof c.values === 'function' ? [...c.values()] : (Array.isArray(c) ? c : Object.values(c));
      return vals.map(r => r && r.name).filter(Boolean); })(),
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
      '🎨 **First Light of 2027** — drop your piece in this channel, then tap **👑 MEN** or **👸 WOMEN** and pick your favourite entry.',
      'One vote per member — you can change it until voting closes. No voting for your own piece.',
      countdownText(ctx, now),
      '',
      '🏆 **Prizes** — 1st, 2nd and 3rd each get their 3 images and their winner plaque below, sent automatically when votes close:',
    ].join('\n'))
    .setImage('attachment://vote-panel.jpg')
    .setFooter({ text: 'THE SWAMP 18+ • Swamp Art Challenge • First Light of 2027' })];
  const files = [new AttachmentBuilder(asset('vote-panel.jpg'), { name: 'vote-panel.jpg' })];
  for (const place of PLACES) {
    embeds.push(new EmbedBuilder().setColor(GOLD)
      .setTitle(`${place.label} prizes (3 images)`)
      .setImage(`attachment://${place.set}`));
    files.push(new AttachmentBuilder(asset(place.set), { name: place.set }));
    embeds.push(new EmbedBuilder().setColor(GOLD)
      .setTitle(`${place.label} winner plaque — your @handle goes on the nameplate`)
      .setImage(`attachment://${place.plaque}`));
    files.push(new AttachmentBuilder(asset(place.plaque), { name: place.plaque }));
  }
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sa:group:men').setLabel('MEN').setEmoji('👑')
      .setStyle(ButtonStyle.Primary).setDisabled(!open),
    new ButtonBuilder().setCustomId('sa:group:women').setLabel('WOMEN').setEmoji('👸')
      .setStyle(ButtonStyle.Primary).setDisabled(!open));
  return { embeds, files, components: [row] };
}

/** mode 'refresh' (command): edit keeper, delete dupes.
 * mode 'auto': post only if missing, never edit/delete (no spam). */
async function ensurePanel(ctx, guild, mode, now = Date.now()) {
  const channel = await resolveArtChannel(ctx, guild);
  if (!channel) return { complete: false, channel: null, posted: false };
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
  let keeper = mine.find(m => m.id === s.panel.messageId) || mine[0] || null;
  let posted = false;
  if (keeper && mode === 'refresh') await keeper.edit(panelPayload(ctx, now));
  if (!keeper) { keeper = await channel.send(panelPayload(ctx, now)); posted = true; }
  if (mode === 'refresh')
    for (const dup of mine) if (dup.id !== keeper.id) await dup.delete().catch(() => {});
  s.panel.messageId = keeper.id; s.panel.channelId = channel.id;
  ctx.store.save();
  if (keeper.pin && !keeper.pinned) await keeper.pin().catch(() => {});
  return { complete: true, channel, posted };
}
let autoInFlight = null;
async function autoPost(ctx, now = Date.now()) {
  if (autoInFlight) return autoInFlight;
  const run = (async () => {
    const guild = await resolveGuild(ctx);
    if (!guild) return { complete: false, posted: false };
    const r = await ensurePanel(ctx, guild, 'auto', now);
    if (r.posted) console.log('[swamp-art-vote] voting panel auto-posted once in Swamp Art, 1-week vote open');
    return r;
  })();
  autoInFlight = run;
  try { return await run; } finally { if (autoInFlight === run) autoInFlight = null; }
}
async function postPanel(ctx, interaction, now = Date.now()) {
  const r = await ensurePanel(ctx, interaction.guild, 'refresh', now);
  if (!r.channel)
    return interaction.reply({ content: 'No Swamp Art channel is set, so nothing was posted.', ephemeral: true });
  const s = state(ctx);
  return interaction.reply({ content: `🗳️ Swamp Art voting panel posted in <#${r.channel.id}> — votes close <t:${Math.floor(s.panel.closeAt / 1000)}:R>.`, ephemeral: true });
}

function votePayload(ctx, voterId, note, group, entriesOverride) {
  const entries = entriesOverride || entryList(ctx);
  const mine = state(ctx).votes[voterId];
  const shown = entries.slice(0, 25);
  const lines = shown.map((e, i) =>
    `${i + 1}. **${e.display}** (@${e.username})${e.title ? ` — ${e.title}` : ''}${e.url ? ` · [view entry](${e.url})` : ''}${mine === e.id ? ' ✅ your vote' : ''}`
  ).join('\n') || (group ? `_No ${goldenGator.GROUPS[group].label} entries yet._` : '_No entries yet — drop your piece in this channel first._');
  const embed = new EmbedBuilder().setColor(GOLD)
    .setTitle(`🗳️ Vote — First Light of 2027${group ? ` · ${goldenGator.GROUPS[group].emoji} ${goldenGator.GROUPS[group].label}` : ''}`)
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
async function entriesForGroup(ctx, guild, group) {
  const entries = entryList(ctx);
  let memberRoles = {};
  try {
    if (guild && guild.members && guild.members.fetch) {
      const fetched = await withTimeout(guild.members.fetch(), 'members fetch').catch(() => null);
      if (fetched) for (const m of (typeof fetched.values === 'function' ? fetched.values() : fetched))
        if (m && m.user) memberRoles[m.user.id] = m;
    }
  } catch { /* recorded roles below */ }
  return entries.filter(e => {
    const member = memberRoles[e.authorId]
      || { roles: { cache: (e.authorRoles || []).map(name => ({ name })) } };
    return goldenGator.inGroup(member, group);
  });
}
async function handleComponent(ctx, interaction, now = Date.now()) {
  const id = String(interaction.customId || '');
  if (id.startsWith('sa:group:')) {
    const group = id.split(':')[2];
    if (!goldenGator.GROUPS[group]) return;
    if (!isOpen(ctx, now))
      return interaction.reply({ content: '🗳️ Voting is closed.', ephemeral: true });
    const channel = await resolveArtChannel(ctx, interaction.guild);
    if (channel) await scanEntries(ctx, channel);
    const entries = await entriesForGroup(ctx, interaction.guild, group);
    return interaction.reply(votePayload(ctx, interaction.user.id, undefined, group, entries));
  }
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
/** Render winner @handle centered on the plaque's blank nameplate. */
async function renderPlaque(place, username) {
  const fs = require('fs');
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const img = await loadImage(fs.readFileSync(asset(place.plaque)));
  const canvas = createCanvas(img.width, img.height);
  const c = canvas.getContext('2d');
  c.drawImage(img, 0, 0);
  const text = `@${username}`;
  let size = Math.round(img.height * 0.075);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const setFont = () => { c.font = `bold ${size}px Georgia, 'DejaVu Serif', serif`; };
  setFont();
  while (c.measureText(text).width > img.width * 0.72 && size > 20) { size -= 4; setFont(); }
  const x = img.width / 2, y = img.height * place.plate.y;
  c.fillStyle = 'rgba(255,255,255,0.35)';
  c.fillText(text, x, y + 2);
  c.fillStyle = place.plate.color;
  c.fillText(text, x, y);
  return canvas.toBuffer('image/png');
}
async function plaquesPayload(winners) {
  const lines = ['🏆 **Swamp Art Winner 2027 plaques — First Light of 2027** 🎨', ''];
  const embeds = []; const files = [];
  for (const w of winners) {
    const place = PLACES[w.place - 1];
    const name = `plaque-${w.place}-${w.username}.png`;
    lines.push(`${place.label}: <@${w.authorId}> (@${w.username}) 👑`);
    embeds.push(new EmbedBuilder().setColor(GOLD)
      .setTitle(`${place.label} — @${w.username}`)
      .setImage(`attachment://${name}`));
    files.push(new AttachmentBuilder(await renderPlaque(place, w.username), { name }));
  }
  return { content: lines.join('\n'), embeds, files,
    allowedMentions: { users: winners.map(w => w.authorId) } };
}
async function resolveRewardsChannel(ctx, guild) {
  const id = ctx.config && ctx.config.rewardsChannelId;
  if (!id || !guild) return null;
  const { channel } = await withTimeout(panelpost.resolveChannel(guild, id, 'swamp-art-plaques'), 'channel resolve')
    .catch(() => ({ channel: null }));
  return channel || null;
}
/** 60s sweep: on close, tally + announce winners exactly once. */
async function closeSweep(ctx, now = Date.now()) {
  const s = state(ctx);
  if (!s.panel || !s.panel.closeAt || now < s.panel.closeAt)
    return { closed: false };
  if (s.announcedAt && s.plaquesAnnouncedAt)
    return { closed: false };
  const guild = await resolveGuild(ctx);
  const channel = await resolveArtChannel(ctx, guild);
  if (!channel && !s.announcedAt) return { closed: false }; // unstamped, retry when wired
  let winners = s.winners;
  if (!s.announcedAt) {
    await scanEntries(ctx, channel);
    winners = tally(ctx).winners;
    // Stamp winners + announced BEFORE sending: never re-announce.
    s.winners = winners; s.announcedAt = now;
    ctx.store.save();
    try {
      const msg = await withTimeout(channel.send(winnersPayload(winners)), 'winners send');
      console.log(`[swamp-art-vote] votes closed, winners announced once in Swamp Art (${msg && msg.id}): ${winners.map(w => `${w.place}.@${w.username}(${w.votes})`).join(' ') || 'none'}`);
      if (s.panel.messageId && channel.messages && channel.messages.fetch) {
        const panelMsg = await withTimeout(channel.messages.fetch(s.panel.messageId), 'panel fetch').catch(() => null);
        if (panelMsg && panelMsg.edit) await panelMsg.edit(panelPayload(ctx, now)).catch(() => {});
      }
    } catch (e) {
      console.warn('[swamp-art-vote] winners send failed (stamp kept, never re-announcing):', e.message);
    }
  }
  // Winner plaques into the set rewards channel, once, stamp before send.
  if (!s.plaquesAnnouncedAt && winners && winners.length) {
    const rewards = await resolveRewardsChannel(ctx, guild);
    if (!rewards) return { closed: true, winners, plaques: false }; // unstamped, retry when wired
    s.plaquesAnnouncedAt = now;
    ctx.store.save();
    try {
      const msg = await withTimeout(rewards.send(await plaquesPayload(winners)), 'plaques send');
      console.log(`[swamp-art-vote] winner plaques posted once in rewards channel (${msg && msg.id})`);
    } catch (e) {
      console.warn('[swamp-art-vote] plaques send failed (stamp kept, never re-posting):', e.message);
    }
  } else if (!s.plaquesAnnouncedAt) {
    s.plaquesAnnouncedAt = now; ctx.store.save(); // no winners, nothing to post
  }
  return { closed: true, winners, plaques: true };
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
  tally, winnersPayload, renderPlaque, plaquesPayload, entriesForGroup, closeSweep, resultsText, handleCommand, handleComponent, postPanel, ensurePanel, autoPost };
