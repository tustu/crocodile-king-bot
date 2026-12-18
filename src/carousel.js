'use strict';
/** 3D Card Carousel - flip, inspect and display collectibles.
 *  One card at a time, stateless buttons (carousel:action:coll:index:flip).
 *  Flip is a generated animated GIF (canvas frames + a minimal GIF89a
 *  encoder below, no extra deps). Sound replies ephemeral with the
 *  owner's wav; muted members get text only. No DMs, ever. */
const fs = require('fs');
const path = require('path');
const {
  EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const rewards = require('./rewards');

const ASSET_DIR = path.join(__dirname, '..', 'assets', 'rewards');
const COLLECTION_KEYS = {
  queens: 'queen', dolls: 'doll', kings: 'king',
  mendolls: 'mendoll', relics: 'relic', stickers: 'sticker',
  organs: 'organ', // Swamp Organs Collection (own bag, not in the 102)
  lighters: 'lighter', // Lighter Collection (own bag, not in the 102)
};
/* Signature sounds (owner's files). Extend: add file to sounds/,
   entry here, key prefix in DOLL_SOUNDS or a rule in soundFor.
   DOG RULE (owner 2026-12-15): dog collectibles get an actual dog
   bark (CC0 freesound preview 498394, sounds/dog-bark.mp3).
   Never map dog cards to laughs/doll sounds. */
const SOUNDS = {
  'card-flip': 'sounds/card-flip.wav',
  'dog-bark': 'sounds/dog-bark.mp3',
  'lucky-laugh': 'sounds/lucky-laugh.wav',
  'dillon-laugh': 'sounds/dillon-laugh.wav',
  'gator-crest-unlock': 'sounds/gator-crest-unlock.wav',
  'gator-growl': 'sounds/gator-growl.wav',
  'mystery-box-firecracker': 'sounds/mystery-box-firecracker.wav',
};
const DOLL_SOUNDS = ['aria', 'classic-voodoo', 'dillon', 'ember', 'hexx', 'ivy',
  'kb', 'gator', 'lilith', 'lucky', 'nyx', 'merf', 'ratgod', 'raven'];
for (const d of DOLL_SOUNDS) SOUNDS[`${d}-doll`] = `sounds/${d}-doll.mp3`;
SOUNDS['dillons-dog-doll'] = 'sounds/dillons-dog-doll.mp3'; // held, not wired to dog cards (bark rule)
const isDogKey = (k) => /dillon.*dog|dog-doll|dog-collar/.test(k);
function soundFor(card) {
  const k = card.key;
  if (isDogKey(k)) return 'dog-bark'; // actual bark, owner rule
  const base = k.replace(/^queen-/, '').replace(/-doll$/, '');
  if (DOLL_SOUNDS.includes(base) && (card.kind === 'doll' || card.kind === 'mendoll' || card.kind === 'queen' || k.endsWith('-doll') || k.startsWith('queen-'))) return `${base}-doll`;
  if (k === 'voodoo-doll') return 'classic-voodoo-doll';
  if (k.startsWith('lucky')) return 'lucky-laugh';
  if (k.startsWith('dillon')) return 'dillon-laugh';
  if (k === 'gator-crest') return 'gator-crest-unlock';
  if (k.includes('gator')) return 'gator-growl';
  if (k === 'mystery-box') return 'mystery-box-firecracker';
  return 'card-flip';
}
const isDog = (card) => /dillon.*dog|dog-doll|dog-collar/.test(card.key);

function parseCarouselId(customId) {
  const m = String(customId || '').match(/^carousel:(prev|next|flip|flipstill|sound|pet|mute|inspect|showcase|collection):(queens|dolls|kings|mendolls|relics|stickers|organs|lighters):(\d+):([01])$/);
  if (!m) return null;
  return { action: m[1], collection: m[2], index: Number(m[3]), flipped: m[4] === '1' };
}
const cid = (action, coll, index, flipped) => `carousel:${action}:${coll}:${index}:${flipped ? 1 : 0}`;

function cardAt(collKey, index) {
  const kind = COLLECTION_KEYS[collKey] || 'queen';
  const cards = kind === 'organ' ? rewards.ORGANS : kind === 'lighter' ? rewards.LIGHTERS : rewards.COLLECTIONS[kind].cards;
  const i = ((index % cards.length) + cards.length) % cards.length;
  return { kind, cards, card: cards[i], index: i };
}

function carouselPayload(ctx, userId, collKey, index, flipped = false, animate = null) {
  const { kind, cards, card, index: i } = cardAt(collKey, index);
  const col = kind === 'organ'
    ? { emoji: '🫀', title: 'Swamp Organs Collection' }
    : kind === 'lighter'
    ? { emoji: '🔥', title: 'Lighter Collection' }
    : rewards.COLLECTIONS[kind];
  const rec = rewards.recOf(ctx, userId);
  const u = rewards.ensureUserRewards(rec);
  const owned = rewards.ownedCount(u, card);
  const r = rewards.rarityById(card.rarity);
  const e = new EmbedBuilder()
    .setTitle(`${col.emoji} ${col.title} - ${i + 1}/${cards.length}`)
    .setDescription([
      `**${card.name}** - ${r.emoji} ${r.name}${card.number ? ` · ${card.number}` : ''}${card.powerXp ? ` · Power XP ${card.powerXp}` : ''}${card.organType ? ` · ${card.organType} · HP ${card.hp} · ATTACK ${card.attack} · LEVEL ${card.level} · XP ${card.xp}` : ''}`,
      owned > 0 ? `✅ In your collection ×${owned}`
        : (card.kind === 'organ' || card.kind === 'lighter') ? '🔒 Locked - buy it in the Black Market Collectible Vault'
        : '🔒 Locked - win it from a Mystery Box',
      ...(card.kind === 'organ' ? rewards.organDetailLines(card).filter(l => !l.startsWith('**Power XP') && !l.startsWith('**Organ:**') && !l.startsWith('**HP ') && !l.startsWith('**LEVEL ')) : card.kind === 'lighter' ? rewards.lighterDetailLines(card).filter(l => !l.startsWith('**Number:**')) : []),
      flipped ? '🔄 Card back - flip again to see the front.' : '🔄 Flip it, 🔊 hear its sound, ⭐ showcase it.',
    ].join('\n'))
    .setColor(r.color)
    .setFooter({ text: 'THE SWAMP 18+ • 3D Card Carousel' });
  const fileName = (flipped || animate) ? 'card-flip.gif' : path.basename(card.file);
  e.setImage(`attachment://${fileName}`);
  const btn = (action, label, style = ButtonStyle.Secondary) => new ButtonBuilder()
    .setCustomId(cid(action, collKey, i, flipped)).setLabel(label).setStyle(style);
  const row1 = new ActionRowBuilder().addComponents(
    btn('prev', '◀'), btn('flip', '🔄 Flip', ButtonStyle.Primary), btn('next', '▶'),
    btn('sound', '🔊 Play Sound'), btn('mute', u.carouselMuted ? '🔇 Muted' : '🔇 Mute'));
  const row2 = new ActionRowBuilder().addComponents(
    ...(isDog(card) ? [btn('pet', '🐾 Pet')] : []),
    btn('inspect', '🔍 Inspect'), btn('showcase', '⭐ Showcase'), btn('collection', '🎁 Collection'));
  return { card, index: i, embeds: [e], components: [row1, row2], fileName };
}

async function payloadWithFile(ctx, userId, collKey, index, flipped, animate = null) {
  const p = carouselPayload(ctx, userId, collKey, index, flipped, animate);
  let file = null;
  if (flipped || animate) {
    // animate 'toFront' plays the 3D flip back->front; otherwise front->back
    file = new AttachmentBuilder(await flipGif(p.card, animate !== 'toFront'), { name: 'card-flip.gif' });
  } else if (rewards.assetExists(p.card.file)) {
    file = new AttachmentBuilder(path.join(ASSET_DIR, p.card.file), { name: path.basename(p.card.file) });
  }
  return { embeds: p.embeds, components: p.components, files: file ? [file] : [], attachments: [] };
}

async function openCarousel(ctx, interaction, collKey) {
  const payload = await payloadWithFile(ctx, interaction.user.id, collKey, 0, false);
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}
async function handleCarouselCommand(ctx, interaction) {
  const coll = interaction.options.getString('collection') || 'queens';
  return openCarousel(ctx, interaction, COLLECTION_KEYS[coll] ? coll : 'queens');
}

async function handleCarouselComponent(ctx, interaction) {
  const parsed = parseCarouselId(interaction.customId);
  if (!parsed) return false;
  const { action, collection, index, flipped } = parsed;
  const { card } = cardAt(collection, index);
  const rec = rewards.recOf(ctx, interaction.user.id);
  const u = rewards.ensureUserRewards(rec);
  const update = async (payload) => {
    if (interaction.update) return interaction.update(payload);
    return interaction.reply(payload);
  };
  if (action === 'prev' || action === 'next') {
    return update(await payloadWithFile(ctx, interaction.user.id, collection, index + (action === 'next' ? 1 : -1), false)), true;
  }
  if (action === 'flip') {
    if (!flipped) {
      const payload = await payloadWithFile(ctx, interaction.user.id, collection, index, true, 'toBack');
      return update(payload), true;
    }
    return update(await payloadWithFile(ctx, interaction.user.id, collection, index, false, 'toFront')), true;
  }
  if (action === 'flipstill') {
    // Inspect still toggle: front/back artwork, no GIF.
    const showBack = !flipped;
    const p = rewards.cardEmbed(card, rewards.ownedCount(u, card), showBack ? 'back' : 'front');
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder()
      .setCustomId(cid('flipstill', collection, index, showBack))
      .setLabel(showBack ? '🔄 Flip to Front' : '🔄 Flip to Back').setStyle(ButtonStyle.Primary));
    await interaction.reply({ ...p, components: [row], ephemeral: true });
    return true;
  }
  if (action === 'mute') {
    u.carouselMuted = !u.carouselMuted;
    ctx.store.save();
    await update(await payloadWithFile(ctx, interaction.user.id, collection, index, flipped));
    await interaction.followUp({
      content: u.carouselMuted ? '🔇 Carousel sounds muted for you.' : '🔊 Carousel sounds on.',
      ephemeral: true,
    }).catch(() => {});
    return true;
  }
  if (action === 'sound') {
    if (u.carouselMuted) {
      await interaction.reply({ content: '🔇 You have carousel sounds muted - tap 🔇 Mute to turn them back on.', ephemeral: true });
      return true;
    }
    const rel = SOUNDS[soundFor(card)];
    const file = rewards.assetExists(rel)
      ? new AttachmentBuilder(path.join(ASSET_DIR, rel), { name: path.basename(rel) }) : null;
    await interaction.reply({
      content: `🔊 **${card.name}** signature sound`,
      files: file ? [file] : [],
      ...(card.backFile ? { components: [card.kind === 'lighter' ? rewards.lighterFlipRow(card) : rewards.organFlipRow(card)] } : {}),
      ephemeral: true,
    });
    return true;
  }
  if (action === 'pet') {
    await interaction.reply({
      content: isDog(card)
        ? `🐾 You pet **${card.name}**. Tail wagging, tongue out, zero regrets. Good dog. 🐶`
        : `🐾 **${card.name}** is not a dog, but appreciates the gesture.`,
      ephemeral: true,
    });
    return true;
  }
  if (action === 'inspect') {
    const p = rewards.cardEmbed(card, rewards.ownedCount(u, card));
    const components = card.backFile ? [new ActionRowBuilder().addComponents(new ButtonBuilder()
      .setCustomId(cid('flipstill', collection, index, false))
      .setLabel('🔄 Flip to Back').setStyle(ButtonStyle.Primary))] : [];
    await interaction.reply({ ...p, components, ephemeral: true });
    return true;
  }
  if (action === 'showcase') {
    const p = rewards.cardEmbed(card, rewards.ownedCount(u, card));
    await interaction.reply({
      content: `⭐ <@${interaction.user.id}> showcases **${card.name}** (${(card.kind === 'organ' || card.kind === 'lighter') ? card.collection : rewards.COLLECTIONS[card.kind].title})`,
      ...p,
      components: card.backFile ? [new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setCustomId(cid('flipstill', collection, index, false))
        .setLabel(`🔄 Flip ${card.flipName || card.name} to Back`.slice(0, 80)).setStyle(ButtonStyle.Primary))] : (p.components || []),
    });
    return true;
  }
  if (action === 'collection') {
    const stats = rewards.collectionStats(u);
    await interaction.reply({
      content: `🎁 Your collection: **${stats.total}/${stats.totalPossible}** (${stats.percent}%) - ` +
        Object.entries(rewards.COLLECTIONS).map(([k, c]) => `${c.emoji} ${stats.per[k]}/${c.cards.length}`).join(' · ') +
        ` · 🫀 ${stats.organs}/${rewards.ORGANS.length} · 🔥 ${stats.lighters}/${rewards.LIGHTERS.length}` +
        '\nFull view: /collection view',
      components: [rewards.organFlipRow(), ...rewards.lighterFlipRows()],
      ephemeral: true,
    });
    return true;
  }
  return false;
}

