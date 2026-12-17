'use strict';
/** The Croc Throne - exclusive royal lounge, separate from clan.
 * No battles/rankings/competitions. ALL lounge posts ONLY to
 * config.throneChannelId; silent if unset. No DMs. Personal luxury:
 * seat card, decorate, drink, smoke, company, companion, vibing,
 * portrait, guestbook, gifts, unlockable styles + decorations. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder,
  StringSelectMenuBuilder, UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const rewards = require('./rewards');
const panelPost = require('./panelpost');

const ASSETS = path.join(__dirname, '..', 'assets', 'throne');
const ACTIONS = [
  ['seat', '🪑 Take a Seat', 'take-a-seat'], ['decorate', '🎨 Decorate', 'decorate'],
  ['drink', '🥃 Order a Drink', 'order-a-drink'], ['smoke', '💨 Smoke Session', 'smoke-session'],
  ['company', '💃 Choose Company', 'choose-company'], ['companion', '🐊 Choose Companion', 'choose-companion'],
  ['vibing', '🎵 Now Vibing', 'now-vibing'], ['portrait', '📸 Royal Portrait', 'royal-portrait'],
  ['mark', '✍️ Leave Your Mark', 'leave-your-mark'], ['gift', '🎁 Send a Gift', 'send-a-gift'],
];
/* Prices are builder placeholders - owner to tune. */
const STYLES = [
  { id: 'royal', name: 'Royal Crimson', desc: 'Gold crocodile throne, crimson velvet', price: 0, accent: '#c62828', glow: '#ffd54f' },
  { id: 'blood-diamond', name: 'Blood Diamond', desc: 'Red crystals and black marble', price: 1500, accent: '#b71c1c', glow: '#ff5252' },
  { id: 'psychedelic', name: 'Psychedelic Paradise', desc: 'Neon mushrooms and rainbow smoke', price: 1200, accent: '#8e24aa', glow: '#69f0ae' },
  { id: 'voodoo', name: 'Voodoo Royalty', desc: 'Skulls, candles and stitched dolls', price: 1000, accent: '#4a148c', glow: '#ffab40' },
  { id: 'kingpin', name: 'Cannabis Kingpin', desc: 'Gold cannabis leaves and emerald lighting', price: 1800, accent: '#1b5e20', glow: '#ffd54f' },
  { id: 'billionaire', name: 'Bayou Billionaire', desc: 'Luxury leather, diamonds and money', price: 2500, accent: '#263238', glow: '#80d8ff' },
  { id: 'after-dark', name: 'Swamp After Dark', desc: 'Black lace, purple lighting and neon signs', price: 1400, accent: '#311b92', glow: '#ea80fc' },
];
const DECORATIONS = [
  { id: 'whiskey-cart', name: '🥃 Whiskey Cart', price: 300 },
  { id: 'leaf-chandelier', name: '🌿 Golden Leaf Chandelier', price: 800 },
  { id: 'glow-mushrooms', name: '🍄 Glowing Mushrooms', price: 250 },
  { id: 'cigar-tray', name: '💨 Cigar Tray & Ashtrays', price: 200 },
  { id: 'candle-cluster', name: '🕯️ Candle Cluster', price: 150 },
  { id: 'velvet-drapes', name: '🎭 Crimson Velvet Drapes', price: 400 },
  { id: 'gold-rug', name: '👑 Royal Gold Rug', price: 350 },
  { id: 'name-plaque', name: '✨ Illuminated Name Plaque', price: 500 },
];
const DRINKS = ['🥃 Whiskey on the rocks', '🍸 Swamp Martini', '🍹 Bayou Rum Punch', '🍺 Ice-cold Beer', '🍷 Red Wine', '🧃 Virgin Swamp Cooler'];
const COMPANIONS = [
  { id: 'baby-gator', name: '🐊 Baby Gator' }, { id: 'gold-croc', name: '👑 Golden Crocodile' },
  { id: 'voodoo-doll', name: '🪡 Voodoo Doll' }, { id: 'voodoo-rabbit', name: '🐇 Voodoo Rabbit' },
  { id: 'none', name: '🚫 No companion' },
];
const styleById = (id) => STYLES.find(s => s.id === id) || STYLES[0];
const decorById = (id) => DECORATIONS.find(d => d.id === id) || null;

