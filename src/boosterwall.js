'use strict';
/* Royalty Wall: every active server booster gets a plaque on the wall.
   Public plaques show ONLY @username. Style/preview are private.
   Posts ONLY in the configured booster-wall channel; nowhere if unset. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const panelPost = require('./panelpost');

const STYLES = 8;
const ASSET_DIR = path.join(__dirname, '..', 'assets', 'boosterwall');
const HEADER_TITLE = '👑 THE SWAMP 18+ · ROYALTY WALL';
const HEADER_DESC = '💎 **SERVER BOOSTERS**\nHonouring those who keep the Swamp alive. Every active server booster earns their own place on the Royalty Wall.';

function stateOf(ctx) {
  const d = ctx.store.data;
  if (!d.boosterWall) d.boosterWall = { channelId: null, headerMessageId: null, plaques: {} };
  if (!d.boosterWall.plaques) d.boosterWall.plaques = {};
  return d.boosterWall;
}
function save(ctx) { if (ctx.store.save) ctx.store.save(); }
function styleOf(state, userId) {
  const p = state.plaques[userId];
  const s = p && Number(p.style);
  return s >= 1 && s <= STYLES ? s : 1;
}
async function renderPlaque(username, style) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const file = path.join(ASSET_DIR, `plaque-${style}.png`);
  const img = await loadImage(fs.readFileSync(file));
  const W = 1200; const H = Math.round(W * img.height / img.width);
  const canvas = createCanvas(W, H);
  const c = canvas.getContext('2d');
  c.drawImage(img, 0, 0, W, H);
  const text = `@${username}`;
  let size = 72;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  do { c.font = `bold ${size}px sans-serif`; size -= 4; } while (c.measureText(text).width > W * 0.62 && size > 24);
  c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 14;
  c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,0.85)';
  c.strokeText(text, W / 2, H / 2 + 4);
  c.fillStyle = '#ffffff';
  c.fillText(text, W / 2, H / 2 + 4);
  return canvas.toBuffer('image/png');
}
function plaqueAttachment(buf) { return new AttachmentBuilder(buf, { name: 'royalty-plaque.png' }); }

async function wallChannelResult(ctx, guild) {
  const state = stateOf(ctx);
  if (!state.channelId || !guild) return { channel: null, error: 'no booster-wall channel set' };
  return panelPost.resolveChannel(guild, state.channelId, 'booster-wall');
}
async function wallChannel(ctx, guild) { return (await wallChannelResult(ctx, guild)).channel; }
async function ensureHeader(ctx, channel) {
  const state = stateOf(ctx);
  const embed = new EmbedBuilder().setColor(0xf1c40f).setTitle(HEADER_TITLE).setDescription(HEADER_DESC);
  if (state.headerMessageId) {
    const msg = await channel.messages.fetch(state.headerMessageId).catch(() => null);
    if (msg) { await msg.edit({ embeds: [embed] }).catch(() => {}); return msg; }
  }
  const msg = await channel.send({ embeds: [embed] });
  state.headerMessageId = msg.id; save(ctx);
  return msg;
}
/* Sync wall to active boosters: add new, update changed, remove ended. */
async function syncWall(ctx, guild, { rebuild = false } = {}) {
  const state = stateOf(ctx);
  const { channel, error } = await wallChannelResult(ctx, guild);
  if (!channel) return { ok: false, reason: error || 'no-channel' };
  await guild.members.fetch().catch(() => {});
  const boosters = [...guild.members.cache.values()].filter(m => ctx.isBooster(m) && !m.user.bot);
  if (rebuild) {
    for (const p of Object.values(state.plaques)) {
      if (p.messageId) await channel.messages.delete(p.messageId).catch(() => {});
    }
    if (state.headerMessageId) await channel.messages.delete(state.headerMessageId).catch(() => {});
    state.plaques = {}; state.headerMessageId = null;
  }
  try { await ensureHeader(ctx, channel); }
  catch (e) { const reason = panelPost.describeError(e); console.warn(`[panelpost] booster-wall header failed: ${reason}`); return { ok: false, reason }; }
  const active = new Set(boosters.map(m => m.id));
  let added = 0; let removed = 0; let updated = 0;
  for (const [userId, p] of Object.entries(state.plaques)) {
    if (!active.has(userId)) {
      if (p.messageId) await channel.messages.delete(p.messageId).catch(() => {});
      delete state.plaques[userId]; removed += 1;
    }
  }
  for (const member of boosters) {
    const style = styleOf(state, member.id);
    const existing = state.plaques[member.id];
    const buf = await renderPlaque(member.user.username, style);
    if (existing && existing.messageId && !rebuild) {
      const msg = await channel.messages.fetch(existing.messageId).catch(() => null);
      if (msg) {
        if (existing.username !== member.user.username || existing.style !== style) {
          await msg.edit({ files: [plaqueAttachment(buf)] }).catch(() => {});
          updated += 1;
        }
        state.plaques[member.id] = { style, messageId: msg.id, username: member.user.username };
        continue;
      }
    }
    let msg;
    try { msg = await channel.send({ files: [plaqueAttachment(buf)] }); }
    catch (e) { const reason = panelPost.describeError(e); console.warn(`[panelpost] booster-wall plaque failed: ${reason}`); save(ctx); return { ok: false, reason, total: boosters.length, added, removed, updated }; }
    state.plaques[member.id] = { style, messageId: msg.id, username: member.user.username };
    added += 1;
  }
  save(ctx);
  return { ok: true, total: boosters.length, added, removed, updated };
}

