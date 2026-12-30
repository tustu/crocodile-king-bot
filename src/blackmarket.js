'use strict';
/** THE SWAMP BLACK MARKET - permanent interactive storefront.
 * Posts ONLY in config.storeChannelId (setup panel -> Swamp Store page),
 * silent/ephemeral notice if unset, never a chat-channel fallback, no DMs.
 * One permanent message (3 owner images in order + 9 buttons), edited in
 * place on re-run / daily rotation - no spam. All browsing/purchasing is
 * private (ephemeral). Swamp Bucks via bucksBridge.adjust. Catalog is
 * built from everything already in the bot: shop shelf, frames,
 * backgrounds, profile backgrounds, pets, collectible cards, mystery
 * boxes, throne styles/decorations, reward items/roles/titles, stickers,
 * sounds, seasonal. Prices not already set in the bot are builder
 * placeholders, flagged to the owner. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder,
  StringSelectMenuBuilder, UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const shop = require('./shop');
const rewards = require('./rewards');
const throne = require('./throne');
const profileLib = require('./profilecard');
const panelPost = require('./panelpost');
const petsLib = require('./pets');
const avatarLib = require('./avatarframe');
const backgroundsLib = require('./backgrounds');
const lootLib = require('./loot');
const xpLib = require('./xp');
const carousel = require('./carousel');
const activityCodes = require('./activitycodes');
const loansLib = require('./loans');

const ASSETS = path.join(__dirname, '..', 'assets', 'blackmarket');
const GOLD = 0xd4af37, CRIMSON = 0x8e0e1e;
const DEPARTMENTS = [
  { id: 'royal', name: '👑 Royal Boutique', desc: 'Custom roles, colours and titles' },
  { id: 'profile', name: '🖼️ Profile Studio', desc: 'Backgrounds, frames and animations' },
  { id: 'pets', name: '🐊 Pet Sanctuary', desc: 'Pets, accessories and special companions' },
  { id: 'vault', name: '🃏 Collectible Vault', desc: 'Swamp Queens, Kings and voodoo dolls' },
  { id: 'mystery', name: '🎁 Mystery Emporium', desc: 'Mystery boxes and exclusive drops' },
  { id: 'throne', name: '🪑 Croc Throne', desc: 'Furniture, decorations and throne styles' },
  { id: 'diamond', name: '💎 Diamond Boutique', desc: 'Premium cosmetics and rare collectibles' },
  { id: 'seasonal', name: '🎄 Seasonal Market', desc: 'Limited-time holiday merchandise' },
  { id: 'sound', name: '🔊 Sound Shack', desc: 'Sound effects and soundboard collectibles' },
  { id: 'sticker', name: '🎨 Sticker Shop', desc: 'Exclusive stickers and emojis' },
];
const deptById = (id) => DEPARTMENTS.find(d => d.id === id) || null;
/* Placeholder prices (builder-set, owner to tune) for things the bot
 * never priced: cards by rarity, boxes, roles, titles, sounds, pets. */
const CARD_PRICE = { common: 150, rare: 300, epic: 600, legendary: 1200, mythical: 2500 };
const ROLE_PRICE = { 'voodoo-vip': 1000, 'bayou-legend': 2000, 'midnight-legend': 1500, 'midnight-royalty': 1500,
  'cursed-collector': 1200, 'event-champion': 1200, 'swamp-royalty': 2500, 'master-collector': 3000,
  'voodoo-master': 2500, 'mythical-collector': 3000, 'golden-gingerbread': 1500, 'frostbite-gator': 1500 };
const BOX_PRICE = { stirring: 250, royal: 500, bayou: 400, rewards: 600, card: 350, christmas: 500 };
const ITEM_PRICE = { 'vip-24h': 300, 'vip-72h': 700, 'vip-7d': 1200, 'vip-30d': 3000, 'custom-role-colour': 800,
  'custom-pfp': 1000, 'animated-pfp': 1800, 'custom-banner': 1000, 'animated-banner': 1800,
  'custom-sticker': 800, 'custom-emoji': 800, 'custom-voodoo-doll': 2000, 'exclusive-artwork': 1500 };

