'use strict';
/** THE SWAMP Christmas Tree. Admin /start tree posts + pins the exact
 *  owner tree art in the set Swamp Art channel only; members tap a
 *  decoration button to hang that exact ornament on the next gold
 *  hook, once per member per Halifax day. 12 hooks; when full an
 *  admin /start newtree archives it and pins the next tree. Pick
 *  confirmations + decoration gallery are ephemeral. No DMs, no
 *  posts anywhere else. Discord buttons cannot be circles or carry
 *  custom images, so choices are emoji+name buttons and View
 *  Decorations shows the exact decoration art. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  AttachmentBuilder } = require('discord.js');
const panelPost = require('./panelpost');

const ASSET_DIR = path.join(__dirname, '..', 'assets', 'christmas');
const DECORATIONS = [
  { id: 'gator', name: 'Gator', emoji: '🐊', file: 'gator.jpg', crop: [0.195, 0.060, 0.725, 0.520],
    line: 'Save this little gator a spot on your tree.' },
  { id: 'frog-picker', name: 'Frog Picker', emoji: '🐸', file: 'frog-picker.jpg', crop: [0.200, 0.065, 0.785, 0.515],
    line: 'Save this little picker a spot on your tree.' },
  { id: 'firefly-lantern', name: 'Firefly Lantern', emoji: '🏮', file: 'firefly-lantern.jpg', crop: [0.270, 0.090, 0.730, 0.520],
    line: 'A little bayou light for your Christmas night.' },
  { id: 'glowshrooms', name: 'Glowshrooms', emoji: '🍄', file: 'glowshrooms.jpg', crop: [0.215, 0.080, 0.785, 0.525],
    line: 'Let these glowshrooms light up your tree.' },
  { id: 'moonshine-jug', name: 'Moonshine Jug', emoji: '🏺', file: 'moonshine-jug.jpg', crop: [0.315, 0.080, 0.685, 0.520],
    line: 'A little Christmas shine from the bayou.' },
  { id: 'rabbit', name: 'Rabbit', emoji: '🐇', file: 'rabbit.jpg', crop: [0.210, 0.070, 0.790, 0.515],
    line: 'Save this little rabbit a spot on your tree.' },
  { id: 'snowy-heron', name: 'Snowy Heron', emoji: '🦢', file: 'snowy-heron.jpg', crop: [0.230, 0.090, 0.770, 0.525],
    line: 'Save this snowy heron a spot on your tree.' },
];
const decorationById = (id) => DECORATIONS.find(d => d.id === id) || null;
/* Gold hook centres on the owner tree art, fractions of width/height
 * (12 hooks, top row first). */
const HOOKS = [
  [0.417, 0.180], [0.582, 0.179],
  [0.324, 0.336], [0.500, 0.335], [0.670, 0.334],
  [0.303, 0.498], [0.499, 0.495], [0.696, 0.498],
  [0.221, 0.654], [0.402, 0.653], [0.597, 0.653], [0.776, 0.652],
];
const SPOTS = HOOKS.length;

function halifaxDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax',
    year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function treeOf(ctx) {
  const t = ctx.store.data.christmasTree;
  return t && typeof t === 'object' ? t : null;
}
function filledCount(t) {
  return t && Array.isArray(t.spots) ? t.spots.filter(Boolean).length : 0;
}
function isFull(t) { return filledCount(t) >= SPOTS; }
function newTreeState(number, channelId) {
  return { number, channelId, messageId: null,
    spots: Array(SPOTS).fill(null), picks: {}, startedAt: Date.now() };
}
/** Synchronous claim — race guard + once-a-day guard in one step.
 *  Mutates tree; caller saves. */
