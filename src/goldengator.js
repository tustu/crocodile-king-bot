'use strict';
/** Golden Gator Awards - New Year's Eve 2026 (owner order 2026-12-27).
 * Front page + flyer + voting panel in croc-throne only.
 * Discord buttons cannot be images / gold: exact MEN/WOMEN art is in the
 * panel image with 👑 MEN / 👸 WOMEN buttons directly underneath, and
 * Cast Vote is a green Success button. Votes saved by account ID. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  AttachmentBuilder } = require('discord.js');
const panelpost = require('./panelpost');

const CATEGORIES = [
  { id: 'one-more-game', name: "Most Likely to Say 'One More Game'", plaque: 'plaque-one-more.jpg' },
  { id: 'funniest-mic', name: 'Funniest Mic Moment', plaque: 'plaque-funniest.jpg' },
  { id: 'best-aux', name: 'Best Aux', plaque: 'plaque-best-aux.jpg' },
  { id: 'welcome', name: 'Made Me Feel Welcome', plaque: 'plaque-welcome.jpg' },
];
const GROUPS = {
  men: { label: 'MEN', emoji: '👑', roles: ['goldjaw', 'mud motor', 'bayou cardsharp', 'backwoods shiner', 'king'] },
  women: { label: 'WOMEN', emoji: '👸', roles: ['gator with a bow', 'bayou belle', 'cypress covenant', 'moonshine missy', 'queen'] },
};
const GOLD = 0xd4a017;
const asset = (f) => path.join(__dirname, '..', 'assets', 'goldengator', f);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

function state(ctx) {
  if (!ctx.store.data.goldenGator) ctx.store.data.goldenGator = { votes: {}, drafts: {}, posts: {} };
  const s = ctx.store.data.goldenGator;
  s.votes = s.votes || {}; s.drafts = s.drafts || {}; s.posts = s.posts || {};
  return s;
}
function memberRoles(m) {
  const c = m && m.roles && m.roles.cache;
  if (!c) return [];
  const vals = typeof c.values === 'function' ? [...c.values()] : (Array.isArray(c) ? c : Object.values(c));
  return vals.map(r => norm(r && r.name)).filter(Boolean);
}
function inGroup(member, group) {
  const wanted = GROUPS[group].roles;
  return memberRoles(member).some(r => wanted.some(w => r === w || r.includes(w)));
}
async function groupMembers(guild, group) {
  let members = [];
  try {
    if (guild.members && guild.members.fetch) {
      const fetched = await guild.members.fetch();
      members = typeof fetched.values === 'function' ? [...fetched.values()] : [...fetched];
    }
  } catch { /* fall back to cache */ }
  if (!members.length && guild.members && guild.members.cache)
    members = [...guild.members.cache.values()];
  return members
    .filter(m => m && m.user && !m.user.bot && inGroup(m, group))
    .map(m => ({ id: m.user.id, username: m.user.username,
      display: m.displayName || m.user.globalName || m.user.username }))
    .sort((a, b) => a.display.localeCompare(b.display));
}
function filterMembers(list, query) {
  const q = norm(String(query || '').replace(/^\//, ''));
  if (!q) return list;
  return list.filter(m => norm(m.username).includes(q) || norm(m.display).includes(q));
}

function frontPayload() {
  return { embeds: [new EmbedBuilder().setColor(GOLD)
    .setTitle('📰 The Swamp Chronicle — Morning After Edition')
    .setImage('attachment://frontpage.jpg')
    .setFooter({ text: 'THE SWAMP 18+ • Golden Gator Awards' })],
    files: [new AttachmentBuilder(asset('frontpage.jpg'), { name: 'frontpage.jpg' })] };
}
function flyerPayload() {
  return { embeds: [new EmbedBuilder().setColor(GOLD)
    .setTitle('🏆 The Golden Gator Awards — New Year\'s Eve 2026')
    .setImage('attachment://flyer.jpg')
    .setFooter({ text: 'THE SWAMP 18+ • Golden Gator Awards' })],
    files: [new AttachmentBuilder(asset('flyer.jpg'), { name: 'flyer.jpg' })] };
}
function panelPayload() {
  const embeds = [new EmbedBuilder().setColor(GOLD)
    .setTitle('🗳️ Golden Gator Ballot Box')
    .setDescription('Tap **👑 MEN** or **👸 WOMEN** below to vote. Pick a category, type / followed by their username to vote, then Cast Vote.\n\n🏆 **Title plaques you could win:**')
    .setImage('attachment://panel.jpg')
    .setFooter({ text: 'THE SWAMP 18+ • Golden Gator Awards • New Year\'s Eve 2026' })];
  const files = [new AttachmentBuilder(asset('panel.jpg'), { name: 'panel.jpg' })];
  for (const c of CATEGORIES) {
    embeds.push(new EmbedBuilder().setColor(GOLD).setTitle(`🏆 ${c.name}`)
      .setImage(`attachment://${c.plaque}`));
    files.push(new AttachmentBuilder(asset(c.plaque), { name: c.plaque }));
  }
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('gg:group:men').setLabel('MEN').setEmoji('👑').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('gg:group:women').setLabel('WOMEN').setEmoji('👸').setStyle(ButtonStyle.Primary));
  return { embeds, files, components: [row] };
}

async function resolveChannel(ctx, guild) {
  const id = ctx.config && (ctx.config.throneChannelId || ctx.config.kingChannelId);
  if (!id || !guild) return null;
  if (guild.channels && guild.channels.fetch) {
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (ch) return ch;
  }
  return (guild.channels && guild.channels.cache && guild.channels.cache.get(id)) || null;
}
const MARKERS = [
  ['front', 'The Swamp Chronicle', frontPayload],
  ['flyer', 'The Golden Gator Awards — New Year', flyerPayload],
  ['panel', 'Golden Gator Ballot Box', panelPayload],
];
async function resolveGuild(ctx) {
  if (!ctx.client || !ctx.client.guilds) return null;
  let guild = null;
  if (ctx.config && ctx.config.guildId) {
    guild = ctx.client.guilds.cache.get(ctx.config.guildId) || null;
    if (!guild && ctx.client.guilds.fetch)
      guild = await guildFetch(ctx).catch(() => null);
  }
  if (!guild && ctx.client.guilds.cache && ctx.client.guilds.cache.first)
    guild = ctx.client.guilds.cache.first() || null;
  return guild;
}
function guildFetch(ctx) { return ctx.client.guilds.fetch(ctx.config.guildId); }
/** Scan croc-throne for the bot's own front/flyer/panel posts.
 * mode 'refresh' (command): edit keepers, delete dupes, post missing.
 * mode 'auto': post ONLY missing pieces, never edit/delete existing
 * (no spam); complete=true once all three exist. */
async function ensurePosts(ctx, guild, mode) {
  const channel = await resolveChannel(ctx, guild);
  if (!channel) return { complete: false, channel: null, posted: [] };
  const botId = ctx.client && ctx.client.user && ctx.client.user.id;
  const seen = new Map();
  const collect = (coll) => { if (coll) for (const m of (typeof coll.values === 'function' ? coll.values() : coll)) if (m && m.id) seen.set(m.id, m); };
  if (channel.messages && channel.messages.fetchPinned) collect(await channel.messages.fetchPinned().catch(() => null));
  if (channel.messages && channel.messages.fetch) collect(await channel.messages.fetch({ limit: 100 }).catch(() => null));
  const s = state(ctx);
  const posted = [];
  for (const [key, marker, make] of MARKERS) {
    const mine = [...seen.values()].filter(m => m.author && m.author.id === botId
      && (m.embeds || []).some(e => e && typeof e.title === 'string' && e.title.includes(marker)));
    let keeper = mine.find(m => m.id === s.posts[key]) || mine[0] || null;
    if (keeper && mode === 'refresh') await keeper.edit(make());
    if (!keeper) { keeper = await channel.send(make()); posted.push(key); }
    if (mode === 'refresh')
      for (const dup of mine) if (dup.id !== keeper.id) await dup.delete().catch(() => {});
    s.posts[key] = keeper.id;
    if (key === 'panel' && keeper.pin && !keeper.pinned) await keeper.pin().catch(() => {});
  }
  s.posts.channelId = channel.id;
  ctx.store.save();
  return { complete: true, channel, posted };
}
let autoInFlight = null;
async function autoPost(ctx) {
  if (autoInFlight) return autoInFlight;
  const run = (async () => {
    const guild = await resolveGuild(ctx);
    if (!guild) return { complete: false, posted: [] };
    const r = await closeAwards(ctx, guild);
    if (r.posted && r.posted.length)
      console.log(`[golden-gator] auto-posted ${r.posted.join(', ')} in croc-throne`);
    return r;
  })();
  autoInFlight = run;
  try { return await run; } finally { if (autoInFlight === run) autoInFlight = null; }
}
async function postPanel(ctx, interaction) {
  const r = await ensurePosts(ctx, interaction.guild, 'refresh');
  if (!r.channel) return interaction.reply({ content: 'No croc-throne channel is set, so nothing was posted.', ephemeral: true });
  return interaction.reply({ content: `🏆 Golden Gator Awards posted in <#${r.channel.id}> — front page, flyer, then the ballot panel.`, ephemeral: true });
}

function votePayload(draft, members, note) {
  const g = GROUPS[draft.group];
  const cat = CATEGORIES.find(c => c.id === draft.category);
  const picked = members.find(m => m.id === draft.candidateId);
  const list = members.slice(0, 25);
  const lines = list.map(m => `• **${m.display}** (@${m.username})`).join('\n') || '_No members with that role yet._';
  const embed = new EmbedBuilder().setColor(GOLD)
    .setTitle(`🗳️ Golden Gator Awards — ${g.emoji} ${g.label}`)
    .setDescription(`${note ? note + '\n\n' : ''}**Category:** ${cat ? cat.name : 'pick one below'}\n**Your pick:** ${picked ? `@${picked.username}` : 'nobody yet'}\n\n${lines}\n\nType / followed by their username to vote — tap 🔎 Search, or pick from the list.`)
    .setFooter({ text: 'One vote per category — casting again replaces your last vote.' });
  const rows = [
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
      .setCustomId('gg:category').setPlaceholder('Choose a category')
      .addOptions(CATEGORIES.map(c => ({ label: c.name.slice(0, 100), value: c.id, default: c.id === draft.category })))),
  ];
  if (list.length) rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId('gg:candidate').setPlaceholder(`Pick a ${g.label.toLowerCase()} member`)
    .addOptions(list.map(m => ({ label: m.display.slice(0, 100), description: `@${m.username}`.slice(0, 100),
      value: m.id, default: m.id === draft.candidateId })))));
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('gg:search').setLabel('Search').setEmoji('🔎').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('gg:cast').setLabel('Cast Vote').setEmoji('🗳️').setStyle(ButtonStyle.Success)));
  return { embeds: [embed], components: rows, ephemeral: true };
}
async function showVote(ctx, interaction, note, query) {
  const s = state(ctx);
  const draft = s.drafts[interaction.user.id] || { group: 'men' };
  s.drafts[interaction.user.id] = draft; ctx.store.save();
  const all = await groupMembers(interaction.guild, draft.group);
  const members = filterMembers(all, query);
  const payload = votePayload(draft, members, note
    || (query ? `${members.length} match${members.length === 1 ? '' : 'es'} for /${String(query).replace(/^\//, '')}` : undefined));
  if (interaction.isModalSubmit && interaction.isModalSubmit()) return interaction.reply(payload);
  if (interaction.replied || interaction.deferred) return interaction.editReply(payload);
  if (interaction.isButton && interaction.isButton() && String(interaction.customId).startsWith('gg:group:'))
    return interaction.reply(payload);
  return interaction.update(payload);
}