function buildCatalog() {
  const out = [];
  const add = (dept, id, name, price, desc, kind, ref, extra = {}) =>
    out.push({ dept, id, name, price, desc, kind, ref, giftable: extra.giftable !== false, art: extra.art || null, isNew: !!extra.isNew });
  // Royal Boutique: roles, colour, titles, VIP
  for (const r of rewards.REWARD_ROLES) {
    if (!ROLE_PRICE[r.key]) continue;
    const seasonal = ['golden-gingerbread', 'frostbite-gator'].includes(r.key);
    add(seasonal ? 'seasonal' : 'royal', `role:${r.key}`, `${r.emoji} ${r.name} Role`, ROLE_PRICE[r.key], r.how, 'role', r.key);
  }
  for (const a of rewards.ACHIEVEMENTS)
    add('royal', `title:${a.key}`, `🏆 Title: ${a.title}`, 600, a.how, 'title', a.title);
  for (const it of rewards.REWARD_ITEMS) {
    const dept = it.kind === 'colour' || it.kind === 'vip' ? 'royal'
      : ['custom-sticker', 'custom-emoji'].includes(it.id) ? 'sticker'
      : it.id === 'custom-voodoo-doll' || it.id === 'exclusive-artwork' ? 'diamond' : 'profile';
    add(dept, `item:${it.id}`, it.name, ITEM_PRICE[it.id] || 500, 'Delivered to your inventory - redeem any time', 'rewardItem', it.id);
  }
  // Profile Studio: shop frames/backgrounds + royal card backgrounds
  for (const f of avatarLib.FRAMES.filter(f => !f.exclusive))
    add('profile', `shop:${f.id}`, `🖼️ ${f.name}`, f.price, f.blurb, 'shop', f.id, { art: avatarLib.framePath(f.id) });
  for (const b of backgroundsLib.BACKGROUNDS)
    add('profile', `shop:${b.id}`, `🌌 ${b.name} Background`, b.price, b.blurb, 'shop', b.id, { art: backgroundsLib.backgroundPath(b.id) });
  for (const b of profileLib.PROFILE_BACKGROUNDS) {
    if (b.kind === 'clan') continue;
    add(b.kind === 'seasonal' ? 'seasonal' : 'profile', `cardbg:${b.id}`, `${b.name} Card Background`,
      b.kind === 'seasonal' ? 400 : b.price, 'Royal Swamp Player Card background', 'cardBg', b.id);
  }
  add('profile', 'holographic', '🌈 Holographic Card Edition', 2000, 'Holographic sheen on your Royal Swamp Player Card', 'holographic', null, { isNew: true });
  add('profile', 'animated-card', '🎞️ Animated Card Unlock', 800, 'Animated fireflies/fog/glowing-water profile card', 'animatedCard', null);
  // Pet Sanctuary: species + companions + habitats (accessories = habitats)
  for (const sp of petsLib.PET_SPECIES)
    add('pets', `pet:${sp.id}`, `${sp.emoji} ${sp.name}`, 500, sp.blurb, 'pet', sp.id,
      { art: petsLib.petSpritePath(sp.id, 'happy') });
  for (const c of throne.COMPANIONS.filter(x => x.id !== 'none'))
    add('pets', `companion:${c.id}`, `${c.name} Companion`, 700, 'Special companion beside your Croc Throne', 'companion', c.id);
  for (const h of petsLib.HABITAT_THEMES)
    add('pets', `habitat:${h.id}`, `🌿 ${h.name} Habitat`, 350, h.blurb, 'habitat', h.id,
      { art: petsLib.habitatPath(h.id, 'night') });
  // Collectible Vault + Sticker Shop + Diamond (legendary/mythical)
  for (const card of rewards.ALL_CARDS) {
    if (card.kind === 'clan') continue; // clan-only wins, never sold
    const dept = card.kind === 'sticker' ? 'sticker'
      : (card.rarity === 'legendary' || card.rarity === 'mythical') ? 'diamond' : 'vault';
    add(dept, `card:${card.id}`, `${rewards.COLLECTIONS[card.kind].emoji} ${card.name}`,
      CARD_PRICE[card.rarity], `${rewards.COLLECTIONS[card.kind].title} · ${card.rarity}`, 'card', card.id,
      { art: path.join(__dirname, '..', 'assets', 'rewards', card.file) });
  }
  // Swamp Organs Collection (owner card 2026-12-17) - Collectible
  // Vault. Price = Legendary placeholder tier (1200 SB), owner to tune.
  for (const organ of rewards.ORGANS)
    out.push({ dept: 'vault', id: `organ:${organ.key}`, name: `🫀 ${organ.name}`,
      price: CARD_PRICE[organ.rarity] || CARD_PRICE.legendary,
      desc: organ.powerXp
        ? `${organ.collection} · Power XP ${organ.powerXp} · ${organ.superpower.name}`
        : `${organ.collection} · ${organ.organType} · HP ${organ.hp} · ATTACK ${organ.attack} · ${organ.special.name}`,
      kind: 'organ', ref: organ.id, giftable: true, isNew: true,
      art: path.join(__dirname, '..', 'assets', 'rewards', organ.file),
      backArt: path.join(__dirname, '..', 'assets', 'rewards', organ.backFile) });
  // Lighter Collection (owner art 2026-12-17) - Collectible Vault.
  // Price = Legendary placeholder tier (1200 SB), owner to tune.
  for (const lighter of rewards.LIGHTERS)
    out.push({ dept: 'vault', id: `lighter:${lighter.key}`, name: `🔥 ${lighter.name}`,
      price: CARD_PRICE[lighter.rarity] || CARD_PRICE.legendary,
      desc: `${lighter.collection} · ${lighter.number}`,
      kind: 'lighter', ref: lighter.id, giftable: true, isNew: true,
      art: path.join(__dirname, '..', 'assets', 'rewards', lighter.file),
      backArt: path.join(__dirname, '..', 'assets', 'rewards', lighter.backFile) });
  // Mystery Emporium: boxes + shop shelf (boosts/loot/specials)
  for (const b of rewards.BOX_DESIGNS)
    add(b.seasonal ? 'seasonal' : 'mystery', `box:${b.id}`, `🎁 ${b.name}`, BOX_PRICE[b.id] || 250,
      'Sealed mystery box for your collection - reveal with /mysterybox reveal', 'box', b.id,
      { art: path.join(__dirname, '..', 'assets', 'rewards', b.file) });
  for (const it of shop.SHOP_ITEMS) {
    if (it.kind === 'frame' || it.kind === 'background') continue; // Profile Studio above
    const giftable = ['loot', 'mystery', 'consumable'].includes(it.kind);
    add('mystery', `shop:${it.id}`, it.name, it.price, it.blurb, 'shop', it.id, { giftable });
  }
  // Croc Throne: styles + decorations (existing prices)
  for (const s of throne.STYLES.filter(x => x.price > 0))
    add('throne', `throne-style:${s.id}`, `💎 ${s.name} Throne Style`, s.price, s.desc, 'throneStyle', s.id);
  for (const d of throne.DECORATIONS)
    add('throne', `throne-decor:${d.id}`, d.name, d.price, 'Croc Throne decoration, saved to your throne', 'throneDecor', d.id);
  // Sound Shack: every sound in the bot, delivered as a collectible file
  for (const [key, rel] of Object.entries(carousel.SOUNDS))
    add('sound', `sound:${key}`, `🔊 ${key.replace(/-/g, ' ')}`, 200, 'Soundboard collectible - delivered to your inventory, play it any time', 'sound', key);
  // Seasonal named collections as seasonal mystery drops
  rewards.SEASONAL_COLLECTIONS.forEach((name, i) =>
    add('seasonal', `seasonal:${i}`, `🎄 ${name}`, 500, 'Limited-time seasonal merchandise drop', 'seasonalDrop', name));
  return out;
}
const CATALOG = buildCatalog();
const productById = (id) => CATALOG.find(p => p.id === id) || null;
const byDept = (dept) => CATALOG.filter(p => p.dept === dept);