/* ---------------- flip GIF (canvas frames + GIF89a encoder) ---------------- */
const gifCache = new Map();
async function flipGif(card, toBack = true) {
  const cacheKey = `${card.id}:${toBack ? 'back' : 'front'}`;
  if (gifCache.has(cacheKey)) return gifCache.get(cacheKey);
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const front = await loadImage(fs.readFileSync(path.join(ASSET_DIR, card.file)));
  const W = 360;
  const H = Math.max(300, Math.min(540, Math.round(W * front.height / front.width)));
  let back;
  if (card.backFile && rewards.assetExists(card.backFile)) {
    // Real printed card back (organs, lighters 001-003) or drawn back
    // (lighter singles 004-006) - flip front->actual back file.
    back = await loadImage(fs.readFileSync(path.join(ASSET_DIR, card.backFile)));
  } else {
    back = createCanvas(W, H);
    drawBack(back.getContext('2d'), W, H, card);
  }
  const scales = [1, 0.85, 0.6, 0.32, 0.08, -0.32, -0.6, -0.85, -1];
  const frames = [];
  for (const s of scales) {
    const canvas = createCanvas(W, H);
    const c = canvas.getContext('2d');
    c.fillStyle = '#160a24'; c.fillRect(0, 0, W, H);
    const showBack = toBack ? s < 0 : s >= 0;
    const w = Math.max(4, Math.round(W * Math.abs(s)));
    const x = Math.round((W - w) / 2);
    if (showBack) c.drawImage(back, x, 0, w, H);
    else c.drawImage(front, x, 0, w, H);
    c.fillStyle = `rgba(0,0,0,${(1 - Math.abs(s)) * 0.35})`;
    c.fillRect(x, 0, w, H);
    frames.push({ data: c.getImageData(0, 0, W, H).data, delay: s === -1 ? 60 : 7 });
  }
  const gif = encodeGif(W, H, frames);
  if (gifCache.size > 40) gifCache.clear();
  gifCache.set(cacheKey, gif);
  return gif;
}
function drawBack(c, W, H, card) {
  const col = card.kind === 'organ'
    ? { emoji: '🫀', title: 'Swamp Organs Collection' }
    : card.kind === 'lighter'
    ? { emoji: '🔥', title: 'Lighter Collection' }
    : rewards.COLLECTIONS[card.kind];
  const r = rewards.rarityById(card.rarity);
  const grad = c.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#2a0a4a'); grad.addColorStop(1, '#0d2b16');
  c.fillStyle = grad; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#f1c40f'; c.lineWidth = 8; c.strokeRect(10, 10, W - 20, H - 20);
  c.strokeStyle = '#ab47bc'; c.lineWidth = 3; c.strokeRect(24, 24, W - 48, H - 48);
  c.textAlign = 'center'; c.fillStyle = '#f1c40f';
  c.font = 'bold 30px sans-serif';
  c.fillText('THE SWAMP 18+', W / 2, 80);
  c.font = '64px sans-serif';
  c.fillText(col.emoji, W / 2, H / 2 - 40);
  c.fillStyle = '#ffffff';
  let size = 40;
  do { c.font = `bold ${size}px sans-serif`; size -= 2; } while (c.measureText(card.name).width > W - 70 && size > 18);
  c.fillText(card.name, W / 2, H / 2 + 30);
  c.font = 'bold 26px sans-serif'; c.fillStyle = '#ffd54f';
  c.fillText(`${r.name.toUpperCase()}`, W / 2, H / 2 + 75);
  c.font = '22px sans-serif'; c.fillStyle = '#c5e1a5';
  c.fillText(col.title, W / 2, H / 2 + 115);
  c.font = '18px sans-serif'; c.fillStyle = '#b39ddb';
  c.fillText(card.assetId, W / 2, H - 55);
}