async function handleComponent(ctx, interaction) {
  const id = String(interaction.customId || '');
  const s = state(ctx);
  if (s.finished) return interaction.reply({ content:'🏆 Golden Gator voting is closed — winners are announced in croc-throne. Done for the year! 🐊', ephemeral:true });
  if (id.startsWith('gg:group:')) {
    const group = id.split(':')[2];
    if (!GROUPS[group]) return;
    s.drafts[interaction.user.id] = { ...(s.drafts[interaction.user.id] || {}), group, candidateId: null };
    ctx.store.save();
    return showVote(ctx, interaction);
  }
  const draft = s.drafts[interaction.user.id];
  if (!draft || !GROUPS[draft.group])
    return interaction.reply({ content: 'Tap 👑 MEN or 👸 WOMEN on the ballot panel first.', ephemeral: true });
  if (id === 'gg:category') {
    draft.category = interaction.values[0]; ctx.store.save();
    return showVote(ctx, interaction);
  }
  if (id === 'gg:candidate') {
    draft.candidateId = interaction.values[0]; ctx.store.save();
    const all = await groupMembers(interaction.guild, draft.group);
    const picked = all.find(m => m.id === draft.candidateId);
    return showVote(ctx, interaction, picked ? `/${picked.username} filled in — now Cast Vote.` : undefined);
  }
  if (id === 'gg:search') {
    const modal = new ModalBuilder().setCustomId('gg:searchmodal').setTitle('Find a member')
      .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
        .setCustomId('q').setLabel('Type / followed by their username to vote')
        .setPlaceholder('/lu').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60)));
    return interaction.showModal(modal);
  }
  if (id === 'gg:searchmodal') {
    const q = interaction.fields.getTextInputValue('q');
    const all = await groupMembers(interaction.guild, draft.group);
    const matches = filterMembers(all, q);
    if (matches.length === 1) draft.candidateId = matches[0].id;
    ctx.store.save();
    return showVote(ctx, interaction,
      matches.length === 1 ? `/${matches[0].username} filled in — now Cast Vote.` : undefined, q);
  }
  if (id === 'gg:cast') {
    const cat = CATEGORIES.find(c => c.id === draft.category);
    if (!cat) return showVote(ctx, interaction, 'Pick a category first.');
    if (!draft.candidateId) return showVote(ctx, interaction, 'Pick a member first — search or use the list.');
    const all = await groupMembers(interaction.guild, draft.group);
    const picked = all.find(m => m.id === draft.candidateId);
    if (!picked) return showVote(ctx, interaction, 'That member is not in this group anymore — pick again.');
    s.votes[cat.id] = s.votes[cat.id] || {};
    s.votes[cat.id][interaction.user.id] = picked.id; // latest vote per voter per category
    ctx.store.save();
    return interaction.update({ embeds: [new EmbedBuilder().setColor(GOLD)
      .setTitle('🗳️ Vote cast')
      .setDescription(`Your vote for @${picked.username} for ${cat.name} is in.`)],
      components: [] });
  }
}