/* ---------------- daily deals + featured (Halifax rotation) ---------------- */
function halifaxKey(now = new Date()) { return xpLib.dateKeyInHalifax(now, 'America/Halifax'); }
function seedFromKey(key) { let h = 2166136261; for (const c of key) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rotate(pool, key, count, salt = '') {
  const arr = [...pool]; let s = seedFromKey(key + salt);
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr.slice(0, count);
}
const DEAL_DISCOUNT = 0.25; // placeholder: 25% off daily deals
function dailyDeals(now = new Date()) {
  return rotate(CATALOG.filter(p => p.price >= 200), halifaxKey(now), 6, ':deals')
    .map(p => ({ product: p, dealPrice: Math.max(1, Math.round(p.price * (1 - DEAL_DISCOUNT))) }));
}
function dealPriceFor(product, now = new Date()) {
  const d = dailyDeals(now).find(x => x.product.id === product.id);
  return d ? d.dealPrice : product.price;
}
/** Featured display window: 3 rotating products. Owner example prices
 *  (Royal Crown 500 / Voodoo Bunny 750 / Mystery Box 250) were examples;
 *  real catalog prices rule. */
function featured(now = new Date()) {
  const pool = CATALOG.filter(p => ['vault', 'diamond', 'mystery', 'sticker'].includes(p.dept) && p.art);
  return rotate(pool, halifaxKey(now), 3, ':featured');
}
function newArrivals() {
  const fresh = CATALOG.filter(p => p.isNew);
  const flips = fresh.filter(p => p.kind === 'organ' || p.kind === 'lighter');
  return [...flips, ...fresh.filter(p => !flips.includes(p))].concat(CATALOG.slice(-12)).slice(0, 15);
}

/* ---------------- member market record ---------------- */
function ensureMarket(rec) {
  if (!rec.market || typeof rec.market !== 'object') rec.market = {};
  const m = rec.market;
  if (!Array.isArray(m.wishlist)) m.wishlist = [];
  if (!Array.isArray(m.history)) m.history = [];
  if (!Array.isArray(m.sounds)) m.sounds = [];
  if (!Array.isArray(m.seasonalDrops)) m.seasonalDrops = [];
  if (!m.pendingGift) m.pendingGift = null;
  activityCodes.ensureActivity(rec);
  return m;
}
function stateOf(ctx) {
  if (!ctx.store.data.blackmarket) ctx.store.data.blackmarket = { panelMessageId: null, panelChannelId: null, codes: {} };
  const s = ctx.store.data.blackmarket;
  if (!s.codes || typeof s.codes !== 'object') s.codes = {};
  return s;
}
function recordHistory(rec, entry) {
  const m = ensureMarket(rec);
  m.history.push({ at: Date.now(), ...entry });
  m.history = m.history.slice(-100);
}
async function charge(ctx, rec, price, reason) {
  if ((rec.swampBucks || 0) < price) return false;
  if (ctx.bucksBridge && ctx.bucksBridge.adjust) await ctx.bucksBridge.adjust(rec, -price, reason);
  else rec.swampBucks -= price;
  return true;
}
async function refund(ctx, rec, amount, reason) {
  if (amount <= 0) return;
  if (ctx.bucksBridge && ctx.bucksBridge.adjust) await ctx.bucksBridge.adjust(rec, amount, reason);
  else rec.swampBucks = (rec.swampBucks || 0) + amount;
}

/** Already-owned check for one-time goods (null = repeatable). */
function ownedNote(product, rec) {
  const u = rewards.ensureUserRewards(rec);
  const p = profileLib.ensureProfile(rec);
  switch (product.kind) {
    case 'role': return u.rolesOwned.includes(product.ref) ? 'already owned' : null;
    case 'title': return (rec.unlockedTitles || []).includes(product.ref) ? 'already owned' : null;
    case 'cardBg': return p.cardBgsOwned.includes(product.ref) ? 'already owned' : null;
    case 'holographic': return p.holographic ? 'already owned' : null;
    case 'animatedCard': return p.animatedUnlocked ? 'already owned' : null;
    case 'pet': return p.pet && p.pet.species === product.ref ? 'already your pet' : null;
    case 'habitat': return p.habitat === product.ref ? 'already set' : null;
    case 'companion': return throne.ensureThrone(rec).companion === product.ref ? 'already equipped' : null;
    case 'throneStyle': return throne.ensureThrone(rec).stylesOwned.includes(product.ref) ? 'already owned' : null;
    case 'throneDecor': return throne.ensureThrone(rec).decorationsOwned.includes(product.ref) ? 'already owned' : null;
    case 'sound': return ensureMarket(rec).sounds.includes(product.ref) ? 'already owned' : null;
    case 'shop': {
      const it = shop.shopItem(product.ref);
      if (it && it.kind === 'frame' && avatarLib.ownsFrame(rec, it.frameId)) return 'already owned';
      if (it && it.kind === 'background' && backgroundsLib.ownsBackground(rec, it.backgroundId)) return 'already owned';
      if (it && it.kind === 'consumable' && it.maxOwn && shop.countConsumable(rec, it.consumable) >= it.maxOwn) return 'max held';
      return null;
    }
    default: return null;
  }
}

/** Deliver a product into a record (no charging here). Returns text. */
async function deliver(ctx, product, rec, interaction, member) {
  const u = rewards.ensureUserRewards(rec);
  const p = profileLib.ensureProfile(rec);
  switch (product.kind) {
    case 'card': { const card = rewards.cardById(product.ref); rewards.grantCard(u, card); return `${card.name} is in your collection.`; }
    case 'organ': { const organ = rewards.organById(product.ref); const n = rewards.grantOrgan(u, organ);
      return `${organ.name} (${organ.collection}${organ.powerXp ? `, Power XP ${organ.powerXp}` : `, ${organ.organType}`}) is in your collection${n > 1 ? ` - copy ×${n}, duplicates count` : ''}.`; }
    case 'lighter': { const lighter = rewards.lighterById(product.ref); const n = rewards.grantLighter(u, lighter);
      return `${lighter.name} (${lighter.collection} · ${lighter.number}) is in your collection${n > 1 ? ` - copy ×${n}, duplicates count` : ''}.`; }
    case 'box': u.boxes[product.ref] = (u.boxes[product.ref] || 0) + 1; return 'Sealed box in your inventory - /mysterybox reveal when ready.';
    case 'rewardItem': u.items[product.ref] = (u.items[product.ref] || 0) + 1; return 'In your inventory - redeem it any time.';
    case 'role': {
      if (!u.rolesOwned.includes(product.ref)) u.rolesOwned.push(product.ref);
      if (member && interaction && interaction.guild)
        await rewards.grantRewardRole(ctx, interaction.guild, member, product.ref).catch(() => {});
      return 'Role slid on silently.';
    }
    case 'title':
      if (!Array.isArray(rec.unlockedTitles)) rec.unlockedTitles = [];
      if (!rec.unlockedTitles.includes(product.ref)) rec.unlockedTitles.push(product.ref);
      return 'Title unlocked - equip with /titles equip.';
    case 'cardBg':
      if (!p.cardBgsOwned.includes(product.ref)) p.cardBgsOwned.push(product.ref);
      p.cardBg = product.ref; return 'Background owned + worn on your card.';
    case 'holographic': p.holographic = true; return 'Holographic edition unlocked on your card.';
    case 'animatedCard': p.animatedUnlocked = true; p.animated = true; return 'Animated card on.';
    case 'pet': {
      const sp = petsLib.speciesById(product.ref);
      p.pet = { species: sp.id, name: sp.name, xp: (p.pet && p.pet.xp) || 0, fedAt: 0, adoptedAt: Date.now() };
      return `${sp.name} rides beside you on your card.`;
    }
    case 'habitat': p.habitat = product.ref; return 'Habitat set behind your pet.';
    case 'companion': throne.ensureThrone(rec).companion = product.ref; return 'Companion equipped by your throne.';
    case 'throneStyle': { const t = throne.ensureThrone(rec); if (!t.stylesOwned.includes(product.ref)) t.stylesOwned.push(product.ref); t.style = product.ref; return 'Throne style owned + equipped.'; }
    case 'throneDecor': { const t = throne.ensureThrone(rec); if (!t.decorationsOwned.includes(product.ref)) t.decorationsOwned.push(product.ref); if (!t.decorations.includes(product.ref)) t.decorations = [...t.decorations, product.ref].slice(-6); return 'Decoration placed by your throne.'; }
    case 'sound': { const m = ensureMarket(rec); if (!m.sounds.includes(product.ref)) m.sounds.push(product.ref); return 'Sound in your soundboard collection.'; }
    case 'seasonalDrop': ensureMarket(rec).seasonalDrops.push(product.ref); return 'Seasonal drop in your inventory.';
    case 'shop': {
      const it = shop.shopItem(product.ref);
      if (it.kind === 'loot') { lootLib.addItem(rec, it.lootName, 1); return `${it.lootName} is in your bag.`; }
      if (it.kind === 'mystery') { const n = lootLib.rollLoot(Math.random); lootLib.addItem(rec, n, 1); return `The murk gives up... ${n}! In your bag.`; }
      if (it.kind === 'frame') { avatarLib.grantFrame(rec, it.frameId); return 'Frame in your wardrobe - /avatarframe apply wears it.'; }
      if (it.kind === 'background') { backgroundsLib.grantBackground(rec, it.backgroundId); return 'Background owned + worn.'; }
      if (it.kind === 'consumable') { shop.addConsumable(rec, it.consumable, 1); return `In your pocket (you hold ${shop.countConsumable(rec, it.consumable)}).`; }
      return 'Delivered.';
    }
    default: return 'Delivered.';
  }
}

/** Full purchase: validate, charge payer via bridge, deliver to buyer
 *  (or gift target). Shop service items (feast/pass/tonic/scroll/title)
 *  run through shop.buy on the buyer so their gates/effects stay exact;
 *  a daily-deal discount is refunded after. */
async function purchase(ctx, interaction, product, opts = {}) {
  const payer = ctx.store.user(interaction.user.id);
  const targetId = opts.giftToId || interaction.user.id;
  const buyer = ctx.store.user(targetId);
  const price = dealPriceFor(product);
  if (opts.giftToId && !product.giftable) return { ok: false, reason: `${product.name} cannot be gifted - it is a service for the buyer.` };
  const owned = ownedNote(product, buyer);
  if (owned) return { ok: false, reason: `**${product.name}** - ${owned}. The King does not sell the same swamp twice.` };
  if ((payer.swampBucks || 0) < price)
    return { ok: false, reason: `**${product.name}** costs **${price} Swamp Bucks** and you hold **${payer.swampBucks || 0}**. Short is short - the King takes no IOUs.` };
  // Purpose loans: Mystery Box funds only buy boxes, Store funds only
  // buy store goods (this market is the store; boxes are their purpose).
  const purpose = (product.kind === 'box' || (product.kind === 'shop' && shop.shopItem(product.ref) && shop.shopItem(product.ref).kind === 'mystery'))
    ? 'mystery-box' : 'store';
  const purposeGate = await loansLib.purposeCheck(interaction.user.id, purpose, price, payer.swampBucks || 0).catch(() => ({ ok: true }));
  if (!purposeGate.ok) return { ok: false, reason: purposeGate.reason };
  let note;
  if (product.kind === 'shop' && !opts.giftToId && ['feast', 'pass', 'tonic', 'scroll', 'title'].includes(shop.shopItem(product.ref).kind)) {
    const before = shop.balanceOf(payer);
    const r = shop.buy(payer, product.ref, { now: Date.now(), todayKey: halifaxKey(),
      premium: !!opts.premium, actionCap: opts.premium ? shop.ACTION_POINTS_PREMIUM : shop.ACTION_POINTS_BASE });
    if (!r.ok) return { ok: false, reason: r.reason };
    if (ctx.bucksBridge && ctx.bucksBridge.settleDelta) await ctx.bucksBridge.settleDelta(payer, before, 'black market buy');
    if (price < product.price) await refund(ctx, payer, product.price - price, 'black market daily deal');
    note = r.xpToGrant ? `+${r.xpToGrant} XP feast lands flat (bonuses never multiply a purchase).` : 'Delivered.';
    if (r.xpToGrant && ctx.grantXp) await ctx.grantXp(interaction, r.xpToGrant);
  } else {
    if (!(await charge(ctx, payer, price, `black market ${product.name}`)))
      return { ok: false, reason: 'Balance check failed at the till - nothing charged.' };
    let member = null;
    if (interaction.guild) member = await interaction.guild.members.fetch(targetId).catch(() => null);
    note = await deliver(ctx, product, buyer, interaction, member);
  }
  recordHistory(payer, { type: opts.giftToId ? 'gift' : 'buy', productId: product.id, name: product.name, price, to: opts.giftToId || null });
  if (opts.giftToId) recordHistory(buyer, { type: 'gift-received', productId: product.id, name: product.name, price: 0, from: interaction.user.id });
  ctx.store.save();
  return { ok: true, price, note, balance: payer.swampBucks || 0 };
}

/* ---------------- permanent storefront panel ---------------- */
const MENU = [
  ['browse', '🛒 Browse Store'], ['deals', '🔥 Daily Deals'], ['new', '🆕 New Arrivals'],
  ['balance', '💰 My Balance'], ['inventory', '🎒 My Inventory'], ['gift', '🎁 Gift Member'],
  ['wishlist', '❤️ Wishlist'], ['history', '🧾 Purchase History'], ['redeem', '🏷️ Redeem Code'],
];
function artFile(file, name) {
  return file && fs.existsSync(file) ? new AttachmentBuilder(file, { name }) : null;
}
function flipButton(product, side = 'front') {
  const organ = rewards.organById(product.ref);
  const lighter = rewards.lighterById(product.ref);
  const labelName = organ ? (organ.flipName || organ.name) : lighter ? lighter.name : product.name;
  return new ButtonBuilder().setCustomId(`bm:flip:${product.id}:${side === 'back' ? 'front' : 'back'}`)
    .setLabel(`🔄 Flip ${labelName} to ${side === 'back' ? 'Front' : 'Back'}`.slice(0, 80))
    .setStyle(ButtonStyle.Primary);
}
function flipRowsFor(products) {
  const seen = new Set();
  const withBack = (products || []).filter(p => p && p.backArt && !seen.has(p.id) && seen.add(p.id));
  const rows = [];
  for (let i = 0; i < withBack.length; i += 5)
    rows.push(new ActionRowBuilder().addComponents(withBack.slice(i, i + 5).map(p => flipButton(p))));
  return rows;
}
const organProducts = () => CATALOG.filter(p => p.kind === 'organ');
const lighterProducts = () => CATALOG.filter(p => p.kind === 'lighter');
const flipProducts = () => CATALOG.filter(p => p.kind === 'organ' || p.kind === 'lighter');
function panelPayload(now = new Date()) {
  const feat = featured(now);
  const deals = dailyDeals(now);
  const files = [];
  const mk = (file, name, title, desc) => {
    const f = artFile(path.join(ASSETS, file), name);
    const e = new EmbedBuilder().setColor(CRIMSON).setTitle(title).setDescription(desc);
    if (f) { e.setImage(`attachment://${name}`); files.push(f); }
    return e;
  };
  const embeds = [
    mk('storefront.jpg', 'storefront.jpg', '🐊👑 THE SWAMP BLACK MARKET',
      'Step inside, royalty. The Crocodile King behind the counter, Swamp Queens as your shopkeepers, neon over the midnight swamp.\nEverything priced in **Swamp Bucks**. Tap a button - browsing and buying are private, just between you and the King.'),
    mk('featured-drops.jpg', 'featured-drops.jpg', '✨ Featured Drops',
      feat.map(p => `**${p.name}** - **${dealPriceFor(p, now)} SB**${dealPriceFor(p, now) < p.price ? ` ~~${p.price}~~ 🔥` : ''}`).join('\n')
      + '\nBehind illuminated glass, rotating daily at midnight Halifax time. Buy buttons below.'),
    mk('shopping-menu.jpg', 'shopping-menu.jpg', '🛍️ Shopping Menu',
      DEPARTMENTS.map(d => `**${d.name}** - ${d.desc}`).join('\n')
      + `\n\n🔥 **Today's deals:** ${deals.slice(0, 3).map(d => `${d.product.name} ${d.dealPrice} SB`).join(' · ')}`),
  ];
  embeds[2].setFooter({ text: `THE SWAMP 18+ • Swamp Bucks only, no cash value • Deals + featured rotate midnight Halifax • ${halifaxKey(now)}` });
  const rows = [];
  for (let i = 0; i < MENU.length; i += 5)
    rows.push(new ActionRowBuilder().addComponents(MENU.slice(i, i + 5).map(([id, label]) =>
      new ButtonBuilder().setCustomId(`bm:${id}`).setLabel(label).setStyle(ButtonStyle.Primary))));
  rows.push(new ActionRowBuilder().addComponents(
    feat.map(p => new ButtonBuilder().setCustomId(`bm:view:${p.id}`).setLabel(`Buy ${p.name.replace(/^[^\w]+/, '').slice(0, 40)} - ${dealPriceFor(p, now)} SB`.slice(0, 80)).setStyle(ButtonStyle.Success))));
  rows.push(...flipRowsFor(organProducts())); // flip every Swamp Organ, always
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('bm:dept:royal').setLabel('👑 Royal').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('bm:dept:vault').setLabel('🃏 Vault').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('bm:dept:mystery').setLabel('🎁 Mystery').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('bm:dept:throne').setLabel('🪑 Throne').setStyle(ButtonStyle.Secondary),
    // Flip Lighters picker: 6 lighter flips cannot fit the 5-row panel
    // beside the 5 organ flips, so this opens them privately. (Browse
    // Store above already covers All Departments.)
    new ButtonBuilder().setCustomId('bm:fliplighters').setLabel('🔄 Flip Lighters').setStyle(ButtonStyle.Secondary)));
  return { embeds, files, components: rows };
}
async function postMarketResult(ctx, guild, payload) {
  const channelId = ctx.config && ctx.config.storeChannelId;
  if (!channelId || !guild) return { msg: null, error: 'no Swamp Store channel set' };
  return panelPost.postPanel(guild, channelId, payload, 'black-market');
}
async function postMarket(ctx, guild, payload) { return (await postMarketResult(ctx, guild, payload)).msg; }
/** /store panel: post once, edit in place on re-run (no spam). */
async function handleStorePanel(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only — the Black Market storefront is crown business.');
  if (!ctx.config.storeChannelId) return eph('Set the Swamp Store channel first: /setup panel → Swamp Store page.');
  const s = stateOf(ctx);
  if (s.panelMessageId && s.panelChannelId === ctx.config.storeChannelId) {
    const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, ctx.config.storeChannelId, s.panelMessageId, 'black-market');
    if (old) { const r = await panelPost.editPanel(old, panelPayload(), 'black-market');
      if (r.msg) return eph('🐊👑 Black Market storefront already posted - refreshed in place, no duplicate.');
      if (!r.gone) return eph(`Could not refresh the Black Market storefront: ${r.error}`); }
  }
  const { msg, error } = await postMarketResult(ctx, interaction.guild, panelPayload());
  if (!msg) return eph(`Could not post in the set Swamp Store channel: ${error}`);
  s.panelMessageId = msg.id; s.panelChannelId = msg.channelId || ctx.config.storeChannelId; ctx.store.save();
  try { await msg.pin(); } catch { /* best effort */ }
  return eph('🐊👑 THE SWAMP BLACK MARKET posted + pinned in the Swamp Store channel. Make it read-only for members - the buttons do the shopping.');
}