/** Minimal GIF89a encoder: fixed 3-3-2 palette + LZW. */
function encodeGif(W, H, frames) {
  const out = [];
  const push = (...bytes) => { for (const b of bytes) out.push(b & 0xff); };
  const pushStr = (str) => { for (const ch of str) out.push(ch.charCodeAt(0)); };
  const push16 = (n) => push(n & 0xff, (n >> 8) & 0xff);
  pushStr('GIF89a'); push16(W); push16(H);
  push(0xf7, 0, 0); // 256-colour global palette
  for (let i = 0; i < 256; i++) {
    push(((i >> 5) & 7) * 36, ((i >> 2) & 7) * 36, (i & 3) * 85);
  }
  for (const frame of frames) {
    push(0x21, 0xf9, 4, 0); push16(frame.delay); push(0, 0); // GCE
    push(0x2c); push16(0); push16(0); push16(W); push16(H); push(0);
    const indices = new Uint8Array(W * H);
    const d = frame.data;
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      indices[j] = ((d[i] >> 5) << 5) | ((d[i + 1] >> 5) << 2) | (d[i + 2] >> 6);
    }
    push(8); // LZW minimum code size
    const compressed = lzwEncode(indices, 8);
    for (let i = 0; i < compressed.length; i += 255) {
      const chunk = compressed.subarray(i, i + 255);
      push(chunk.length); for (const b of chunk) out.push(b);
    }
    push(0);
  }
  push(0x3b);
  return Buffer.from(out);
}
function lzwEncode(indices, minCodeSize) {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoi + 1;
  let dict = new Map();
  const reset = () => { dict = new Map(); nextCode = eoi + 1; codeSize = minCodeSize + 1; };
  const bytes = [];
  let bitBuffer = 0; let bitCount = 0;
  const emit = (code) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) { bytes.push(bitBuffer & 0xff); bitBuffer >>= 8; bitCount -= 8; }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    if (dict.has(key)) { prefix = dict.get(key); continue; }
    emit(prefix);
    if (nextCode < 4096) {
      dict.set(key, nextCode++);
      if (nextCode - 1 >= (1 << codeSize) && codeSize < 12) codeSize++;
    } else {
      emit(clear); reset();
    }
    prefix = k;
  }
  emit(prefix); emit(eoi);
  if (bitCount > 0) bytes.push(bitBuffer & 0xff);
  return Buffer.from(bytes);
}

module.exports = {
  COLLECTION_KEYS, SOUNDS, soundFor, isDog, parseCarouselId,
  carouselPayload, openCarousel, handleCarouselCommand, handleCarouselComponent,
  flipGif, encodeGif,
};