async function handleBoosterWall(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const adminOnly = ['setup', 'refresh', 'rebuild'].includes(sub);
  if (adminOnly && !ctx.isAdmin) {
    return interaction.reply({ content: '👑 The Royalty Wall is managed by administrators only.', ephemeral: true });
  }
  if (sub === 'setup') {
    const channel = interaction.options.getChannel('channel') || interaction.channel;
    state.channelId = channel.id; save(ctx);
    await interaction.deferReply({ ephemeral: true });
    const r = await syncWall(ctx, interaction.guild);
    if (!r.ok) return interaction.editReply(`💎 Royalty Wall channel set to <#${channel.id}>, but posting failed: ${r.reason}`);
    return interaction.editReply(`💎 Royalty Wall set to <#${channel.id}> — ${r.total} active booster plaque${r.total === 1 ? '' : 's'} on the wall.`);
  }
  if (sub === 'refresh' || sub === 'rebuild') {
    if (!state.channelId) return interaction.reply({ content: '💎 No booster-wall channel set yet — run `/boosterwall setup` in it first.', ephemeral: true });
    await interaction.deferReply({ ephemeral: true });
    const r = await syncWall(ctx, interaction.guild, { rebuild: sub === 'rebuild' });
    if (!r.ok) return interaction.editReply(`💎 I cannot post on the booster-wall: ${r.reason}`);
    return interaction.editReply(`💎 Royalty Wall ${sub === 'rebuild' ? 'rebuilt' : 'refreshed'}: ${r.total} active boosters (${r.added} added, ${r.updated} updated, ${r.removed} removed).`);
  }
  // style + preview: active boosters only, always private
  if (!ctx.isBooster(interaction.member)) {
    return interaction.reply({ content: '💎 Plaques are for active server boosters — boost THE SWAMP and your place on the Royalty Wall is yours.', ephemeral: true });
  }
  if (sub === 'preview') {
    const style = interaction.options.getInteger('style') || styleOf(state, interaction.user.id);
    await interaction.deferReply({ ephemeral: true });
    const buf = await renderPlaque(interaction.user.username, style);
    return interaction.editReply({ content: `💎 Your plaque preview (design ${style} of ${STYLES}) — only you can see this.`, files: [plaqueAttachment(buf)] });
  }
  if (sub === 'style') {
    const style = interaction.options.getInteger('style');
    const prev = state.plaques[interaction.user.id] || {};
    state.plaques[interaction.user.id] = { ...prev, style, username: interaction.user.username };
    save(ctx);
    await interaction.deferReply({ ephemeral: true });
    const buf = await renderPlaque(interaction.user.username, style);
    if (state.channelId) await syncWall(ctx, interaction.guild).catch(() => {});
    return interaction.editReply({ content: `💎 Plaque design ${style} saved — your public plaque on the Royalty Wall is updated.`, files: [plaqueAttachment(buf)] });
  }
}

module.exports = { handleBoosterWall, syncWall, renderPlaque, stateOf, STYLES };