/* ---------------- private shopping views ---------------- */
function productSelect(customId, products, rec, placeholder) {
  const menu = new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder)
    .addOptions(products.slice(0, 25).map(p => ({
      label: `${p.name} - ${dealPriceFor(p)} SB`.slice(0, 100), value: p.id,
      description: `${ownedNote(p, rec) || p.desc}`.slice(0, 100),
    })));
  return new ActionRowBuilder().addComponents(menu);
}
function browsePayload(rec) {
  const e = new EmbedBuilder().setColor(CRIMSON).setTitle('🛒 Browse THE SWAMP BLACK MARKET')
    .setDescription(DEPARTMENTS.map(d => `**${d.name}** (${byDept(d.id).length}) - ${d.desc}`).join('\n'))
    .setFooter({ text: `Your balance: ${rec.swampBucks || 0} Swamp Bucks` });
  const menu = new StringSelectMenuBuilder().setCustomId('bm:sel:dept').setPlaceholder('Pick a department…')
    .addOptions(DEPARTMENTS.map(d => ({ label: d.name, value: d.id, description: d.desc })));
  return { embeds: [e], components: [new ActionRowBuilder().addComponents(menu), ...flipRowsFor(flipProducts())], ephemeral: true };
}
function deptPayload(deptId, rec, page = 0) {
  const d = deptById(deptId) || DEPARTMENTS[0];
  const items = byDept(d.id);
  const pages = Math.max(1, Math.ceil(items.length / 25));
  const pg = Math.min(Math.max(0, page), pages - 1);
  const slice = items.slice(pg * 25, pg * 25 + 25);
  const e = new EmbedBuilder().setColor(CRIMSON).setTitle(`${d.name} - ${d.desc}`)
    .setDescription(slice.map(p => `**${p.name}** - **${dealPriceFor(p)} SB**${dealPriceFor(p) < p.price ? ` ~~${p.price}~~ 🔥` : ''}${ownedNote(p, rec) ? ` ✅ ${ownedNote(p, rec)}` : ''}`).join('\n') || 'Empty shelves.')
    .setFooter({ text: `Page ${pg + 1}/${pages} • Balance ${rec.swampBucks || 0} SB • Pick below for preview + confirmation` });
  const rows = [productSelect('bm:sel:product', slice, rec, 'Pick a product…'), ...flipRowsFor(slice)];
  if (pages > 1) rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`bm:dept:${d.id}:${Math.max(0, pg - 1)}`).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(pg === 0),
    new ButtonBuilder().setCustomId(`bm:dept:${d.id}:${Math.min(pages - 1, pg + 1)}`).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(pg === pages - 1),
    new ButtonBuilder().setCustomId('bm:browse').setLabel('🛍️ Departments').setStyle(ButtonStyle.Secondary)));
  return { embeds: [e], components: rows, ephemeral: true };
}
function organPreviewText(product) {
  const organ = rewards.organById(product.ref);
  if (!organ) return '';
  return '\n\n' + rewards.organDetailLines(organ).join('\n')
    + '\n\n🔄 Flip button shows the card back.';
}
function lighterPreviewText(product) {
  const lighter = rewards.lighterById(product.ref);
  if (!lighter) return '';
  return '\n\n' + rewards.lighterDetailLines(lighter).join('\n')
    + '\n\n🔄 Flip button shows the card back.';
}
function previewPayload(product, rec, giftToId = null, side = 'front') {
  const price = dealPriceFor(product);
  const owned = ownedNote(product, giftToId ? rec : rec);
  const e = new EmbedBuilder().setColor(GOLD)
    .setTitle(`${product.name} - ${price} Swamp Bucks${price < product.price ? ` (was ${product.price}, daily deal 🔥)` : ''}`)
    .setDescription(`${product.desc}${product.kind === 'organ' ? organPreviewText(product) : product.kind === 'lighter' ? lighterPreviewText(product) : ''}\n\n💰 Your balance: **${rec.swampBucks || 0} SB**${owned ? `\n✅ ${owned}` : ''}${giftToId ? `\n🎁 Gift for <@${giftToId}> - you pay, it lands in their inventory.` : ''}\nConfirm below - no accidental spending.`)
    .setFooter({ text: `${(deptById(product.dept) || {}).name || ''} • Swamp Bucks only` });
  const files = [];
  const artPath = side === 'back' && product.backArt ? product.backArt : product.art;
  if (artPath) {
    const f = artFile(artPath, path.basename(artPath));
    if (f) { e.setImage(`attachment://${path.basename(artPath)}`); files.push(f); }
  }
  const m = ensureMarket(rec);
  const wished = m.wishlist.includes(product.id);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(giftToId ? `bm:giftbuy:${product.id}:${giftToId}` : `bm:buy:${product.id}`)
      .setLabel(`✅ Confirm ${giftToId ? 'Gift' : 'Buy'} - ${price} SB`).setStyle(ButtonStyle.Success)
      .setDisabled(!!owned || (rec.swampBucks || 0) < price),
    new ButtonBuilder().setCustomId(`bm:wish:${product.id}`).setLabel(wished ? '💔 Remove Wishlist' : '❤️ Wishlist').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`bm:dept:${product.dept}`).setLabel('↩ Department').setStyle(ButtonStyle.Secondary));
  const components = product.backArt
    ? [new ActionRowBuilder().addComponents(flipButton(product, side)), row] : [row];
  return { embeds: [e], files, components, ephemeral: true };
}
function inventoryText(rec) {
  const u = rewards.ensureUserRewards(rec);
  const m = ensureMarket(rec);
  const stats = rewards.collectionStats(u);
  const items = Object.entries(u.items).filter(([, n]) => n > 0)
    .map(([id, n]) => `${(rewards.itemById(id) || {}).name || id} ×${n}`).join(', ');
  const boxes = Object.entries(u.boxes).filter(([, n]) => n > 0)
    .map(([id, n]) => `${rewards.boxById(id).name} ×${n}`).join(', ');
  const loot = Object.entries(rec.inventory || {}).filter(([, n]) => n > 0).map(([n, c]) => `${n} ×${c}`).join(', ');
  return ['🎒 **My Inventory**',
    `🃏 Collectibles: **${stats.total}/${stats.totalPossible}** (${stats.percent}%) · 🎁 Boxes: ${boxes || 'none'}`,
    `🎟️ Reward items: ${items || 'none'}`,
    `🫀 Swamp Organs: ${rewards.ORGANS.filter(o => rewards.ownedCount(u, o) > 0).map(o => `${o.name} ×${rewards.ownedCount(u, o)}`).join(', ') || 'none yet - Collectible Vault'}`,
    `🔥 Lighter Collection: ${rewards.LIGHTERS.filter(l => rewards.ownedCount(u, l) > 0).map(l => `${l.name} ${l.number} ×${rewards.ownedCount(u, l)}`).join(', ') || 'none yet - Collectible Vault'}`, 
    `🎒 Loot bag: ${loot || 'empty'}`,
    `🔊 Sounds: ${m.sounds.length ? m.sounds.join(', ') : 'none yet - Sound Shack'}`,
    `🎄 Seasonal drops: ${m.seasonalDrops.length ? m.seasonalDrops.join(', ') : 'none'}`,
    `👑 Roles: ${u.rolesOwned.length ? u.rolesOwned.join(', ') : 'none'} · 🏆 Titles: ${(rec.unlockedTitles || []).join(', ') || 'none'}`,
    `💰 Balance: **${rec.swampBucks || 0} Swamp Bucks**`].join('\n');
}