function claimPick(t, { userId, username, decoration, date }) {
  const deco = decorationById(decoration);
  if (!deco) return { ok: false, reason: 'bad-decoration' };
  if (!t.picks || typeof t.picks !== 'object') t.picks = {};
  const key = `${date}:${userId}`;
  if (t.picks[key]) return { ok: false, reason: 'already-today', decoration: t.picks[key] };
  const idx = t.spots.findIndex(s => !s);
  if (idx < 0) return { ok: false, reason: 'full' };
  t.spots[idx] = { userId, username: username || userId, decoration: deco.id, date, at: Date.now() };
  t.picks[key] = deco.id;
  return { ok: true, index: idx, decoration: deco, full: isFull(t) };
}


/** Contain-fit: source crop box (fractions) holding the WHOLE ornament,
 *  destination size scaled so the box corners sit inside radius r. */
function ornamentFit(deco, imgW, imgH, r) {
  const [x0, y0, x1, y1] = deco.crop || [0.2, 0.06, 0.8, 0.52];
  const sx = x0 * imgW, sy = y0 * imgH, sw = (x1 - x0) * imgW, sh = (y1 - y0) * imgH;
  // destination px per source px, box corners within circle (background corners may clip, ornament does not):
  const k = (r * 1.18) / (Math.hypot(sw, sh) / 2);
  return { sx, sy, sw, sh, dw: sw * k, dh: sh * k };
}

/* Cream tag printed at the bottom of every decoration image. */
const TAG_CROP = [0.035, 0.553, 0.965, 0.957];
/** Tag hung attached directly under a filled circle, small enough to
 *  fit between rows (never reaching the next circle or the sign). */
function tagFit(imgW, imgH, size) {
  const [x0, y0, x1, y1] = TAG_CROP;
  const dw = size * 0.100;
  return { sx: x0 * imgW, sy: y0 * imgH, sw: (x1 - x0) * imgW,
    sh: (y1 - y0) * imgH, dw, dh: dw * ((y1 - y0) / (x1 - x0)) };
}

/* ---------------- rendering ---------------- */
const imageCache = new Map();
async function assetImage(file) {
  if (!imageCache.has(file)) {
    const { loadImage } = require('@napi-rs/canvas');
    imageCache.set(file, await loadImage(fs.readFileSync(path.join(ASSET_DIR, file))));
  }
  return imageCache.get(file);
}
/** Exact owner tree art; each filled hook carries a circular crop of
 *  that decoration's exact ornament art, gold-ringed, hanging below
 *  its hook. Empty hooks stay as painted. */
