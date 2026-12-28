'use strict';
/** Voodoo Scratch Tickets (owner 2026-12-28), Swamp Black Market.
 * Flyer + Buy button once in set storeChannelId, pinned, scan-deduped.
 * Card art is ONLY ever shown privately to the buyer. Three concealed
 * areas, server-random symbols, winnings auto-deposit, no dup claims.
 * Prices are PLACEHOLDERS (owner swaps): 250/750/2000/5000/12500. */
const path = require('path');
const crypto = require('crypto');
const { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const lootLib = require('./loot');
const DIR = path.join(__dirname, '..', 'assets', 'scratch');
const H = 3600000, D = 24 * H;
const SYMBOLS = [
  { id: 'croc', emoji: '🐊', label: 'Crocodile — Swamp Bucks', w: 34 },
  { id: 'skull', emoji: '💀', label: 'Voodoo skull — Mystery reward', w: 16 },
  { id: 'crown', emoji: '👑', label: 'Royal crown — VIP perk', w: 12 },
  { id: 'serpent', emoji: '🐍', label: 'Serpent — XP boost', w: 16 },
  { id: 'rabbit', emoji: '🐇', label: 'Voodoo rabbit — Bonus scratch card', w: 10 },
  { id: 'diamond', emoji: '💎', label: 'Diamond — Exclusive collectible', w: 12 },
];
const CARDS = [
  { id: 'bayou-curse', name: 'Bayou Curse', rarity: 'Common', price: 250, min: 500, max: 2500, art: 'bayou-curse.jpg', color: 0x2e7d32,
    perks: ['Croc Cash 500–2,500', 'Bayou Tint: custom role colour 24h', 'Mudroom Multiplier 1.5× XP 24h', 'Croc Nickname 48h', 'Mystery Stash collectible'] },
  { id: 'serpents-fortune', name: "Serpent's Fortune", rarity: 'Uncommon', price: 750, min: 2500, max: 5000, art: 'serpents-fortune.jpg', color: 0x00bfa5,
    perks: ['Serpent Cash 2,500–5,000', "Serpent's Den personal VC 48h", 'Venom Boost 2× XP 24h', 'Voodoo Identity custom role 3 days', 'Jukebox Takeover (owner-approved)'] },
  { id: 'voodoo-rabbit', name: 'Voodoo Rabbit', rarity: 'Rare', price: 2000, min: 5000, max: 15000, art: 'voodoo-rabbit.jpg', color: 0x7b1fa2,
    perks: ["Rabbit's Riches 5,000–15,000", 'Rabbit Hole VIP lounge 3 days', 'Double Trouble 2× daily 3 days', 'Voodoo Companion collectible', "Rabbit's Escape personal VC 7 days"] },
  { id: 'swamp-queens-blessing', name: "Swamp Queen's Blessing", rarity: 'Epic', price: 5000, min: 15000, max: 25000, art: 'swamp-queens-blessing.jpg', color: 0xd81b60,
    perks: ['Royal Riches 15,000–25,000', 'Royal Treatment VIP lounge 7 days', "Queen's Wardrobe decorations", 'Royal Broadcast announcement (owner-approved)', "Queen's Command event pick (owner-approved)", 'Royal Identity cosmetic role 14 days'] },
  { id: 'crocodile-kings-fortune', name: "Crocodile King's Fortune", rarity: 'Legendary', price: 12500, min: 25000, max: 100000, art: 'crocodile-kings-fortune.jpg', color: 0xffd54f,
    perks: ["King's Treasury 25,000–100,000", 'Golden Throne legendary role', "King's Chambers personal VC 30 days", 'Royal Vault 25% store discount 7 days', "King's Protection streak shield", 'Legendary Croc collectible', 'Royal Fortune 3× XP 7 days'] },
];
const cardById = id => CARDS.find(c => c.id === id) || null;
const symById = id => SYMBOLS.find(s => s.id === id);
function state(ctx) {
  const d = ctx.store.data;
  if (!d.scratch) d.scratch = { post: null, tickets: {}, owed: {}, grants: [] };
  const s = d.scratch; s.tickets ||= {}; s.owed ||= {}; s.grants ||= [];
  return s;
}
function pickSymbol(rng = Math.random) {
  let r = rng() * SYMBOLS.reduce((a, s) => a + s.w, 0);
  for (const s of SYMBOLS) { r -= s.w; if (r < 0) return s.id; }
  return 'croc';
}
/** Server-random: ~30% a true 3-match, else guaranteed non-match. */
function rollSymbols(rng = Math.random) {
  if (rng() < 0.3) { const s = pickSymbol(rng); return [s, s, s]; }
  let a = pickSymbol(rng), b = pickSymbol(rng), c = pickSymbol(rng);
  if (a === b && b === c) c = SYMBOLS.find(s => s.id !== a).id;
  return [a, b, c];
}
const randIn = (min, max, rng = Math.random) => Math.floor(min + rng() * (max - min + 1));
function newTicket(ctx, userId, card, rng) {
  const s = state(ctx);
  const n = Object.keys(s.tickets).length;
  const t = { id: crypto.randomBytes(6).toString('hex'), userId, cardId: card.id,
    symbols: rollSymbols(rng), revealed: [false, false, false], claimedAt: null,
    variant: (n % 5) + 1, boughtAt: Date.now(), result: null };
  s.tickets[t.id] = t; ctx.store.save();
  return t;
}
function attach(file, name) { return new AttachmentBuilder(path.join(DIR, file), { name: name || file }); }
function postPayload() {
  return { content: '🎟️ **VOODOO SCRATCH TICKETS** — five rarities, three hidden symbols, exclusive server perks. Buy a ticket, scratch it privately, winnings land in your account. Virtual rewards only, no cash redemption. SCRATCH • REVEAL • UNLOCK 🐊',
    files: [attach('flyer.jpg', 'voodoo-scratch-flyer.jpg')], allowedMentions: { parse: [] },
    components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('scratch:buy').setLabel('🎟️ Buy a Scratch Ticket').setStyle(ButtonStyle.Success))] };
}
async function autoPost(ctx) {
  const s = state(ctx);
  if (s.post && s.post.messageId) return { complete: true };
  const channelId = ctx.config && ctx.config.storeChannelId;
  if (!channelId || !ctx.client) return { complete: false };
  try {
    const ch = await ctx.client.channels.fetch(channelId);
    const pins = ch.messages && ch.messages.fetchPinned ? await ch.messages.fetchPinned().catch(() => null) : null;
    const recent = ch.messages && ch.messages.fetch ? await ch.messages.fetch({ limit: 100 }).catch(() => null) : null;
    const isPost = m => m.author && ctx.client.user && m.author.id === ctx.client.user.id
      && [...(m.attachments || new Map()).values()].some(a => /voodoo-scratch-flyer/.test(a.name || ''));
    const found = [...(pins ? pins.values() : []), ...(recent ? recent.values() : [])].find(isPost);
    if (found) { s.post = { messageId: found.id, channelId }; ctx.store.save(); return { complete: true }; }
    s.post = { messageId: null, channelId, postedAt: Date.now() }; ctx.store.save(); // stamp before send
    const msg = await ch.send(postPayload());
    s.post.messageId = msg.id; ctx.store.save();
    await msg.pin().catch(() => {});
    return { complete: true };
  } catch (e) { console.warn('[scratch] post failed:', e.message); return { complete: false }; }
}
function pickerPayload(rec) {
  const bal = Math.floor((rec && rec.swampBucks) || 0);
  return { ephemeral: true,
    content: `🎟️ **Pick your Voodoo Scratch Ticket** — you hold **${bal.toLocaleString()} Swamp Bucks**.\nThree matching symbols wins that reward; no match still pays consolation Bucks. Your card is shown only to you.`,
    components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('scratch:pick')
      .setPlaceholder('Choose a ticket…')
      .addOptions(CARDS.map(c => ({ label: `${c.name} — ${c.rarity}`, value: c.id,
        description: `${c.price.toLocaleString()} SB · win ${c.min.toLocaleString()}–${c.max.toLocaleString()} SB or perks` }))))] };
}
function ticketPayload(t, note) {
  const card = cardById(t.cardId);
  const cells = t.symbols.map((sym, i) => t.revealed[i] ? symById(sym).emoji : '🟪');
  const done = t.revealed.every(Boolean);
  const files = [attach(card.art), attach(`variant-${t.variant}.jpg`)];
  const embeds = [
    new EmbedBuilder().setColor(card.color).setTitle(`🎟️ ${card.name} — ${card.rarity}`)
      .setDescription(`${cells.join('  ')}\n${done ? (t.result || '') : 'Tap a Scratch button to reveal each hidden symbol.'}\n\n**Possible perks:** ${card.perks.join(' · ')}`)
      .setImage(`attachment://${card.art}`),
    new EmbedBuilder().setColor(0x4a148c).setTitle('🔮 Voodoo Scratch Card').setImage(`attachment://variant-${t.variant}.jpg`),
  ];
  const row = new ActionRowBuilder().addComponents([0, 1, 2].map(i =>
    new ButtonBuilder().setCustomId(`scratch:reveal:${t.id}:${i}`)
      .setLabel(t.revealed[i] ? symById(t.symbols[i]).emoji : `Scratch ${i + 1}`)
      .setStyle(t.revealed[i] ? ButtonStyle.Secondary : ButtonStyle.Primary).setDisabled(t.revealed[i])));
  return { content: note || undefined, embeds, files, components: [row], ephemeral: true };
}
async function pay(ctx, userId, amount, reason) {
  const rec = ctx.store.user(userId);
  if (ctx.bucksBridge) await ctx.bucksBridge.adjust(rec, amount, reason).catch(() => { rec.swampBucks = (rec.swampBucks || 0) + amount; });
  else rec.swampBucks = (rec.swampBucks || 0) + amount;
  ctx.store.save();
}
function addOwed(ctx, userId, what) {
  const s = state(ctx); s.owed[userId] = [...(s.owed[userId] || []), what]; ctx.store.save();
  return `📦 **${what}** recorded — owner approval/art pending, it stays owed to you in the books.`;
}
async function grantRoleTimed(ctx, interaction, name, color, ms, label) {
  const guild = interaction.guild, member = interaction.member;
  if (!guild || !member) { addOwed(ctx, interaction.user.id, label); return `🏷️ **${label}** recorded (no guild context).`; }
  try {
    let role = guild.roles.cache && guild.roles.cache.find(r => r.name === name);
    if (!role) role = await guild.roles.create({ name, color, reason: 'Voodoo Scratch Tickets (cosmetic)' });
    if (!member.roles.cache.has(role.id)) await member.roles.add(role.id, 'Voodoo Scratch Tickets');
    if (ms) { state(ctx).grants.push({ kind: 'role', userId: interaction.user.id, roleId: role.id, until: Date.now() + ms, label }); ctx.store.save(); }
    return `🏷️ **${label}** on you${ms ? ` until <t:${Math.floor((Date.now() + ms) / 1000)}:R>` : ' — permanent'}.`;
  } catch { addOwed(ctx, interaction.user.id, label); return `🏷️ **${label}** recorded (role grant hiccuped).`; }
}
async function grantVip(ctx, interaction, ms, label) {
  const vipId = ctx.config && ctx.config.rewardRoleIds && ctx.config.rewardRoleIds['vip-access'];
  const member = interaction.member;
  if (vipId && member) {
    try {
      const had = member.roles.cache.has(vipId);
      if (!had) await member.roles.add(vipId, 'Voodoo Scratch Tickets VIP');
      state(ctx).grants.push({ kind: 'vip', userId: interaction.user.id, roleId: vipId, until: Date.now() + ms, grantedByScratch: !had, label });
      ctx.store.save();
      return `👑 **${label}** — VIP lounge access until <t:${Math.floor((Date.now() + ms) / 1000)}:R>.`;
    } catch { /* fall through */ }
  }
  addOwed(ctx, interaction.user.id, label);
  return `👑 **${label}** recorded (VIP role not wired yet).`;
}
async function grantVc(ctx, interaction, ms, label) {
  const guild = interaction.guild;
  if (guild && guild.channels && guild.channels.create) {
    try {
      const ch = await guild.channels.create({ name: `🔮-${interaction.user.username}-den`.slice(0, 90), type: ChannelType.GuildVoice,
        permissionOverwrites: [
          { id: guild.id, deny: [PermissionFlagsBits.Connect, PermissionFlagsBits.ViewChannel] },
          { id: interaction.user.id, allow: [PermissionFlagsBits.Connect, PermissionFlagsBits.ViewChannel] },
        ], reason: 'Voodoo Scratch Tickets personal VC' });
      state(ctx).grants.push({ kind: 'vc', userId: interaction.user.id, channelId: ch.id, until: Date.now() + ms, label });
      ctx.store.save();
      return `🎧 **${label}** — your private voice channel <#${ch.id}> until <t:${Math.floor((Date.now() + ms) / 1000)}:R>, then it deletes itself.`;
    } catch { /* fall through */ }
  }
  addOwed(ctx, interaction.user.id, label);
  return `🎧 **${label}** recorded (channel creation hiccuped).`;
}
function grantXpBoost(ctx, userId, factor, ms, label) {
  const rec = ctx.store.user(userId);
  const cur = rec.scratchXpBoost && rec.scratchXpBoost.until > Date.now() ? rec.scratchXpBoost : null;
  rec.scratchXpBoost = { factor: Math.max(factor, cur ? cur.factor : 0), until: Math.max(Date.now() + ms, cur ? cur.until : 0) };
  ctx.store.save();
  return `🐍 **${label}** — ${factor}× activity XP until <t:${Math.floor(rec.scratchXpBoost.until / 1000)}:R> (house cap x3 still rules).`;
}
function grantCollectible(ctx, userId, name) {
  const rec = ctx.store.user(userId);
  rec.scratchCollectibles = [...new Set([...(rec.scratchCollectibles || []), name])];
  lootLib.addItem(rec, name, 1); ctx.store.save();
  return `💎 **${name}** — permanent collectible in your inventory.`;
}
/** Resolve a fully-revealed ticket exactly once. Returns result text. */
async function resolve(ctx, interaction, t, rng = Math.random) {
  if (t.claimedAt) return t.result;
  t.claimedAt = Date.now(); ctx.store.save(); // stamp before paying: no dup claims
  const card = cardById(t.cardId), userId = t.userId;
  const match = t.symbols[0] === t.symbols[1] && t.symbols[1] === t.symbols[2] ? t.symbols[0] : null;
  let text;
  if (!match) {
    const amt = randIn(card.min, card.min + Math.floor((card.max - card.min) / 4), rng);
    await pay(ctx, userId, amt, `scratch consolation ${card.id}`);
    text = `💀 No match — the bayou still pays: **${amt.toLocaleString()} Swamp Bucks** deposited.`;
  } else if (match === 'croc') {
    const amt = randIn(card.min, card.max, rng);
    await pay(ctx, userId, amt, `scratch win ${card.id}`);
    text = `🐊🐊🐊 **CROCODILE MATCH! ${amt.toLocaleString()} Swamp Bucks** deposited.`;
  } else if (match === 'rabbit') {
    const bonus = newTicket(ctx, userId, card, rng);
    text = `🐇🐇🐇 **VOODOO RABBIT MATCH!** Bonus **${card.name}** ticket in your inventory — /scratch to scratch it. (Ticket ${bonus.id})`;
  } else if (match === 'serpent') {
    const boosts = { 'bayou-curse': [1.5, D, 'Mudroom Multiplier'], 'serpents-fortune': [2, D, 'Venom Boost'],
      'voodoo-rabbit': [2, 3 * D, 'Double Trouble XP'], 'swamp-queens-blessing': [2, 3 * D, "Queen's XP Blessing"],
      'crocodile-kings-fortune': [3, 7 * D, 'Royal Fortune'] };
    const [f, ms, label] = boosts[card.id];
    text = `🐍🐍🐍 **SERPENT MATCH!** ${grantXpBoost(ctx, userId, f, ms, label)}`;
  } else if (match === 'crown') {
    if (card.id === 'bayou-curse') text = `👑👑👑 **CROWN MATCH!** ${await grantRoleTimed(ctx, interaction, `Bayou Tint • ${interaction.user.username}`, 0x2e7d32, D, 'Bayou Tint custom role colour (24h)')}`;
    else if (card.id === 'serpents-fortune') text = `👑👑👑 **CROWN MATCH!** ${await grantVc(ctx, interaction, 2 * D, "Serpent's Den personal VC (48h)")}`;
    else if (card.id === 'voodoo-rabbit') text = `👑👑👑 **CROWN MATCH!** ${await grantVip(ctx, interaction, 3 * D, 'Rabbit Hole VIP lounge (3 days)')}`;
    else if (card.id === 'swamp-queens-blessing') text = `👑👑👑 **CROWN MATCH!** ${await grantVip(ctx, interaction, 7 * D, 'Royal Treatment VIP lounge (7 days)')}`;
    else text = `👑👑👑 **CROWN MATCH!** ${await grantRoleTimed(ctx, interaction, 'Golden Throne', 0xffd54f, 0, 'Golden Throne legendary role')}`;
  } else if (match === 'diamond') {
    const names = { 'bayou-curse': 'Mystery Stash Collectible', 'serpents-fortune': 'Serpent Diamond Collectible',
      'voodoo-rabbit': 'Voodoo Companion', 'swamp-queens-blessing': "Queen's Wardrobe Decoration", 'crocodile-kings-fortune': 'Legendary Croc' };
    text = `💎💎💎 **DIAMOND MATCH!** ${grantCollectible(ctx, userId, names[card.id])}`;
  } else { // skull: mystery perk from this rarity's table
    const pool = {
      'bayou-curse': ['nickname', 'stash'],
      'serpents-fortune': ['identity', 'jukebox'],
      'voodoo-rabbit': ['vc7', 'double-daily'],
      'swamp-queens-blessing': ['identity14', 'broadcast', 'command'],
      'crocodile-kings-fortune': ['vc30', 'discount', 'streak'],
    }[card.id];
    const pick = pool[Math.floor(rng() * pool.length)];
    if (pick === 'nickname') {
      const member = interaction.member; let ok = false;
      if (member && member.setNickname) {
        try { const orig = member.nickname || null;
          await member.setNickname(`🐊 ${member.displayName || interaction.user.username}`.slice(0, 32), 'Voodoo Scratch Croc Nickname');
          state(ctx).grants.push({ kind: 'nickname', userId, original: orig, until: Date.now() + 2 * D, label: 'Croc Nickname' }); ctx.store.save(); ok = true;
        } catch { /* recorded below */ }
      }
      text = `💀💀💀 **SKULL MATCH!** ${ok ? '🐊 **Croc Nickname** for 48 hours.' : addOwed(ctx, userId, 'Croc Nickname (48h)')}`;
    } else if (pick === 'stash') text = `💀💀💀 **SKULL MATCH!** ${grantCollectible(ctx, userId, 'Mystery Stash Collectible')}`;
    else if (pick === 'identity') text = `💀💀💀 **SKULL MATCH!** ${await grantRoleTimed(ctx, interaction, `Voodoo Identity • ${interaction.user.username}`, 0x7b1fa2, 3 * D, 'Voodoo Identity custom role (3 days)')}`;
    else if (pick === 'identity14') text = `💀💀💀 **SKULL MATCH!** ${await grantRoleTimed(ctx, interaction, `Royal Identity • ${interaction.user.username}`, 0xd81b60, 14 * D, 'Royal Identity cosmetic role (14 days)')}`;
    else if (pick === 'vc7') text = `💀💀💀 **SKULL MATCH!** ${await grantVc(ctx, interaction, 7 * D, "Rabbit's Escape personal VC (7 days)")}`;
    else if (pick === 'vc30') text = `💀💀💀 **SKULL MATCH!** ${await grantVc(ctx, interaction, 30 * D, "King's Chambers personal VC (30 days)")}`;
    else if (pick === 'discount') {
      const rec = ctx.store.user(userId);
      rec.scratchDiscount = { pct: 25, until: Date.now() + 7 * D }; ctx.store.save();
      text = `💀💀💀 **SKULL MATCH!** 👑 **Royal Vault** — 25% off in the King's store for 7 days.`;
    } else if (pick === 'streak') {
      const rec = ctx.store.user(userId);
      rec.scratchStreakShield = (rec.scratchStreakShield || 0) + 1; ctx.store.save();
      text = `💀💀💀 **SKULL MATCH!** 🛡️ **King's Protection** — one streak shield banked in the books.`;
    } else {
      const owedNames = { jukebox: 'Jukebox Takeover (choose a community music theme)', 'double-daily': 'Double Trouble 2× daily login rewards (3 days)',
        broadcast: 'Royal Broadcast (one approved personal announcement)', command: "Queen's Command (choose an upcoming community event)" };
      text = `💀💀💀 **SKULL MATCH!** ${addOwed(ctx, userId, owedNames[pick])}`;
    }
  }
  t.result = text; ctx.store.save();
  return text;
}
async function handleComponent(ctx, interaction) {
  const id = interaction.customId || '';
  if (!id.startsWith('scratch:')) return false;
  const s = state(ctx);
  if (id === 'scratch:buy') {
    await interaction.reply(pickerPayload(ctx.store.user(interaction.user.id))).catch(() => {});
    return true;
  }
  if (id === 'scratch:pick') {
    const card = cardById(interaction.values && interaction.values[0]);
    if (!card) return true;
    const rec = ctx.store.user(interaction.user.id);
    const bal = Math.floor(rec.swampBucks || 0);
    if (bal < card.price) {
      await interaction.reply({ ephemeral: true, content: `🚫 **${card.name}** costs **${card.price.toLocaleString()} Swamp Bucks** and you hold **${bal.toLocaleString()}**. Earn more, then scratch.` }).catch(() => {});
      return true;
    }
    await pay(ctx, interaction.user.id, -card.price, `scratch ticket ${card.id}`);
    const t = newTicket(ctx, interaction.user.id, card);
    await interaction.reply(ticketPayload(t, `🎟️ **${card.name}** bought for ${card.price.toLocaleString()} SB and saved in your inventory. Only you can see/scratch it.`)).catch(() => {});
    return true;
  }
  if (id.startsWith('scratch:reveal:')) {
    const [, , ticketId, idxStr] = id.split(':'); const idx = Number(idxStr);
    const t = s.tickets[ticketId];
    if (!t) { await interaction.reply({ ephemeral: true, content: '🎟️ That ticket is not in the books.' }).catch(() => {}); return true; }
    if (t.userId !== interaction.user.id) {
      await interaction.reply({ ephemeral: true, content: '🚫 That ticket belongs to another member — only the buyer can scratch it.' }).catch(() => {});
      return true;
    }
    if (t.revealed[idx] || t.claimedAt) { await interaction.reply(ticketPayload(t)).catch(() => {}); return true; }
    // staged scratch animation on the private message
    await interaction.deferUpdate().catch(() => {});
    const card = cardById(t.cardId);
    const cells = t.symbols.map((sym, i) => i === idx ? '✨' : (t.revealed[i] ? symById(sym).emoji : '🟪'));
    await interaction.editReply({ content: `🪙 Scratching… ${cells.join('  ')}`, embeds: [], files: [], components: [] }).catch(() => {});
    await new Promise(r => setTimeout(r, 650));
    t.revealed[idx] = true; ctx.store.save();
    if (t.revealed.every(Boolean)) await resolve(ctx, interaction, t);
    await interaction.editReply(ticketPayload(t)).catch(() => {});
    return true;
  }
  if (id.startsWith('scratch:open:')) {
    const t = s.tickets[id.split(':')[2]];
    if (!t || t.userId !== interaction.user.id) {
      await interaction.reply({ ephemeral: true, content: '🚫 That ticket is not yours.' }).catch(() => {}); return true;
    }
    await interaction.reply(ticketPayload(t)).catch(() => {});
    return true;
  }
  return true;
}
async function handleCommand(ctx, interaction) {
  const s = state(ctx);
  const mine = Object.values(s.tickets).filter(t => t.userId === interaction.user.id);
  const open = mine.filter(t => !t.claimedAt);
  const owed = s.owed[interaction.user.id] || [];
  const rec = ctx.store.user(interaction.user.id);
  const lines = [`🎟️ **Your Voodoo Scratch Tickets: ${open.length} unscratched** (${mine.length} total)`];
  for (const t of open.slice(0, 10)) lines.push(`• ${cardById(t.cardId).name} (${cardById(t.cardId).rarity}) — ${t.revealed.filter(Boolean).length}/3 scratched`);
  if (rec.scratchCollectibles && rec.scratchCollectibles.length) lines.push(`💎 Collectibles: ${rec.scratchCollectibles.join(', ')}`);
  if (owed.length) lines.push(`📦 Owed to you: ${owed.join(', ')}`);
  lines.push('Buy more from the Voodoo Scratch Tickets post in the Black Market.');
  const components = open.length ? [new ActionRowBuilder().addComponents(open.slice(0, 5).map(t =>
    new ButtonBuilder().setCustomId(`scratch:open:${t.id}`).setLabel(`Scratch ${cardById(t.cardId).name}`).setStyle(ButtonStyle.Primary)))] : [];
  await interaction.reply({ ephemeral: true, content: lines.join('\n'), components }).catch(() => {});
  return true;
}
/** Expire timed grants: roles, VIP (only if scratch granted), VCs, nicknames. */
async function sweep(ctx) {
  const s = state(ctx); const now = Date.now();
  const due = s.grants.filter(g => g.until <= now);
  if (!due.length) return;
  s.grants = s.grants.filter(g => g.until > now); ctx.store.save();
  if (!ctx.client) return;
  let guild = null;
  try { guild = ctx.config.guildId ? await ctx.client.guilds.fetch(ctx.config.guildId) : ctx.client.guilds.cache.first(); } catch { return; }
  if (!guild) return;
  for (const g of due) {
    try {
      if (g.kind === 'vc') { const ch = await guild.channels.fetch(g.channelId).catch(() => null); if (ch) await ch.delete('Voodoo Scratch VC expired').catch(() => {}); }
      else if (g.kind === 'nickname') { const m = await guild.members.fetch(g.userId).catch(() => null); if (m) await m.setNickname(g.original || null, 'Croc Nickname expired').catch(() => {}); }
      else if (g.kind === 'vip' && g.grantedByScratch) { const m = await guild.members.fetch(g.userId).catch(() => null); if (m) await m.roles.remove(g.roleId, 'Scratch VIP expired').catch(() => {}); }
      else if (g.kind === 'role') { const m = await guild.members.fetch(g.userId).catch(() => null); if (m) await m.roles.remove(g.roleId, 'Scratch role expired').catch(() => {}); }
    } catch { /* best effort */ }
  }
}
module.exports = { CARDS, SYMBOLS, state, cardById, pickSymbol, rollSymbols, newTicket,
  postPayload, pickerPayload, ticketPayload, resolve, handleComponent, handleCommand, autoPost, sweep };