function inventoryPayload(rec) {
  return { content: inventoryText(rec),
    components: flipRowsFor(flipProducts()), ephemeral: true };
}
/* ---------------- component handler (bm:*) ---------------- */
async function handleMarketComponent(ctx, interaction) {
  const id = interaction.customId || '';
  const rec = ctx.store.user(interaction.user.id);
  const m = ensureMarket(rec);
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  const parts = id.split(':'); // bm:<action>[:arg...] - product ids contain ':'
  const action = parts[1];

  if (interaction.isModalSubmit && interaction.isModalSubmit()) {
    if (id === 'bm:modal:redeem') {
      const code = (interaction.fields.getTextInputValue('code') || '').trim().toUpperCase();
      const s = stateOf(ctx);
      const entry = s.codes[code];
      const err = activityCodes.redeemError(entry, interaction.user.id);
      if (err) return eph(err);
      entry.usedBy = entry.usedBy || []; entry.usedBy.push(interaction.user.id);
      let note = '';
      if (entry.bucks) { await refund(ctx, rec, entry.bucks, 'black market redeem code'); note = `+${entry.bucks} Swamp Bucks.`; }
      if (entry.productId && productById(entry.productId))
        note += ' ' + await deliver(ctx, productById(entry.productId), rec, interaction, interaction.member);
      recordHistory(rec, { type: 'redeem', productId: entry.productId || null, name: `Code ${code}`, price: 0 });
      ctx.store.save();
      return eph(`🏷️ Code redeemed! ${note} Balance **${rec.swampBucks || 0} SB**.`);
    }
    return eph('The market hiccuped - try again.');
  }
  if (interaction.isUserSelectMenu && interaction.isUserSelectMenu() && id === 'bm:sel:giftwho') {
    const targetId = interaction.values[0];
    if (targetId === interaction.user.id) return eph('🎁 Gift yourself with Browse Store instead, royalty.');
    const product = productById(m.pendingGift);
    if (!product) return eph('Pick the gift first from 🎁 Gift Member.');
    return interaction.reply(previewPayload(product, rec, targetId));
  }
  if (interaction.isStringSelectMenu && interaction.isStringSelectMenu()) {
    const val = interaction.values[0];
    if (id === 'bm:sel:dept') return interaction.reply(deptPayload(val, rec));
    if (id === 'bm:sel:product') {
      const product = productById(val);
      if (!product) return eph('That shelf moved - browse again.');
      return interaction.reply(previewPayload(product, rec));
    }
    if (id === 'bm:sel:giftitem') {
      m.pendingGift = val; ctx.store.save();
      const menu = new UserSelectMenuBuilder().setCustomId('bm:sel:giftwho').setPlaceholder('Gift it to…');
      return interaction.reply({ content: `🎁 Gifting **${(productById(val) || {}).name}** - pick who gets it:`,
        components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    }
    return eph('The market hiccuped - try again.');
  }
  // buttons (bm:browse from MENU and bm:browse:all from the dept row
  // both land here - action is parts[1] either way)
  if (action === 'browse') return interaction.reply(browsePayload(rec));
  if (action === 'dept') return interaction.reply(deptPayload(parts[2], rec, Number(parts[3] || 0)));
  if (action === 'deals') {
    const deals = dailyDeals();
    const e = new EmbedBuilder().setColor(CRIMSON).setTitle('🔥 Daily Deals - 25% off till midnight Halifax')
      .setDescription(deals.map(d => `**${d.product.name}** - **${d.dealPrice} SB** ~~${d.product.price}~~`).join('\n'))
      .setFooter({ text: `Balance ${rec.swampBucks || 0} SB • Pick for preview + confirmation` });
    return interaction.reply({ embeds: [e], components: [productSelect('bm:sel:product', deals.map(d => d.product), rec, 'Pick a deal…'), ...flipRowsFor(deals.map(d => d.product))], ephemeral: true });
  }
  if (action === 'new') {
    const items = newArrivals();
    const e = new EmbedBuilder().setColor(CRIMSON).setTitle('🆕 New Arrivals')
      .setDescription(items.map(p => `**${p.name}** - **${dealPriceFor(p)} SB**`).join('\n'))
      .setFooter({ text: `Balance ${rec.swampBucks || 0} SB` });
    return interaction.reply({ embeds: [e], components: [productSelect('bm:sel:product', items, rec, 'Pick a new arrival…'), ...flipRowsFor(items)], ephemeral: true });
  }
  if (action === 'balance') return eph(`💰 **My Balance: ${rec.swampBucks || 0} Swamp Bucks**\nEarn more: /daily, quests, counting, events, games. Swamp Bucks are play money - no cash value, ever.` + activityCodes.balanceCodesText(ctx, rec, interaction.user.id));
  if (action === 'inventory') return interaction.reply(inventoryPayload(rec));
  if (action === 'gift') {
    const giftable = [...flipProducts(), ...CATALOG.filter(p => p.giftable && p.price >= 200 && p.kind !== 'organ' && p.kind !== 'lighter')].slice(0, 25);
    const e = new EmbedBuilder().setColor(CRIMSON).setTitle('🎁 Gift Member')
      .setDescription('Pick a gift - you pay in Swamp Bucks, it lands straight in their inventory. No DM, no spam.')
      .setFooter({ text: `Balance ${rec.swampBucks || 0} SB` });
    return interaction.reply({ embeds: [e], components: [productSelect('bm:sel:giftitem', giftable, rec, 'Pick a gift…'), ...flipRowsFor(giftable)], ephemeral: true });
  }
  if (action === 'wishlist') {
    const items = m.wishlist.map(productById).filter(Boolean);
    if (!items.length) return eph('❤️ Wishlist empty - tap ❤️ Wishlist on any product preview.');
    const e = new EmbedBuilder().setColor(CRIMSON).setTitle('❤️ My Wishlist')
      .setDescription(items.map(p => `**${p.name}** - **${dealPriceFor(p)} SB**${dealPriceFor(p) < p.price ? ' 🔥 deal today!' : ''}`).join('\n'))
      .setFooter({ text: `Balance ${rec.swampBucks || 0} SB` });
    return interaction.reply({ embeds: [e], components: [productSelect('bm:sel:product', items, rec, 'Pick from your wishlist…'), ...flipRowsFor(items)], ephemeral: true });
  }
  if (action === 'history') {
    if (!m.history.length) return eph('🧾 No purchases yet - the King\'s ledger is clean.');
    return interaction.reply({ content: '🧾 **Purchase History**\n' + m.history.slice(-15).reverse()
      .map(h => `• ${new Date(h.at).toISOString().slice(0, 10)} ${h.type} **${h.name}**${h.price ? ` - ${h.price} SB` : ''}${h.to ? ` → <@${h.to}>` : ''}${h.from ? ` ← <@${h.from}>` : ''}`).join('\n'),
      components: flipRowsFor(m.history.map(h => productById(h.productId)).filter(Boolean)), ephemeral: true });
  }
  if (action === 'redeemform') {
    const modal = new ModalBuilder().setCustomId('bm:modal:redeem').setTitle('🏷️ Redeem Code')
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('code').setLabel('Code (staff or activity)').setStyle(TextInputStyle.Short).setMaxLength(40).setRequired(true)));
    return interaction.showModal(modal);
  }
  if (action === 'redeem') {
    const ready = activityCodes.readyCodes(ctx, rec, interaction.user.id);
    const all = activityCodes.listEarnedCodes(ctx, rec, interaction.user.id);
    const lines = ready.length
      ? ready.map(c => `• \`${c.code}\` - ${c.sourceLabel}: **${c.bucks} SB**${c.productId ? ' + mystery box' : ''}, expires <t:${Math.floor(c.expiresAt / 1000)}:D>`).join('\n')
      : 'No activity codes waiting. Earn them by server activity: counting milestones, 7-day streaks, every 5 levels, quest completions, event check-ins, clan daily plays, monthly boosting.';
    const spent = all.filter(c => c.status !== 'ready').slice(0, 5);
    const e = new EmbedBuilder().setColor(CRIMSON).setTitle('🏷️ Redeem Code')
      .setDescription(lines + (spent.length ? `\n\nPast codes: ${spent.map(c => `\`${c.code}\` (${c.status})`).join(' · ')}` : '')
        + '\n\nTap a code below to redeem it, or enter a staff code. Only you see this - no DMs, ever.')
      .setFooter({ text: `Balance ${rec.swampBucks || 0} SB • Activity codes are personal + expire` });
    const rows = [];
    if (ready.length) rows.push(new ActionRowBuilder().addComponents(ready.slice(0, 5).map(c =>
      new ButtonBuilder().setCustomId(`bm:redeemcode:${c.code}`).setLabel(`Redeem ${c.code} - ${c.bucks} SB`.slice(0, 80)).setStyle(ButtonStyle.Success))));
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('bm:redeemform').setLabel('🏷️ Enter a Code').setStyle(ButtonStyle.Primary)));
    return interaction.reply({ embeds: [e], components: rows, ephemeral: true });
  }
  if (action === 'redeemcode') {
    const code = parts.slice(2).join(':').toUpperCase();
    const s = stateOf(ctx);
    const entry = s.codes[code];
    const err = activityCodes.redeemError(entry, interaction.user.id);
    if (err) return eph(err);
    entry.usedBy = entry.usedBy || []; entry.usedBy.push(interaction.user.id);
    let note = '';
    if (entry.bucks) { await refund(ctx, rec, entry.bucks, 'black market activity code'); note = `+${entry.bucks} Swamp Bucks.`; }
    if (entry.productId && productById(entry.productId))
      note += ' ' + await deliver(ctx, productById(entry.productId), rec, interaction, interaction.member);
    recordHistory(rec, { type: 'redeem', productId: entry.productId || null, name: `Code ${code}`, price: 0 });
    ctx.store.save();
    return eph(`🏷️ Code redeemed! ${note} Balance **${rec.swampBucks || 0} SB**.`);
  }
  if (action === 'fliplighters') {
    return interaction.reply({ content: '🔥 **Lighter Collection** - flip a lighter:',
      components: flipRowsFor(lighterProducts()), ephemeral: true });
  }
  if (action === 'flip') {
    const side = parts[parts.length - 1] === 'back' ? 'back' : 'front';
    const product = productById(parts.slice(2, -1).join(':'));
    if (!product) return eph('That shelf moved - browse again.');
    return interaction.reply(previewPayload(product, rec, null, side));
  }
  if (action === 'view') {
    const product = productById(parts.slice(2).join(':'));
    if (!product) return eph('That featured drop rotated away - browse the market.');
    return interaction.reply(previewPayload(product, rec));
  }
  if (action === 'wish') {
    const pid = parts.slice(2).join(':');
    const i = m.wishlist.indexOf(pid);
    if (i >= 0) m.wishlist.splice(i, 1); else m.wishlist.push(pid);
    ctx.store.save();
    return eph(i >= 0 ? '💔 Removed from your wishlist.' : '❤️ On your wishlist - ❤️ Wishlist button shows it any time.');
  }
  if (action === 'buy' || action === 'giftbuy') {
    const giftToId = action === 'giftbuy' ? parts[parts.length - 1] : null;
    const pid = (giftToId ? parts.slice(2, -1) : parts.slice(2)).join(':');
    const product = productById(pid);
    if (!product) return eph('That shelf moved - browse again.');
    const r = await purchase(ctx, interaction, product, { giftToId });
    if (!r.ok) return eph(`🛒 ${r.reason}`);
    m.pendingGift = null; ctx.store.save();
    return interaction.reply({ content: `🛒 **${product.name}** - ${r.price} Swamp Bucks, sold.${giftToId ? ` Gifted to <@${giftToId}>.` : ''} ${r.note}\n💰 New balance: **${r.balance} Swamp Bucks**.`,
      components: flipRowsFor([product]), ephemeral: true });
  }
  return eph('The market hiccuped - try the storefront again.');
}

/** Staff: create a redeem code. /store code create|list (admin/mod). */
async function handleStoreCode(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin && !ctx.isMod) return eph('Staff only - codes are crown business.');
  const sub = interaction.options.getSubcommand();
  const s = stateOf(ctx);
  if (sub === 'code-list') {
    const activityCount = Object.values(s.codes).filter(e => e.source).length;
    const rows = Object.entries(s.codes).filter(([, e]) => !e.source).map(([code, e]) =>
      `\`${code}\` - ${e.bucks ? `${e.bucks} SB` : ''}${e.productId ? ` ${(productById(e.productId) || {}).name || e.productId}` : ''} · used ${(e.usedBy || []).length}${e.maxUses ? `/${e.maxUses}` : ''}`);
    return eph((rows.length ? '🏷️ **Staff redeem codes**\n' + rows.join('\n') : '🏷️ No staff codes yet - /store code-create makes one.')
      + `\n🏷️ Activity codes issued to members: **${activityCount}** (personal - never listed here).`);
  }
  const code = (interaction.options.getString('code') || '').trim().toUpperCase();
  const bucks = interaction.options.getInteger('bucks') || 0;
  const maxUses = interaction.options.getInteger('max-uses') || 0;
  if (!/^[A-Z0-9-]{3,40}$/.test(code)) return eph('Code must be 3-40 letters/numbers/dashes.');
  if (s.codes[code]) return eph('That code already exists.');
  if (bucks <= 0) return eph('Give the code a Bucks amount.');
  s.codes[code] = { bucks, maxUses: maxUses || null, usedBy: [], createdBy: interaction.user.id, at: Date.now() };
  ctx.store.save();
  return eph(`🏷️ Code \`${code}\` created: **${bucks} Swamp Bucks**${maxUses ? `, max ${maxUses} uses` : ', unlimited uses'}. Members redeem with 🏷️ Redeem Code on the storefront.`);
}

module.exports = {
  DEPARTMENTS, deptById, CATALOG, productById, byDept, CARD_PRICE, ROLE_PRICE, BOX_PRICE, ITEM_PRICE,
  DEAL_DISCOUNT, halifaxKey, dailyDeals, dealPriceFor, featured, newArrivals,
  ensureMarket, stateOf, recordHistory, ownedNote, deliver, purchase,
  MENU, panelPayload, postMarket, handleStorePanel, browsePayload, deptPayload,
  previewPayload, inventoryText, inventoryPayload, flipButton, flipRowsFor, organProducts, lighterProducts, flipProducts, handleMarketComponent, handleStoreCode,
};