async function renderTree(t, { size = 1024 } = {}) {
  const { createCanvas } = require('@napi-rs/canvas');
  const base = await assetImage('tree.jpg');
  const c = createCanvas(size, size), ctx = c.getContext('2d');
  ctx.drawImage(base, 0, 0, size, size);
  const spots = (t && t.spots) || [];
  const r = size * 0.052;
  for (let i = 0; i < SPOTS; i++) {
    const spot = spots[i];
    const deco = spot ? decorationById(spot.decoration) : null;
    const [hx, hy] = HOOKS[i];
    const cx = hx * size, cy = hy * size + r + size * 0.012;
    if (!deco) {
      // Empty gold circle hanging on the hook until a member picks.
      ctx.save();
      ctx.strokeStyle = 'rgba(245,197,24,.95)'; ctx.lineWidth = Math.max(2, size * 0.003);
      ctx.beginPath(); ctx.moveTo(cx, hy * size); ctx.lineTo(cx, cy - r); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7);
      ctx.fillStyle = 'rgba(6,24,16,.45)'; ctx.fill();
      ctx.strokeStyle = '#f5c518'; ctx.lineWidth = Math.max(3, size * 0.005); ctx.stroke();
      ctx.strokeStyle = 'rgba(120,72,0,.9)'; ctx.lineWidth = Math.max(1, size * 0.0016);
      ctx.beginPath(); ctx.arc(cx, cy, r + size * 0.004, 0, 7); ctx.stroke();
      ctx.restore();
      continue;
    }
    const img = await assetImage(deco.file);
    // string from hook to ornament
    ctx.save();
    ctx.strokeStyle = 'rgba(245,197,24,.95)'; ctx.lineWidth = Math.max(2, size * 0.003);
    ctx.beginPath(); ctx.moveTo(cx, hy * size); ctx.lineTo(cx, cy - r); ctx.stroke();
    ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = size * 0.012; ctx.shadowOffsetY = size * 0.006;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fillStyle = '#111827'; ctx.fill();
    ctx.restore();
    // Whole ornament contain-fit inside the gold circle: per-decoration
    // crop box holds the full ornament, scaled so its corners stay
    // inside the circle - nothing clipped by the ring.
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.clip();
    ctx.fillStyle = '#0b1f14'; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const fit = ornamentFit(deco, img.width, img.height, r);
    ctx.drawImage(img, fit.sx, fit.sy, fit.sw, fit.sh,
      cx - fit.dw / 2, cy - fit.dh / 2, fit.dw, fit.dh);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = '#f5c518'; ctx.lineWidth = Math.max(3, size * 0.005);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,72,0,.9)'; ctx.lineWidth = Math.max(1, size * 0.0016);
    ctx.beginPath(); ctx.arc(cx, cy, r + size * 0.004, 0, 7); ctx.stroke();
    ctx.restore();
    // Exact cream tag from the ornament, attached directly underneath
    // its circle on a little gold loop, small enough to fit the row gap.
    const tag = tagFit(img.width, img.height, size);
    const tx = cx - tag.dw / 2, ty = cy + r + size * 0.004;
    ctx.save();
    ctx.strokeStyle = 'rgba(245,197,24,.95)'; ctx.lineWidth = Math.max(1.5, size * 0.0022);
    ctx.beginPath(); ctx.moveTo(cx, cy + r - size * 0.002); ctx.lineTo(cx, ty + size * 0.004); ctx.stroke();
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = size * 0.008; ctx.shadowOffsetY = size * 0.004;
    ctx.drawImage(img, tag.sx, tag.sy, tag.sw, tag.sh, tx, ty, tag.dw, tag.dh);
    ctx.restore();
  }
  return c.toBuffer('image/png');
}

function creditsLine(t) {
  const names = (t.spots || []).filter(Boolean)
    .map(s => `${s.username} ${decorationById(s.decoration) ? decorationById(s.decoration).emoji : '🎄'}`);
  return names.length ? names.join(' • ').slice(0, 2048) : 'No decorations yet - be the first on the tree.';
}
async function treePayload(t) {
  const n = filledCount(t), full = isFull(t);
  const file = new AttachmentBuilder(await renderTree(t), { name: 'swamp-christmas-tree.png' });
  const embed = new EmbedBuilder().setColor(0x166534)
    .setTitle(`🎄 THE SWAMP Christmas Tree${t.number > 1 ? ` No. ${t.number}` : ''}`)
    .setDescription(full
      ? `**${n} of ${SPOTS} decorations hung - tree full!** 🎄\nMerry Christmas, Swamp Fam! An admin can \`/start newtree\` to open the next tree.`
      : `**${n} of ${SPOTS} decorations hung**\nPick a decoration below to hang it on the next gold hook - **one pick per member per day**. Tap **View Decorations** to see them exactly as they look first.`)
    .setImage('attachment://swamp-christmas-tree.png')
    .setFooter({ text: creditsLine(t) });
  const btn = (d) => new ButtonBuilder().setCustomId(`ctree:pick:${d.id}`)
    .setLabel(`${d.emoji} ${d.name}`).setStyle(ButtonStyle.Secondary).setDisabled(full);
  const rows = [
    new ActionRowBuilder().addComponents(DECORATIONS.slice(0, 4).map(btn)),
    new ActionRowBuilder().addComponents(DECORATIONS.slice(4).map(btn)),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ctree:view').setLabel('🎄 View Decorations')
        .setStyle(ButtonStyle.Primary)),
  ];
  return { embeds: [embed], files: [file], components: rows };
}
/** Exact decoration art gallery (ephemeral). */
function galleryPayload() {
  const files = DECORATIONS.map(d => new AttachmentBuilder(
    fs.readFileSync(path.join(ASSET_DIR, d.file)), { name: d.file }));
  const embeds = DECORATIONS.map(d => new EmbedBuilder().setColor(0x166534)
    .setTitle(`${d.emoji} ${d.name}`)
    .setDescription(`*${d.line}*\nMerry Christmas, Swamp Fam! With love, the Crocodile King`)
    .setImage(`attachment://${d.file}`));
  return { content: '🎄 **The decorations, exactly as they look** - tap one on the pinned tree to hang it.',
    embeds, files, ephemeral: true };
}
function confirmPayload(deco, t, index) {
  return { ephemeral: true,
    content: `🎄 Hung! Your **${deco.emoji} ${deco.name}** is on hook ${index + 1} of the Swamp Christmas Tree (${filledCount(t)} of ${SPOTS}). *${deco.line}* One pick a day - come back tomorrow for another.`,
    embeds: [new EmbedBuilder().setColor(0x166534)
      .setTitle(`${deco.emoji} ${deco.name}`)
      .setDescription(`*${deco.line}*\nMerry Christmas, Swamp Fam! With love, the Crocodile King`)
      .setImage(`attachment://${deco.file}`)],
    files: [new AttachmentBuilder(fs.readFileSync(path.join(ASSET_DIR, deco.file)), { name: deco.file })] };
}