function winners(ctx) {
  const s = state(ctx); const out = [];
  for (const c of CATEGORIES) {
    const tally = {};
    for (const cand of Object.values(s.votes[c.id] || {})) tally[cand] = (tally[cand] || 0) + 1;
    const sorted = Object.entries(tally).sort((a,b)=>b[1]-a[1]);
    const top = sorted.length ? sorted[0][1] : 0;
    out.push({ category:c.id, name:c.name, plaque:c.plaque, votes:Object.keys(s.votes[c.id]||{}).length,
      winners: sorted.filter(([,n])=>n===top).map(([id,n])=>({id,votes:n})) });
  }
  return out;
}
async function closeAwards(ctx, guild) {
  const s = state(ctx);
  if (s.finished && s.finished.messageId) return { complete:true, already:true };
  const channel = await resolveChannel(ctx, guild);
  if (!channel) return { complete:false };
  const results = winners(ctx);
  // duplicate-safe: adopt existing announcement if present
  const botId = ctx.client && ctx.client.user && ctx.client.user.id;
  let existing = null;
  if (channel.messages && channel.messages.fetch) {
    const msgs = await channel.messages.fetch({ limit:100 }).catch(()=>null);
    if (msgs) for (const m of (typeof msgs.values==='function'?msgs.values():msgs))
      if (m.author && m.author.id===botId && (m.embeds||[]).some(e=>e&&typeof e.title==='string'&&e.title.includes('Golden Gator Awards — Winners'))) existing=m;
  }
  let msg = existing;
  if (!msg) {
    const lines = results.map(r=> r.winners.length
      ? `🏆 **${r.name}** — ${r.winners.map(w=>`<@${w.id}>`).join(', ')} (${r.winners[0].votes} vote${r.winners[0].votes===1?'':'s'})`
      : `🏆 **${r.name}** — no votes cast`);
    const embeds=[new EmbedBuilder().setColor(GOLD).setTitle('🏆 Golden Gator Awards — Winners')
      .setDescription(lines.join('\n')+'\n\nVoting is now closed. That\'s the Golden Gator Awards done for the year — congratulations to the winners! 🐊')
      .setFooter({text:'THE SWAMP 18+ • Golden Gator Awards'})];
    const files=[];
    for (const r of results) if (r.winners.length) {
      embeds.push(new EmbedBuilder().setColor(GOLD).setTitle(`🏆 ${r.name}`).setImage(`attachment://${r.plaque}`));
      files.push(new AttachmentBuilder(asset(r.plaque),{name:r.plaque}));
    }
    msg = await channel.send({ embeds, files });
  }
  // close ballot panel: edit to closed, no buttons
  if (s.posts && s.posts.panel && channel.messages && channel.messages.fetch) {
    const panel = await channel.messages.fetch(s.posts.panel).catch(()=>null);
    if (panel) await panel.edit({ embeds:[new EmbedBuilder().setColor(GOLD)
      .setTitle('🗳️ Golden Gator Ballot Box — Closed')
      .setDescription('Voting is closed and the winners have been announced. The Golden Gator Awards are done for the year. 🐊')
      .setFooter({text:'THE SWAMP 18+ • Golden Gator Awards'})], components:[], files:[] }).catch(()=>{});
  }
  s.finished = { at:new Date().toISOString(), channelId:channel.id, messageId:msg.id, results };
  ctx.store.save();
  return { complete:true, messageId:msg.id, results };
}
function resultsText(ctx) {
  const s = state(ctx);
  const lines = ['🏆 **Golden Gator Awards — results**'];
  for (const c of CATEGORIES) {
    const tally = {};
    for (const cand of Object.values(s.votes[c.id] || {})) tally[cand] = (tally[cand] || 0) + 1;
    const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    lines.push(`\n**${c.name}** (${Object.keys(s.votes[c.id] || {}).length} votes)`);
    lines.push(sorted.length ? sorted.map(([id, n]) => `• <@${id}> — ${n}`).join('\n') : '• no votes yet');
  }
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
module.exports = { CATEGORIES, GROUPS, inGroup, filterMembers, groupMembers,
  frontPayload, flyerPayload, panelPayload, votePayload, resultsText,
  handleCommand, handleComponent, postPanel, ensurePosts, autoPost, winners, closeAwards };