function blankThrone() {
  return { style: 'royal', stylesOwned: ['royal'], decorationsOwned: [], decorations: [],
    drink: DRINKS[0], smoke: false, company: [], companion: 'baby-gator', plaque: null, animated: true };
}
function ensureThrone(rec) {
  if (!rec.throne || typeof rec.throne !== 'object') rec.throne = blankThrone();
  const t = rec.throne;
  for (const [k, v] of Object.entries(blankThrone())) if (t[k] === undefined) t[k] = v;
  if (!t.stylesOwned.includes('royal')) t.stylesOwned.push('royal');
  return t;
}
function stateOf(ctx) {
  if (!ctx.store.data.throne) ctx.store.data.throne = { guestbook: [], panelMessageId: null, panelChannelId: null };
  const s = ctx.store.data.throne;
  if (!Array.isArray(s.guestbook)) s.guestbook = [];
  return s;
}
async function postThroneResult(ctx, guild, payload) {
  const channelId = ctx.config && ctx.config.throneChannelId;
  if (!channelId || !guild) return { msg: null, error: 'no Croc Throne channel set' };
  return panelPost.postPanel(guild, channelId, payload, 'croc-throne');
}
async function postThrone(ctx, guild, payload) { return (await postThroneResult(ctx, guild, payload)).msg; }
function iconFile(key) {
  const p = path.join(ASSETS, 'icons', `${key}.jpg`);
  return fs.existsSync(p) ? new AttachmentBuilder(p, { name: `${key}.jpg` }) : null;
}
function bannerFile(key) {
  const p = path.join(ASSETS, 'banners', `${key}.jpg`);
  return fs.existsSync(p) ? new AttachmentBuilder(p, { name: `banner-${key}.jpg` }) : null;
}
function actionRows() {
  const rows = [];
  for (let i = 0; i < ACTIONS.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(ACTIONS.slice(i, i + 5).map(([id, label]) =>
      new ButtonBuilder().setCustomId(`throne:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary))));
  }
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('throne:styles').setLabel('💎 Throne Styles').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('throne:shop').setLabel('🛒 Decorations Shop').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('throne:mythrone').setLabel('👑 My Throne').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('throne:animated').setLabel('🎞️ Animated On/Off').setStyle(ButtonStyle.Secondary),
  ));
  return rows;
}
function panelPayload(ctx) {
  const scene = new AttachmentBuilder(path.join(ASSETS, 'throne-scene.jpg'), { name: 'throne-scene.jpg' });
  const s = stateOf(ctx);
  const marks = s.guestbook.slice(-3).map(g => `✍️ **${g.name}** — ${g.text}`).join('\n');
  const e = new EmbedBuilder().setColor(0xc62828)
    .setTitle('🐊👑 THE CROC THRONE')
    .setDescription([
      'The exclusive royal lounge of THE SWAMP 18+ — a gold crocodile throne, crimson velvet, two Swamp Queens, a golden leaf chandelier, whiskey cart and glowing mushrooms over the midnight swamp.',
      'No battles. No rankings. Just personal luxury, customization and showing off.',
      marks ? `\n**Royal guestbook**\n${marks}` : '',
    ].join('\n'))
    .setImage('attachment://throne-scene.jpg')
    .setFooter({ text: 'Take a seat • Decorate • Order a drink • Your throne saves to your name' });
  return { embeds: [e], files: [scene], components: actionRows() };
}
async function charge(ctx, rec, price, reason) {
  if ((rec.swampBucks || 0) < price) return false;
  if (ctx.bucksBridge && ctx.bucksBridge.adjust) await ctx.bucksBridge.adjust(rec, -price, reason);
  else rec.swampBucks -= price;
  return true;
}
/* ---- rendered seat / portrait card ---- */
async function loadImg(src) {
  try { const { loadImage } = require('@napi-rs/canvas'); return await loadImage(src); } catch { return null; }
}
function drawFrame(c, W, H, opts, phase, imgs) {
  const st = styleById(opts.throne.style);
  c.fillStyle = '#12060a'; c.fillRect(0, 0, W, H);
  if (imgs.scene) c.drawImage(imgs.scene, 0, 0, W, H);
  const vg = c.createLinearGradient(0, H * 0.45, 0, H);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(10,2,6,0.92)');
  c.fillStyle = vg; c.fillRect(0, 0, W, H);
  c.fillStyle = st.accent + '55'; c.fillRect(0, 0, W, H); // style tint
  // candle glow flicker + smoke drift + eye shimmer
  for (let i = 0; i < 14; i++) {
    const x = (i * 173 + phase * 40) % W, y = H * 0.25 + ((i * 97) % (H * 0.5)) + Math.sin(phase * 2 + i) * 8;
    const r = 26 + 10 * Math.sin(phase * 3 + i * 1.7);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,190,80,0.35)'); g.addColorStop(1, 'rgba(255,190,80,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  if (opts.throne.smoke) {
    c.fillStyle = 'rgba(230,230,240,0.16)';
    for (let i = 0; i < 8; i++) {
      const x = W * 0.62 + Math.sin(phase + i) * 30, y = H * (0.72 - i * 0.07) - (phase * 12 % 30);
      c.beginPath(); c.arc(x, y, 18 + i * 7, 0, 7); c.fill();
    }
  }
  // avatar seated centre on throne
  const cx = W / 2, cy = H * 0.50, R = H * 0.155;
  c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.clip();
  if (imgs.avatar) c.drawImage(imgs.avatar, cx - R, cy - R, R * 2, R * 2);
  else { c.fillStyle = st.accent; c.fillRect(cx - R, cy - R, R * 2, R * 2);
    c.fillStyle = '#fff8e7'; c.font = `bold ${R}px Georgia, serif`; c.textAlign = 'center';
    c.fillText((opts.username || '?')[0].toUpperCase(), cx, cy + R * 0.36); }
  c.restore();
  c.strokeStyle = st.glow; c.lineWidth = 6; c.beginPath(); c.arc(cx, cy, R + 3, 0, 7); c.stroke();
  c.font = `${R * 0.55}px sans-serif`; c.textAlign = 'center'; c.fillText('👑', cx, cy - R - 8);
  // plaque + lines
  c.fillStyle = 'rgba(20,4,10,0.85)';
  const pw = Math.min(W * 0.86, 760), px = (W - pw) / 2, py = H * 0.78;
  c.beginPath(); c.roundRect(px, py, pw, H * 0.19, 18); c.fill();
  c.strokeStyle = st.glow; c.lineWidth = 3; c.stroke();
  c.fillStyle = '#fff8e7'; c.font = 'bold 44px Georgia, serif';
  c.fillText((opts.throne.plaque || opts.username || '').slice(0, 28), cx, py + 52);
  c.fillStyle = st.glow;
  const bits = [st.name, opts.throne.drink, ...(opts.throne.company || []).map(q => `👑 ${q}`),
    (COMPANIONS.find(x => x.id === opts.throne.companion) || {}).name || ''].filter(Boolean);
  let bitsText = bits.join('  •  '); let fs2 = 24;
  c.font = `${fs2}px sans-serif`;
  while (c.measureText(bitsText).width > pw - 40 && fs2 > 14) { fs2 -= 2; c.font = `${fs2}px sans-serif`; }
  c.fillText(bitsText, cx, py + 92);
  const dec = (opts.throne.decorations || []).map(id => (decorById(id) || {}).name).filter(Boolean);
  if (dec.length) { c.font = '21px sans-serif'; c.fillStyle = '#ffe9b0'; c.fillText(dec.join('  ').slice(0, 96), cx, py + 124); }
  c.font = 'bold 26px Georgia, serif'; c.fillStyle = '#ffd54f'; c.textAlign = 'left';
  c.fillText('🐊 THE SWAMP 18+ · THE CROC THRONE', 28, 44);
  if (opts.portrait) { c.textAlign = 'right'; c.fillText('📸 ROYAL PORTRAIT', W - 28, 44); }
}
async function renderThroneCard(opts) {
  const { createCanvas } = require('@napi-rs/canvas');
  const imgs = { scene: await loadImg(path.join(ASSETS, 'throne-scene.jpg')),
    avatar: opts.avatarUrl ? await loadImg(opts.avatarUrl) : null };
  if (opts.throne.animated !== false && !opts.still) {
    try {
      const { encodeGif } = require('./carousel');
      const W = 800, H = 450, frames = [];
      for (let i = 0; i < 6; i++) {
        const canvas = createCanvas(W, H);
        drawFrame(canvas.getContext('2d'), W, H, opts, i * (Math.PI / 3), imgs);
        frames.push({ data: canvas.getContext('2d').getImageData(0, 0, W, H).data, delay: 18 });
      }
      return new AttachmentBuilder(encodeGif(W, H, frames), { name: opts.portrait ? 'royal-portrait.gif' : 'croc-throne.gif' });
    } catch { /* PNG fallthrough */ }
  }
  const W = 1200, H = 675, canvas = createCanvas(W, H);
  drawFrame(canvas.getContext('2d'), W, H, opts, 0.8, imgs);
  return new AttachmentBuilder(await canvas.encode('png'), { name: opts.portrait ? 'royal-portrait.png' : 'croc-throne.png' });
}
function avatarUrlOf(interaction) {
  try { return interaction.user.displayAvatarURL({ extension: 'png', size: 256 }); } catch { return null; }
}
async function seatPayload(ctx, interaction, portrait = false) {
  const rec = ctx.store.user(interaction.user.id);
  const t = ensureThrone(rec);
  const file = await renderThroneCard({ throne: t, username: interaction.user.username, avatarUrl: avatarUrlOf(interaction), portrait });
  const ext = file.name.endsWith('.gif') ? 'gif' : 'png';
  const e = new EmbedBuilder().setColor(0xc62828)
    .setTitle(portrait ? `📸 ${interaction.user.username} — Royal Portrait` : `🪑 ${interaction.user.username} takes the Croc Throne`)
    .setImage(`attachment://${file.name}`)
    .setFooter({ text: `${styleById(t.style).name} • ${t.drink}${t.smoke ? ' • 💨 smoke session on' : ''} • Save the image - it is yours` });
  return { embeds: [e], files: [file], components: actionRows(), ephemeral: false };
}
function selectPayload(title, desc, customId, options, iconKey) {
  const e = new EmbedBuilder().setColor(0xc62828).setTitle(title).setDescription(desc);
  const files = [];
  const icon = iconKey && iconFile(iconKey);
  if (icon) { e.setThumbnail(`attachment://${iconKey}.jpg`); files.push(icon); }
  const banner = iconKey && bannerFile(iconKey);
  if (banner) { e.setImage(`attachment://banner-${iconKey}.jpg`); files.push(banner); }
  const menu = new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder('Pick one…')
    .addOptions(options.slice(0, 25).map(o => ({ label: o.label.slice(0, 100), value: o.value, description: (o.description || '').slice(0, 100) || undefined, default: !!o.default })));
  return { embeds: [e], files, components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true };
}
async function handleThroneCommand(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (sub === 'panel') {
    if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only — the lounge panel is crown business.');
    if (!ctx.config.throneChannelId) return eph('Set the Croc Throne channel first: /setup panel → Croc Throne page.');
    const s = stateOf(ctx); let msg = null;
    if (s.panelMessageId && s.panelChannelId === ctx.config.throneChannelId) { const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, ctx.config.throneChannelId, s.panelMessageId, 'croc-throne'); if (old) { const r = await panelPost.editPanel(old, panelPayload(ctx), 'croc-throne');
      if (r.msg) msg = r.msg; else if (!r.gone) return eph(`Could not refresh the Croc Throne lounge: ${r.error}`); } }
    if (msg) return eph('Croc Throne lounge already posted - refreshed in place, no duplicate.');
    const posted = await postThroneResult(ctx, interaction.guild, panelPayload(ctx)); msg = posted.msg;
    if (!msg) return eph(`Could not post in the set Croc Throne channel: ${posted.error}`);
    s.panelMessageId = msg.id; s.panelChannelId = msg.channelId || ctx.config.throneChannelId; ctx.store.save();
    try { await msg.pin(); } catch { /* best effort */ }
    return eph('🐊👑 Croc Throne lounge posted + pinned in the Croc Throne channel.');
  }
  if (sub === 'seat') return interaction.reply(await seatPayload(ctx, interaction));
  if (sub === 'portrait') return interaction.reply(await seatPayload(ctx, interaction, true));
  if (sub === 'guestbook') {
    const s = stateOf(ctx);
    return eph(s.guestbook.length ? s.guestbook.slice(-15).map(g => `✍️ **${g.name}** — ${g.text}`).join('\n') : 'The royal guestbook is empty — Leave Your Mark from the lounge panel.');
  }
  return interaction.reply({ ...panelPayload(ctx), ephemeral: true });
}
async function handleThroneComponent(ctx, interaction) {
  const id = interaction.customId || '';
  const rec = ctx.store.user(interaction.user.id);
  const t = ensureThrone(rec);
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  const save = () => ctx.store.save();

  if (interaction.isStringSelectMenu && interaction.isStringSelectMenu()) {
    const val = interaction.values[0];
    if (id === 'throne:sel:drink') { t.drink = val; save(); return eph(`${val} — served beside your throne. 🪑 Take a Seat to see it.`); }
    if (id === 'throne:sel:company') { t.company = interaction.values.slice(0, 2); save(); return eph(`💃 Company chosen: ${t.company.map(q => `👑 ${q}`).join(' + ')} beside your throne.`); }
    if (id === 'throne:sel:companion') { t.companion = val; save(); return eph(`${(COMPANIONS.find(x => x.id === val) || {}).name} — your throne companion.`); }
    if (id === 'throne:sel:style') {
      const st = styleById(val);
      if (!t.stylesOwned.includes(st.id)) {
        if (!(await charge(ctx, rec, st.price, `throne style ${st.name}`))) return eph(`💎 **${st.name}** costs ${st.price} Swamp Bucks — you have ${rec.swampBucks || 0}.`);
        t.stylesOwned.push(st.id);
      }
      t.style = st.id; save();
      return eph(`💎 Throne style set: **${st.name}** — ${st.desc}. Balance ${rec.swampBucks} Bucks.`);
    }
    if (id === 'throne:sel:decorate') {
      const d = decorById(val); if (!d) return eph('That decoration is not in the lounge.');
      if (!t.decorationsOwned.includes(d.id)) {
        if (!(await charge(ctx, rec, d.price, `throne decoration ${d.name}`))) return eph(`${d.name} costs ${d.price} Swamp Bucks — you have ${rec.swampBucks || 0}.`);
        t.decorationsOwned.push(d.id);
      }
      t.decorations = t.decorations.includes(d.id) ? t.decorations.filter(x => x !== d.id) : [...t.decorations, d.id].slice(-6);
      save();
      return eph(`🎨 ${d.name} ${t.decorations.includes(d.id) ? 'placed by your throne' : 'put away'}. Balance ${rec.swampBucks} Bucks.`);
    }
    if (id === 'throne:sel:giftitem') {
      // stash chosen decoration, then ask who
      t.pendingGift = val; save();
      const menu = new UserSelectMenuBuilder().setCustomId('throne:sel:giftwho').setPlaceholder('Gift it to…');
      return interaction.reply({ content: `🎁 Gifting **${(decorById(val) || {}).name}** — pick who gets it:`, components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    }
    return eph('The lounge hiccuped — try the panel again.');
  }
  if (interaction.isUserSelectMenu && interaction.isUserSelectMenu() && id === 'throne:sel:giftwho') {
    const targetId = interaction.values[0];
    const d = decorById(t.pendingGift);
    if (!d) return eph('Pick the decoration first from 🎁 Send a Gift.');
    if (targetId === interaction.user.id) return eph('Gift yourself from the Decorations Shop instead, royalty.');
    if (!(await charge(ctx, rec, d.price, `throne gift ${d.name}`))) return eph(`${d.name} costs ${d.price} Swamp Bucks — you have ${rec.swampBucks || 0}.`);
    const trec = ctx.store.user(targetId); const tt = ensureThrone(trec);
    if (!tt.decorationsOwned.includes(d.id)) tt.decorationsOwned.push(d.id);
    if (!tt.decorations.includes(d.id)) tt.decorations = [...tt.decorations, d.id].slice(-6);
    t.pendingGift = null; save();
    await postThrone(ctx, interaction.guild, { content: `🎁 <@${interaction.user.id}> gifted **${d.name}** to <@${targetId}>'s Croc Throne!`, allowedMentions: { users: [targetId] } });
    return eph(`🎁 ${d.name} gifted. Balance ${rec.swampBucks} Bucks.`);
  }
  if (interaction.isModalSubmit && interaction.isModalSubmit()) {
    if (id === 'throne:modal:mark') {
      const text = interaction.fields.getTextInputValue('mark').slice(0, 140);
      const s = stateOf(ctx);
      s.guestbook.push({ userId: interaction.user.id, name: interaction.user.username, text, at: Date.now() });
      s.guestbook = s.guestbook.slice(-200); save();
      await postThrone(ctx, interaction.guild, { content: `✍️ **${interaction.user.username}** left their mark in the royal guestbook: ${text}`, allowedMentions: { parse: [] } });
      return eph('✍️ Signed into the royal guestbook.');
    }
    if (id === 'throne:modal:plaque') {
      t.plaque = interaction.fields.getTextInputValue('plaque').slice(0, 28) || null; save();
      return eph(`✨ Name plaque set: **${t.plaque || interaction.user.username}**`);
    }
    return eph('The lounge hiccuped — try again.');
  }
  // buttons
  const action = id.replace('throne:', '');
  if (action === 'seat') return interaction.reply(await seatPayload(ctx, interaction));
  if (action === 'portrait') return interaction.reply(await seatPayload(ctx, interaction, true));
  if (action === 'smoke') { t.smoke = !t.smoke; save(); return eph(t.smoke ? '💨 Smoke session ON — haze over your throne. Take a Seat to see it.' : '💨 Smoke session off. Air cleared.'); }
  if (action === 'animated') { t.animated = t.animated === false; save(); return eph(`🎞️ Animated throne card ${t.animated ? 'ON (smoke, candles, shimmer)' : 'OFF (still portrait)'}.`); }
  if (action === 'drink') return interaction.reply(selectPayload('🥃 Order a Drink', 'Changes the drink beside your throne.', 'throne:sel:drink',
    DRINKS.map(d => ({ label: d, value: d, default: t.drink === d })), 'order-a-drink'));
  if (action === 'company') {
    const p = selectPayload('💃 Choose Company', 'Pick up to two favourite Swamp Queens to stand beside your throne.', 'throne:sel:company',
      rewards.QUEENS.map(q => ({ label: `👑 ${q.name}`, value: q.name, description: q.rarity, default: t.company.includes(q.name) })), 'choose-company');
    p.components[0].components[0].setMinValues(1).setMaxValues(2);
    return interaction.reply(p);
  }
  if (action === 'companion') return interaction.reply(selectPayload('🐊 Choose Companion', 'Equip a crocodile or voodoo pet by your throne.', 'throne:sel:companion',
    COMPANIONS.map(x => ({ label: x.name, value: x.id, default: t.companion === x.id })), 'choose-companion'));
  if (action === 'styles') return interaction.reply(selectPayload('💎 Throne Styles', 'Unlock with Swamp Bucks, equip any you own. Prices are placeholders the owner can tune.', 'throne:sel:style',
    STYLES.map(s => ({ label: `${s.name}${t.stylesOwned.includes(s.id) ? ' ✓ owned' : ` — ${s.price} Bucks`}`, value: s.id, description: s.desc, default: t.style === s.id })), 'decorate'));
  if (action === 'shop' || action === 'decorate') return interaction.reply(selectPayload('🎨 Decorate Your Throne', 'Buy decorations with Swamp Bucks, tap again to place/put away. Saved to your throne.', 'throne:sel:decorate',
    DECORATIONS.map(d => ({ label: `${d.name}${t.decorationsOwned.includes(d.id) ? (t.decorations.includes(d.id) ? ' ✓ placed' : ' ✓ owned') : ` — ${d.price} Bucks`}`, value: d.id, description: 'Decoration' })), 'decorate'));
  if (action === 'gift') return interaction.reply(selectPayload('🎁 Send a Gift', 'Gift another member a throne decoration (you pay, they keep it).', 'throne:sel:giftitem',
    DECORATIONS.map(d => ({ label: `${d.name} — ${d.price} Bucks`, value: d.id, description: 'Gift decoration' })), 'send-a-gift'));
  if (action === 'vibing') {
    let song = '';
    try {
      const acts = (interaction.member && interaction.member.presence && interaction.member.presence.activities) || [];
      const a = acts.find(x => x && x.type === 2) || acts.find(x => x && x.name && x.type !== 4);
      if (a) song = a.details ? `${a.details} — ${a.state || a.name}` : a.name;
    } catch { /* presence optional */ }
    const icon = iconFile('now-vibing'); const banner = bannerFile('now-vibing');
    const e = new EmbedBuilder().setColor(0xc62828).setTitle('🎵 Now Vibing')
      .setDescription(song ? `🎧 **${interaction.user.username}** is vibing to **${song}**` : 'Nothing playing on your Discord status right now — put a song on and tap again.');
    const files = [];
    if (icon) { e.setThumbnail('attachment://now-vibing.jpg'); files.push(icon); }
    if (banner) { e.setImage('attachment://banner-now-vibing.jpg'); files.push(banner); }
    return interaction.reply({ embeds: [e], files, ephemeral: true });
  }
  if (action === 'mark') {
    const modal = new ModalBuilder().setCustomId('throne:modal:mark').setTitle('✍️ Leave Your Mark')
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('mark').setLabel('Sign the royal guestbook').setStyle(TextInputStyle.Short).setMaxLength(140).setRequired(true)));
    return interaction.showModal(modal);
  }
  if (action === 'mythrone') {
    const lines = [
      `👑 **${t.plaque || interaction.user.username}** — ${styleById(t.style).name}`,
      `🥃 ${t.drink}${t.smoke ? ' • 💨 smoke on' : ''}`,
      t.company.length ? `💃 Company: ${t.company.map(q => `👑 ${q}`).join(' + ')}` : null,
      `🐊 Companion: ${(COMPANIONS.find(x => x.id === t.companion) || {}).name}`,
      t.decorations.length ? `🎨 Decorations: ${t.decorations.map(x => (decorById(x) || {}).name).join(' ')}` : '🎨 No decorations placed yet — Decorations Shop has them.',
      `💎 Styles owned: ${t.stylesOwned.map(x => styleById(x).name).join(', ')}`,
      `🪙 Balance: ${rec.swampBucks || 0} Swamp Bucks`,
    ].filter(Boolean).join('\n');
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('throne:plaque').setLabel('✨ Edit Name Plaque').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('throne:seat').setLabel('🪑 Take a Seat').setStyle(ButtonStyle.Primary));
    return interaction.reply({ content: lines, components: [row], ephemeral: true });
  }
  if (action === 'plaque') {
    const modal = new ModalBuilder().setCustomId('throne:modal:plaque').setTitle('✨ Illuminated Name Plaque')
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('plaque').setLabel('Plaque text').setStyle(TextInputStyle.Short).setMaxLength(28).setRequired(true)));
    return interaction.showModal(modal);
  }
  return eph('The lounge hiccuped — try the panel again.');
}
module.exports = { ACTIONS, STYLES, DECORATIONS, DRINKS, COMPANIONS, styleById, decorById,
  blankThrone, ensureThrone, stateOf, postThrone, panelPayload, actionRows,
  renderThroneCard, seatPayload, handleThroneCommand, handleThroneComponent };