/** Post or edit-in-place the pinned tree in the art channel only. */
async function refreshTreeMessage(ctx, guild, t) {
  const { channel: ch, error } = await panelPost.resolveChannel(guild, t.channelId, 'christmas tree');
  if (!ch || !ch.send) return { ok: false, reason: error || 'Swamp Art channel not reachable' };
  const payload = await treePayload(t);
  if (t.messageId && ch.messages) {
    const old = await ch.messages.fetch(t.messageId).catch(() => null);
    if (old) {
      const r = await panelPost.editPanel(old, { ...payload, attachments: [] }, 'christmas tree');
      if (r.msg) return { ok: true, message: r.msg, edited: true };
      if (!r.gone) return { ok: false, reason: r.error };
    }
  }
  const msg = await ch.send(payload).catch(e => ({ error: e }));
  if (!msg || msg.error) return { ok: false, reason: panelPost.describeError(msg && msg.error) };
  t.messageId = msg.id; ctx.store.save();
  try { await msg.pin(); } catch { /* pin is best effort */ }
  return { ok: true, message: msg, edited: false };
}

/* ---------------- command + buttons ---------------- */
async function handleStartCommand(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!(ctx.isAdmin || ctx.isMod))
    return eph('Admins only - starting the Christmas tree is crown business.');
  const sub = interaction.options.getSubcommand();
  const artChannelId = ctx.config && ctx.config.artChannelId;
  if (!artChannelId)
    return eph('🎄 No Swamp Art channel is set, so the tree has nowhere to pin. Nothing was posted anywhere.');
  let t = treeOf(ctx);
  if (sub === 'tree') {
    if (t && t.channelId === artChannelId) {
      const r = await refreshTreeMessage(ctx, interaction.guild, t);
      return eph(r.ok
        ? `🎄 THE SWAMP Christmas Tree${t.number > 1 ? ` No. ${t.number}` : ''} is already pinned in Swamp Art (${filledCount(t)} of ${SPOTS} hung) - refreshed in place, no duplicate.${isFull(t) ? ' It is full - `/start newtree` opens the next one.' : ''}`
        : `🎄 The tree is already set up but I could not post it: ${r.reason}`);
    }
    const archived = Array.isArray(ctx.store.data.christmasTrees) ? ctx.store.data.christmasTrees.length : 0;
    t = newTreeState(archived + 1, artChannelId);
    if (ctx.store.data.christmasTree && ctx.store.data.christmasTree.picks)
      t.picks = ctx.store.data.christmasTree.picks;
    ctx.store.data.christmasTree = t; ctx.store.save();
    const r = await refreshTreeMessage(ctx, interaction.guild, t);
    return eph(r.ok
      ? '🎄 **THE SWAMP Christmas Tree** posted + pinned in Swamp Art. Members tap a decoration to hang it - one pick a day.'
      : `Could not post the tree in Swamp Art: ${r.reason}`);
  }
  if (sub === 'newtree') {
    if (!t) return eph('🎄 No tree yet - `/start tree` pins the first one in Swamp Art.');
    if (!isFull(t))
      return eph(`🎄 This tree is not full yet (${filledCount(t)} of ${SPOTS} hung). \`/start newtree\` opens the next tree once every hook is filled.`);
    if (!Array.isArray(ctx.store.data.christmasTrees)) ctx.store.data.christmasTrees = [];
    ctx.store.data.christmasTrees.push({ number: t.number, channelId: t.channelId,
      messageId: t.messageId, spots: t.spots, completedAt: Date.now() });
    const next = newTreeState(t.number + 1, artChannelId);
    next.picks = t.picks || {}; // once-a-day holds across trees
    ctx.store.data.christmasTree = next; ctx.store.save();
    const r = await refreshTreeMessage(ctx, interaction.guild, next);
    return eph(r.ok
      ? `🎄 Tree No. ${t.number} archived full. **Christmas Tree No. ${next.number}** posted + pinned in Swamp Art - fresh hooks, same one-pick-a-day.`
      : `Tree No. ${t.number} archived, but the new tree could not post: ${r.reason}`);
  }
  return eph('Unknown tree move.');
}

async function handleTreeComponent(ctx, interaction) {
  const id = interaction.customId || '';
  const t = treeOf(ctx);
  if (id === 'ctree:view') return interaction.reply(galleryPayload());
  if (id.startsWith('ctree:pick:')) {
    if (!t) return interaction.reply({ content: '🎄 No Christmas tree is up right now.', ephemeral: true });
    const decoId = id.slice('ctree:pick:'.length);
    // Claim synchronously before any await: race + once-a-day safe.
    const r = claimPick(t, { userId: interaction.user.id,
      username: interaction.user.username, decoration: decoId, date: halifaxDate() });
    if (!r.ok && r.reason === 'already-today') {
      const prev = decorationById(r.decoration);
      return interaction.reply({ ephemeral: true,
        content: `🎄 You already hung your **${prev ? `${prev.emoji} ${prev.name}` : 'decoration'}** today - one pick per member per day. Come back tomorrow.` });
    }
    if (!r.ok && r.reason === 'full')
      return interaction.reply({ ephemeral: true,
        content: '🎄 This tree is full - all 12 hooks hung. An admin can `/start newtree` to open the next one.' });
    if (!r.ok)
      return interaction.reply({ content: '🎄 That decoration is not on the list.', ephemeral: true });
    ctx.store.save();
    await interaction.deferReply({ ephemeral: true });
    const posted = await refreshTreeMessage(ctx, interaction.guild, t).catch(e => ({ ok: false, reason: e.message }));
    const payload = confirmPayload(r.decoration, t, r.index);
    if (!posted.ok) payload.content += `\n(Pinned tree refresh hiccuped: ${posted.reason} - your pick is saved.)`;
    if (r.full) payload.content += '\n🎄 **That filled the tree - 12 of 12!**';
    return interaction.editReply(payload);
  }
  return undefined;
}
module.exports = {
  DECORATIONS, HOOKS, SPOTS, decorationById, halifaxDate, treeOf,
  filledCount, isFull, newTreeState, claimPick, renderTree, ornamentFit, tagFit, TAG_CROP,
  treePayload, galleryPayload, confirmPayload, refreshTreeMessage,
  handleStartCommand, handleTreeComponent,
};
