'use strict';
/**
 * THE SWAMP 18+ Rewards & Drops - Crocodile King collectible system.
 *
 * Everything lives inside THE SWAMP Discord: no Swampology integration,
 * no DMs ever, and the bot only ever posts in its set channels
 * (counting / rewards / announce / mod) or replies to a command.
 *
 * Systems: counting channel (extra Swamp Bucks + Voodoo VIP role),
 * Mystery Boxes (animated shake + firecracker reveal, Mystery Box
 * Holder role on win, one Swamp Queen + one Voodoo Doll card),
 * 13 Swamp Queens + 13 Voodoo Dolls collectible cards, personal
 * collection showcases with buttons, trading/gifting/wishlists,
 * daily/weekly rewards, community drops, Lucky & KB's Royal Booster
 * Vault, custom artwork/PFP/banner/sticker/emoji/voodoo-doll reward
 * requests, exclusive roles + achievement titles, temporary VIP
 * voice access, volunteer Swamp Hosts, weekly community events,
 * seasonal collections, staff admin, audit log and backup/restore.
 *
 * Art: assets/rewards/ holds the owner's sent artwork exactly as sent
 * (box designs, posters, showcase sheets) plus the 26 individual cards
 * cropped from the showcase sheets where a full card was not sent yet,
 * and reveal GIFs built from the sent stirring-box art (the uploaded
 * animation arrived as a single still frame).
 */
const fs = require('fs');
const path = require('path');
const {
  EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, PermissionFlagsBits, ChannelType,
} = require('discord.js');
const xpLib = require('./xp');
const questCards = require('./questcards');
const activityCodes = require('./activitycodes');
const loansLib = require('./loans');
const panelPost = require('./panelpost');

const ASSET_DIR = path.join(__dirname, '..', 'assets', 'rewards');
const asset = (...parts) => path.join(ASSET_DIR, ...parts);
const assetExists = (...parts) => { try { return fs.existsSync(asset(...parts)); } catch { return false; } };

/* ---------------- rarities (owner spec odds) ---------------- */
const RARITIES = [
  { id: 'common', name: 'Common', chance: 50, color: 0x8bc34a, emoji: '🟢' },
  { id: 'rare', name: 'Rare', chance: 30, color: 0x42a5f5, emoji: '🔵' },
  { id: 'epic', name: 'Epic', chance: 15, color: 0xab47bc, emoji: '🟣' },
  { id: 'legendary', name: 'Legendary', chance: 4, color: 0xffc107, emoji: '🟡' },
  { id: 'mythical', name: 'Mythical', chance: 1, color: 0xef5350, emoji: '🔴' },
];
const rarityById = (id) => RARITIES.find(r => r.id === id) || RARITIES[0];
const RARITY_RANK = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

/* ---------------- the 26 collectible cards ----------------
 * Names + rarities exactly as the owner's showcase sheets print them. */
const CARD_DEFS = [
  ['aria', 'Aria', 'common'], ['ivy', 'Ivy', 'common'],
  ['merf', 'Merf', 'common'], ['raven', 'Raven', 'common'],
  ['nyx', 'Nyx', 'rare'], ['ember', 'Ember', 'rare'],
  ['venom', 'Venom', 'rare'], ['yuki', 'Yuki', 'rare'],
  ['vexx', 'Vexx', 'epic'], ['hexx', 'Hexx', 'epic'],
  ['lilith', 'Lilith', 'epic'], ['kb', 'KB', 'legendary'],
  ['voodoll', 'Voodoll', 'mythical'],
];
const QUEENS = CARD_DEFS.map(([id, name, rarity]) => ({
  id: `queen-${id}`, key: id, kind: 'queen', name, rarity,
  file: `queens/${id}.jpg`, assetId: `SWAMP-QUEEN-${id.toUpperCase()}`,
}));
const DOLLS = CARD_DEFS.map(([id, name, rarity]) => ({
  id: `doll-${id}`, key: id, kind: 'doll', name: `${name} Doll`, rarity,
  file: `dolls/${id}.jpg`, assetId: `VOODOO-DOLL-${id.toUpperCase()}`,
}));
/* Men's collection + stickers (owner sheets 2026-12-15, cropped from
 * the showcase sheets). Rarities as printed; relic Glow Mushroom
 * Pendant / Dog Collar / Glass Torch and sticker rarities not printed
 * on every sheet are builder placeholders flagged to the owner. */
const KING_DEFS = [
  ['lucky', 'Lucky', 'legendary'], ['dillon', 'Dillon', 'rare'],
  ['zippo', 'Zippo', 'rare'], ['callmelabz', 'CallMeLabz', 'epic'],
  ['ratgod', 'RatGod', 'epic'], ['swamp-mascot-gator', 'Swamp Mascot Gator', 'mythical'],
  ['dillons-dog', "Dillon's Dog", 'legendary'], ['royal-crown', 'Royal Crown', 'rare'],
  ['swamp-controller', 'Swamp Controller', 'epic'], ['gator-crest', 'Gator Crest', 'rare'],
  ['voodoo-rabbit-chain', 'Voodoo Rabbit Chain', 'common'], ['glass-rig', 'Glass Rig', 'rare'],
  ['mystery-box', 'Mystery Box', 'epic'],
];
const MENDOLL_DEFS = [
  ['lucky-doll', 'Lucky Doll', 'legendary'], ['dillon-doll', 'Dillon Doll', 'rare'],
  ['zippo-doll', 'Zippo Doll', 'rare'], ['labz-doll', 'Labz Doll', 'epic'],
  ['ratgod-doll', 'RatGod Doll', 'epic'], ['gator-doll', 'Gator Doll', 'mythical'],
  ['dillons-dog-doll', "Dillon's Dog Doll", 'legendary'], ['voodoo-doll', 'Voodoo Doll', 'common'],
];
const RELIC_DEFS = [
  ['royal-crown', 'Royal Crown', 'rare'], ['swamp-controller', 'Swamp Controller', 'epic'],
  ['gator-crest', 'Gator Crest', 'rare'], ['voodoo-rabbit-chain', 'Voodoo Rabbit Chain', 'common'],
  ['glass-rig', 'Glass Rig', 'rare'], ['glow-mushroom-pendant', 'Glow Mushroom Pendant', 'rare'],
  ['glass-torch', 'Glass Torch', 'rare'], ['dog-collar', 'Dog Collar', 'common'],
  ['mystery-box', 'Mystery Box', 'epic'],
];
const STICKER_DEFS = [
  ['lucky', 'Lucky', 'legendary'], ['dillon', 'Dillon', 'rare'], ['zippo', 'Zippo', 'rare'],
  ['callmelabz', 'CallMeLabz', 'epic'], ['swamp-mascot-gator', 'Swamp Mascot Gator', 'mythical'],
  ['dillons-dog', "Dillon's Dog", 'legendary'], ['lucky-doll', 'Lucky Doll', 'legendary'],
  ['dillon-doll', 'Dillon Doll', 'rare'], ['zippo-doll', 'Zippo Doll', 'rare'],
  ['labz-doll', 'Labz Doll', 'epic'], ['ratgod-doll', 'RatGod Doll', 'epic'],
  ['gator-doll', 'Gator Doll', 'mythical'], ['dog-doll', 'Dog Doll', 'legendary'],
  ['voodoo-doll', 'Voodoo Doll', 'common'], ['royal-crown', 'Royal Crown', 'rare'],
  ['swamp-controller', 'Swamp Controller', 'epic'], ['gator-crest', 'Gator Crest', 'rare'],
  ['glass-rig', 'Glass Rig', 'rare'], ['glass-torch', 'Glass Torch', 'rare'],
  ['glow-mushroom', 'Glow Mushroom', 'rare'], ['voodoo-bunny', 'Voodoo Bunny', 'common'],
  ['mystery-box', 'Mystery Box', 'epic'], ['bud', 'Bud', 'epic'],
  ['leaf', 'Leaf', 'common'], ['paw', 'Paw', 'common'], ['gator-eye', 'Gator Eye', 'epic'],
  ['swamp-18', 'Swamp 18+', 'rare'], ['swamp-kings', 'Swamp Kings', 'epic'],
  ['swamp-relics', 'Swamp Relics', 'epic'],
  // Swamp Queens sticker collection (owner sheet 2026-12-15); rarities
  // mirror queen cards, Blonde/Ginger unprinted = rare placeholder.
  ['queen-raven', 'Raven Queen Sticker', 'common'], ['queen-lilith', 'Lilith Queen Sticker', 'epic'],
  ['queen-venom', 'Venom Queen Sticker', 'rare'], ['queen-ember', 'Ember Queen Sticker', 'rare'],
  ['queen-ivy', 'Ivy Queen Sticker', 'common'], ['queen-nyx', 'Nyx Queen Sticker', 'rare'],
  ['queen-blonde', 'Blonde Queen Sticker', 'rare'], ['queen-ginger', 'Ginger Queen Sticker', 'rare'],
];
const mkCards = (defs, kind, dir, prefix) => defs.map(([id, name, rarity]) => ({
  id: `${kind}-${id}`, key: id, kind, name, rarity,
  file: `${dir}/${id}.jpg`, assetId: `${prefix}-${id.toUpperCase()}`,
}));
const KINGS = mkCards(KING_DEFS, 'king', 'kings', 'SWAMP-KING');
const MENDOLLS = mkCards(MENDOLL_DEFS, 'mendoll', 'mendolls', 'MEN-DOLL');
const RELICS = mkCards(RELIC_DEFS, 'relic', 'relics', 'SWAMP-RELIC');
const STICKERS = mkCards(STICKER_DEFS, 'sticker', 'stickers', 'SWAMP-STICKER');
/* Exclusive clan collectibles (owner screenshots 2026-12-15). Won via
 * Clan Rivalries games/boxes only - NOT regular mystery boxes. */
const CLAN_DEFS = [
  ['royal-hatchling', 'Royal Hatchling', 'epic'], ['cypress-hatchling', 'Cypress Hatchling', 'epic'],
  ['glowshroom-hatchling', 'Glowshroom Hatchling', 'epic'], ['royal-curse-doll', 'Royal Curse Doll', 'rare'],
  ['root-rot-doll', 'Root Rot Doll', 'rare'], ['sporehead-doll', 'Sporehead Doll', 'rare'],
  ['royal-mystery-box', 'Royal Mystery Box', 'legendary'], ['cypress-mystery-box', 'Cypress Mystery Box', 'legendary'],
  ['glowshroom-mystery-box', 'Glowshroom Mystery Box', 'legendary'],
];
const CLAN_CARDS = mkCards(CLAN_DEFS, 'clan', 'clan', 'SWAMP-CLAN');
/* Swamp Organs Collection (owner card 2026-12-17). Kept OUT of
 * COLLECTIONS/ALL_CARDS on purpose: the 102-collectible denominator
 * and every member's completion percent stay exactly as they were.
 * Organs live in their own bag (u.organs), sold in the Black Market
 * Collectible Vault, duplicates count. */
const ORGANS = [{
  id: 'organ-mireheart', key: 'mireheart', kind: 'organ', name: 'THE MIREHEART',
  collection: 'Swamp Organs Collection', rarity: 'legendary', powerXp: 850,
  lore: 'Buried beneath the oldest cypress, this living heart pumps luminous sap through the roots. The bayou glows with every beat.',
  superpower: { name: 'BLACKWATER PULSE',
    desc: 'One beat sends violet ripples across the marsh, revealing every hidden creature the water touches.' },
  file: 'organs/mireheart-front.jpg', backFile: 'organs/mireheart-back.jpg',
  sheetFile: 'organs/mireheart-sheet.jpg', assetId: 'SWAMP-ORGAN-MIREHEART', flipName: 'Mireheart',
}, {
  id: 'organ-cypress-bellows', key: 'cypress-bellows', kind: 'organ', name: 'Cypress Bellows',
  collection: 'Swamp Organs Collection', rarity: 'legendary', organType: 'LUNGS',
  lore: 'They breathe mist across the marsh.', hp: 32, attack: 7, level: 1, xp: '0/100',
  special: { name: 'Fog Veil', charge: 3, desc: 'Deal 6 damage. Block 3 damage this round.' },
  file: 'organs/cypress-bellows-front.jpg', backFile: 'organs/cypress-bellows-back.jpg',
  sheetFile: 'organs/cypress-bellows-sheet.jpg', assetId: 'SWAMP-ORGAN-CYPRESS-BELLOWS',
}, {
  id: 'organ-blackwater-kidney', key: 'blackwater-kidney', kind: 'organ', name: 'Blackwater Kidney',
  collection: 'Swamp Organs Collection', rarity: 'legendary', organType: 'KIDNEY',
  lore: 'It sifts stray heartbeats from the silt.', hp: 34, attack: 7, level: 1, xp: '0/100',
  special: { name: 'Marsh Siphon', charge: 3, desc: 'Deal 6 damage. Heal for damage dealt.' },
  file: 'organs/blackwater-kidney-front.jpg', backFile: 'organs/blackwater-kidney-back.jpg',
  sheetFile: 'organs/blackwater-kidney-sheet.jpg', assetId: 'SWAMP-ORGAN-BLACKWATER-KIDNEY',
}, {
  id: 'organ-moonshine-filter', key: 'moonshine-filter', kind: 'organ', name: 'Moonshine Filter',
  collection: 'Swamp Organs Collection', rarity: 'legendary', organType: 'LIVER',
  lore: 'It drinks the poison from the blackwater.', hp: 38, attack: 6, level: 1, xp: '0/100',
  special: { name: 'Bitter Cure', charge: 3, desc: 'Heal 8 HP and clear one lingering effect.' },
  file: 'organs/moonshine-filter-front.jpg', backFile: 'organs/moonshine-filter-back.jpg',
  sheetFile: 'organs/moonshine-filter-sheet.jpg', assetId: 'SWAMP-ORGAN-MOONSHINE-FILTER',
}, {
  id: 'organ-glowshroom-cortex', key: 'glowshroom-cortex', kind: 'organ', name: 'Glowshroom Cortex',
  collection: 'Swamp Organs Collection', rarity: 'legendary', organType: 'BRAIN',
  lore: 'Its buried thoughts light the mushroom rings.', hp: 30, attack: 8, level: 1, xp: '0/100',
  special: { name: 'Spore Shock', charge: 3, desc: 'Deal 7 damage and drain 1 charge.' },
  file: 'organs/glowshroom-cortex-front.jpg', backFile: 'organs/glowshroom-cortex-back.jpg',
  sheetFile: 'organs/glowshroom-cortex-sheet.jpg', assetId: 'SWAMP-ORGAN-GLOWSHROOM-CORTEX',
}];
const organById = (id) => ORGANS.find(o => o.id === id || o.key === id) || null;
/* Lighter Collection (owner art 2026-12-17), made like the women's
 * (queens) collection. Kept OUT of COLLECTIONS/ALL_CARDS on purpose:
 * the 102 denominator + completion percents stay exactly as they were.
 * Own bag (u.rewards.lighters), duplicates count, NOT in mystery boxes.
 * 001-003 have real printed backs; 004-006 singles have no back art
 * sent, so their back file IS the exact sent front art (flip shows the
 * sent lighter, never a drawn card). Rarity legendary = 1200 SB tier. */
const LIGHTER_DEFS = [
  ['mire-king', 'Mire King', 'SW \u2022 001 / 003'],
  ['glowshroom', 'Glowshroom', 'SW \u2022 002 / 003'],
  ['hex-stitch', 'Hex Stitch', 'SW \u2022 003 / 003'],
  ['what-you-doin', 'What You Doin?', 'SW-004'],
  ['voodoo-rabbit', 'Voodoo Rabbit', 'SW-005'],
  ['swamp-queens', 'Swamp Queens', 'SW-006'],
];
const LIGHTERS = LIGHTER_DEFS.map(([key, name, number]) => ({
  id: `lighter-${key}`, key, kind: 'lighter', name, number,
  collection: 'Lighter Collection', rarity: 'legendary',
  file: `lighters/${key}-front.jpg`, backFile: `lighters/${key}-back.jpg`,
  assetId: `SWAMP-LIGHTER-${key.toUpperCase()}`,
}));
const lighterById = (id) => LIGHTERS.find(l => l.id === id || l.key === id) || null;
const COLLECTIONS = {
  queen: { cards: QUEENS, bag: 'queens', title: 'Swamp Queens', emoji: '👑', poster: 'posters/swamp-queens-showcase.jpg', opt: 'queen' },
  doll: { cards: DOLLS, bag: 'dolls', title: 'Voodoo Dolls', emoji: '🪡', poster: 'posters/voodoo-dolls-showcase.jpg', opt: 'doll' },
  king: { cards: KINGS, bag: 'kings', title: 'Swamp Kings', emoji: '🤴', poster: 'posters/swamp-kings-showcase.jpg', opt: 'king' },
  mendoll: { cards: MENDOLLS, bag: 'mendolls', title: "Men's Voodoo Dolls", emoji: '🧸', poster: 'posters/men-voodoo-dolls-showcase.jpg', opt: 'doll' },
  relic: { cards: RELICS, bag: 'relics', title: 'Swamp Relics', emoji: '🏺', poster: 'posters/swamp-relics-showcase.jpg', opt: 'relic' },
  sticker: { cards: STICKERS, bag: 'stickerCards', title: "Men's Stickers", emoji: '🏷️', poster: 'posters/men-stickers-sheet-4.jpg', opt: 'sticker' },
  clan: { cards: CLAN_CARDS, bag: 'clanCards', title: 'Clan Collectibles', emoji: '🐊', poster: 'clan/royal-hatchling.jpg', opt: 'clan' },
};
const ALL_CARDS = Object.values(COLLECTIONS).flatMap(c => c.cards);
const cardById = (id) => ALL_CARDS.find(c => c.id === id) || null;
function findCard(kind, query) {
  if (!query) return null;
  const raw = String(query).trim().toLowerCase();
  const q = raw.replace(/[\s_]+/g, '-').replace(/'/g, '');
  const pool = kind && COLLECTIONS[kind] ? COLLECTIONS[kind].cards : ALL_CARDS;
  return pool.find(c => c.key === q || c.id === q || c.name.toLowerCase() === raw
    || c.key === q.replace(/-doll$/, '') || `${c.key}-doll` === q) || null;
}

/* ---------------- mystery box designs (owner art) ---------------- */
const BOX_DESIGNS = [
  { id: 'stirring', name: 'Mystery Box', file: 'boxes/mystery-box-stirring.jpg', gif: 'boxes/mystery-box-stirring.gif', seasonal: null },
  { id: 'royal', name: 'Royal Mystery Box', file: 'boxes/mystery-box-royal.jpg', seasonal: null },
  { id: 'bayou', name: 'Bayou Mystery Box', file: 'boxes/mystery-box-bayou.jpg', seasonal: null },
  { id: 'rewards', name: 'Rewards Collection Mystery Box', file: 'boxes/mystery-box-rewards.jpg', seasonal: null },
  { id: 'card', name: 'Mystery Box Collection Card', file: 'boxes/mystery-box-card.jpg', seasonal: null },
  { id: 'christmas', name: 'Christmas Mystery Box', file: 'boxes/mystery-box-christmas.jpg', seasonal: 'christmas' },
];
const boxById = (id) => BOX_DESIGNS.find(b => b.id === id) || BOX_DESIGNS[0];

/* ---------------- exclusive roles ----------------
 * The owner makes these roles in the server; the bot adopts them by
 * exact name (/rewardadmin setup) or by /setup panel picks and hands
 * them out. The bot never creates reward roles on its own.
 * Sources: owner list (Voodoo VIP, Bayou Legend, Midnight Legend,
 * Cursed Collector, Golden Gingerbread, Event Champion, Frostbite
 * Gator, Swamp Host) + missing ones from the spec/art (Swamp Royalty,
 * Mystery Box Holder, Midnight Royalty, Master Collector, Voodoo
 * Master, Mythical Collector, VIP Access). */
const REWARD_ROLES = [
  { key: 'voodoo-vip', name: 'Voodoo VIP', emoji: '🪡', color: 0xd81b60, how: 'Count correctly in the counting channel (also a special reward)' },
  { key: 'bayou-legend', name: 'Bayou Legend', emoji: '🐊', color: 0x2e7d32, how: 'Community achievement' },
  { key: 'midnight-legend', name: 'Midnight Legend', emoji: '🌙', color: 0x3949ab, how: 'Owner list role' },
  { key: 'midnight-royalty', name: 'Midnight Royalty', emoji: '🌙', color: 0x5e35b1, how: 'Rare mystery drop' },
  { key: 'cursed-collector', name: 'Cursed Collector', emoji: '🃏', color: 0x8e24aa, how: 'Collectible series achievement' },
  { key: 'golden-gingerbread', name: 'Golden Gingerbread', emoji: '🍪', color: 0xfb8c00, how: 'Seasonal mystery drop' },
  { key: 'event-champion', name: 'Event Champion', emoji: '🏆', color: 0xc62828, how: 'Win community events' },
  { key: 'frostbite-gator', name: 'Frostbite Gator', emoji: '❄️', color: 0x4fc3f7, how: 'Christmas limited edition' },
  { key: 'swamp-host', name: 'Swamp Host', emoji: '🎙️', color: 0x7b1fa2, how: 'Approved volunteer event host' },
  { key: 'swamp-royalty', name: 'Swamp Royalty', emoji: '👑', color: 0xf1c40f, how: 'Server boosters' },
  { key: 'mystery-box', name: 'Mystery Box Holder', emoji: '🎁', color: 0xab47bc, how: 'Win a Mystery Box - granted the second you win it' },
  { key: 'master-collector', name: 'Master Collector', emoji: '💎', color: 0x26c6da, how: 'Complete a full 13-card collection' },
  { key: 'voodoo-master', name: 'Voodoo Master', emoji: '🔮', color: 0x6a1b9a, how: 'Complete the Voodoo Dolls collection' },
  { key: 'mythical-collector', name: 'Mythical Collector', emoji: '🔥', color: 0xef5350, how: 'Own a Mythical card' },
  { key: 'vip-access', name: 'VIP Access', emoji: '👑', color: 0xffd54f, how: 'Temporary VIP voice channel access (expires)' },
];
const roleDefByKey = (key) => REWARD_ROLES.find(r => r.key === key) || null;

/* Achievement titles (the art's exclusive titles + collector titles).
 * Owning the title is what /titles equip + /roles redeem check. */
const ACHIEVEMENTS = [
  { key: 'swamp-royalty', title: 'Swamp Royalty', how: 'Boost THE SWAMP' },
  { key: 'swamp-host', title: 'Swamp Host', how: 'Host an approved community event' },
  { key: 'voodoo-vip', title: 'Voodoo VIP', how: 'Count correctly in the counting channel' },
  { key: 'bayou-legend', title: 'Bayou Legend', how: 'Reach 500 correct counts' },
  { key: 'midnight-legend', title: 'Midnight Legend', how: 'Claim a reward between midnight and 4am Atlantic' },
  { key: 'midnight-royalty', title: 'Midnight Royalty', how: 'Win a Rare-or-better card from a mystery drop' },
  { key: 'frostbite-gator', title: 'Frostbite Gator', how: 'Win a Christmas mystery box' },
  { key: 'cursed-collector', title: 'Cursed Collector', how: 'Own 13 different collectible cards' },
  { key: 'golden-gingerbread', title: 'Golden Gingerbread', how: 'Win a seasonal mystery box' },
  { key: 'event-champion', title: 'Event Champion', how: 'Check in at 10 community events' },
  { key: 'mystery-box', title: 'Mystery Box Holder', how: 'Win your first Mystery Box' },
  { key: 'master-collector', title: 'Master Collector', how: 'Complete a full 13-card collection' },
  { key: 'voodoo-master', title: 'Voodoo Master', how: 'Complete the Voodoo Dolls collection' },
  { key: 'mythical-collector', title: 'Mythical Collector', how: 'Own a Mythical card' },
];

/* Reward items members can hold and redeem. Granted by drops, boxes,
 * booster vault, events and staff. Custom-art items become a request
 * staff fulfil; the member keeps the finished file in their collection. */
const REWARD_ITEMS = [
  { id: 'vip-24h', name: 'VIP Access - 24 hours', kind: 'vip', hours: 24 },
  { id: 'vip-72h', name: 'VIP Access - 72 hours', kind: 'vip', hours: 72 },
  { id: 'vip-7d', name: 'VIP Access - 7 days', kind: 'vip', hours: 24 * 7 },
  { id: 'vip-30d', name: 'VIP Access - 30 days', kind: 'vip', hours: 24 * 30 },
  { id: 'custom-role-colour', name: 'Custom Role Colour', kind: 'colour' },
  { id: 'custom-pfp', name: 'Custom Profile Picture', kind: 'request', requestKind: 'pfp' },
  { id: 'animated-pfp', name: 'Animated Profile Picture', kind: 'request', requestKind: 'animated-pfp' },
  { id: 'custom-banner', name: 'Custom Discord Banner', kind: 'request', requestKind: 'banner' },
  { id: 'animated-banner', name: 'Animated Banner', kind: 'request', requestKind: 'animated-banner' },
  { id: 'custom-sticker', name: 'Custom Sticker', kind: 'request', requestKind: 'sticker' },
  { id: 'custom-emoji', name: 'Custom Emoji', kind: 'request', requestKind: 'emoji' },
  { id: 'custom-voodoo-doll', name: 'Custom Voodoo Doll Character', kind: 'request', requestKind: 'customdoll' },
  { id: 'exclusive-artwork', name: 'Exclusive Collectible Artwork', kind: 'request', requestKind: 'artwork' },
];
const itemById = (id) => REWARD_ITEMS.find(i => i.id === id) || null;

/* Weekly community calendar (owner spec, Atlantic time). */
const WEEKLY_EVENTS = [
  { day: 1, name: 'Munchies Monday', time: '8 PM', emoji: '🍕' },
  { day: 2, name: 'Tipsy Tuesday', time: '8 PM', emoji: '🍹' },
  { day: 3, name: 'Wicked Weed Wednesday', time: '8 PM', emoji: '🌿' },
  { day: 4, name: 'Thirsty Thursday', time: '8 PM', emoji: '🍻' },
  { day: 5, name: 'Freaky Friday House Party', time: '9 PM', emoji: '🎉' },
  { day: 6, name: 'Saturday Night Gaming & Chaos', time: '9 PM', emoji: '🎮' },
  { day: 0, name: 'Sunday Smoke & Social', time: '8 PM', emoji: '🐊' },
];
const EVENT_HOSTS_FACES = ['Raven', 'Lilith', 'Venom', 'Ember'];
const SEASONAL_COLLECTIONS = [
  "Lucky's Grinch Voodoo Collection", "KB's Cursed Christmas Bunnies",
  "Dillon's Gingerbread Collection", "Raven's Midnight Relics",
  "Lilith's Cursed Ornaments", "Venom's Toxic Candy Canes",
  "Ember's Christmas Inferno", 'Swamp Santa Crocodiles',
  'Golden Gingerbread Voodoo Dolls', 'Animated Christmas Nameplates',
  'Personalized Stockings',
];

/* ---------------- stored state ---------------- */
function blankRewardsState() {
  return {
    counting: {
      current: 0, lastUserId: null, lastAt: 0, totalCorrect: 0, lastMessageId: null,
      highest: 0, bucksPerCount: 2, milestoneEvery: 100, milestoneBucks: 50,
    },
    drops: [],        // {id,kind,reward,stock,claimedBy:[],startsAt,endsAt,channelId,messageId,createdBy,ended}
    boxSpawns: [],    // {id,design,stock,claimedBy:[],channelId,messageId,createdBy,endsAt,ended,seasonal}
    trades: [],       // {id,fromId,toId,offerItem,wantItem,status,createdAt}
    wishlists: {},    // userId -> [cardId]
    events: [],       // custom events {id,name,when,hostId,joins:[],checkins:[],rewardClaimed:[]}
    hostApps: [],     // {userId,status,at,note}
    hostVolunteers: [], // {userId,eventName,at,done}
    suggestions: [],  // {id,userId,text,votes:[],at}
    requests: [],     // custom art requests {id,userId,kind,details,status,at,fileUrl}
    customAssets: [], // staff-uploaded collectibles {id,name,kind,rarity,url,season}
    showcase: {},     // {channelId, queensMessageId, dollsMessageId}
    audit: [],        // {at,actor,action,detail}
    counters: {},     // id sequences
    odds: null,       // admin-configured rarity odds override {common:50,...}
    boxStock: {},     // limited edition design stock {designId: remaining}
    dropSchedule: [], // {id,kind,reward,stock,at,channelId,done}
    boxSchedule: [],  // {id,design,stock,at,channelId,done}
  };
}
function blankUserRewards() {
  return {
    queens: {}, dolls: {}, kings: {}, mendolls: {}, relics: {}, stickerCards: {}, clanCards: {}, organs: {}, lighters: {},
    boxes: {}, boxHistory: [], favourites: {}, carouselMuted: false,
    items: {}, artwork: {}, stickers: {}, emojis: {}, customDolls: [],
    favouriteQueen: null, favouriteDoll: null,
    collectionPublic: true, notifications: true,
    lastWeeklyKey: null, lastBoosterClaimKey: null, lastBoosterBoxKey: null,
    boosterSince: null, vipUntil: 0, vipHistory: [],
    counts: 0, highestCount: 0, countingBucks: 0,
    tradesDone: 0, giftsGiven: 0, eventsAttended: 0, hostCount: 0,
    dropsWon: 0, boxesWon: 0, rolesOwned: [], rolesAnnounced: [], colourRoleId: null, colourHex: null,
    rewardHistory: [], seasonal: {},
  };
}
function ensureRewardsState(storeData) {
  if (!storeData.rewards || typeof storeData.rewards !== 'object') storeData.rewards = blankRewardsState();
  const s = storeData.rewards;
  const blank = blankRewardsState();
  for (const k of Object.keys(blank)) if (s[k] === undefined) s[k] = blank[k];
  s.counting = Object.assign(blankRewardsState().counting, s.counting || {});
  return s;
}
function ensureUserRewards(rec) {
  if (!rec.rewards || typeof rec.rewards !== 'object') rec.rewards = blankUserRewards();
  const u = rec.rewards;
  const blank = blankUserRewards();
  for (const k of Object.keys(blank)) if (u[k] === undefined) u[k] = blank[k];
  return u;
}
function nextId(state, kind) {
  state.counters[kind] = (state.counters[kind] || 0) + 1;
  return `${kind}-${state.counters[kind]}`;
}
function audit(state, actor, action, detail) {
  state.audit.push({ at: Date.now(), actor: String(actor || 'bot'), action, detail: String(detail || '').slice(0, 300) });
  if (state.audit.length > 500) state.audit.splice(0, state.audit.length - 500);
}

/* ---------------- pure helpers ---------------- */
function oddsFor(state) {
  const o = (state && state.odds) || {};
  return RARITIES.map(r => ({ ...r, chance: typeof o[r.id] === 'number' ? o[r.id] : r.chance }));
}
function rollRarity(state, rng = Math.random) {
  const odds = oddsFor(state);
  const total = odds.reduce((a, r) => a + r.chance, 0) || 100;
  let roll = rng() * total;
  for (const r of odds) { roll -= r.chance; if (roll < 0) return r.id; }
  return odds[odds.length - 1].id;
}
/** One card of a kind: rarity rolled on the spec odds, then a random
 *  card of that rarity. Each card is selected independently. */
function rollCard(kind, state, rng = Math.random) {
  const pool = (COLLECTIONS[kind] || COLLECTIONS.queen).cards;
  const rarity = rollRarity(state, rng);
  const ofRarity = pool.filter(c => c.rarity === rarity);
  const pickFrom = ofRarity.length ? ofRarity : pool;
  return pickFrom[Math.floor(rng() * pickFrom.length)];
}
function bagOf(u, card) {
  const bagName = card.kind === 'organ' ? 'organs' : card.kind === 'lighter' ? 'lighters' : (COLLECTIONS[card.kind] || {}).bag || 'queens';
  if (!u[bagName]) u[bagName] = {};
  return u[bagName];
}
function ownedCount(u, card) { return bagOf(u, card)[card.key] || 0; }
function collectionStats(u) {
  const per = {};
  for (const [kind, col] of Object.entries(COLLECTIONS)) {
    per[kind] = col.cards.filter(c => ownedCount(u, c) > 0).length;
  }
  const boxes = Object.values(u.boxes || {}).reduce((a, n) => a + n, 0);
  const boxDesigns = BOX_DESIGNS.filter(b => (u.boxes[b.id] || 0) > 0).length;
  const total = Object.values(per).reduce((a, n) => a + n, 0);
  const totalPossible = ALL_CARDS.length;
  return {
    queens: per.queen, dolls: per.doll, kings: per.king, mendolls: per.mendoll,
    relics: per.relic, stickers: per.sticker, clan: per.clan, per, boxes, boxDesigns,
    organs: ORGANS.filter(o => ownedCount(u, o) > 0).length,
    organCopies: ORGANS.reduce((a, o) => a + ownedCount(u, o), 0),
    lighters: LIGHTERS.filter(l => ownedCount(u, l) > 0).length,
    lighterCopies: LIGHTERS.reduce((a, l) => a + ownedCount(u, l), 0),
    total, totalPossible,
    percent: Math.round((total / totalPossible) * 100),
    duplicates: ALL_CARDS.reduce((a, c) => a + Math.max(0, ownedCount(u, c) - 1), 0),
  };
}
function grantCard(u, card) {
  const bag = bagOf(u, card);
  bag[card.key] = (bag[card.key] || 0) + 1;
  return bag[card.key];
}
/** Grant a Swamp Organ (duplicates count, returns new copy count). */
function grantOrgan(u, organ) { return grantCard(u, organ); }
/** Grant a Lighter (duplicates count, returns new copy count). */
function grantLighter(u, lighter) { return grantCard(u, lighter); }
function takeCard(u, card) {
  const bag = bagOf(u, card);
  if ((bag[card.key] || 0) < 1) return false;
  bag[card.key] -= 1;
  if (bag[card.key] <= 0) delete bag[card.key];
  return true;
}
/** Parse a trade/gift/wishlist item string: queen:kb, doll:nyx,
 *  box:royal, or a bare card name. Returns {type, card|box, label}. */
function parseItemRef(text) {
  if (!text) return null;
  const t = String(text).trim().toLowerCase();
  const m = t.match(/^(queen|queens|doll|dolls|king|kings|mendoll|mendolls|relic|relics|sticker|stickers|box)[:\s]+(.+)$/);
  if (m) {
    if (m[1] === 'box') {
      const box = BOX_DESIGNS.find(b => b.id === m[2] || b.name.toLowerCase() === m[2]);
      return box ? { type: 'box', box, label: box.name } : null;
    }
    const card = findCard(m[1].replace(/s$/, ''), m[2]);
    return card ? { type: 'card', card, label: card.name } : null;
  }
  const card = findCard(null, t);
  return card ? { type: 'card', card, label: card.name } : null;
}
function ownsItemRef(u, ref) {
  if (!ref) return false;
  if (ref.type === 'box') return (u.boxes[ref.box.id] || 0) > 0;
  return ownedCount(u, ref.card) > 0;
}
function moveItemRef(fromU, toU, ref) {
  if (!ownsItemRef(fromU, ref)) return false;
  if (ref.type === 'box') {
    fromU.boxes[ref.box.id] -= 1;
    if (fromU.boxes[ref.box.id] <= 0) delete fromU.boxes[ref.box.id];
    toU.boxes[ref.box.id] = (toU.boxes[ref.box.id] || 0) + 1;
  } else {
    takeCard(fromU, ref.card);
    grantCard(toU, ref.card);
  }
  return true;
}
function weekKeyInHalifax(date = new Date(), tz = 'America/Halifax') {
  // ISO week key from the Halifax calendar date.
  const key = xpLib.dateKeyInHalifax(date, tz); // YYYY-MM-DD
  const [y, mo, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
function halifaxHour(date = new Date(), tz = 'America/Halifax') {
  try {
    return Number(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hour: 'numeric', hour12: false }).format(date)) % 24;
  } catch { return date.getHours(); }
}
function halifaxWeekday(date = new Date(), tz = 'America/Halifax') {
  try {
    const name = new Intl.DateTimeFormat('en-CA', { timeZone: tz, weekday: 'short' }).format(date);
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
  } catch { return date.getDay(); }
}

/* ---------------- presentation helpers ---------------- */
const SWAMP_PURPLE = 0x7b1fa2;
function embed(title, description, color = SWAMP_PURPLE) {
  return new EmbedBuilder().setTitle(title).setDescription(description).setColor(color)
    .setFooter({ text: 'THE SWAMP 18+ • Crocodile Bot Rewards' });
}
function attach(rel, name) {
  if (!assetExists(rel)) return null;
  return new AttachmentBuilder(asset(rel), { name: name || path.basename(rel) });
}
function cardLine(card, owned) {
  const r = rarityById(card.rarity);
  return `${owned > 0 ? '✅' : '🔒'} ${r.emoji} **${card.name}** - ${r.name}${owned > 1 ? ` ×${owned}` : ''}`;
}
function organDetailLines(organ) {
  if (!organ) return [];
  const lines = [];
  if (organ.organType) lines.push(`**Organ:** ${organ.organType}`);
  if (organ.powerXp) lines.push(`**Power XP:** ${organ.powerXp}`);
  if (organ.hp !== undefined) lines.push(`**HP ${organ.hp} · ATTACK ${organ.attack}**`);
  if (organ.level !== undefined) lines.push(`**LEVEL ${organ.level} · XP ${organ.xp}**`);
  if (organ.lore) lines.push(`*Organ Lore:* ${organ.lore}`);
  if (organ.superpower) lines.push(`**Superpower - ${organ.superpower.name}:** ${organ.superpower.desc}`);
  if (organ.special) lines.push(`**SPECIAL • ${organ.special.charge} CHARGE - ${organ.special.name}:** ${organ.special.desc}`);
  return lines;
}
function lighterDetailLines(lighter) {
  if (!lighter) return [];
  return [`**Number:** ${lighter.number}`, `**Collection:** ${lighter.collection}`];
}
function cardEmbed(card, owned, side = 'front') {
  const r = rarityById(card.rarity);
  const isOrgan = card.kind === 'organ';
  const isLighter = card.kind === 'lighter';
  const col = isOrgan ? { emoji: '🫀', title: card.collection }
    : isLighter ? { emoji: '🔥', title: card.collection }
    : COLLECTIONS[card.kind] || COLLECTIONS.queen;
  const rel = side === 'back' && card.backFile ? card.backFile : card.file;
  const e = embed(
    `${col.emoji} ${card.name}${side === 'back' && card.backFile ? ' (back)' : ''}`,
    [`**Collection:** ${col.title}`,
     ...(isOrgan ? organDetailLines(card)
       : isLighter ? [...lighterDetailLines(card), `**Rarity:** ${r.emoji} ${r.name}`]
       : [`**Rarity:** ${r.emoji} ${r.name} (${r.chance}% drop chance)`]),
     `**Asset ID:** \`${card.assetId}\``,
     owned > 0 ? `**In your collection:** ${owned}`
       : (isOrgan || isLighter) ? '**Locked** - buy it in the Black Market Collectible Vault.'
       : '**Locked** - win this card from a Mystery Box.'].join('\n'),
    r.color);
  const file = attach(rel);
  if (file) e.setImage(`attachment://${path.basename(rel)}`);
  return { embeds: [e], files: file ? [file] : [], ...(isOrgan ? { components: [organFlipRow(card, side)] } : isLighter ? { components: [lighterFlipRow(card, side)] } : {}) };
}
function organFlipButton(organ, side = 'front') {
  const labelName = organ.flipName || organ.name;
  return new ButtonBuilder()
    .setCustomId(`bm:flip:organ:${organ.key}:${side === 'back' ? 'front' : 'back'}`)
    .setLabel(`🔄 Flip ${labelName} to ${side === 'back' ? 'Front' : 'Back'}`.slice(0, 80))
    .setStyle(ButtonStyle.Primary);
}
/** organFlipRow() = one flip button for EVERY organ (generic surfaces);
 *  organFlipRow(organ, side) = that card's flip (specific surfaces). */
function organFlipRow(organOrSide = 'front', side = 'front') {
  if (organOrSide && typeof organOrSide === 'object')
    return new ActionRowBuilder().addComponents(organFlipButton(organOrSide, side));
  return new ActionRowBuilder().addComponents(
    ORGANS.slice(0, 5).map(o => organFlipButton(o, organOrSide)));
}
function lighterFlipButton(lighter, side = 'front') {
  return new ButtonBuilder()
    .setCustomId(`bm:flip:lighter:${lighter.key}:${side === 'back' ? 'front' : 'back'}`)
    .setLabel(`🔄 Flip ${lighter.name} to ${side === 'back' ? 'Front' : 'Back'}`.slice(0, 80))
    .setStyle(ButtonStyle.Primary);
}
/** lighterFlipRow() = flip buttons for EVERY lighter (2 rows of <=5,
 *  generic surfaces); lighterFlipRow(lighter, side) = that card's flip. */
function lighterFlipRows(lighterOrSide = 'front', side = 'front') {
  if (lighterOrSide && typeof lighterOrSide === 'object')
    return [new ActionRowBuilder().addComponents(lighterFlipButton(lighterOrSide, side))];
  const rows = [];
  for (let i = 0; i < LIGHTERS.length; i += 5)
    rows.push(new ActionRowBuilder().addComponents(
      LIGHTERS.slice(i, i + 5).map(l => lighterFlipButton(l, lighterOrSide))));
  return rows;
}
function lighterFlipRow(lighter, side = 'front') {
  return lighterFlipRows(lighter, side)[0];
}
function collectionButtons() {
  const btn = (id, label) => new ButtonBuilder().setCustomId(`rewards:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary);
  return [
    new ActionRowBuilder().addComponents(
      btn('queens', '👑 Swamp Queens'), btn('dolls', '🪡 Voodoo Dolls'),
      btn('boxes', '🎁 Mystery Boxes'), btn('missing', '🔒 Missing Cards')),
    new ActionRowBuilder().addComponents(
      btn('rare', '💎 Rare Collectibles'), btn('trade', '🔄 Trade Cards'),
      btn('leaderboard', '🏆 Collection Leaderboard'), btn('savecards', '📥 Save Individual Cards')),
  ];
}
function claimButton(kind, id, label) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`rewards:${kind}:${id}`).setLabel(label).setStyle(ButtonStyle.Success))];
}
async function reply(interaction, payload) {
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}
const eph = (content) => ({ content, ephemeral: true });

/* ---------------- context accessors ---------------- */
function stateOf(ctx) { return ensureRewardsState(ctx.store.data); }
function recOf(ctx, userId) { const rec = ctx.store.user(userId); ensureUserRewards(rec); return rec; }
function save(ctx) { ctx.store.save(); }
function rewardRoleId(ctx, key) {
  const map = (ctx.config && ctx.config.rewardRoleIds) || {};
  return map[key] || null;
}
async function grantRewardRole(ctx, guild, member, key) {
  const def = roleDefByKey(key);
  if (!def || !guild || !member) return false;
  const rec = recOf(ctx, member.id);
  const u = ensureUserRewards(rec);
  if (!u.rolesOwned.includes(key)) u.rolesOwned.push(key);
  let roleId = rewardRoleId(ctx, key);
  if (!roleId && guild.roles && guild.roles.cache) {
    // Role exists in the server by exact name but was never wired:
    // adopt it on the spot so the grant actually lands.
    const found = guild.roles.cache.find(r => r.name === def.name);
    if (found) {
      roleId = found.id;
      if (ctx.config) {
        ctx.config.rewardRoleIds = { ...(ctx.config.rewardRoleIds || {}), [key]: roleId };
        if (ctx.store && ctx.store.setConfig) ctx.store.setConfig({ rewardRoleIds: ctx.config.rewardRoleIds });
      }
    }
  }
  if (!roleId) return false; // earned + recorded; role not wired yet
  try {
    if (!member.roles.cache.has(roleId)) await member.roles.add(roleId, `THE SWAMP reward: ${def.name}`);
    return true;
  } catch (e) {
    console.warn(`[rewards] could not grant ${def.name} to ${member.id}: ${e.message}`);
    return false;
  }
}
async function removeRewardRole(ctx, guild, member, key) {
  const roleId = rewardRoleId(ctx, key);
  if (!roleId || !member) return false;
  try { await member.roles.remove(roleId, 'THE SWAMP reward expired/removed'); return true; }
  catch { return false; }
}
function recordHistory(u, text) {
  u.rewardHistory.push({ at: Date.now(), text: String(text).slice(0, 200) });
  if (u.rewardHistory.length > 100) u.rewardHistory.splice(0, u.rewardHistory.length - 100);
}
function grantItem(u, itemId, count = 1) {
  u.items[itemId] = (u.items[itemId] || 0) + count;
  const def = itemById(itemId);
  recordHistory(u, `Won ${def ? def.name : itemId}${count > 1 ? ` ×${count}` : ''}`);
  return u.items[itemId];
}

/* ---------------- achievements -> titles + roles ---------------- */
function achievementMet(key, u, ctx, member) {
  const stats = collectionStats(u);
  switch (key) {
    case 'swamp-royalty': return !!(member && ctx.isBooster && ctx.isBooster(member));
    case 'swamp-host': return u.hostCount > 0;
    case 'voodoo-vip': return u.counts > 0;
    case 'bayou-legend': return u.counts >= 500;
    case 'midnight-legend': return !!u.midnightClaim;
    case 'midnight-royalty': return !!u.rareDropWin;
    case 'frostbite-gator': return !!u.christmasBoxWin;
    case 'cursed-collector': return stats.total >= 13;
    case 'golden-gingerbread': return !!u.seasonalBoxWin;
    case 'event-champion': return u.eventsAttended >= 10;
    case 'mystery-box': return u.boxesWon > 0;
    case 'master-collector': return Object.entries(COLLECTIONS).some(([k, c]) => stats.per[k] >= c.cards.length);
    case 'voodoo-master': return stats.dolls >= 13;
    case 'mythical-collector':
      return ALL_CARDS.some(c => c.rarity === 'mythical' && ownedCount(u, c) > 0);
    default: return false;
  }
}
/** Unlock every achievement now met; grants the matching role too.
 *  Returns the newly unlocked achievement defs. */
async function checkAchievements(ctx, guild, member, rec) {
  const u = ensureUserRewards(rec);
  if (!Array.isArray(rec.unlockedTitles)) rec.unlockedTitles = [];
  const fresh = [];
  for (const a of ACHIEVEMENTS) {
    if (rec.unlockedTitles.includes(a.title)) continue;
    if (!achievementMet(a.key, u, ctx, member)) continue;
    rec.unlockedTitles.push(a.title);
    const rid = rewardRoleId(ctx, a.key);
    const alreadyHas = !!(rid && member && member.roles && member.roles.cache.has(rid));
    if (!Array.isArray(u.rolesAnnounced)) u.rolesAnnounced = [...(u.rolesOwned||[])];
    if (alreadyHas || u.rolesAnnounced.includes(a.key)) {
      if (!u.rolesOwned.includes(a.key)) u.rolesOwned.push(a.key);
      if (!u.rolesAnnounced.includes(a.key)) u.rolesAnnounced.push(a.key);
      continue; // already set: silent, no re-announce on setup re-run
    }
    u.rolesAnnounced.push(a.key);
    fresh.push(a);
    await grantRewardRole(ctx, guild, member, a.key);
    recordHistory(u, `Unlocked title + role: ${a.title}`);
  }
  return fresh;
}
const achievementLine = (fresh) => fresh.length
  ? `\n🏆 **Achievement unlocked:** ${fresh.map(a => `**${a.title}**`).join(', ')} (title + role)`
  : '';

/* ---------------- mystery box win + reveal ---------------- */
async function winBox(ctx, guild, member, rec, designId, source) {
  const state = stateOf(ctx);
  const u = ensureUserRewards(rec);
  const design = boxById(designId);
  const queen = rollCard('queen', state);
  const doll = rollCard('doll', state);
  const king = rollCard('king', state);
  const mendoll = rollCard('mendoll', state);
  const relic = rollCard('relic', state);
  const sticker = rollCard('sticker', state);
  const won = [queen, doll, king, mendoll, relic, sticker];
  u.boxes[design.id] = (u.boxes[design.id] || 0) + 1;
  u.boxesWon += 1;
  for (const c of won) grantCard(u, c);
  if (design.seasonal === 'christmas') { u.christmasBoxWin = true; u.seasonalBoxWin = true; }
  const entry = {
    at: Date.now(), design: design.id, queen: queen.id, doll: doll.id, king: king.id,
    mendoll: mendoll.id, relic: relic.id, sticker: sticker.id, source: source || 'mystery box',
  };
  u.boxHistory.push(entry);
  if (u.boxHistory.length > 100) u.boxHistory.splice(0, u.boxHistory.length - 100);
  recordHistory(u, `Won ${design.name}: ${won.map(c => c.name).join(' + ')}`);
  audit(state, member ? member.id : 'bot', 'mysterybox-win',
    `${member ? member.id : '?'} won ${design.name} (${won.map(c => c.name).join('/')}) via ${entry.source}`);
  // The Mystery Box Holder role lands the second the box is won.
  const roleGranted = await grantRewardRole(ctx, guild, member, 'mystery-box');
  const fresh = await checkAchievements(ctx, guild, member, rec);
  save(ctx);
  return { design, queen, doll, king, mendoll, relic, sticker, won, roleGranted, fresh, entry };
}
function revealGifFor(result) {
  const cards = result.won || [result.queen, result.doll].filter(Boolean);
  const best = Math.max(...cards.map(c => RARITY_RANK[c.rarity]));
  if (best >= RARITY_RANK.mythical) return 'boxes/reveal-mythical.gif';
  if (best >= RARITY_RANK.legendary) return 'boxes/reveal-legendary.gif';
  return 'boxes/reveal.gif';
}
/** Animated reveal: shaking box + firecrackers first, then both cards.
 *  The box itself is never opened - it joins the collection sealed. */
async function sendReveal(interaction, result, member, cardKey) {
  const gif = attach(revealGifFor(result), 'mystery-box-reveal.gif');
  const shake = embed('🎁 Mystery Box won!',
    `<@${member.id}> won a **${result.design.name}**!\n` +
    (result.roleGranted
      ? '👑 The **Mystery Box Holder** role is on you already.'
      : '👑 **Mystery Box Holder** earned (role lands once staff wire it in /setup).') +
    '\nThe sealed box shakes... firecrackers pop... the collectibles are revealed!',
    SWAMP_PURPLE);
  if (gif) shake.setImage('attachment://mystery-box-reveal.gif');
  await reply(interaction, cardKey ? questCards.withCard({ embeds: [shake], files: gif ? [gif] : [] }, cardKey) : { embeds: [shake], files: gif ? [gif] : [] });
  await new Promise(r => setTimeout(r, 2500));
  const won = result.won || [result.queen, result.doll].filter(Boolean);
  const best = won.reduce((a, c) => (RARITY_RANK[c.rarity] > RARITY_RANK[a.rarity] ? c : a), won[0]);
  const cards = embed('✨ Collectibles revealed!',
    [...won.map(c => `${COLLECTIONS[c.kind].emoji} **${c.name}** - ${rarityById(c.rarity).emoji} ${rarityById(c.rarity).name} (${COLLECTIONS[c.kind].title})`),
     `🎁 The sealed **${result.design.name}** is in your collection too - it never gets opened.`,
     'Flip them in /carousel open. See everything with /collection view.'].join('\n') + achievementLine(result.fresh),
    rarityById(best.rarity).color);
  const files = won.map(c => attach(c.file)).filter(Boolean);
  await interaction.followUp({ embeds: [cards], files, components: collectionButtons() });
}

/* ---------------- drops + box spawns ---------------- */
function activeDrops(state) {
  const now = Date.now();
  return state.drops.filter(x => !x.ended && x.stock > 0 && (!x.startsAt || x.startsAt <= now) && (!x.endsAt || x.endsAt > now));
}
function activeBoxSpawns(state) {
  const now = Date.now();
  return state.boxSpawns.filter(x => !x.ended && x.stock > 0 && (!x.endsAt || x.endsAt > now));
}
async function postToSetChannelResult(ctx, guild, channelId, payload, label = 'rewards') {
  // NO-SPAM: rewards posts go ONLY to a set channel, never a chat channel.
  if (!guild || !channelId) return { msg: null, error: 'no channel set' };
  return panelPost.postPanel(guild, channelId, payload, label);
}
async function postToSetChannel(ctx, guild, channelId, payload) {
  return (await postToSetChannelResult(ctx, guild, channelId, payload)).msg;
}
function rewardsChannelId(ctx) {
  return ctx.config.rewardsChannelId || ctx.config.announceChannelId || ctx.config.kingChannelId || null;
}
async function spawnBox(ctx, guild, designId, stock, opts = {}) {
  const state = stateOf(ctx);
  const design = boxById(designId);
  const spawn = {
    id: nextId(state, 'boxspawn'), design: design.id, stock: Math.max(1, stock || 1),
    claimedBy: [], channelId: opts.channelId || rewardsChannelId(ctx),
    messageId: null, createdBy: opts.createdBy || 'bot',
    endsAt: opts.endsAt || 0, ended: false, at: Date.now(), source: opts.source || 'spawn',
  };
  state.boxSpawns.push(spawn);
  const file = attach(design.gif || design.file);
  const e = embed('🎁 A Mystery Box appeared!',
    `**${design.name}** - ${spawn.stock} available. First to claim wins it.\n` +
    'Winning puts the **Mystery Box Holder** role on you instantly, plus a Queen, a Doll, a King, a men\'s doll, a Relic and a sticker.\n' +
    'Claim with the button below or `/mysterybox claim`. Free to enter - no payment, no boosting needed.');
  if (file) e.setImage(`attachment://${path.basename(design.gif || design.file)}`);
  const msg = await postToSetChannel(ctx, guild, spawn.channelId,
    { embeds: [e], files: file ? [file] : [], components: claimButton('claimbox', spawn.id, '🎁 Claim Mystery Box') });
  if (msg) spawn.messageId = msg.id;
  audit(state, spawn.createdBy, 'box-spawn', `${design.name} ×${spawn.stock} (${spawn.source})`);
  save(ctx);
  return spawn;
}
async function spawnDrop(ctx, guild, reward, stock, opts = {}) {
  const state = stateOf(ctx);
  const drop = {
    id: nextId(state, 'drop'), reward, stock: Math.max(1, stock || 1),
    claimedBy: [], startsAt: opts.startsAt || 0, endsAt: opts.endsAt || 0,
    channelId: opts.channelId || rewardsChannelId(ctx), messageId: null,
    createdBy: opts.createdBy || 'bot', ended: false, at: Date.now(),
  };
  state.drops.push(drop);
  const poster = attach('posters/rewards-and-drops.jpg');
  const e = embed('🎉 Community drop!',
    `**${rewardLabel(reward)}** - ${drop.stock} available. First to claim wins.\n` +
    'Claim with the button below or `/drop claim`. Free to enter.');
  if (poster) e.setImage('attachment://rewards-and-drops.jpg');
  const msg = await postToSetChannel(ctx, guild, drop.channelId,
    { embeds: [e], files: poster ? [poster] : [], components: claimButton('claimdrop', drop.id, '🎉 Claim Drop') });
  if (msg) drop.messageId = msg.id;
  audit(state, drop.createdBy, 'drop-start', `${rewardLabel(reward)} ×${drop.stock}`);
  save(ctx);
  return drop;
}
function rewardLabel(reward) {
  if (!reward) return 'Mystery reward';
  if (reward.kind === 'bucks') return `${reward.amount} Swamp Bucks`;
  if (reward.kind === 'box') return boxById(reward.design).name;
  if (reward.kind === 'item') { const i = itemById(reward.item); return i ? i.name : reward.item; }
  if (reward.kind === 'role') { const r = roleDefByKey(reward.role); return r ? `${r.name} role` : reward.role; }
  if (reward.kind === 'card') { const c = cardById(reward.card); return c ? `${c.name} card` : reward.card; }
  return reward.label || 'Mystery reward';
}
function parseRewardSpec(text) {
  // bucks:100 | box:royal | item:vip-24h | role:midnight-royalty | card:queen-kb
  if (!text) return null;
  const t = String(text).trim().toLowerCase();
  const m = t.match(/^(bucks|box|item|role|card)[:\s]+(.+)$/);
  if (!m) return null;
  const [, kind, val] = m;
  if (kind === 'bucks') { const n = parseInt(val, 10); return n > 0 ? { kind, amount: n } : null; }
  if (kind === 'box') return BOX_DESIGNS.some(b => b.id === val) ? { kind, design: val } : null;
  if (kind === 'item') return itemById(val) ? { kind, item: val } : null;
  if (kind === 'role') return roleDefByKey(val) ? { kind, role: val } : null;
  if (kind === 'card') { const c = cardById(val) || findCard(null, val); return c ? { kind, card: c.id } : null; }
  return null;
}
async function applyReward(ctx, guild, member, rec, reward, source) {
  const u = ensureUserRewards(rec);
  const hour = halifaxHour(new Date(), ctx.tz || 'America/Halifax');
  if (hour >= 0 && hour < 4) u.midnightClaim = true;
  if (reward.kind === 'bucks') {
    await ctx.bucksBridge.adjust(rec, reward.amount, source || 'reward drop');
    recordHistory(u, `Won ${reward.amount} Swamp Bucks`);
    return { text: `+${reward.amount} Swamp Bucks` };
  }
  if (reward.kind === 'box') {
    const result = await winBox(ctx, guild, member, rec, reward.design, source || 'drop');
    return { text: `${result.design.name} (${result.won.map(c => c.name).join(' + ')})`, boxResult: result };
  }
  if (reward.kind === 'item') {
    grantItem(u, reward.item);
    return { text: itemById(reward.item).name };
  }
  if (reward.kind === 'role') {
    await grantRewardRole(ctx, guild, member, reward.role);
    if (!rec.unlockedTitles) rec.unlockedTitles = [];
    const def = roleDefByKey(reward.role);
    if (def && !rec.unlockedTitles.includes(def.name)) rec.unlockedTitles.push(def.name);
    recordHistory(u, `Won role: ${def ? def.name : reward.role}`);
    return { text: `${def ? def.name : reward.role} role` };
  }
  if (reward.kind === 'card') {
    const card = cardById(reward.card);
    grantCard(u, card);
    if (RARITY_RANK[card.rarity] >= RARITY_RANK.rare) u.rareDropWin = true;
    recordHistory(u, `Won card: ${card.name}`);
    return { text: `${card.name} card` };
  }
  return { text: rewardLabel(reward) };
}

/* ---------------- collection views ---------------- */
function cardListText(u, cards, mode) {
  // mode: all | owned | missing | rare
  const lines = cards
    .filter(c => mode === 'all' || mode === 'rare'
      ? (mode === 'all' || RARITY_RANK[c.rarity] >= RARITY_RANK.rare)
      : mode === 'owned' ? ownedCount(u, c) > 0 : ownedCount(u, c) === 0)
    .map(c => cardLine(c, ownedCount(u, c)));
  return lines.length ? lines.join('\n') : 'Nothing here yet.';
}
async function collectionPayload(ctx, guild, targetUser, rec, viewerId) {
  const u = ensureUserRewards(rec);
  const stats = collectionStats(u);
  const name = targetUser.username;
  const favQ = u.favouriteQueen ? findCard('queen', u.favouriteQueen) : null;
  const favD = u.favouriteDoll ? findCard('doll', u.favouriteDoll) : null;
  const lines = [
    ...Object.entries(COLLECTIONS).map(([k, c]) => `${c.emoji} ${c.title}: **${stats.per[k]}/${c.cards.length}**`),
    `🎁 Mystery Boxes: **${stats.boxDesigns}/${BOX_DESIGNS.length} designs** (${stats.boxes} total)`,
    `🃏 Total collectibles: **${stats.total}/${stats.totalPossible}** - **${stats.percent}%** complete`,
    `🫀 Swamp Organs: **${stats.organs}/${ORGANS.length}**${stats.organCopies ? ` (${ORGANS.filter(o => ownedCount(u, o) > 0).map(o => `${o.name} ×${ownedCount(u, o)}`).join(', ')})` : ''}`,
    `🔥 Lighter Collection: **${stats.lighters}/${LIGHTERS.length}**${stats.lighterCopies ? ` (${LIGHTERS.filter(l => ownedCount(u, l) > 0).map(l => `${l.name} ${l.number} ×${ownedCount(u, l)}`).join(', ')})` : ''}`,
    stats.duplicates ? `🔄 Duplicates ready to trade: **${stats.duplicates}**` : null,
    favQ ? `👑 Favourite queen: **${favQ.name}**` : null,
    favD ? `🪡 Favourite doll: **${favD.name}**` : null,
    u.boxesWon ? '🎁 **Mystery Box Holder** role unlocked' : null,
  ].filter(Boolean);
  const e = embed(`🐊 ${name}'s Swamp Collection`, lines.join('\n'));
  const files = [];
  const poster = attach('posters/my-collection-preview.jpg');
  if (poster) { e.setImage('attachment://my-collection-preview.jpg'); files.push(poster); }
  return { embeds: [e], files, components: [...collectionButtons(), organFlipRow(), ...lighterFlipRows()] };
}
function leaderboardRows(ctx, limit = 10) {
  return Object.entries(ctx.store.data.users || {})
    .map(([id, rec]) => {
      const u = ensureUserRewards(rec);
      const s = collectionStats(u);
      return { id, total: s.total, percent: s.percent, boxes: u.boxesWon };
    })
    .filter(r => r.total > 0 || r.boxes > 0)
    .sort((a, b) => b.total - a.total || b.boxes - a.boxes)
    .slice(0, limit);
}

/* ---------------- card group commands (queens / dolls) ---------------- */
async function handleCardGroup(ctx, interaction, kind) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const col = COLLECTIONS[kind];
  const cards = col.cards;
  const title = `${col.emoji} ${col.title}`;
  const optName = col.opt;
  if (sub === 'showcase') {
    const posterRel = col.poster;
    const poster = attach(posterRel);
    const e = embed(`${title} Collection`,
      `All ${cards.length} available to collect:\n${cardListText(u, cards, 'all')}\n\nWin them from Mystery Boxes. Flip through them with /carousel open.`);
    if (poster) e.setImage(`attachment://${path.basename(posterRel)}`);
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [], components: collectionButtons() });
    return true;
  }
  if (sub === 'collection') {
    const owned = cards.filter(c => ownedCount(u, c) > 0).length;
    await reply(interaction, {
      embeds: [embed(`${title} - your collection (${owned}/${cards.length})`, cardListText(u, cards, 'all'))],
      components: collectionButtons(),
    });
    return true;
  }
  if (sub === 'missing') {
    await reply(interaction, eph(`${title} still locked for you:\n${cardListText(u, cards, 'missing')}`));
    return true;
  }
  if (sub === 'rare') {
    await reply(interaction, {
      embeds: [embed(`${title} - rare & above`, cardListText(u, cards, 'rare'))],
      components: collectionButtons(),
    });
    return true;
  }
  if (sub === 'progress') {
    const owned = cards.filter(c => ownedCount(u, c) > 0).length;
    await reply(interaction, eph(`${title}: **${owned}/${cards.length}** collected (${Math.round(owned / cards.length * 100)}%). ${cards.length - owned} to go.`));
    return true;
  }
  const card = findCard(kind, interaction.options.getString(optName));
  if (!card) {
    await reply(interaction, eph(`That ${optName} is not in the collection. The ${cards.length}: ${cards.map(c => c.name).join(', ')}.`));
    return true;
  }
  const owned = ownedCount(u, card);
  if (sub === 'inspect') {
    await reply(interaction, cardEmbed(card, owned));
    return true;
  }
  if (sub === 'download') {
    if (owned < 1) { await reply(interaction, eph(`🔒 You don't own **${card.name}** yet - win it from a Mystery Box first.`)); return true; }
    const file = attach(card.file, `${card.assetId}.jpg`);
    await reply(interaction, { content: `📥 Your **${card.name}** card file - save it anywhere.`, files: file ? [file] : [], ephemeral: true });
    return true;
  }
  if (sub === 'favourite') {
    if (!u.favourites) u.favourites = {};
    u.favourites[kind] = card.key;
    if (kind === 'queen') u.favouriteQueen = card.key;
    if (kind === 'doll') u.favouriteDoll = card.key;
    save(ctx);
    await reply(interaction, eph(`${col.emoji} Favourite ${optName} set: **${card.name}**. It shows on your /collection view.`));
    return true;
  }
  return false;
}

/* ---------------- men's collection / stickers ----------------
 * /menscollection covers Kings + men's dolls + Relics together;
 * /menstickers covers the sticker set. Inspect takes a ref like
 * king:lucky / mendoll:gator-doll / relic:glass-rig / sticker:bud
 * or a plain name. Carousel subs open the 3D card carousel. */
async function handleMens(ctx, interaction, kinds) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'carousel') {
    const carousel = require('./carousel');
    return carousel.openCarousel(ctx, interaction, kinds[0] === 'sticker' ? 'stickers' : 'kings');
  }
  const cards = kinds.flatMap(k => COLLECTIONS[k].cards);
  if (sub === 'showcase' || sub === 'collection' || sub === 'missing') {
    const mode = sub === 'missing' ? 'missing' : 'all';
    const sections = kinds.map(k => {
      const c = COLLECTIONS[k];
      const owned = c.cards.filter(x => ownedCount(u, x) > 0).length;
      return `**${c.emoji} ${c.title} (${owned}/${c.cards.length})**\n${cardListText(u, c.cards, mode)}`;
    });
    const posterRel = COLLECTIONS[kinds[0]].poster;
    const poster = sub === 'showcase' ? attach(posterRel) : null;
    const e = embed(kinds[0] === 'sticker' ? "🏷️ Men's Stickers" : "🤴 Men's Collection", sections.join('\n\n'));
    if (poster) e.setImage(`attachment://${path.basename(posterRel)}`);
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [], components: collectionButtons(), ephemeral: sub !== 'showcase' });
    return true;
  }
  if (sub === 'inspect') {
    const text = interaction.options.getString('item');
    const ref = parseItemRef(text);
    const card = (ref && ref.type === 'card' && kinds.includes(ref.card.kind)) ? ref.card
      : cards.find(c => findCard(c.kind, text) === c) || null;
    if (!card) {
      await reply(interaction, eph(`Name it like ${kinds.map(k => `\`${k}:${COLLECTIONS[k].cards[0].key}\``).join(', ')} or by its plain name.`));
      return true;
    }
    await reply(interaction, cardEmbed(card, ownedCount(u, card)));
    return true;
  }
  return false;
}

/* ---------------- mysterybox commands ---------------- */
async function claimSpawnedBox(ctx, interaction, spawnId, cardKey = 'mystery-box-claim') {
  const state = stateOf(ctx);
  const spawn = activeBoxSpawns(state).find(s => s.id === spawnId)
    || activeBoxSpawns(state)[0];
  if (!spawn) {
    await reply(interaction, eph('🎁 No Mystery Box is up for grabs right now. Watch the rewards channel for the next drop, or win one from /daily, /weekly and events.'));
    return true;
  }
  if (spawn.claimedBy.includes(interaction.user.id)) {
    await reply(interaction, eph('🎁 You already claimed from this box drop - one per member, fair is fair.'));
    return true;
  }
  spawn.claimedBy.push(interaction.user.id);
  spawn.stock -= 1;
  if (spawn.stock <= 0) spawn.ended = true;
  const rec = recOf(ctx, interaction.user.id);
  const result = await winBox(ctx, interaction.guild, interaction.member, rec, spawn.design, 'box drop claim');
  save(ctx);
  await sendReveal(interaction, result, interaction.user, cardKey);
  return true;
}
async function handleMysterybox(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'claim') return claimSpawnedBox(ctx, interaction, null);
  if (sub === 'reveal') {
    // Reveal a box already in the collection: fresh two cards, box stays sealed.
    const ownedDesigns = BOX_DESIGNS.filter(b => (u.boxes[b.id] || 0) > 0);
    if (!ownedDesigns.length) {
      await reply(interaction, eph('🎁 No Mystery Box in your collection yet. Claim a drop with /mysterybox claim when one appears.'));
      return true;
    }
    const design = ownedDesigns[Math.floor(Math.random() * ownedDesigns.length)];
    const won = Object.keys(COLLECTIONS).filter(k => k !== 'clan').map(k => rollCard(k, state));
    for (const c of won) grantCard(u, c);
    const [queen, doll, king, mendoll, relic, sticker] = won;
    u.boxHistory.push({ at: Date.now(), design: design.id, queen: queen.id, doll: doll.id,
      king: king.id, mendoll: mendoll.id, relic: relic.id, sticker: sticker.id, source: 'reveal' });
    recordHistory(u, `Revealed ${design.name}: ${won.map(c => c.name).join(' + ')}`);
    audit(state, interaction.user.id, 'mysterybox-reveal', won.map(c => c.name).join('/'));
    const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
    save(ctx);
    await sendReveal(interaction, { design, queen, doll, king, mendoll, relic, sticker, won, roleGranted: u.boxesWon > 0, fresh }, interaction.user);
    return true;
  }
  if (sub === 'collection') {
    const lines = BOX_DESIGNS.map(b => `${(u.boxes[b.id] || 0) > 0 ? '✅' : '🔒'} 🎁 **${b.name}**${(u.boxes[b.id] || 0) > 1 ? ` ×${u.boxes[b.id]}` : ''}`);
    const poster = attach('posters/mystery-boxes-collection.jpg');
    const e = embed('🎁 Your Mystery Boxes', lines.join('\n') + `\n\nBoxes won all-time: **${u.boxesWon}**`);
    if (poster) e.setImage('attachment://mystery-boxes-collection.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [], components: collectionButtons() });
    return true;
  }
  if (sub === 'showcase') {
    const poster = attach('posters/mystery-boxes-collection.jpg');
    const e = embed('🎁 Mystery Box Collection',
      BOX_DESIGNS.map(b => `🎁 **${b.name}**${b.seasonal ? ' (seasonal)' : ''}`).join('\n') +
      '\n\nEvery box won grants the **Mystery Box Holder** role instantly, plus a Queen, a Doll, a King, a men\'s doll, a Relic and a sticker. The sealed box joins your collection.');
    if (poster) e.setImage('attachment://mystery-boxes-collection.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [], components: collectionButtons() });
    return true;
  }
  if (sub === 'rarity') {
    const odds = oddsFor(state);
    await reply(interaction, {
      embeds: [embed('💎 Card rarity & drop chances',
        odds.map(r => `${r.emoji} **${r.name}** - ${r.chance}%`).join('\n') +
        '\n\nEvery collectible has its own rarity, and each one in a box is rolled independently.')],
    });
    return true;
  }
  if (sub === 'history') {
    const rows = u.boxHistory.slice(-10).reverse()
      .map(h => `🎁 **${boxById(h.design).name}** - ${['queen','doll','king','mendoll','relic','sticker'].filter(k => h[k]).map(k => (cardById(h[k]) || {}).name || h[k]).join(' + ')} (<t:${Math.floor(h.at / 1000)}:R>)`);
    await reply(interaction, eph(rows.length ? `Your last boxes:\n${rows.join('\n')}` : 'No boxes won yet.'));
    return true;
  }
  if (sub === 'winners') {
    const rows = Object.entries(ctx.store.data.users || {})
      .map(([id, r]) => ({ id, n: ensureUserRewards(r).boxesWon }))
      .filter(r => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10)
      .map((r, i) => `${i + 1}. <@${r.id}> - ${r.n} box(es)`);
    await reply(interaction, { embeds: [embed('🎁 Mystery Box winners', rows.length ? rows.join('\n') : 'No winners yet - be the first.')] });
    return true;
  }
  if (sub === 'remaining') {
    const spawns = activeBoxSpawns(state);
    const limited = Object.entries(state.boxStock || {})
      .map(([id, n]) => `🎁 **${boxById(id).name}** - ${n} limited edition left`);
    const lines = [
      ...spawns.map(s => `🎁 **${boxById(s.design).name}** drop live - ${s.stock} left to claim`),
      ...limited,
    ];
    await reply(interaction, eph(lines.length ? lines.join('\n') : 'No limited boxes are live right now.'));
    return true;
  }
  if (sub === 'inspect') {
    const wanted = (interaction.options.getString('box') || '').toLowerCase();
    const design = BOX_DESIGNS.find(b => b.id === wanted || b.name.toLowerCase().includes(wanted)) || BOX_DESIGNS[0];
    const file = attach(design.gif || design.file);
    const e = embed(`🎁 ${design.name}`,
      `**Asset ID:** \`MYSTERY-BOX-${design.id.toUpperCase()}\`\n**In your collection:** ${u.boxes[design.id] || 0}` +
      (design.seasonal ? `\n**Season:** ${design.seasonal}` : ''));
    if (file) e.setImage(`attachment://${path.basename(design.gif || design.file)}`);
    await reply(interaction, { embeds: [e], files: file ? [file] : [] });
    return true;
  }
  return false;
}

/* ---------------- collection commands ---------------- */
async function handleCollection(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'view') {
    await reply(interaction, await collectionPayload(ctx, interaction.guild, interaction.user, rec, interaction.user.id));
    return true;
  }
  if (sub === 'member') {
    const target = interaction.options.getUser('user');
    const tRec = recOf(ctx, target.id);
    const tU = ensureUserRewards(tRec);
    if (!tU.collectionPublic && target.id !== interaction.user.id && !ctx.isMod) {
      await reply(interaction, eph(`🔒 ${target.username}'s collection is private.`));
      return true;
    }
    await reply(interaction, await collectionPayload(ctx, interaction.guild, target, tRec, interaction.user.id));
    return true;
  }
  if (sub === 'complete') {
    const stats = collectionStats(u);
    const done = Object.entries(COLLECTIONS)
      .filter(([k, c]) => stats.per[k] >= c.cards.length)
      .map(([, c]) => `${c.emoji} ${c.title} - complete!`);
    if (stats.boxDesigns >= BOX_DESIGNS.length) done.push('🎁 Mystery Box designs - complete!');
    if (stats.organs >= ORGANS.length) done.push('🫀 Swamp Organs - complete!');
    if (stats.lighters >= LIGHTERS.length) done.push('🔥 Lighter Collection - complete!');
    await reply(interaction, eph(done.length ? done.join('\n')
      : `No completed collections yet. ${Object.entries(COLLECTIONS).map(([k, c]) => `${c.title} ${stats.per[k]}/${c.cards.length}`).join(' · ')} · Boxes ${stats.boxDesigns}/${BOX_DESIGNS.length}.`));
    return true;
  }
  if (sub === 'missing') {
    await reply(interaction, { embeds: [embed('🔒 Missing collectibles', Object.values(COLLECTIONS).map(c => `**${c.emoji} ${c.title}**\n${cardListText(u, c.cards, 'missing')}`).join('\n\n') + `\n\n**🫀 Swamp Organs**\n${ORGANS.map(o => cardLine(o, ownedCount(u, o))).join('\n')}\n\n**🔥 Lighter Collection**\n${LIGHTERS.map(l => cardLine(l, ownedCount(u, l)) + ` · ${l.number}`).join('\n')}`)], components: [organFlipRow(), ...lighterFlipRows()], ephemeral: true });
    return true;
  }
  if (sub === 'duplicates') {
    const dupes = [...ALL_CARDS, ...ORGANS, ...LIGHTERS].filter(c => ownedCount(u, c) > 1)
      .map(c => `${rarityById(c.rarity).emoji} **${c.name}** ×${ownedCount(u, c)} (${ownedCount(u, c) - 1} spare)`);
    await reply(interaction, { content: dupes.length
      ? `🔄 Duplicates you can trade or gift:\n${dupes.join('\n')}\nUse /trade offer or /gift card.`
      : 'No duplicates yet - every card you own is your only copy.', components: [organFlipRow(), ...lighterFlipRows()], ephemeral: true });
    return true;
  }
  if (sub === 'rare') {
    const rare = [...ALL_CARDS, ...ORGANS, ...LIGHTERS].filter(c => RARITY_RANK[c.rarity] >= RARITY_RANK.rare && ownedCount(u, c) > 0);
    await reply(interaction, {
      embeds: [embed('💎 Your rare collectibles',
        rare.length ? rare.map(c => cardLine(c, ownedCount(u, c))).join('\n') : 'No Rare-or-better cards yet.')],
      components: [...collectionButtons(), organFlipRow(), ...lighterFlipRows()],
    });
    return true;
  }
  if (sub === 'stats') {
    const stats = collectionStats(u);
    await reply(interaction, { content: [
      `🃏 Collectibles: **${stats.total}/${stats.totalPossible}** (${stats.percent}%) - ${Object.entries(COLLECTIONS).map(([k, c]) => `${c.title} ${stats.per[k]}/${c.cards.length}`).join(', ')}`,
      `🎁 Boxes won: **${u.boxesWon}** · Drops won: **${u.dropsWon}**`,
      `🔢 Correct counts: **${u.counts}** (highest ${u.highestCount}) · Counting Bucks earned: **${u.countingBucks}**`,
      `🔄 Trades done: **${u.tradesDone}** · Gifts given: **${u.giftsGiven}**`,
      `🎉 Events attended: **${u.eventsAttended}** · Events hosted: **${u.hostCount}**`,
      `🏆 Titles owned: **${(rec.unlockedTitles || []).length}**`,
      `🫀 Swamp Organs: **${stats.organs}/${ORGANS.length}**${stats.organCopies ? ` (${ORGANS.filter(o => ownedCount(u, o) > 0).map(o => `${o.name} ×${ownedCount(u, o)}`).join(', ')})` : ''}`,
      `🔥 Lighter Collection: **${stats.lighters}/${LIGHTERS.length}**${stats.lighterCopies ? ` (${LIGHTERS.filter(l => ownedCount(u, l) > 0).map(l => `${l.name} ${l.number} ×${ownedCount(u, l)}`).join(', ')})` : ''}`,
    ].join('\n'), components: [organFlipRow(), ...lighterFlipRows()], ephemeral: true });
    return true;
  }
  if (sub === 'leaderboard') {
    const rows = leaderboardRows(ctx).map((r, i) =>
      `${i + 1}. <@${r.id}> - **${r.total}/${ALL_CARDS.length}** collectibles (${r.percent}%) · ${r.boxes} box(es)`);
    await reply(interaction, {
      embeds: [embed('🏆 Collection Leaderboard', rows.length ? rows.join('\n') : 'No collections started yet.')],
      components: collectionButtons(),
    });
    return true;
  }
  if (sub === 'inventory') {
    const items = Object.entries(u.items).filter(([, n]) => n > 0)
      .map(([id, n]) => `🎟️ **${(itemById(id) || {}).name || id}** ×${n} - redeem with /reward redeem`);
    const stats = collectionStats(u);
    await reply(interaction, { content: [
      `${Object.entries(COLLECTIONS).map(([k, c]) => `${c.emoji} ${c.title} ${stats.per[k]}/${c.cards.length}`).join(' · ')} · 🎁 Boxes ${stats.boxes}`,
      `🫀 Swamp Organs: ${ORGANS.filter(o => ownedCount(u, o) > 0).map(o => `${o.name} ×${ownedCount(u, o)}`).join(', ') || 'none yet - Collectible Vault'}`,
      `🔥 Lighter Collection: ${LIGHTERS.filter(l => ownedCount(u, l) > 0).map(l => `${l.name} ${l.number} ×${ownedCount(u, l)}`).join(', ') || 'none yet - Collectible Vault'}`, 
      items.length ? items.join('\n') : 'No reward items held. Win drops, boxes and events to earn them.',
      u.vipUntil > Date.now() ? `👑 VIP Access until <t:${Math.floor(u.vipUntil / 1000)}:f>` : null,
    ].filter(Boolean).join('\n'), components: [organFlipRow(), ...lighterFlipRows()], ephemeral: true });
    return true;
  }
  if (sub === 'privacy') {
    const pub = interaction.options.getBoolean('public');
    if (pub !== null && pub !== undefined) { u.collectionPublic = pub; save(ctx); }
    await reply(interaction, eph(`🔐 Your collection is **${u.collectionPublic ? 'public' : 'private'}**. Change it with /collection privacy public:true/false.`));
    return true;
  }
  return false;
}

/* ---------------- trade / gift / wishlist ---------------- */
async function handleTrade(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'offer') {
    const target = interaction.options.getUser('user');
    const offer = parseItemRef(interaction.options.getString('item'));
    const wantText = interaction.options.getString('want');
    const want = wantText ? parseItemRef(wantText) : null;
    if (target.id === interaction.user.id) { await reply(interaction, eph('Trading with yourself? The gator declines.')); return true; }
    if (!offer) { await reply(interaction, eph('Name the item like `queen:kb`, `king:lucky`, `relic:gator-crest`, `sticker:bud` or `box:royal`.')); return true; }
    if (!ownsItemRef(u, offer)) { await reply(interaction, eph(`You don't own **${offer.label}** to offer it.`)); return true; }
    if (wantText && !want) { await reply(interaction, eph('Name what you want like `queen:kb`, `king:lucky` or `box:royal`.')); return true; }
    const trade = {
      id: nextId(state, 'trade'), fromId: interaction.user.id, toId: target.id,
      offer: interaction.options.getString('item'), want: wantText || null,
      status: 'pending', createdAt: Date.now(),
    };
    state.trades.push(trade);
    audit(state, interaction.user.id, 'trade-offer', `${trade.id} to ${target.id}`);
    save(ctx);
    await reply(interaction,
      `🔄 <@${target.id}> - <@${interaction.user.id}> offers you **${offer.label}**${want ? ` for your **${want.label}**` : ''}.\n` +
      `Both sides confirm: <@${target.id}> runs \`/trade accept\` (trade \`${trade.id}\`) to complete it, or \`/trade decline\`.`);
    return true;
  }
  if (sub === 'accept' || sub === 'decline' || sub === 'cancel') {
    const idOpt = interaction.options.getString('trade');
    const trade = state.trades.find(t => t.status === 'pending'
      && (idOpt ? t.id === idOpt
        : (sub === 'cancel' ? t.fromId === interaction.user.id : t.toId === interaction.user.id)));
    if (!trade) { await reply(interaction, eph('No pending trade like that on the books.')); return true; }
    if (sub === 'cancel') {
      if (trade.fromId !== interaction.user.id) { await reply(interaction, eph('Only the member who offered can cancel that trade.')); return true; }
      trade.status = 'cancelled'; save(ctx);
      await reply(interaction, eph(`🔄 Trade \`${trade.id}\` cancelled.`));
      return true;
    }
    if (trade.toId !== interaction.user.id) { await reply(interaction, eph('That trade was offered to someone else.')); return true; }
    if (sub === 'decline') {
      trade.status = 'declined'; save(ctx);
      await reply(interaction, `🔄 <@${trade.fromId}> - your trade offer was declined. The cards stay where they are.`);
      return true;
    }
    // accept: verify BOTH sides still own their items before anything moves
    const fromRec = recOf(ctx, trade.fromId);
    const fromU = ensureUserRewards(fromRec);
    const offer = parseItemRef(trade.offer);
    const want = trade.want ? parseItemRef(trade.want) : null;
    if (!ownsItemRef(fromU, offer)) {
      trade.status = 'void'; save(ctx);
      await reply(interaction, eph('That trade is void - the offered item is no longer owned. Nothing moved.'));
      return true;
    }
    if (want && !ownsItemRef(u, want)) {
      await reply(interaction, eph(`You don't own **${want.label}** anymore, so the trade can't complete. Nothing moved.`));
      return true;
    }
    moveItemRef(fromU, u, offer);
    if (want) moveItemRef(u, fromU, want);
    trade.status = 'done';
    u.tradesDone += 1; fromU.tradesDone += 1;
    recordHistory(u, `Traded for ${offer.label}`);
    recordHistory(fromU, `Traded away ${offer.label}`);
    audit(state, interaction.user.id, 'trade-done', trade.id);
    const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
    save(ctx);
    await reply(interaction,
      `🔄 Trade complete! <@${interaction.user.id}> received **${offer.label}**${want ? ` and <@${trade.fromId}> received **${want.label}**` : ''}.` +
      achievementLine(fresh));
    return true;
  }
  if (sub === 'browse') {
    const rows = [];
    for (const [id, r] of Object.entries(ctx.store.data.users || {})) {
      if (id === interaction.user.id) continue;
      const ru = ensureUserRewards(r);
      const dupes = ALL_CARDS.filter(c => ownedCount(ru, c) > 1);
      if (dupes.length) rows.push(`<@${id}>: ${dupes.map(c => `**${c.name}** ×${ownedCount(ru, c)}`).join(', ')}`);
      if (rows.length >= 10) break;
    }
    await reply(interaction, eph(rows.length
      ? `🔄 Duplicates members could trade:\n${rows.join('\n')}\nOffer with /trade offer.`
      : 'No duplicates up for trade yet.'));
    return true;
  }
  if (sub === 'wishlist') {
    const list = (state.wishlists[interaction.user.id] || [])
      .map(id => cardById(id)).filter(Boolean)
      .map(c => cardLine(c, ownedCount(u, c)));
    await reply(interaction, eph(list.length ? `⭐ Your wishlist:\n${list.join('\n')}` : 'Your wishlist is empty. Add cards with /wishlist add.'));
    return true;
  }
  if (sub === 'history') {
    const rows = state.trades
      .filter(t => t.fromId === interaction.user.id || t.toId === interaction.user.id)
      .slice(-10).reverse()
      .map(t => `🔄 \`${t.id}\` ${t.status} - <@${t.fromId}> → <@${t.toId}>: ${t.offer}${t.want ? ` for ${t.want}` : ''}`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'No trades yet.'));
    return true;
  }
  return false;
}
async function handleGift(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const target = interaction.options.getUser('user');
  const itemText = interaction.options.getString('item');
  const ref = parseItemRef(sub === 'box' && !/^(box)[:\s]/i.test(itemText) ? `box:${itemText}` : itemText);
  if (target.id === interaction.user.id) { await reply(interaction, eph('Gifting yourself? Generous, but no.')); return true; }
  if (!ref || (sub === 'box' && ref.type !== 'box') || (sub === 'card' && ref.type !== 'card')) {
    await reply(interaction, eph(sub === 'box' ? 'Name the box design, e.g. `royal`.' : 'Name the collectible like `queen:kb`, `king:lucky`, `mendoll:gator-doll`, `relic:glass-rig` or `sticker:bud`.'));
    return true;
  }
  if (!ownsItemRef(u, ref)) { await reply(interaction, eph(`You don't own **${ref.label}** to gift it.`)); return true; }
  const tRec = recOf(ctx, target.id);
  const tU = ensureUserRewards(tRec);
  moveItemRef(u, tU, ref);
  u.giftsGiven += 1;
  recordHistory(u, `Gifted ${ref.label} to ${target.id}`);
  recordHistory(tU, `Received gift: ${ref.label}`);
  audit(state, interaction.user.id, 'gift', `${ref.label} to ${target.id}`);
  if (ref.type === 'box') {
    tU.boxesWon += 1;
    const member = interaction.guild ? await interaction.guild.members.fetch(target.id).catch(() => null) : null;
    await grantRewardRole(ctx, interaction.guild, member, 'mystery-box');
  }
  save(ctx);
  await reply(interaction, `🎁 <@${target.id}> received **${ref.label}** from <@${interaction.user.id}>. The swamp provides.`);
  return true;
}
async function handleWishlist(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (!state.wishlists[interaction.user.id]) state.wishlists[interaction.user.id] = [];
  const list = state.wishlists[interaction.user.id];
  if (sub === 'view') {
    const rows = list.map(id => cardById(id)).filter(Boolean).map(c => cardLine(c, ownedCount(u, c)));
    await reply(interaction, eph(rows.length ? `⭐ Your wishlist:\n${rows.join('\n')}` : 'Your wishlist is empty.'));
    return true;
  }
  const ref = parseItemRef(interaction.options.getString('item'));
  if (!ref || ref.type !== 'card') { await reply(interaction, eph('Name the collectible like `queen:kb`, `king:lucky`, `mendoll:gator-doll`, `relic:glass-rig` or `sticker:bud`.')); return true; }
  if (sub === 'add') {
    if (!list.includes(ref.card.id)) list.push(ref.card.id);
    save(ctx);
    await reply(interaction, eph(`⭐ **${ref.card.name}** added to your wishlist.`));
    return true;
  }
  if (sub === 'remove') {
    const i = list.indexOf(ref.card.id);
    if (i >= 0) list.splice(i, 1);
    save(ctx);
    await reply(interaction, eph(`⭐ **${ref.card.name}** removed from your wishlist.`));
    return true;
  }
  return false;
}

/* ---------------- weekly / drops / reward items ---------------- */
async function handleWeekly(ctx, interaction) {
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const key = weekKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
  if (u.lastWeeklyKey === key) {
    await reply(interaction, eph('📅 Weekly reward already claimed this week. The King pays once a week - come back Monday.'));
    return true;
  }
  u.lastWeeklyKey = key;
  const hour = halifaxHour(new Date(), ctx.tz || 'America/Halifax');
  if (hour < 4) u.midnightClaim = true;
  await ctx.bucksBridge.adjust(rec, 100, 'weekly reward');
  recordHistory(u, 'Claimed weekly reward (+100 Swamp Bucks)');
  const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
  save(ctx);
  await reply(interaction, questCards.withCard(
    `📅 Weekly reward claimed: **+100 Swamp Bucks**. Balance: **${rec.swampBucks}**.` + achievementLine(fresh), 'weekly-claim'));
  return true;
}
async function claimDrop(ctx, interaction, dropId) {
  const state = stateOf(ctx);
  const drop = activeDrops(state).find(d => d.id === dropId) || activeDrops(state)[0];
  if (!drop) {
    await reply(interaction, eph('🎉 No community drop is live right now. Watch the rewards channel - /drop countdown shows the next one.'));
    return true;
  }
  if (drop.claimedBy.includes(interaction.user.id)) {
    await reply(interaction, eph('🎉 You already claimed this drop - one per member.'));
    return true;
  }
  drop.claimedBy.push(interaction.user.id);
  drop.stock -= 1;
  if (drop.stock <= 0) drop.ended = true;
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  u.dropsWon += 1;
  if (drop.reward.kind === 'card' || drop.reward.kind === 'box') u.rareDropWin = true;
  const applied = await applyReward(ctx, interaction.guild, interaction.member, rec, drop.reward, 'community drop');
  audit(state, interaction.user.id, 'drop-claim', `${drop.id} ${rewardLabel(drop.reward)}`);
  const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
  save(ctx);
  if (applied.boxResult) { await sendReveal(interaction, applied.boxResult, interaction.user); return true; }
  await reply(interaction, questCards.withCard(`🎉 <@${interaction.user.id}> claimed the drop: **${applied.text}**! ${drop.stock} left.` + achievementLine(fresh), 'drop-claim'));
  return true;
}
async function handleDrop(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  if (sub === 'claim') return claimDrop(ctx, interaction, null);
  if (sub === 'active') {
    const rows = activeDrops(state).map(d => `🎉 **${rewardLabel(d.reward)}** - ${d.stock} left`);
    const boxes = activeBoxSpawns(state).map(s => `🎁 **${boxById(s.design).name}** - ${s.stock} left (/mysterybox claim)`);
    await reply(interaction, eph([...rows, ...boxes].length
      ? [...rows, ...boxes].join('\n') : 'No drops live right now.'));
    return true;
  }
  if (sub === 'countdown') {
    const upcoming = [...(state.dropSchedule || []), ...(state.boxSchedule || [])]
      .filter(s => !s.done && s.at > Date.now()).sort((a, b) => a.at - b.at)[0];
    await reply(interaction, eph(upcoming
      ? `⏳ Next scheduled drop: <t:${Math.floor(upcoming.at / 1000)}:R> (<t:${Math.floor(upcoming.at / 1000)}:f> Atlantic).`
      : '⏳ No drop is scheduled right now. Drops also appear at counting milestones and events.'));
    return true;
  }
  if (sub === 'history') {
    const rec = recOf(ctx, interaction.user.id);
    const u = ensureUserRewards(rec);
    const rows = u.rewardHistory.slice(-10).reverse().map(h => `🎉 ${h.text} (<t:${Math.floor(h.at / 1000)}:R>)`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'No rewards won yet.'));
    return true;
  }
  if (sub === 'winners') {
    const rows = Object.entries(ctx.store.data.users || {})
      .map(([id, r]) => ({ id, n: ensureUserRewards(r).dropsWon }))
      .filter(r => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10)
      .map((r, i) => `${i + 1}. <@${r.id}> - ${r.n} drop(s) won`);
    await reply(interaction, { embeds: [embed('🎉 Drop winners', rows.length ? rows.join('\n') : 'No drop winners yet.')] });
    return true;
  }
  return false;
}
async function redeemItem(ctx, interaction, itemId, details) {
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const def = itemById(itemId);
  if (!def) { await reply(interaction, eph('That reward item does not exist. See /reward showcase.')); return true; }
  if ((u.items[itemId] || 0) < 1) {
    await reply(interaction, eph(`You don't hold **${def.name}**. Win it from drops, boxes, the booster vault or events.`));
    return true;
  }
  u.items[itemId] -= 1;
  if (u.items[itemId] <= 0) delete u.items[itemId];
  if (def.kind === 'vip') {
    const until = Math.max(Date.now(), u.vipUntil || 0) + def.hours * 3600000;
    u.vipUntil = until;
    rec.passUntil = Math.max(rec.passUntil || 0, until);
    u.vipHistory.push({ at: Date.now(), hours: def.hours, until });
    await grantRewardRole(ctx, interaction.guild, interaction.member, 'vip-access');
    recordHistory(u, `Redeemed ${def.name}`);
    audit(state, interaction.user.id, 'vip-redeem', def.name);
    save(ctx);
    await reply(interaction,
      `👑 **${def.name}** redeemed! VIP Access role on, VIP Swamp Lounge open until <t:${Math.floor(until / 1000)}:f>. ` +
      'The bot removes it automatically when it expires.');
    return true;
  }
  if (def.kind === 'colour') {
    recordHistory(u, 'Redeemed Custom Role Colour');
    save(ctx);
    await reply(interaction, eph('🎨 Custom Role Colour redeemed - now pick it with `/roles colour hex:#rrggbb`.'));
    return true;
  }
  // custom artwork request -> staff fulfil, member keeps the finished file
  const req = {
    id: nextId(state, 'request'), userId: interaction.user.id, kind: def.requestKind,
    item: def.id, details: (details || '').slice(0, 500), status: 'pending',
    at: Date.now(), fileUrl: null,
  };
  state.requests.push(req);
  recordHistory(u, `Requested ${def.name}`);
  audit(state, interaction.user.id, 'art-request', `${def.name} ${req.id}`);
  save(ctx);
  await postToSetChannel(ctx, interaction.guild, ctx.config.modChannelId, {
    content: `🎨 **Custom reward request** \`${req.id}\` - <@${interaction.user.id}> redeemed **${def.name}**.` +
      (req.details ? `\nTheir wishes: ${req.details}` : '') +
      '\nFulfil it, then staff run `/rewardadmin grant` with the finished file, or mark it done in the audit.',
  });
  await reply(interaction, eph(
    `🎨 **${def.name}** request sent to staff (\`${req.id}\`). ` +
    'Colours, usernames, characters and themes all welcome - add them in the details next time if you forgot. ' +
    'Check progress with the matching status command.'));
  return true;
}
async function handleReward(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'redeem') {
    return redeemItem(ctx, interaction, interaction.options.getString('item'),
      interaction.options.getString('details'));
  }
  if (sub === 'history') {
    const rows = u.rewardHistory.slice(-15).reverse().map(h => `🎟️ ${h.text} (<t:${Math.floor(h.at / 1000)}:R>)`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'No reward history yet.'));
    return true;
  }
  if (sub === 'showcase') {
    const poster = attach('posters/rewards-and-drops.jpg');
    const e = embed('🎟️ Rewards showcase',
      REWARD_ITEMS.map(i => `• **${i.name}**${(u.items[i.id] || 0) > 0 ? ` - you hold ×${u.items[i.id]}` : ''}`).join('\n') +
      '\n\nWin these from drops, mystery boxes, the booster vault and events. Redeem with /reward redeem.');
    if (poster) e.setImage('attachment://rewards-and-drops.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'download') {
    const wanted = interaction.options.getString('item');
    const bags = { ...u.artwork, ...u.stickers, ...u.emojis };
    const entry = bags[wanted] || Object.values(bags).find(x => x.name && x.name.toLowerCase() === wanted.toLowerCase());
    if (!entry) { await reply(interaction, eph('That reward is not in your collection. See /collection inventory.')); return true; }
    await reply(interaction, eph(`📥 **${entry.name}**: ${entry.url}`));
    return true;
  }
  return false;
}

/* ---------------- booster vault ---------------- */
function isBooster(ctx, member) {
  return !!(member && ctx.isBooster && ctx.isBooster(member));
}
async function handleBooster(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const booster = isBooster(ctx, interaction.member);
  if (sub === 'vault' || sub === 'perks' || sub === 'collection') {
    const poster = attach('posters/booster-host-rewards.jpg');
    const e = embed("💎 Lucky & KB's Royal Booster Vault",
      ['Lucky and KB are the official faces of all booster rewards.',
       '',
       '**Booster perks:** your very own voice channel with custom permissions, exclusive booster role & badge, booster rewards & drops, early access to events, your name on the booster wall.',
       'Weekly: /booster claim · Monthly mystery box: /booster mysterybox',
       booster ? '\n✅ You are boosting THE SWAMP - the vault is open to you.' : '\n🔒 Boost THE SWAMP to open the vault.'].join('\n'));
    if (poster) e.setImage('attachment://booster-host-rewards.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'status') {
    await reply(interaction, eph(booster
      ? `💎 You are a Swamp Booster${interaction.member.premiumSince ? ` since <t:${Math.floor(interaction.member.premiumSince.getTime() / 1000)}:D>` : ''}. Vault open: /booster claim weekly, /booster mysterybox monthly.`
      : '💎 You are not boosting THE SWAMP right now. Boost the server and the Royal Booster Vault opens.'));
    return true;
  }
  if (!booster) {
    await reply(interaction, eph('🔒 The Royal Booster Vault is for server boosters. Boost THE SWAMP and Lucky & KB will roll out the carpet.'));
    return true;
  }
  if (sub === 'claim') {
    const key = weekKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
    if (u.lastBoosterClaimKey === key) { await reply(interaction, eph('💎 Booster reward already claimed this week.')); return true; }
    u.lastBoosterClaimKey = key;
    await ctx.bucksBridge.adjust(rec, 150, 'booster vault weekly');
    grantItem(u, 'custom-role-colour');
    recordHistory(u, 'Booster vault weekly claim');
    const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
    save(ctx);
    await reply(interaction, questCards.withCard(`💎 Booster vault: **+150 Swamp Bucks** and a **Custom Role Colour** ticket. Lucky & KB thank you for keeping the swamp lit.` + achievementLine(fresh), 'booster-claim'));
    return true;
  }
  if (sub === 'mysterybox') {
    const monthKey = xpLib.dateKeyInHalifax(new Date(), ctx.tz || 'America/Halifax').slice(0, 7);
    if (u.lastBoosterBoxKey === monthKey) { await reply(interaction, eph('🎁 Booster mystery box already claimed this month.')); return true; }
    u.lastBoosterBoxKey = monthKey;
    const result = await winBox(ctx, interaction.guild, interaction.member, rec, 'royal', 'booster vault');
    save(ctx);
    await sendReveal(interaction, result, interaction.user, 'monthly-claim');
    return true;
  }
  if (sub === 'voicechannel') {
    const guild = interaction.guild;
    const me = guild.members.me;
    if (!me.permissions.has(PermissionFlagsBits.ManageChannels)) {
      await reply(interaction, eph('🎙️ The King needs the Manage Channels permission to build your voice channel. Ask staff to grant it, or use /booster permissions to request one.'));
      return true;
    }
    const existing = guild.channels.cache.find(c => c.type === ChannelType.GuildVoice
      && c.name.toLowerCase().includes(interaction.user.username.toLowerCase()));
    if (existing) { await reply(interaction, eph(`🎙️ Your voice channel already stands: **${existing.name}**.`)); return true; }
    try {
      const channel = await guild.channels.create({
        name: `👑 ${interaction.user.username}'s Lounge`,
        type: ChannelType.GuildVoice,
        permissionOverwrites: [
          { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers] },
          { id: me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels] },
        ],
        reason: 'THE SWAMP booster voice channel',
      });
      audit(state, interaction.user.id, 'booster-vc', channel.id);
      save(ctx);
      await reply(interaction, `🎙️ Your very own voice channel stands: **${channel.name}**, with your custom permissions on it. Enjoy, booster royalty.`);
    } catch (e) {
      await reply(interaction, eph(`🎙️ The channel could not be built (${e.message}). Staff can sort it via /booster permissions.`));
    }
    return true;
  }
  if (sub === 'permissions' || sub === 'customise') {
    const details = interaction.options.getString('details') || '';
    const req = {
      id: nextId(state, 'request'), userId: interaction.user.id,
      kind: sub === 'permissions' ? 'booster-permissions' : 'booster-customise',
      details: details.slice(0, 500), status: 'pending', at: Date.now(), fileUrl: null,
    };
    state.requests.push(req);
    save(ctx);
    await postToSetChannel(ctx, interaction.guild, ctx.config.modChannelId, {
      content: `💎 **Booster ${sub} request** \`${req.id}\` - <@${interaction.user.id}>${details ? `: ${details}` : ''}`,
    });
    await reply(interaction, eph(`💎 Request sent to staff (\`${req.id}\`). Lucky & KB's vault crew will sort it.`));
    return true;
  }
  if (sub === 'walloffame') {
    const boosters = interaction.guild.members.cache.filter(m => m.premiumSince);
    const rows = [...boosters.values()].slice(0, 20)
      .map(m => `💎 <@${m.id}> - boosting since <t:${Math.floor(m.premiumSince.getTime() / 1000)}:D>`);
    const poster = attach('posters/boost-the-server.jpg');
    const e = embed('💎 Booster Wall of Fame', rows.length ? rows.join('\n') : 'No boosters on the wall yet - be the first name carved in gold.');
    if (poster) e.setImage('attachment://boost-the-server.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'anniversary') {
    if (!interaction.member.premiumSince) { await reply(interaction, eph('No boost anniversary yet - boost THE SWAMP to start the clock.')); return true; }
    const since = interaction.member.premiumSince;
    const months = Math.max(0, Math.floor((Date.now() - since.getTime()) / (30.44 * 86400000)));
    await reply(interaction, eph(`💎 Boosting since <t:${Math.floor(since.getTime() / 1000)}:D> - about **${months} month(s)** of keeping the swamp lit. Thank you.`));
    return true;
  }
  return false;
}

/* ---------------- artwork / pfp / banner / sticker / emoji / custom doll ---------------- */
const REQUEST_GROUPS = {
  artwork: { bag: 'artwork', claimItem: 'exclusive-artwork', label: 'Exclusive collectible artwork' },
  pfp: { bag: 'artwork', claimItem: 'custom-pfp', animatedItem: 'animated-pfp', label: 'Custom profile picture' },
  banner: { bag: 'artwork', claimItem: 'custom-banner', animatedItem: 'animated-banner', label: 'Custom banner' },
  sticker: { bag: 'stickers', claimItem: 'custom-sticker', label: 'Custom sticker' },
  emoji: { bag: 'emojis', claimItem: 'custom-emoji', label: 'Custom emoji' },
  customdoll: { bag: 'customDolls', claimItem: 'custom-voodoo-doll', label: 'Custom voodoo doll' },
};
async function handleRequestGroup(ctx, interaction, group) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const def = REQUEST_GROUPS[group];
  if (sub === 'showcase') {
    const poster = attach('posters/rewards-and-drops.jpg');
    const e = embed(`🎨 ${def.label}`,
      `Win a **${itemById(def.claimItem).name}** ticket from drops, boxes and events, then redeem it here.\n` +
      'Requests can include your preferred colours, username, characters and themes.');
    if (poster) e.setImage('attachment://rewards-and-drops.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'collection') {
    const bag = u[def.bag];
    const rows = Array.isArray(bag)
      ? bag.map(x => `🪡 **${x.name}**${x.url ? ` - ${x.url}` : ''}`)
      : Object.values(bag).map(x => `🎨 **${x.name}** - ${x.url}`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : `No ${def.label.toLowerCase()} in your collection yet.`));
    return true;
  }
  if (sub === 'download') {
    const wanted = interaction.options.getString('item');
    const bag = u[def.bag];
    const entries = Array.isArray(bag) ? bag : Object.values(bag);
    const entry = entries.find(x => x.name && x.name.toLowerCase() === wanted.toLowerCase()) || entries[0];
    if (!entry) { await reply(interaction, eph('Nothing to download yet - redeem a ticket first.')); return true; }
    await reply(interaction, eph(`📥 **${entry.name}**: ${entry.url || 'staff are still crafting it'}`));
    return true;
  }
  if (sub === 'status') {
    const mine = state.requests.filter(r => r.userId === interaction.user.id
      && (r.kind === def.claimItem.replace('custom-', '') || r.item === def.claimItem || r.item === def.animatedItem));
    const rows = mine.slice(-5).reverse()
      .map(r => `\`${r.id}\` ${r.status}${r.fileUrl ? ` - ${r.fileUrl}` : ''} (<t:${Math.floor(r.at / 1000)}:R>)`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'No requests on the books.'));
    return true;
  }
  if (sub === 'claim' || sub === 'animated') {
    const itemId = sub === 'animated' && def.animatedItem ? def.animatedItem : def.claimItem;
    return redeemItem(ctx, interaction, itemId, interaction.options.getString('details'));
  }
  return false;
}

/* ---------------- roles / titles / achievements ---------------- */
async function handleRoles(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'showcase') {
    const poster = attach('posters/custom-discord-roles.jpg');
    const e = embed('👑 Exclusive reward roles',
      REWARD_ROLES.map(r => `${r.emoji} **${r.name}** - ${r.how}`).join('\n') +
      '\n\nUnlock rare titles, roles & perks through boosting, events & mystery drops!');
    if (poster) e.setImage('attachment://custom-discord-roles.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'owned') {
    const rows = REWARD_ROLES.filter(r => u.rolesOwned.includes(r.key))
      .map(r => `${r.emoji} **${r.name}**`);
    await reply(interaction, eph(rows.length ? `Your reward roles:\n${rows.join('\n')}` : 'No reward roles yet. Count, win boxes, host events, boost - the swamp rewards all of it.'));
    return true;
  }
  if (sub === 'redeem') {
    const wanted = interaction.options.getString('role').toLowerCase();
    const def = REWARD_ROLES.find(r => r.key === wanted || r.name.toLowerCase() === wanted);
    if (!def) { await reply(interaction, eph(`That role is not in the reward list. Roles: ${REWARD_ROLES.map(r => r.name).join(', ')}.`)); return true; }
    const earned = u.rolesOwned.includes(def.key) || (rec.unlockedTitles || []).includes(def.name);
    if (!earned) { await reply(interaction, eph(`🔒 **${def.name}** is not earned yet - ${def.how}.`)); return true; }
    const granted = await grantRewardRole(ctx, interaction.guild, interaction.member, def.key);
    save(ctx);
    await reply(interaction, granted
      ? `${def.emoji} **${def.name}** role is on you. Wear it proud.`
      : `${def.emoji} **${def.name}** is earned and recorded - it lands on you once staff wire the role in /setup (or move the King's role above it).`);
    return true;
  }
  if (sub === 'colour') {
    const hex = interaction.options.getString('hex').trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(hex)) { await reply(interaction, eph('Give me a hex colour like `#ab47bc`.')); return true; }
    if ((u.items['custom-role-colour'] || 0) < 1 && !u.colourRoleId) {
      await reply(interaction, eph('🎨 You need a **Custom Role Colour** ticket first - win one from the booster vault or drops.'));
      return true;
    }
    const guild = interaction.guild;
    try {
      let role = u.colourRoleId ? guild.roles.cache.get(u.colourRoleId) : null;
      if (!role) {
        role = await guild.roles.create({
          name: interaction.user.username, color: parseInt(hex.slice(1), 16),
          reason: 'THE SWAMP custom role colour reward',
        });
        u.colourRoleId = role.id;
        if ((u.items['custom-role-colour'] || 0) > 0) {
          u.items['custom-role-colour'] -= 1;
          if (u.items['custom-role-colour'] <= 0) delete u.items['custom-role-colour'];
        }
      } else {
        await role.setColor(parseInt(hex.slice(1), 16), 'THE SWAMP custom role colour');
      }
      await interaction.member.roles.add(role.id, 'THE SWAMP custom role colour');
      u.colourHex = hex;
      recordHistory(u, `Set custom role colour ${hex}`);
      save(ctx);
      await reply(interaction, `🎨 Your name now glows **${hex}**. Change it any time with /roles colour.`);
    } catch (e) {
      await reply(interaction, eph(`🎨 The colour role could not be made (${e.message}). The King's role may need to sit higher, or he needs Manage Roles.`));
    }
    return true;
  }
  return false;
}
async function handleTitles(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  if (!Array.isArray(rec.unlockedTitles)) rec.unlockedTitles = [];
  if (sub === 'showcase') {
    const poster = attach('posters/rewards-drops-queens.jpg');
    const e = embed('🏆 Exclusive achievement titles',
      ACHIEVEMENTS.map(a => `${rec.unlockedTitles.includes(a.title) ? '✅' : '🔒'} **${a.title}** - ${a.how}`).join('\n'));
    if (poster) e.setImage('attachment://rewards-drops-queens.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'owned') {
    await reply(interaction, eph(rec.unlockedTitles.length
      ? `Your titles: ${rec.unlockedTitles.map(t => `**${t}**`).join(' · ')}\nActive: **${rec.activeTitle || 'none'}**`
      : 'No titles yet. /titles showcase shows how each one unlocks.'));
    return true;
  }
  if (sub === 'equip') {
    const wanted = interaction.options.getString('title');
    const match = rec.unlockedTitles.find(t => t.toLowerCase() === wanted.trim().toLowerCase());
    if (!match) { await reply(interaction, eph('That title is not in your collection yet. /titles owned lists yours.')); return true; }
    rec.activeTitle = match;
    save(ctx);
    await reply(interaction, `🏆 Title equipped: **${match}**. It rides next to your name on /profile.`);
    return true;
  }
  if (sub === 'unequip') {
    rec.activeTitle = null;
    save(ctx);
    await reply(interaction, eph('Title unequipped.'));
    return true;
  }
  return false;
}
async function handleAchievements(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  if (!Array.isArray(rec.unlockedTitles)) rec.unlockedTitles = [];
  if (sub === 'view' || sub === 'missing') {
    const rows = ACHIEVEMENTS
      .filter(a => sub === 'view' || !rec.unlockedTitles.includes(a.title))
      .map(a => `${rec.unlockedTitles.includes(a.title) ? '✅' : '🔒'} **${a.title}** - ${a.how}`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'Every achievement unlocked. Legend.'));
    return true;
  }
  if (sub === 'leaderboard') {
    const rows = Object.entries(ctx.store.data.users || {})
      .map(([id, r]) => ({ id, n: (r.unlockedTitles || []).length }))
      .filter(r => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10)
      .map((r, i) => `${i + 1}. <@${r.id}> - ${r.n} title(s)`);
    await reply(interaction, { embeds: [embed('🏆 Achievement leaderboard', rows.length ? rows.join('\n') : 'No achievements unlocked yet.')] });
    return true;
  }
  return false;
}

/* ---------------- VIP ---------------- */
async function handleVip(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const active = u.vipUntil > Date.now();
  if (sub === 'claim') {
    const held = ['vip-30d', 'vip-7d', 'vip-72h', 'vip-24h'].find(id => (u.items[id] || 0) > 0);
    if (!held) {
      await reply(interaction, eph('👑 No VIP Access ticket held. Win one from drops, boxes and events, then claim here.'));
      return true;
    }
    return redeemItem(ctx, interaction, held, null);
  }
  if (sub === 'status') {
    await reply(interaction, eph(active
      ? `👑 VIP Access active until <t:${Math.floor(u.vipUntil / 1000)}:f> (<t:${Math.floor(u.vipUntil / 1000)}:R>).`
      : '👑 No VIP Access running right now.'));
    return true;
  }
  if (sub === 'perks' || sub === 'lounge') {
    const poster = attach('posters/rewards-drops-lucky-kb.jpg');
    const loungeId = ctx.config.vipLoungeChannelId;
    const e = embed('👑 Temporary VIP voice access',
      ['Exclusive access to the VIP voice channels for a limited time.',
       loungeId ? `🔊 VIP Swamp Lounge: <#${loungeId}>` : '🔊 VIP Swamp Lounge (staff wire it in /setup)',
       'Also in the swamp: Game Zone · Smoke & Chill · Social Lounge',
       'Durations: 24 hours, 72 hours, 7 days, 30 days. The bot removes access automatically when it expires.'].join('\n'));
    if (poster) e.setImage('attachment://rewards-drops-lucky-kb.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'history') {
    const rows = u.vipHistory.slice(-10).reverse()
      .map(h => `👑 ${h.hours}h VIP - until <t:${Math.floor(h.until / 1000)}:f>`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'No VIP history yet.'));
    return true;
  }
  return false;
}

/* ---------------- volunteer Swamp Hosts ---------------- */
async function handleHost(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'apply') {
    if (state.hostApps.some(a => a.userId === interaction.user.id && a.status === 'pending')) {
      await reply(interaction, eph('🎙️ Your host application is already with staff.'));
      return true;
    }
    state.hostApps.push({ userId: interaction.user.id, status: 'pending', at: Date.now(), note: interaction.options.getString('note') || '' });
    save(ctx);
    await postToSetChannel(ctx, interaction.guild, ctx.config.modChannelId, {
      content: `🎙️ **Swamp Host application** - <@${interaction.user.id}> wants to volunteer. Approve with \`/hostadmin approve\`.`,
    });
    const poster = attach('posters/host-volunteers.jpg');
    await reply(interaction, {
      content: '🎙️ Application sent. Approved volunteers receive the **Swamp Host** role. SwampVoodoo is the host - Raven, Lilith, Venom and Ember are the faces of host rewards.',
      files: poster ? [poster] : [], ephemeral: true,
    });
    return true;
  }
  if (sub === 'schedule') {
    const rows = WEEKLY_EVENTS.map(e => `${e.emoji} **${e.name}** - ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][e.day]} ${e.time} Atlantic`);
    await reply(interaction, { embeds: [embed('🎙️ Events needing hosts', rows.join('\n') + '\n\nVolunteer with /host volunteer event:<name>.')] });
    return true;
  }
  if (sub === 'volunteer' || sub === 'cancel' || sub === 'start' || sub === 'finish') {
    const eventName = interaction.options.getString('event');
    if (sub === 'volunteer') {
      const approved = state.hostApps.some(a => a.userId === interaction.user.id && a.status === 'approved')
        || u.rolesOwned.includes('swamp-host');
      if (!approved) { await reply(interaction, eph('🎙️ Apply first with /host apply - approved volunteers get the Swamp Host role.')); return true; }
      state.hostVolunteers.push({ userId: interaction.user.id, eventName, at: Date.now(), done: false });
      save(ctx);
      await reply(interaction, `🎙️ <@${interaction.user.id}> is hosting **${eventName}**. The swamp thanks its hosts.`);
      return true;
    }
    if (sub === 'cancel') {
      const i = state.hostVolunteers.findIndex(v => v.userId === interaction.user.id && v.eventName === eventName && !v.done);
      if (i >= 0) state.hostVolunteers.splice(i, 1);
      save(ctx);
      await reply(interaction, eph(`🎙️ Hosting cancelled for **${eventName}**.`));
      return true;
    }
    if (sub === 'start') {
      await reply(interaction, `🎙️ **${eventName}** is live, hosted by <@${interaction.user.id}>! Check in with /event checkin.`);
      return true;
    }
    // finish: record participation, host count + achievement
    const v = state.hostVolunteers.find(x => x.userId === interaction.user.id && x.eventName === eventName && !x.done);
    if (v) v.done = true;
    u.hostCount += 1;
    recordHistory(u, `Hosted ${eventName}`);
    audit(state, interaction.user.id, 'host-finish', eventName);
    const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
    save(ctx);
    await reply(interaction, `🎙️ **${eventName}** wrapped. Host credit banked for <@${interaction.user.id}> (${u.hostCount} hosted).` + achievementLine(fresh));
    return true;
  }
  if (sub === 'profile') {
    const approved = state.hostApps.some(a => a.userId === interaction.user.id && a.status === 'approved');
    await reply(interaction, eph(`🎙️ Host profile: ${approved || u.rolesOwned.includes('swamp-host') ? '**Swamp Host** ✅' : 'not an approved host yet (/host apply)'}\nEvents hosted: **${u.hostCount}**`));
    return true;
  }
  if (sub === 'rewards' || sub === 'claim') {
    if (sub === 'rewards') {
      const poster = attach('posters/booster-host-rewards.jpg');
      const e = embed('🎙️ Host rewards',
        'Host rewards feature Raven, Lilith, Venom and Ember: voodoo doll characters, achievement titles, temporary VIP voice access, collectible cards and seasonal mystery boxes.\nClaim after hosting with /host claim.');
      if (poster) e.setImage('attachment://booster-host-rewards.jpg');
      await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
      return true;
    }
    const key = weekKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
    if (u.lastHostClaimKey === key) { await reply(interaction, eph('🎙️ Host reward already claimed this week.')); return true; }
    if (u.hostCount < 1) { await reply(interaction, eph('🎙️ Host an event first (/host volunteer, then /host finish), then claim.')); return true; }
    u.lastHostClaimKey = key;
    await ctx.bucksBridge.adjust(rec, 100, 'host reward');
    grantItem(u, 'vip-24h');
    recordHistory(u, 'Claimed host reward');
    save(ctx);
    await reply(interaction, '🎙️ Host reward: **+100 Swamp Bucks** and a **VIP Access - 24 hours** ticket. Thank you for hosting the swamp.');
    return true;
  }
  if (sub === 'leaderboard' || sub === 'walloffame') {
    const rows = Object.entries(ctx.store.data.users || {})
      .map(([id, r]) => ({ id, n: ensureUserRewards(r).hostCount }))
      .filter(r => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10)
      .map((r, i) => `${i + 1}. <@${r.id}> - ${r.n} event(s) hosted`);
    await reply(interaction, { embeds: [embed('🎙️ Host leaderboard', rows.length ? rows.join('\n') : 'No hosts on the board yet. SwampVoodoo is the host - volunteers welcome.')] });
    return true;
  }
  if (sub === 'history') {
    const rows = state.hostVolunteers.filter(v => v.userId === interaction.user.id)
      .slice(-10).reverse().map(v => `🎙️ **${v.eventName}** ${v.done ? '(hosted ✅)' : '(volunteered)'} <t:${Math.floor(v.at / 1000)}:R>`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'No hosting history yet.'));
    return true;
  }
  return false;
}

/* ---------------- community events ---------------- */
function todayEvent(ctx) {
  const day = halifaxWeekday(new Date(), ctx.tz || 'America/Halifax');
  return WEEKLY_EVENTS.find(e => e.day === day);
}
async function handleEventRewards(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  if (sub === 'calendar') {
    const ordered = [...WEEKLY_EVENTS].sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7));
    await reply(interaction, {
      embeds: [embed('📅 THE SWAMP Weekly Calendar (Atlantic)',
        ordered.map(e => `${e.emoji} **${dayNames[e.day]}** - ${e.name} · ${e.time}`).join('\n') +
        '\n\n🐊 Daily Smoke & Social - official host: SwampVoodoo')],
    });
    return true;
  }
  if (sub === 'today') {
    const e = todayEvent(ctx);
    await reply(interaction, `📅 Today in THE SWAMP: ${e.emoji} **${e.name}** at ${e.time} Atlantic. Join with /event join, check in when it starts.`);
    return true;
  }
  if (sub === 'upcoming') {
    const custom = state.events.filter(e => !e.done)
      .map(e => `📅 **${e.name}**${e.when ? ` - ${e.when}` : ''} (host <@${e.hostId}>)`);
    const today = halifaxWeekday(new Date(), ctx.tz || 'America/Halifax');
    const week = [0, 1, 2, 3].map(off => {
      const e = WEEKLY_EVENTS.find(x => x.day === (today + off) % 7);
      return `${e.emoji} **${e.name}** - ${off === 0 ? 'today' : dayNames[e.day]} ${e.time} Atlantic`;
    });
    await reply(interaction, { embeds: [embed('📅 Upcoming events', [...week, ...custom].join('\n'))] });
    return true;
  }
  if (sub === 'join' || sub === 'leave' || sub === 'checkin' || sub === 'claim') {
    const name = interaction.options.getString('event') || (todayEvent(ctx) || {}).name;
    let ev = state.events.find(e => e.name.toLowerCase() === String(name).toLowerCase() && !e.done);
    if (!ev) {
      ev = { id: nextId(state, 'event'), name, when: '', hostId: 'weekly', joins: [], checkins: [], rewardClaimed: [], done: false, at: Date.now() };
      state.events.push(ev);
    }
    if (sub === 'join') {
      if (!ev.joins.includes(interaction.user.id)) ev.joins.push(interaction.user.id);
      save(ctx);
      await reply(interaction, eph(`📅 You're in for **${ev.name}**. Check in when it starts with /event checkin.`));
      return true;
    }
    if (sub === 'leave') {
      ev.joins = ev.joins.filter(id => id !== interaction.user.id);
      save(ctx);
      await reply(interaction, eph(`📅 Left **${ev.name}**.`));
      return true;
    }
    if (sub === 'checkin') {
      let earnedCode = null;
      if (!ev.checkins.includes(interaction.user.id)) {
        ev.checkins.push(interaction.user.id);
        u.eventsAttended += 1;
        recordHistory(u, `Checked in at ${ev.name}`);
        earnedCode = activityCodes.countActivity(ctx, rec, interaction.user.id, 'event', activityCodes.THRESHOLDS.eventEvery);
      }
      const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
      save(ctx);
      await reply(interaction, `📅 <@${interaction.user.id}> checked in at **${ev.name}** (${u.eventsAttended} events attended). Claim your reward with /event claim.` + achievementLine(fresh) + activityCodes.publicNote(earnedCode));
      return true;
    }
    // claim attendance reward once per event
    if (!ev.checkins.includes(interaction.user.id)) {
      await reply(interaction, eph('📅 Check in first with /event checkin, then claim.'));
      return true;
    }
    if (ev.rewardClaimed.includes(interaction.user.id)) {
      await reply(interaction, eph('📅 Event reward already claimed for this one.'));
      return true;
    }
    ev.rewardClaimed.push(interaction.user.id);
    await ctx.bucksBridge.adjust(rec, 50, 'event attendance');
    recordHistory(u, `Event reward: ${ev.name}`);
    const fresh = await checkAchievements(ctx, interaction.guild, interaction.member, rec);
    save(ctx);
    await reply(interaction, `📅 Event reward: **+50 Swamp Bucks** for showing up to **${ev.name}**.` + achievementLine(fresh));
    return true;
  }
  if (sub === 'rewards') {
    await reply(interaction, eph('📅 Event rewards: check in for **+50 Swamp Bucks**, host for host rewards, and Event Champion unlocks at 10 events attended. Special drops land in the rewards channel.'));
    return true;
  }
  if (sub === 'leaderboard') {
    const rows = Object.entries(ctx.store.data.users || {})
      .map(([id, r]) => ({ id, n: ensureUserRewards(r).eventsAttended }))
      .filter(r => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10)
      .map((r, i) => `${i + 1}. <@${r.id}> - ${r.n} event(s)`);
    await reply(interaction, { embeds: [embed('📅 Event leaderboard', rows.length ? rows.join('\n') : 'No check-ins yet.')] });
    return true;
  }
  if (sub === 'hosts') {
    const hosts = state.hostVolunteers.filter(v => !v.done).slice(-10)
      .map(v => `🎙️ <@${v.userId}> - **${v.eventName}**`);
    await reply(interaction, eph(`Official host: **SwampVoodoo**. Host reward faces: ${EVENT_HOSTS_FACES.join(', ')}.` +
      (hosts.length ? `\nVolunteered:\n${hosts.join('\n')}` : '\nNo volunteers on the board yet - /host apply.')));
    return true;
  }
  if (sub === 'suggest') {
    const text = interaction.options.getString('idea').slice(0, 300);
    const s = { id: nextId(state, 'suggestion'), userId: interaction.user.id, text, votes: [], at: Date.now() };
    state.suggestions.push(s);
    save(ctx);
    await reply(interaction, `📅 Event idea \`${s.id}\` from <@${interaction.user.id}>: **${text}**\nVote with /event vote.`);
    return true;
  }
  if (sub === 'vote') {
    const id = interaction.options.getString('suggestion');
    const s = state.suggestions.find(x => x.id === id)
      || state.suggestions[state.suggestions.length - 1];
    if (!s) { await reply(interaction, eph('No suggestions to vote on yet.')); return true; }
    if (!s.votes.includes(interaction.user.id)) s.votes.push(interaction.user.id);
    save(ctx);
    await reply(interaction, eph(`🗳️ Voted for **${s.text}** (${s.votes.length} vote(s)).`));
    return true;
  }
  return false;
}

/* ---------------- seasonal ---------------- */
async function handleSeasonal(ctx, interaction, group) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (group === 'gingerbread' || group === 'bunny') {
    const label = group === 'gingerbread' ? '🍪 Gingerbread voodoo collectibles' : '🐰 Voodoo rabbit collectibles';
    const owned = (u.seasonal[group] || []);
    const custom = state.customAssets.filter(a => a.season === group);
    await reply(interaction, eph(
      `${label}\n` + (custom.length
        ? custom.map(a => `${owned.includes(a.id) ? '✅' : '🔒'} **${a.name}**`).join('\n')
        : 'This seasonal set is being crafted - artwork lands here when staff register it. No invented cards, ever.')));
    return true;
  }
  if (group === 'christmas') {
    if (sub === 'mysterybox') {
      const spawn = activeBoxSpawns(state).find(s => boxById(s.design).seasonal === 'christmas');
      if (spawn) return claimSpawnedBox(ctx, interaction, spawn.id, 'seasonal-claim');
      await reply(interaction, eph('🎄 No Christmas mystery box is live right now. Watch the rewards channel.'));
      return true;
    }
    const poster = attach('posters/seasonal-swamp-queens.jpg');
    const owned = (u.seasonal.christmas || []).length;
    const e = embed('🎄 Christmas collection',
      SEASONAL_COLLECTIONS.map(n => `🎄 ${n}`).join('\n') +
      `\n\nYour Christmas collectibles: **${owned}** · Christmas box: **${u.boxes.christmas || 0}**\n` +
      'Seasonal mystery boxes run Common → Mythic. Frostbite Gator and Golden Gingerbread unlock from seasonal wins.');
    if (poster) e.setImage('attachment://seasonal-swamp-queens.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  // /season
  if (sub === 'showcase' || sub === 'limited' || sub === 'archive') {
    const poster = attach('posters/seasonal-swamp-queens.jpg');
    const e = embed('🎄 Seasonal collections',
      SEASONAL_COLLECTIONS.map(n => `• ${n}`).join('\n') +
      (sub === 'archive' ? '\n\nRetired seasons stay in your collection forever - nothing you won ever disappears.' : ''));
    if (poster) e.setImage('attachment://seasonal-swamp-queens.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [] });
    return true;
  }
  if (sub === 'claim') {
    const spawn = activeBoxSpawns(state).find(s => boxById(s.design).seasonal);
    if (spawn) return claimSpawnedBox(ctx, interaction, spawn.id, 'seasonal-claim');
    const drop = activeDrops(state)[0];
    if (drop) return claimDrop(ctx, interaction, drop.id);
    await reply(interaction, eph('🎄 No seasonal reward is live right now.'));
    return true;
  }
  if (sub === 'collection') {
    const rows = Object.entries(u.seasonal).map(([k, v]) => `🎄 **${k}**: ${v.length} collectible(s)`);
    await reply(interaction, eph(rows.length ? rows.join('\n') : 'No seasonal collectibles yet.'));
    return true;
  }
  if (sub === 'countdown') {
    const now = new Date();
    const year = now.getFullYear();
    let christmas = new Date(year, 11, 25);
    if (christmas < now) christmas = new Date(year + 1, 11, 25);
    const days = Math.ceil((christmas - now) / 86400000);
    await reply(interaction, eph(`🎄 Christmas in THE SWAMP: **${days} day(s)** to go. Seasonal boxes and the Frostbite Gator ride along.`));
    return true;
  }
  return false;
}

/* ---------------- general ---------------- */
const HELP_LINES = [
  '🎁 **Mystery Boxes:** /mysterybox claim · reveal · collection · showcase · rarity · history · winners · remaining · inspect',
  '👑 **Swamp Queens:** /queens showcase · collection · missing · inspect · rare · download · favourite · progress',
  '🪡 **Voodoo Dolls:** /voodoodolls showcase · collection · missing · inspect · download · rare · favourite · progress',
  "🤴 **Men's Collection:** /menscollection showcase · collection · missing · inspect · carousel (Swamp Kings, men's dolls, Swamp Relics)",
  "🏷️ **Men's Stickers:** /menstickers showcase · collection · missing · inspect · carousel",
  '🎠 **3D Card Carousel:** /carousel open - flip cards, play signature sounds, pet Dillon\'s Dog',
  '🃏 **Collection:** /collection view · member · complete · missing · duplicates · rare · stats · leaderboard · inventory · privacy',
  '🔄 **Trade:** /trade offer · accept · decline · cancel · browse · wishlist · history · /gift card · /gift box · /wishlist add · remove · view',
  '🎉 **Rewards:** /daily claim · streak · /weekly claim · /drop claim · active · countdown · history · winners · /reward redeem · history · showcase · download',
  "💎 **Booster Vault:** /booster vault · claim · perks · collection · mysterybox · status · voicechannel · permissions · customise · walloffame · anniversary",
  '🎨 **Custom rewards:** /artwork · /pfp · /banner · /sticker · /emoji · /customdoll',
  '👑 **Roles & titles:** /roles showcase · owned · redeem · colour · /titles showcase · owned · equip · unequip · /achievements view · missing · leaderboard',
  '🔊 **VIP:** /vip claim · status · perks · lounge · history',
  '🎙️ **Hosts & events:** /host apply · schedule · volunteer · cancel · profile · rewards · claim · leaderboard · history · walloffame · start · finish · /event calendar · today · upcoming · join · leave · checkin · rewards · claim · leaderboard · hosts · suggest · vote',
  '🎄 **Seasonal:** /season showcase · claim · collection · countdown · limited · archive · /christmas showcase · collection · mysterybox · /gingerbread collection · /bunny collection',
  '🔢 **Counting:** count in the counting channel for extra Swamp Bucks + the Voodoo VIP role · /counting stats · leaderboard · next · rewards · record · history · rules',
];
async function handleGeneral(ctx, interaction) {
  const cmd = interaction.commandName;
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (cmd === 'swamphelp') {
    await reply(interaction, { embeds: [embed('🐊 THE SWAMP Rewards - command directory', HELP_LINES.join('\n'))] });
    return true;
  }
  if (cmd === 'swamprewards') {
    const poster = attach('posters/rewards-and-drops.jpg');
    const e = embed('🎉 THE SWAMP Rewards & Drops',
      'Free rewards and drops: custom roles and colours, personalized animated PFPs and banners, custom stickers and emojis, exclusive collectible artwork, temporary VIP voice access, custom voodoo doll characters, achievement titles, booster and host recognition, Swamp Queen cards and seasonal mystery boxes.\n\nStart with /mysterybox showcase, /collection view or /drop active.');
    if (poster) e.setImage('attachment://rewards-and-drops.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [], components: collectionButtons() });
    return true;
  }
  if (cmd === 'swampprofile') {
    await reply(interaction, await collectionPayload(ctx, interaction.guild, interaction.user, rec, interaction.user.id));
    return true;
  }
  if (cmd === 'swampstats') {
    const stats = collectionStats(u);
    await reply(interaction, eph([
      `💰 Swamp Bucks: **${rec.swampBucks}** · Level **${xpLib.levelFromXp(rec.xp).level}**`,
      `🃏 Cards **${stats.total}/26** (${stats.percent}%) · 🎁 Boxes won **${u.boxesWon}** · 🎉 Drops won **${u.dropsWon}**`,
      `🔢 Counts **${u.counts}** · 🔄 Trades **${u.tradesDone}** · 📅 Events **${u.eventsAttended}** · 🎙️ Hosted **${u.hostCount}**`,
      `🏆 Titles **${(rec.unlockedTitles || []).length}** · 👑 VIP ${u.vipUntil > Date.now() ? `until <t:${Math.floor(u.vipUntil / 1000)}:R>` : 'not running'}`,
    ].join('\n')));
    return true;
  }
  if (cmd === 'swampnotifications') {
    const on = interaction.options.getBoolean('on');
    if (on !== null && on !== undefined) { u.notifications = on; save(ctx); }
    await reply(interaction, eph(`🔔 Reward notifications are **${u.notifications ? 'on' : 'off'}**. The King never DMs - announcements land in the rewards channel only.`));
    return true;
  }
  if (cmd === 'swampsupport') {
    const issue = interaction.options.getString('issue').slice(0, 500);
    const state = stateOf(ctx);
    const req = { id: nextId(state, 'request'), userId: interaction.user.id, kind: 'support', details: issue, status: 'pending', at: Date.now(), fileUrl: null };
    state.requests.push(req);
    save(ctx);
    await postToSetChannel(ctx, interaction.guild, ctx.config.modChannelId, {
      content: `🛟 **Reward support** \`${req.id}\` - <@${interaction.user.id}>: ${issue}`,
    });
    await reply(interaction, eph(`🛟 Support request sent to staff (\`${req.id}\`). No DMs - staff answer in-server.`));
    return true;
  }
  return false;
}

/* ---------------- staff admin ---------------- */
async function publishShowcases(ctx, guild, channelId) {
  const state = stateOf(ctx);
  const targetId = channelId || rewardsChannelId(ctx);
  if (!targetId) return { ok: false, reason: 'No rewards channel set - pick one in /setup panel (Rewards page) first.' };
  const queensPoster = attach('posters/swamp-queens-showcase.jpg');
  const dollsPoster = attach('posters/voodoo-dolls-showcase.jpg');
  const qEmbed = embed('👑 Swamp Queens Collection Cards',
    'All 13 Swamp Queens available to collect. Win them from Mystery Boxes - every box reveals one queen and one doll.\n' +
    QUEENS.map(c => `${rarityById(c.rarity).emoji} **${c.name}** - ${rarityById(c.rarity).name}`).join('\n'));
  if (queensPoster) qEmbed.setImage('attachment://swamp-queens-showcase.jpg');
  const dEmbed = embed('🪡 Swamp Queen Voodoo Doll Collection Cards',
    'All 13 Voodoo Dolls available to collect.\n' +
    DOLLS.map(c => `${rarityById(c.rarity).emoji} **${c.name}** - ${rarityById(c.rarity).name}`).join('\n'));
  if (dollsPoster) dEmbed.setImage('attachment://voodoo-dolls-showcase.jpg');
  let lastError = null;
  const editOrPost = async (msgId, payload) => {
    if (msgId && state.showcase.channelId === targetId && guild) {
      const { msg: old } = await panelPost.fetchPanelMessage(guild, targetId, msgId, 'showcase');
      if (old) { const r = await panelPost.editPanel(old, payload, 'showcase');
        if (r.msg) return r.msg; lastError = r.error; if (!r.gone) return null; }
    }
    const posted = await postToSetChannelResult(ctx, guild, targetId, payload, 'showcase');
    if (!posted.msg) lastError = posted.error;
    return posted.msg;
  };
  const qMsg = await editOrPost(state.showcase.queensMessageId,
    { embeds: [qEmbed], files: queensPoster ? [queensPoster] : [], components: collectionButtons() });
  const dMsg = await editOrPost(state.showcase.dollsMessageId,
    { embeds: [dEmbed], files: dollsPoster ? [dollsPoster] : [], components: collectionButtons() });
  if (!qMsg || !dMsg) return { ok: false, reason: `The King could not post in that channel: ${lastError || 'unknown error'}` };
  // Pin the first two showcases in the rewards channel.
  try { await qMsg.pin(); } catch { /* pin permission is staff's call */ }
  try { await dMsg.pin(); } catch { /* same */ }
  state.showcase = { channelId: targetId, queensMessageId: qMsg.id, dollsMessageId: dMsg.id };
  audit(state, 'staff', 'showcase-publish', targetId);
  save(ctx);
  return { ok: true };
}

/* Owner 2026-12-30: rewards + men's collection + women's collection
 * all in ONE channel - the rewards channel ONLY. Saved pick first;
 * if that ID is unknown/deleted, exact-name rewards channel in the
 * guild (owner 2026-12-31 fix), saved config untouched.
 * Exactly one pinned post each: adopt/edit, delete own duplicates. */
function collectionsPayloads() {
  const list = (cards) => cards.map(c => `${rarityById(c.rarity).emoji} **${c.name}** - ${rarityById(c.rarity).name}`).join('\n');
  const rewardsPoster = attach('posters/rewards-and-drops.jpg');
  const rewardsEmbed = embed('🎟️ THE SWAMP Rewards',
    REWARD_ITEMS.map(i => `• **${i.name}**`).join('\n') +
    '\n\nWin these from drops, mystery boxes, the booster vault and events. Redeem with /reward redeem.');
  if (rewardsPoster) rewardsEmbed.setImage('attachment://rewards-and-drops.jpg');
  const mensPoster = attach(COLLECTIONS.king.poster);
  const mensEmbed = embed("🤴 Men's Collection",
    ['king', 'mendoll', 'relic'].map(k => `**${COLLECTIONS[k].emoji} ${COLLECTIONS[k].title}**\n${list(COLLECTIONS[k].cards)}`).join('\n\n'));
  if (mensPoster) mensEmbed.setImage(`attachment://${path.basename(COLLECTIONS.king.poster)}`);
  const womensPoster = attach(COLLECTIONS.queen.poster);
  const womensEmbed = embed("👑 Women's Collection",
    ['queen', 'doll'].map(k => `**${COLLECTIONS[k].emoji} ${COLLECTIONS[k].title}**\n${list(COLLECTIONS[k].cards)}`).join('\n\n'));
  if (womensPoster) womensEmbed.setImage(`attachment://${path.basename(COLLECTIONS.queen.poster)}`);
  return [
    { key: 'rewardsMessageId', title: 'THE SWAMP Rewards', payload: { embeds: [rewardsEmbed], files: rewardsPoster ? [rewardsPoster] : [], components: collectionButtons() } },
    { key: 'mensMessageId', title: "Men's Collection", payload: { embeds: [mensEmbed], files: mensPoster ? [mensPoster] : [], components: collectionButtons() } },
    { key: 'womensMessageId', title: "Women's Collection", payload: { embeds: [womensEmbed], files: womensPoster ? [womensPoster] : [], components: collectionButtons() } },
  ];
}
let collectionsEnsureInFlight = null;
async function ensureRewardsCollections(ctx, guild, onlyKey) {
  if (collectionsEnsureInFlight) return collectionsEnsureInFlight;
  collectionsEnsureInFlight = (async () => {
    const state = stateOf(ctx);
    if (!state.showcase) state.showcase = {};
    let channelId = ctx && ctx.config && ctx.config.rewardsChannelId;
    let g = guild || null;
    if (!g && ctx.client && ctx.client.guilds) {
      const guildId = ctx.config.guildId;
      if (guildId && ctx.client.guilds.cache) g = ctx.client.guilds.cache.get(guildId) || null;
      if (!g && guildId && typeof ctx.client.guilds.fetch === 'function')
        g = await ctx.client.guilds.fetch(guildId).catch(() => null);
    }
    if (!g) return { complete: false, reason: 'guild not available' };
    let channel = null; let error = null;
    if (channelId) ({ channel, error } = await panelPost.resolveChannel(g, channelId, 'rewards-collections'));
    if (!channel || !channel.messages) {
      /* Owner 2026-12-31 "Fix it then": saved rewards pick is an
       * unknown/deleted channel. Resolve the actual rewards CHANNEL
       * by exact normalized name ("rewards" / "🏅rewards") in this
       * guild, code resolution only - saved config NOT changed.
       * Never womens-
       * collection, never bump-rewards, bump pick untouched, saved
       * panel otherwise untouched. Ambiguous/none: post nowhere. */
      const unknown = !channelId || /unknown channel|10003/i.test(error || '');
      if (!unknown) {
        state.showcase.collectionsError = error || 'channel not resolvable'; save(ctx);
        return { complete: false, reason: state.showcase.collectionsError };
      }
      let all = [];
      try { if (g.channels && g.channels.cache && typeof g.channels.cache.values === 'function') all = [...g.channels.cache.values()]; } catch { /* fetch below */ }
      if (!all.length && g.channels && typeof g.channels.fetch === 'function') {
        try { const fetched = await g.channels.fetch(); if (fetched) all = [...fetched.values()]; } catch { /* evidence below */ }
      }
      const norm = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const textish = all.filter(c => c && c.id && c.id !== channelId && typeof c.send === 'function' && c.messages);
      const matches = textish.filter(c => norm(c.name) === 'rewards');
      if (matches.length !== 1) {
        const seen = textish.filter(c => norm(c.name).includes('reward')).map(c => `${c.name} (${c.id})`).join(', ') || 'none';
        state.showcase.collectionsError = `saved rewards channel ${channelId || 'unset'} unknown; exact rewards channel ${matches.length ? 'ambiguous' : 'not found'}; reward-named channels seen: ${seen}`;
        save(ctx);
        return { complete: false, reason: state.showcase.collectionsError };
      }
      channel = matches[0];
      state.showcase.collectionsResolvedFrom = channelId || null;
      channelId = channel.id;
      /* Resolution only: saved config/panel values are NOT changed
       * (owner 2026-12-31 "Don't touch nothing saved at all"). Only
       * showcase message records in books are written from posting. */
      console.log(`[rewards-collections] saved rewards channel unknown; resolved #${channel.name} (${channelId}) in code only, saved config untouched`);
    }
    const botId = (g.members && g.members.me && g.members.me.id)
      || (ctx.client && ctx.client.user && ctx.client.user.id) || null;
    const found = [];
    const collect = (coll) => { if (!coll) return;
      const vals = typeof coll.values === 'function' ? coll.values() : coll;
      for (const m of vals) if (m && m.author && botId && m.author.id === botId) found.push(m); };
    if (typeof channel.messages.fetchPinned === 'function')
      collect(await channel.messages.fetchPinned().catch(() => null));
    collect(await channel.messages.fetch({ limit: 100 }).catch(() => null));
    const titleOf = (m) => ((m.embeds || [])[0] && ((m.embeds[0].title) || (m.embeds[0].data && m.embeds[0].data.title))) || '';
    const results = {};
    for (const item of collectionsPayloads().filter(i => !onlyKey || i.key === onlyKey)) {
      const matches = [...new Map(found.filter(m => titleOf(m).includes(item.title)).map(m => [m.id, m])).values()];
      let msg = matches.find(m => m.id === state.showcase[item.key]) || matches.find(m => m.pinned) || matches[0] || null;
      if (msg) {
        const r = await panelPost.editPanel(msg, item.payload, 'rewards-collections');
        if (!r.msg) { state.showcase.collectionsError = r.error || 'edit failed'; save(ctx); return { complete: false, reason: state.showcase.collectionsError, results }; }
        msg = r.msg;
        for (const dup of matches) if (dup.id !== msg.id) { try { await dup.delete(); } catch { /* own duplicate only */ } }
      } else {
        const posted = await panelPost.postPanel(g, channelId, item.payload, 'rewards-collections');
        if (!posted.msg) { state.showcase.collectionsError = posted.error || 'post failed'; save(ctx); return { complete: false, reason: state.showcase.collectionsError, results }; }
        msg = posted.msg;
      }
      if (!msg.pinned) { try { await msg.pin(); } catch { /* pin permission is staff's call */ } }
      state.showcase[item.key] = msg.id; results[item.key] = msg.id;
    }
    state.showcase.collectionsChannelId = channelId;
    state.showcase.collectionsError = null;
    save(ctx);
    console.log(`[rewards-collections] posted in ${channelId}: ${JSON.stringify(results)}`);
    return { complete: true, channelId, results };
  })().catch(e => ({ complete: false, reason: e && e.message })).finally(() => { collectionsEnsureInFlight = null; });
  return collectionsEnsureInFlight;
}

async function handleShowcaseWomensCommand(ctx, interaction) {
  if (!ctx.isMod && !ctx.isAdmin) {
    await interaction.reply({ content: 'Staff only, that one.', ephemeral: true }).catch(() => {});
    return true;
  }
  const res = await ensureRewardsCollections(ctx, interaction.guild, 'womensMessageId');
  const content = res.complete
    ? "📌 Women's Collection showcase posted/pinned in the rewards channel — exactly one, updates in place."
    : `👑 Women's Collection couldn't post: ${res.reason || 'unknown error'}. Nothing was posted anywhere else.`;
  await interaction.reply({ ephemeral: true, content }).catch(() => {});
  return true;
}

function miniGamesEmbed() {
  return embed('🎮 THE SWAMP Mini Games',
    '🌿 **THE SWAMP: HIGH LIFE** - grow, harvest, run the dispensary.\nPlay it: **/highlifeplay**\n\n' +
    '🍻 **The Drowned Gator** - the 18+ swamp pub game.\nPlay it: **/pubgameplay**\n\n' +
    '🍄 **The Bayou Aftertaste** - grow Swamp Shrooms, cook and run the mushroom shop.\nPlay it: **/playbayouaftertaste**\n\n' +
    '👑 **THE SWAMP MINT** - tap the Bayou Coin, mint bills, run your mint empire and play the Bayou Arcade.\nPlay it: **/playtheswampmint**\n\n' +
    '💰 HIGH LIFE, The Drowned Gator and The Bayou Aftertaste pay in real server **Swamp Bucks** - 500 starter Bucks each, gain up to 500 a day playing each one. One wallet: game money IS server money.\n' +
    '👑 In THE SWAMP MINT your fortune saves to your Discord account, and bills exchange into server Swamp Bucks for the Black Market - 100 bills = 1 Buck, up to 500/day. Use **/link** and pick THE SWAMP MINT to connect your Discord in the game.');
}
/** Ensure THE SWAMP Mini Games post exists pinned in the set
 * miniGames channel: scan pins + recent 100 for the bot's own embed,
 * edit that one in place to the 3-game text and pin it, delete bot
 * duplicates of the same embed; if none exists post+pin exactly one.
 * Idempotent on every boot/import, in-flight guarded, never any
 * other channel. */
let miniGamesEnsureInFlight = null;
function isMiniGamesPost(msg, botId) {
  if (!msg || !msg.author || !botId || msg.author.id !== botId) return false;
  return (msg.embeds || []).some(e => {
    const t = (e && (e.title || (e.data && e.data.title))) || '';
    return t.includes('THE SWAMP Mini Games');
  });
}
async function ensureMiniGamesShowcase(ctx, guild) {
  if (miniGamesEnsureInFlight) return miniGamesEnsureInFlight;
  miniGamesEnsureInFlight = (async () => {
    try {
      const channelId = ctx && ctx.config && ctx.config.miniGamesChannelId;
      if (!channelId) return false;
      const state = stateOf(ctx);
      let g = guild || null;
      if (!g && ctx.client && ctx.client.guilds) {
        const guildId = ctx.config.guildId;
        if (guildId && ctx.client.guilds.cache) g = ctx.client.guilds.cache.get(guildId) || null;
        if (!g && guildId && typeof ctx.client.guilds.fetch === 'function')
          g = await ctx.client.guilds.fetch(guildId).catch(() => null);
      }
      if (!g) { console.warn('[mini-games] ensure skipped: guild not available'); return false; }
      const { channel, error } = await panelPost.resolveChannel(g, channelId, 'showcase-games');
      if (!channel || !channel.messages) {
        console.warn(`[mini-games] ensure skipped: channel not resolvable (${error || 'no messages'})`);
        return false;
      }
      const botId = (g.members && g.members.me && g.members.me.id)
        || (ctx.client && ctx.client.user && ctx.client.user.id) || null;
      const found = new Map();
      const collect = (coll) => {
        if (!coll) return;
        const vals = typeof coll.values === 'function' ? coll.values() : coll;
        for (const m of vals) if (isMiniGamesPost(m, botId)) found.set(m.id, m);
      };
      if (typeof channel.messages.fetchPinned === 'function')
        collect(await channel.messages.fetchPinned().catch(() => null));
      collect(await channel.messages.fetch({ limit: 100 }).catch(() => null));
      const savedId = state.showcase && state.showcase.gamesMessageId;
      const posts = [...found.values()];
      const keeper = posts.find(m => m.id === savedId)
        || posts.find(m => m.pinned) || posts[0] || null;
      const payload = { embeds: [miniGamesEmbed()] };
      let msg = keeper;
      if (keeper) {
        const r = await panelPost.editPanel(keeper, payload, 'showcase-games');
        if (!r.msg) { console.warn(`[mini-games] ensure edit failed: ${r.error || 'unknown'}`); return false; }
        msg = r.msg;
        for (const dup of posts) {
          if (dup.id === keeper.id) continue;
          try { await dup.delete(); } catch (e) { console.warn('[mini-games] duplicate delete failed:', e && e.message); }
        }
      } else {
        const posted = await panelPost.postPanel(g, channelId, payload, 'showcase-games');
        if (!posted.msg) { console.warn(`[mini-games] ensure post failed: ${posted.error || 'unknown'}`); return false; }
        msg = posted.msg;
      }
      if (!msg.pinned) { try { await msg.pin(); } catch (e) { console.warn('[mini-games] pin failed:', e && e.message); } }
      state.showcase.gamesMessageId = msg.id;
      state.showcase.gamesChannelId = channelId;
      save(ctx);
      console.log(`[mini-games] showcase pinned in ${channelId} msg ${msg.id} (${keeper ? 'edited' : 'posted'}, ${Math.max(0, posts.length - 1)} duplicates removed)`);
      return true;
    } catch (e) {
      console.warn('[mini-games] ensure failed:', e && e.message);
      return false;
    } finally { miniGamesEnsureInFlight = null; }
  })();
  return miniGamesEnsureInFlight;
}
const refreshMiniGamesShowcase = ensureMiniGamesShowcase;
async function handleAdmin(ctx, interaction) {
  const cmd = interaction.commandName;
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  if (!ctx.isMod) {
    await reply(interaction, eph('Staff only, that one. The King guards the vault.'));
    return true;
  }
  if (cmd === 'showcase') {
    if (sub === 'publish' || sub === 'refresh') {
      const channel = interaction.options.getChannel('channel');
      const res = await publishShowcases(ctx, interaction.guild, channel ? channel.id : null);
      await reply(interaction, eph(res.ok
        ? '📌 Swamp Queens + Voodoo Dolls showcases posted and pinned in the rewards channel, buttons underneath.'
        : `📌 ${res.reason}`));
      return true;
    }
    if (sub === 'games') {
      const channel = interaction.options.getChannel('channel');
      const targetId = channel ? channel.id : ctx.config.miniGamesChannelId;
      if (!targetId) {
        await reply(interaction, eph('🎮 No mini games channel set - pick one in /setup panel (Rewards page), or pass channel: here.'));
        return true;
      }
      const gEmbed = miniGamesEmbed();
      let msg = null;
      if (state.showcase.gamesMessageId && state.showcase.gamesChannelId === targetId) {
        const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, targetId, state.showcase.gamesMessageId, 'showcase-games');
        if (old) { const r = await panelPost.editPanel(old, { embeds: [gEmbed] }, 'showcase-games');
          if (r.msg) msg = r.msg; else if (!r.gone) { await reply(interaction, eph(`🎮 The King could not refresh the mini games post: ${r.error}`)); return true; } }
      }
      let postError = null;
      if (!msg) { const posted = await postToSetChannelResult(ctx, interaction.guild, targetId, { embeds: [gEmbed] }, 'showcase-games'); msg = posted.msg; postError = posted.error; }
      if (msg) { state.showcase.gamesMessageId = msg.id; state.showcase.gamesChannelId = targetId; }
      if (!msg) {
        await reply(interaction, eph(`🎮 The King could not post in that channel: ${postError || 'unknown error'}`));
        return true;
      }
      try { await msg.pin(); } catch { /* pin permission is staff's call */ }
      audit(state, 'staff', 'showcase-games-pin', targetId);
      save(ctx);
      await reply(interaction, eph('📌 Mini games post pinned in the mini games channel - /highlifeplay, /pubgameplay, /playbayouaftertaste and /playtheswampmint, always on show.'));
      return true;
    }
    if (sub === 'configure') {
      await reply(interaction, eph(
        `Showcase wiring: channel ${state.showcase.channelId ? `<#${state.showcase.channelId}>` : '`not published yet`'} · ` +
        `queens msg \`${state.showcase.queensMessageId || '-'}\` · dolls msg \`${state.showcase.dollsMessageId || '-'}\`\n` +
        'Buttons: 👑 Swamp Queens · 🪡 Voodoo Dolls · 🎁 Mystery Boxes · 🔒 Missing Cards · 💎 Rare Collectibles · 🔄 Trade Cards · 🏆 Collection Leaderboard · 📥 Save Individual Cards'));
      return true;
    }
    return true;
  }
  if (cmd === 'boxadmin') {
    if (sub === 'spawn') {
      const design = interaction.options.getString('design') || 'stirring';
      const stock = interaction.options.getInteger('stock') || 1;
      const spawn = await spawnBox(ctx, interaction.guild, design, stock, { createdBy: interaction.user.id, source: 'boxadmin spawn' });
      await reply(interaction, eph(spawn.messageId
        ? `🎁 **${boxById(design).name}** ×${stock} spawned in the rewards channel.`
        : '🎁 Box spawn recorded, but no rewards channel is set to announce it - pick one in /setup panel. Members can still /mysterybox claim.'));
      return true;
    }
    if (sub === 'schedule') {
      const minutes = interaction.options.getInteger('minutes') || 60;
      const design = interaction.options.getString('design') || 'stirring';
      const stock = interaction.options.getInteger('stock') || 1;
      state.boxSchedule.push({ id: nextId(state, 'boxsched'), design, stock, at: Date.now() + minutes * 60000, done: false });
      save(ctx);
      await reply(interaction, eph(`🎁 **${boxById(design).name}** ×${stock} scheduled in ${minutes} minute(s).`));
      return true;
    }
    if (sub === 'odds') {
      const odds = oddsFor(state);
      await reply(interaction, eph('Current rarity odds: ' + odds.map(r => `${r.name} ${r.chance}%`).join(' · ') +
        '\nChange them with /rewardadmin rarity.'));
      return true;
    }
    if (sub === 'test') {
      const design = boxById(interaction.options.getString('design') || 'stirring');
      const queen = rollCard('queen', state);
      const doll = rollCard('doll', state);
      await sendReveal(interaction, { design, queen, doll, roleGranted: false, fresh: [] }, interaction.user);
      await interaction.followUp(eph('🧪 Test reveal only - nothing was awarded or saved.'));
      return true;
    }
    if (sub === 'role') {
      const role = interaction.options.getRole('role');
      const map = { ...((ctx.config && ctx.config.rewardRoleIds) || {}), 'mystery-box': role.id };
      ctx.store.setConfig({ rewardRoleIds: map });
      if (ctx.applyConfig) ctx.applyConfig();
      save(ctx);
      await reply(interaction, eph(`🎁 Mystery Box Holder role wired to <@&${role.id}>. Winners get it the second they win.`));
      return true;
    }
    return true;
  }
  if (cmd === 'dropadmin') {
    if (sub === 'start') {
      const reward = parseRewardSpec(interaction.options.getString('reward'));
      if (!reward) {
        await reply(interaction, eph('Name the reward like `bucks:100`, `box:royal`, `item:vip-24h`, `role:midnight-royalty` or `card:queen-kb`.'));
        return true;
      }
      const stock = interaction.options.getInteger('stock') || 1;
      const drop = await spawnDrop(ctx, interaction.guild, reward, stock, { createdBy: interaction.user.id });
      await reply(interaction, eph(drop.messageId
        ? `🎉 Drop live in the rewards channel: **${rewardLabel(reward)}** ×${stock}.`
        : '🎉 Drop recorded, but no rewards channel is set to announce it. Members can still /drop claim.'));
      return true;
    }
    if (sub === 'schedule') {
      const reward = parseRewardSpec(interaction.options.getString('reward'));
      if (!reward) { await reply(interaction, eph('Name the reward like `bucks:100` or `box:royal`.')); return true; }
      const minutes = interaction.options.getInteger('minutes') || 60;
      const stock = interaction.options.getInteger('stock') || 1;
      state.dropSchedule.push({ id: nextId(state, 'dropsched'), reward, stock, at: Date.now() + minutes * 60000, done: false });
      save(ctx);
      await reply(interaction, eph(`🎉 Drop **${rewardLabel(reward)}** ×${stock} scheduled in ${minutes} minute(s).`));
      return true;
    }
    if (sub === 'end') {
      const drop = activeDrops(state)[0];
      if (drop) { drop.ended = true; save(ctx); }
      await reply(interaction, eph(drop ? `🎉 Drop ended: **${rewardLabel(drop.reward)}**.` : 'No live drop to end.'));
      return true;
    }
    if (sub === 'cancel') {
      let n = 0;
      for (const s of state.dropSchedule) if (!s.done) { s.done = true; n++; }
      save(ctx);
      await reply(interaction, eph(`🎉 ${n} scheduled drop(s) cancelled.`));
      return true;
    }
    return true;
  }
  if (cmd === 'hostadmin') {
    const target = interaction.options.getUser('user');
    if (sub === 'approve' || sub === 'remove') {
      const app = state.hostApps.find(a => a.userId === target.id);
      if (app) app.status = sub === 'approve' ? 'approved' : 'removed';
      else if (sub === 'approve') state.hostApps.push({ userId: target.id, status: 'approved', at: Date.now(), note: '' });
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      if (sub === 'approve') await grantRewardRole(ctx, interaction.guild, member, 'swamp-host');
      else await removeRewardRole(ctx, interaction.guild, member, 'swamp-host');
      audit(state, interaction.user.id, `host-${sub}`, target.id);
      save(ctx);
      await reply(interaction, sub === 'approve'
        ? `🎙️ <@${target.id}> is an approved **Swamp Host** - role granted.`
        : `🎙️ <@${target.id}> removed from Swamp Hosts.`);
      return true;
    }
    if (sub === 'reward') {
      const tRec = recOf(ctx, target.id);
      grantItem(ensureUserRewards(tRec), 'vip-24h');
      await ctx.bucksBridge.adjust(tRec, 100, 'host reward (staff)');
      save(ctx);
      await reply(interaction, `🎙️ Host reward sent to <@${target.id}>: +100 Swamp Bucks + VIP Access 24h ticket.`);
      return true;
    }
    return true;
  }
  if (cmd === 'eventadmin') {
    if (sub === 'create') {
      const name = interaction.options.getString('name');
      const when = interaction.options.getString('when') || '';
      const host = interaction.options.getUser('host');
      state.events.push({
        id: nextId(state, 'event'), name, when, hostId: host ? host.id : interaction.user.id,
        joins: [], checkins: [], rewardClaimed: [], done: false, at: Date.now(),
      });
      save(ctx);
      await postToSetChannel(ctx, interaction.guild, rewardsChannelId(ctx), {
        content: `📅 **New event: ${name}**${when ? ` - ${when}` : ''}${host ? ` hosted by <@${host.id}>` : ''}. Join with /event join.`,
      });
      await reply(interaction, eph(`📅 Event created: **${name}**.`));
      return true;
    }
    if (sub === 'assign') {
      const name = interaction.options.getString('event');
      const host = interaction.options.getUser('host');
      const ev = state.events.find(e => e.name.toLowerCase() === name.toLowerCase() && !e.done);
      if (!ev) { await reply(interaction, eph('No live event by that name.')); return true; }
      ev.hostId = host.id;
      save(ctx);
      await reply(interaction, `📅 <@${host.id}> now hosts **${ev.name}**.`);
      return true;
    }
    if (sub === 'cancel') {
      const name = interaction.options.getString('event');
      const ev = state.events.find(e => e.name.toLowerCase() === name.toLowerCase() && !e.done);
      if (ev) { ev.done = true; save(ctx); }
      await reply(interaction, eph(ev ? `📅 Event cancelled: **${ev.name}**.` : 'No live event by that name.'));
      return true;
    }
    return true;
  }
  // /rewardadmin
  if (sub === 'setup') {
    // Adopt the owner's roles by exact name + find counting/rewards
    // channels by name. Creates nothing.
    const guild = interaction.guild;
    const map = { ...((ctx.config && ctx.config.rewardRoleIds) || {}) };
    const found = [];
    const missing = [];
    for (const def of REWARD_ROLES) {
      const role = guild.roles.cache.find(r => r.name.toLowerCase() === def.name.toLowerCase());
      if (role) { map[def.key] = role.id; found.push(def.name); }
      else missing.push(def.name);
    }
    const patch = { rewardRoleIds: map };
    if (!ctx.config.countingChannelId) {
      const ch = guild.channels.cache.find(c => c.isTextBased() && /counting/i.test(c.name || ''));
      if (ch) patch.countingChannelId = ch.id;
    }
    if (!ctx.config.rewardsChannelId) {
      const ch = guild.channels.cache.find(c => c.isTextBased() && /reward|drop/i.test(c.name || ''));
      if (ch) patch.rewardsChannelId = ch.id;
    }
    if (!ctx.config.vipLoungeChannelId) {
      const ch = guild.channels.cache.find(c => c.isVoiceBased() && /vip/i.test(c.name || ''));
      if (ch) patch.vipLoungeChannelId = ch.id;
    }
    ctx.store.setConfig(patch);
    if (ctx.applyConfig) ctx.applyConfig();
    audit(state, interaction.user.id, 'rewardadmin-setup', `adopted ${found.length} roles`);
    save(ctx);
    await reply(interaction, eph([
      `🐊 Rewards wiring adopted by exact name. Roles wired (${found.length}/15): ${found.join(', ') || 'none'}.`,
      missing.length ? `Still missing - make these roles, then run /rewardadmin setup again: **${missing.join(', ')}**.` : 'All 15 reward roles wired. 👑',
      `Counting channel: ${patch.countingChannelId || ctx.config.countingChannelId ? 'set ✅' : 'not found - pick it in /setup panel (Rewards page)'}`,
      `Rewards channel: ${patch.rewardsChannelId || ctx.config.rewardsChannelId ? 'set ✅' : 'not found - pick it in /setup panel (Rewards page)'}`,
      'Make sure the Crocodile King role sits ABOVE the reward roles, or Discord will not let him hand them out.',
    ].join('\n')));
    return true;
  }
  if (sub === 'grant' || sub === 'revoke') {
    const target = interaction.options.getUser('user');
    const spec = interaction.options.getString('reward');
    const tRec = recOf(ctx, target.id);
    const tU = ensureUserRewards(tRec);
    const reward = parseRewardSpec(spec);
    const cardRef = parseItemRef(spec);
    if (sub === 'grant') {
      if (reward) {
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        const applied = await applyReward(ctx, interaction.guild, member, tRec, reward, 'staff grant');
        audit(state, interaction.user.id, 'grant', `${target.id} ${rewardLabel(reward)}`);
        save(ctx);
        await reply(interaction, `🎟️ Granted <@${target.id}>: **${applied.text}**.`);
        return true;
      }
      if (cardRef) {
        if (cardRef.type === 'box') {
          const member = await interaction.guild.members.fetch(target.id).catch(() => null);
          const result = await winBox(ctx, interaction.guild, member, tRec, cardRef.box.id, 'staff grant');
          save(ctx);
          await reply(interaction, `🎁 Granted <@${target.id}> a **${result.design.name}**: ${result.queen.name} + ${result.doll.name}, Mystery Box Holder role on.`);
          return true;
        }
        grantCard(tU, cardRef.card);
        audit(state, interaction.user.id, 'grant', `${target.id} ${cardRef.label}`);
        save(ctx);
        await reply(interaction, `🃏 Granted <@${target.id}>: **${cardRef.label}**.`);
        return true;
      }
      await reply(interaction, eph('Name it like `bucks:100`, `box:royal`, `item:vip-24h`, `role:midnight-royalty`, `card:queen-kb` or `queen:kb`.'));
      return true;
    }
    // revoke
    if (cardRef && cardRef.type === 'card') {
      const ok = takeCard(tU, cardRef.card);
      audit(state, interaction.user.id, 'revoke', `${target.id} ${cardRef.label}`);
      save(ctx);
      await reply(interaction, eph(ok ? `Removed **${cardRef.label}** from <@${target.id}>.` : 'They did not own that card.'));
      return true;
    }
    if (reward && reward.kind === 'item') {
      if ((tU.items[reward.item] || 0) > 0) tU.items[reward.item] -= 1;
      save(ctx);
      await reply(interaction, eph(`Removed one **${itemById(reward.item).name}** from <@${target.id}>.`));
      return true;
    }
    if (reward && reward.kind === 'role') {
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      await removeRewardRole(ctx, interaction.guild, member, reward.role);
      tU.rolesOwned = tU.rolesOwned.filter(k => k !== reward.role);
      save(ctx);
      await reply(interaction, eph(`Removed **${roleDefByKey(reward.role).name}** from <@${target.id}>.`));
      return true;
    }
    await reply(interaction, eph('Revoke a card (`queen:kb`), item (`item:vip-24h`) or role (`role:midnight-royalty`).'));
    return true;
  }
  if (sub === 'create' || sub === 'edit') {
    const name = interaction.options.getString('name');
    const kind = interaction.options.getString('kind') || 'artwork';
    const rarity = interaction.options.getString('rarity') || 'rare';
    const existing = state.customAssets.find(a => a.name.toLowerCase() === name.toLowerCase());
    if (existing) { existing.kind = kind; existing.rarity = rarity; }
    else state.customAssets.push({ id: nextId(state, 'asset'), name, kind, rarity, url: null, season: kind });
    audit(state, interaction.user.id, `reward-${sub}`, name);
    save(ctx);
    await reply(interaction, eph(`🎨 Reward registered: **${name}** (${kind}, ${rarity}). Attach its artwork with /rewardadmin upload.`));
    return true;
  }
  if (sub === 'stock') {
    const design = interaction.options.getString('design');
    const amount = interaction.options.getInteger('amount');
    state.boxStock[design] = amount;
    save(ctx);
    await reply(interaction, eph(`🎁 Limited stock set: **${boxById(design).name}** - ${amount} remaining.`));
    return true;
  }
  if (sub === 'rarity') {
    const odds = {};
    for (const r of RARITIES) {
      const v = interaction.options.getInteger(r.id);
      if (v !== null && v !== undefined) odds[r.id] = v;
    }
    state.odds = { ...(state.odds || {}), ...odds };
    audit(state, interaction.user.id, 'odds', JSON.stringify(state.odds));
    save(ctx);
    await reply(interaction, eph('💎 Rarity odds now: ' + oddsFor(state).map(r => `${r.name} ${r.chance}%`).join(' · ')));
    return true;
  }
  if (sub === 'upload') {
    const name = interaction.options.getString('name');
    const file = interaction.options.getAttachment('file');
    let entry = state.customAssets.find(a => a.name.toLowerCase() === name.toLowerCase());
    if (!entry) {
      entry = { id: nextId(state, 'asset'), name, kind: 'artwork', rarity: 'rare', url: null, season: null };
      state.customAssets.push(entry);
    }
    entry.url = file.url;
    audit(state, interaction.user.id, 'upload', `${name} ${entry.id}`);
    save(ctx);
    await reply(interaction, eph(`🎨 **${name}** registered as \`${entry.id}\` with its artwork. Note: Discord file links expire - re-upload if it ever goes dark.`));
    return true;
  }
  if (sub === 'audit') {
    const rows = state.audit.slice(-15).reverse()
      .map(a => `\`${a.action}\` ${a.detail} (<t:${Math.floor(a.at / 1000)}:R>)`);
    await reply(interaction, eph(rows.length ? `🛠️ Reward audit log:\n${rows.join('\n')}` : 'Audit log is empty.'));
    return true;
  }
  if (sub === 'backup') {
    const payload = JSON.stringify({
      exportedAt: new Date().toISOString(),
      rewards: state,
      users: Object.fromEntries(Object.entries(ctx.store.data.users || {})
        .map(([id, r]) => [id, ensureUserRewards(r)])),
    }, null, 2);
    await reply(interaction, {
      content: '🛠️ Rewards backup - every collection, box, trade and the audit log. Keep it somewhere safe.',
      files: [new AttachmentBuilder(Buffer.from(payload), { name: 'swamp-rewards-backup.json' })],
      ephemeral: true,
    });
    return true;
  }
  if (sub === 'restore') {
    const file = interaction.options.getAttachment('file');
    try {
      const res = await fetch(file.url);
      const data = await res.json();
      if (!data || typeof data !== 'object' || !data.rewards) throw new Error('not a rewards backup');
      ctx.store.data.rewards = Object.assign(blankRewardsState(), data.rewards);
      for (const [id, u] of Object.entries(data.users || {})) {
        const rec = ctx.store.user(id);
        rec.rewards = Object.assign(blankUserRewards(), u);
      }
      audit(stateOf(ctx), interaction.user.id, 'restore', 'rewards backup restored');
      save(ctx);
      await reply(interaction, eph('🛠️ Rewards restored from backup. Collections, boxes and trades are back on the books.'));
    } catch (e) {
      await reply(interaction, eph(`🛠️ Restore failed (${e.message}). Nothing was changed.`));
    }
    return true;
  }
  if (sub === 'counting') {
    const bucks = interaction.options.getInteger('bucks');
    const milestone = interaction.options.getInteger('milestone');
    const milestoneBucks = interaction.options.getInteger('milestonebucks');
    const current = interaction.options.getInteger('current');
    if (bucks !== null && bucks !== undefined) state.counting.bucksPerCount = bucks;
    if (milestone) state.counting.milestoneEvery = milestone;
    if (milestoneBucks !== null && milestoneBucks !== undefined) state.counting.milestoneBucks = milestoneBucks;
    if (current !== null && current !== undefined) state.counting.current = current;
    save(ctx);
    await reply(interaction, eph(
      `🔢 Counting: next number **${state.counting.current + 1}** · +${state.counting.bucksPerCount} Bucks per correct count · ` +
      `every ${state.counting.milestoneEvery} = +${state.counting.milestoneBucks} Bucks + a mystery box drop.`));
    return true;
  }
  return true;
}

/* ---------------- counting channel ----------------
 * Correct next number = extra Swamp Bucks, silently (check reaction
 * only, never a message per count - no-spam rule). First correct count
 * also grants the Voodoo VIP role; whatever channels that role can see
 * open natively. Owner order 2027-01-02: rewards are still earned
 * exactly as before, but NEVER posted in the counting channel -
 * milestone/VIP/achievement posts and the milestone Mystery Box go
 * to the rewards channel, else croc-throne, else nowhere. */
/* Owner order (2026-12-20): the King's green ✅ for correct
 * counts, not blue. No custom emoji is created. Never a red X.
 * Rewards/roles unchanged. */

/* Counting reward posts: rewards channel first (saved pick, else
 * exact-name rewards channel like the collections fix), else
 * croc-throne (throne/king pick). NEVER the counting channel.
 * Saved config is read only, never changed. */
async function resolveCountingRewardChannelId(ctx, guild) {
  const countingId = ctx && ctx.config && ctx.config.countingChannelId;
  const tryId = async (id) => {
    if (!id || id === countingId || !guild) return null;
    const { channel } = await panelPost.resolveChannel(guild, id, 'counting-rewards');
    return channel && typeof channel.send === 'function' ? channel.id : null;
  };
  const saved = await tryId(ctx && ctx.config && ctx.config.rewardsChannelId);
  if (saved) return saved;
  if (guild && guild.channels) {
    let all = [];
    try { if (guild.channels.cache && typeof guild.channels.cache.values === 'function') all = [...guild.channels.cache.values()]; } catch { /* fetch below */ }
    if (!all.length && typeof guild.channels.fetch === 'function') {
      try { const f = await guild.channels.fetch(); if (f) all = [...f.values()]; } catch { /* throne fallback */ }
    }
    const norm = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const matches = all.filter(c => c && c.id && c.id !== countingId && typeof c.send === 'function' && c.messages && norm(c.name) === 'rewards');
    if (matches.length === 1) return matches[0].id;
  }
  return (await tryId(ctx && ctx.config && ctx.config.throneChannelId))
    || (await tryId(ctx && ctx.config && ctx.config.kingChannelId)) || null;
}
function isCountingRewardSpam(m) {
  const content = String((m && m.content) || '');
  if (/Milestone count by/.test(content)) return true;
  if (/earned (the \*\*Voodoo VIP\*\* role|\*\*Voodoo VIP\*\*) for counting/.test(content)) return true;
  if (/Achievement unlocked:/.test(content) && !/^\d+$/.test(content.trim())) return true;
  /* Any King reward/collection embed in counting is spam (2027-01-02
   * screenshot: collection embed, sealed Mystery Box text, collection
   * buttons). Collect every text surface Discord returns. */
  const parts = [content];
  for (const e of ((m && m.embeds) || [])) {
    const d = (e && e.data) || e || {};
    parts.push(d.title, d.description, d.footer && d.footer.text, d.author && d.author.name);
    for (const f of (d.fields || [])) parts.push(f && f.name, f && f.value);
  }
  const labels = []; const customIds = [];
  const walk = (c) => {
    if (!c || typeof c !== 'object') return;
    const d = c.data || c;
    if (d.label) labels.push(String(d.label));
    if (d.custom_id) customIds.push(String(d.custom_id));
    if (d.customId) customIds.push(String(d.customId));
    for (const child of (c.components || d.components || [])) walk(child);
  };
  for (const row of ((m && m.components) || [])) walk(row);
  const text = parts.filter(Boolean).join('\n');
  if (/Crocodile Bot Rewards/.test(text)) return true;
  if (/A Mystery Box appeared/.test(text)) return true;
  if (/sealed \*\*Mystery Box\*\* is in your collection/.test(text)) return true;
  if (/Flip them in \/carousel|See everything with \/collection view/.test(text)) return true;
  if (customIds.some(id => id.startsWith('rewards:'))) return true;
  const collectionLabels = ['Swamp Queens','Voodoo Dolls','Mystery Boxes','Missing Cards','Rare Collectibles','Trade Cards','Collection Leaderboard','Save Individual Cards'];
  if (labels.some(l => collectionLabels.some(c => l.includes(c)))) return true;
  return false;
}
/* Owner order 2027-01-02: remove the King's OWN reward posts from
 * the counting channel only. Never user/other-bot messages, never
 * reactions (green checks stay). Paginates recent history. */
let countingRewardSweepInFlight = null;
async function sweepCountingRewardSpam(ctx) {
  const channelId = ctx && ctx.config && ctx.config.countingChannelId;
  if (!channelId || !ctx.client || !ctx.client.channels) return { deleted: [], scanned: 0 };
  if (countingRewardSweepInFlight) return countingRewardSweepInFlight;
  countingRewardSweepInFlight = (async () => {
    const deleted = []; let scanned = 0;
    try {
      const channel = await ctx.client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.messages) return { deleted, scanned };
      const botId = ctx.client.user && ctx.client.user.id;
      let before = null;
      for (let page = 0; page < 10; page++) {
        const opts = { limit: 100 }; if (before) opts.before = before;
        const batch = await channel.messages.fetch(opts).catch(() => null);
        if (!batch) break;
        const list = typeof batch.values === 'function' ? [...batch.values()] : (Array.isArray(batch) ? batch : []);
        if (!list.length) break;
        scanned += list.length;
        for (const m of list) {
          if (!m || !botId || !m.author || m.author.id !== botId) continue;
          if (!isCountingRewardSpam(m)) continue;
          try { await m.delete(); deleted.push(m.id); } catch { /* retry next sweep */ }
        }
        before = list[list.length - 1] && list[list.length - 1].id;
        if (!before || list.length < 100) break;
      }
      if (deleted.length) console.log(`[counting] removed ${deleted.length} King reward post(s) from counting channel: ${deleted.join(',')}`);
    } finally { countingRewardSweepInFlight = null; }
    return { deleted, scanned };
  })();
  return countingRewardSweepInFlight;
}

const COUNTING_CHECK = '✅';
function countingCheckEmoji() { return COUNTING_CHECK; }
/* Is this reaction the bot's OWN? discord.js sets reaction.me when
 * the client reacted; the users cache is the fallback proof. Never
 * touch anyone else's reactions. */
function reactionIsOwn(reaction, me) {
  if (!reaction || !me) return false;
  if (reaction.me === true) return true;
  const cache = reaction.users && reaction.users.cache;
  return !!(cache && ((typeof cache.has === 'function' && cache.has(me))
    || (typeof cache.get === 'function' && cache.get(me))));
}
function findReaction(message, key) {
  const cache = message && message.reactions && message.reactions.cache;
  if (!cache) return null;
  if (typeof cache.get === 'function') {
    const direct = cache.get(key) || cache.get(key.replace(/\uFE0F/g, ''));
    if (direct) return direct;
  }
  const bare = key.replace(/\uFE0F/g, '');
  const values = typeof cache.values === 'function' ? [...cache.values()] : [];
  return values.find(r => r && r.emoji && String(r.emoji.name || '').replace(/\uFE0F/g, '') === bare) || null;
}
function ownReaction(message, key, me) {
  const reaction = findReaction(message, key);
  return reactionIsOwn(reaction, me) ? reaction : null;
}
/* Fetched messages often have reaction.me=false and an EMPTY users
 * cache even for the bot's own reactions - that is why the live
 * sweep swapped nothing. Fetch the reaction's users (limit 100)
 * and check the bot id there; me/cache are only the fast path.
 * Returns { reaction, own, known }: known=false when the users
 * fetch failed, so the sweep stays pending and retries. */
async function ownReactionFetched(message, key, me) {
  const reaction = findReaction(message, key);
  if (!reaction) return { reaction: null, own: false, known: true };
  if (reactionIsOwn(reaction, me)) return { reaction, own: true, known: true };
  const fetchUsers = reaction.users && reaction.users.fetch;
  if (typeof fetchUsers !== 'function') return { reaction, own: false, known: true };
  let users;
  try { users = await fetchUsers.call(reaction.users, { limit: 100 }); }
  catch { return { reaction, own: false, known: false }; }
  let own = false;
  if (users) {
    if (typeof users.has === 'function') own = users.has(me);
    if (!own && typeof users.get === 'function') own = !!users.get(me);
    if (!own && typeof users.values === 'function') own = [...users.values()].some(u => u && u.id === me);
    if (!own && Array.isArray(users)) own = users.some(u => u && u.id === me);
  }
  return { reaction, own, known: true };
}
async function removeOwnReaction(reaction, me) {
  try {
    if (!reaction || !reaction.users || typeof reaction.users.remove !== 'function') return false;
    await reaction.users.remove(me);
    return true;
  } catch { return false; }
}
/* Strip the bot's OWN red X off one counting message (never anyone
 * else's reaction). Owner order: only check marks in counting. */
async function removeOwnX(ctx, message) {
  const me = ctx && ctx.client && ctx.client.user && ctx.client.user.id;
  if (!me) return false;
  const x = await ownReactionFetched(message, '❌', me);
  return x.own ? removeOwnReaction(x.reaction, me) : false;
}

/* Sweep recent 100 counting messages. Owner order (2026-12-20):
 * the King adds his OWN green ✅ to every plain-number count
 * already carrying a green ✅ (the other counting bot's green is
 * left in place - reacting ✅ joins that same reaction), unless
 * the King already reacted ✅ himself. His own stale blue ☑️ and
 * red ❌ come off those counts (users fetched, me/cache can be
 * empty on fetched messages); nobody else's reactions are touched.
 * Nothing posted, rewards/roles unchanged. Returns
 * {scanned,xRemoved,blueRemoved,greenAdded} or null when
 * unfinished so callers retry. */
let countingXSweptFor = null;
let countingXSweptAt = 0;
let countingXSweepInFlight = null;
async function sweepCountingXReactions(ctx) {
  const channelId = ctx && ctx.config && ctx.config.countingChannelId;
  const me = ctx && ctx.client && ctx.client.user && ctx.client.user.id;
  if (!channelId || !me) return null;
  let channel = null;
  try { channel = await ctx.client.channels.fetch(channelId); } catch { /* fall through */ }
  if (!channel && ctx.client.channels && ctx.client.channels.cache) {
    channel = ctx.client.channels.cache.get(channelId) || null;
  }
  if (!channel || !channel.messages || !channel.messages.fetch) return null;
  let recent;
  try { recent = await channel.messages.fetch({ limit: 100 }); } catch { return null; }
  const list = recent && typeof recent.values === 'function' ? [...recent.values()]
    : Array.isArray(recent) ? recent : [];
  const stats = { scanned: list.length, xRemoved: 0, blueRemoved: 0, greenAdded: 0 };
  let complete = true;
  for (const m of list) {
    const x = await ownReactionFetched(m, '❌', me);
    if (!x.known) complete = false;
    if (x.own) {
      if (await removeOwnReaction(x.reaction, me)) stats.xRemoved += 1;
      else complete = false;
    }
    // King's green goes on every plain-number count already
    // green-checked - no run/consecutive limit. The other bot's
    // green stays; the King's own blue comes off only after his
    // green is on, so a right count never loses its check.
    const plainNumber = /^\d+$/.test(String(m.content || '').trim().replace(/,/g, ''));
    if (!plainNumber || !findReaction(m, COUNTING_CHECK)) continue;
    const green = await ownReactionFetched(m, COUNTING_CHECK, me);
    const blue = await ownReactionFetched(m, '☑️', me);
    if (!green.known || !blue.known) { complete = false; continue; }
    if (!green.own) {
      try { await m.react(COUNTING_CHECK); stats.greenAdded += 1; }
      catch { complete = false; continue; }
    }
    if (blue.own) {
      if (await removeOwnReaction(blue.reaction, me)) stats.blueRemoved += 1;
      else complete = false;
    }
  }
  console.log('[counting] sweep', JSON.stringify({ ...stats, complete }));
  if (!complete) return null;
  countingXSweptFor = channelId;
  countingXSweptAt = Date.now();
  return stats;
}
let countingXSweepForcedAt = 0;
function maybeSweepCountingX(ctx, opts = {}) {
  const channelId = ctx && ctx.config && ctx.config.countingChannelId;
  if (!channelId) return Promise.resolve(false); // not wired yet: retry next tick/import
  if (countingXSweepInFlight === channelId) return Promise.resolve(false);
  const fresh = countingXSweptFor === channelId && Date.now() - countingXSweptAt < 60 * 60 * 1000;
  if (fresh && !opts.force) return Promise.resolve(false);
  // Forced sweeps (restarted count / wrong-vs-books) run at most
  // once a minute so a burst of counts can't pile up fetches; the
  // sweep covers the recent 100, handler reacts to new counts itself.
  if (opts.throttleForce && Date.now() - countingXSweepForcedAt < 60 * 1000) return Promise.resolve(false);
  if (opts.throttleForce) countingXSweepForcedAt = Date.now();
  countingXSweepInFlight = channelId; // claim first: one sweep, no pile-up
  return sweepCountingXReactions(ctx)
    .then((removed) => removed !== null)
    .catch(() => false)
    .finally(() => { if (countingXSweepInFlight === channelId) countingXSweepInFlight = null; });
}

/* Previous plain-number message in the counting channel - the
 * VISIBLE sequence members see. The books can be ahead of the
 * channel (count restarted 1..18 while books current=430), so a
 * count continuing the visible run (prev = n-1) is right even
 * when it is behind the books. Returns the number, or null when
 * history cannot be fetched (caller falls back to the books). */
async function previousPlainNumber(ctx, message) {
  let channel = message.channel && message.channel.messages ? message.channel : null;
  if (!channel && ctx.client && ctx.client.channels && ctx.client.channels.fetch) {
    try { channel = await ctx.client.channels.fetch(ctx.config.countingChannelId); } catch { channel = null; }
  }
  if (!channel || !channel.messages || typeof channel.messages.fetch !== 'function') return null;
  let recent;
  try {
    const opts = { limit: 50 };
    if (message.id && /^\d+$/.test(String(message.id))) opts.before = message.id;
    recent = await channel.messages.fetch(opts);
  } catch { return null; }
  const list = recent && typeof recent.values === 'function' ? [...recent.values()]
    : Array.isArray(recent) ? recent : [];
  const sorted = list
    .filter(m => m && m.id !== message.id)
    .sort((a, b) => ((b.createdTimestamp || 0) - (a.createdTimestamp || 0))
      || String(b.id || '').localeCompare(String(a.id || '')));
  for (const m of sorted) {
    const t = String(m.content || '').trim().replace(/,/g, '');
    if (/^\d+$/.test(t)) return parseInt(t, 10);
  }
  return null;
}

async function handleCountingMessage(ctx, message) {
  if (!ctx.config.countingChannelId || message.channelId !== ctx.config.countingChannelId) return false;
  const text = (message.content || '').trim().replace(/,/g, '');
  if (!/^\d+$/.test(text)) return false;
  const state = stateOf(ctx);
  const c = state.counting;
  const n = parseInt(text, 10);
  const rec = recOf(ctx, message.author.id);
  const u = ensureUserRewards(rec);
  // Duplicate delivery of the same message: never double-award/react.
  if (message.id && c.lastMessageId === message.id) return true;
  // First count the bot ever sees: the server was already counting
  // before he arrived, so that number IS the count - never mark it wrong.
  // Books can also lag the channel (restore/deploy while members kept
  // counting): any plausible continuation ahead of the books is the
  // RIGHT number - green check, resync, award. Owner order
  // absolute (2026-12-16, restated 2026-12-20): NO red X in
  // counting EVER, only the green check ✅. Wrong numbers
  // (repeats/backwards/absurd
  // jump) get NO reaction at all and never reset the count; any stale
  // bot X already on the message is stripped.
  maybeSweepCountingX(ctx);
  const baseline = c.current === 0 && c.totalCorrect === 0;
  const plausibleAhead = n > c.current && n - c.current <= 1000;
  // Judge by the visible channel sequence too: a restarted count
  // (1..18 in channel, books current=430) continues prev=n-1, so
  // accept + resync current=n even though the books are ahead.
  // Repeat/backwards against the channel gets no reaction.
  const prev = baseline ? null : await previousPlainNumber(ctx, message);
  const continuesVisible = prev !== null && prev === n - 1;
  const repeatOrBackwards = prev !== null && prev >= n;
  if (!baseline && (repeatOrBackwards || (!plausibleAhead && !continuesVisible))) {
    await removeOwnX(ctx, message);
    // Make sure the sweep runs: it adds the King's ✅ to every
    // green-checked count already in the channel (e.g. the
    // restarted run this message may belong to).
    maybeSweepCountingX(ctx, { force: true, throttleForce: true });
    return true; // wrong number: no reaction, count never resets
  }
  if (continuesVisible && !plausibleAhead) {
    // Restarted run accepted: sweep so the earlier counts in the
    // run (already green-checked by the other bot) get King's ✅.
    maybeSweepCountingX(ctx, { force: true, throttleForce: true });
  }
  c.current = n;
  if (message.id) c.lastMessageId = message.id;
  c.lastUserId = message.author.id;
  c.lastAt = Date.now();
  c.totalCorrect += 1;
  if (n > c.highest) c.highest = n;
  u.counts += 1;
  if (n > u.highestCount) u.highestCount = n;
  // Announce Voodoo VIP ONCE ever (owner order 2026-12-15): rolesOwned
  // is the record. Later counts stay silent even if the role wiring
  // resets; the grant still backfills silently below.
  if (!Array.isArray(u.rolesAnnounced)) u.rolesAnnounced = [...u.rolesOwned];
  const vipRoleId = rewardRoleId(ctx, 'voodoo-vip');
  const alreadyHasVip = !!(vipRoleId && message.member && message.member.roles && message.member.roles.cache.has(vipRoleId));
  if (alreadyHasVip) { // already set before setup re-ran: record silently, never re-announce
    if (!u.rolesOwned.includes('voodoo-vip')) u.rolesOwned.push('voodoo-vip');
    if (!u.rolesAnnounced.includes('voodoo-vip')) u.rolesAnnounced.push('voodoo-vip');
  }
  const firstCount = !u.rolesAnnounced.includes('voodoo-vip');
  // Discover a website-side link first so the reward lands on the
  // shared book (throttled inside syncRecord for unlinked members).
  try { await ctx.bucksBridge.syncRecord(rec); } catch { /* local book carries on */ }
  await ctx.bucksBridge.adjust(rec, c.bucksPerCount, 'counting');
  loansLib.activityRepay(ctx, message.author.id, 'count', message.id || `${n}:${c.totalCorrect}`).catch(() => {}); // 1 SB loan repayment, silent
  u.countingBucks += c.bucksPerCount;
  await removeOwnX(ctx, message);
  try { await message.react(COUNTING_CHECK); } catch { /* best effort */ }
  let roleNote = '';
  if (firstCount || !(message.member && message.member.roles && rewardRoleId(ctx, 'voodoo-vip') && message.member.roles.cache.has(rewardRoleId(ctx, 'voodoo-vip')))) {
    const granted = await grantRewardRole(ctx, message.guild, message.member, 'voodoo-vip');
    if (!firstCount) { /* silent backfill, no message */ }
    else {
      u.rolesAnnounced.push('voodoo-vip');
      roleNote = granted
      ? `\n🪡 <@${message.author.id}> earned the **Voodoo VIP** role for counting - every channel that role opens is yours now.`
      : `\n🪡 <@${message.author.id}> earned **Voodoo VIP** for counting (role lands once staff wire it).`;
    }
  }
  const fresh = await checkAchievements(ctx, message.guild, message.member, rec);
  const milestone = c.milestoneEvery > 0 && n % c.milestoneEvery === 0;
  let earnedCode = null;
  if (milestone) {
    await ctx.bucksBridge.adjust(rec, c.milestoneBucks, 'counting milestone');
    u.countingBucks += c.milestoneBucks;
    earnedCode = activityCodes.earnActivityCode(ctx, rec, message.author.id, 'counting', n);
  }
  save(ctx);
  if (milestone || roleNote || fresh.length) {
    const lines = [];
    if (milestone) lines.push(`🔢 **${n}!** Milestone count by <@${message.author.id}>: +${c.milestoneBucks} Swamp Bucks and a Mystery Box drop is live - /mysterybox claim!` + activityCodes.publicNote(earnedCode));
    if (roleNote) lines.push(roleNote.trim());
    if (fresh.length) lines.push(achievementLine(fresh).trim());
    const rewardChannelId = await resolveCountingRewardChannelId(ctx, message.guild);
    if (rewardChannelId) {
      await postToSetChannel(ctx, message.guild, rewardChannelId, { content: lines.join('\n') });
      if (milestone) {
        await spawnBox(ctx, message.guild, 'stirring', 1, {
          channelId: rewardChannelId, createdBy: 'counting milestone', source: `counting milestone ${n}`,
        });
      }
    }
  }
  return true;
}


/* ---------------- counting commands ---------------- */
async function handleCounting(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const state = stateOf(ctx);
  const c = state.counting;
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (sub === 'stats') {
    await reply(interaction, eph([
      `🔢 Your counting statistics`,
      `Correct counts: **${u.counts}** · Highest number you landed: **${u.highestCount}**`,
      `Swamp Bucks earned counting: **${u.countingBucks}** (+${c.bucksPerCount} per correct count)`,
      u.counts > 0 ? '🪡 **Voodoo VIP** earned from counting ✅' : '🪡 First correct count earns the **Voodoo VIP** role',
      `Server count right now: **${c.current}** - next number is **${c.current + 1}**`,
    ].join('\n')));
    return true;
  }
  if (sub === 'leaderboard') {
    const rows = Object.entries(ctx.store.data.users || {})
      .map(([id, r]) => { const ru = ensureUserRewards(r); return { id, n: ru.counts, bucks: ru.countingBucks }; })
      .filter(r => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10)
      .map((r, i) => `${i + 1}. <@${r.id}> - **${r.n}** correct counts · ${r.bucks} Bucks earned`);
    await reply(interaction, { embeds: [embed('🔢 Top counters', rows.length ? rows.join('\n') : 'No counts on the books yet.')] });
    return true;
  }
  if (sub === 'next') {
    const nextMilestone = c.milestoneEvery > 0
      ? (Math.floor(c.current / c.milestoneEvery) + 1) * c.milestoneEvery : null;
    await reply(interaction, eph(nextMilestone
      ? `🔢 Next reward milestone: **${nextMilestone}** (${nextMilestone - c.current} counts to go). ` +
        `Whoever lands it gets **+${c.milestoneBucks} Swamp Bucks** and a Mystery Box drop spawns in the rewards channel.`
      : '🔢 No milestone is set right now.'));
    return true;
  }
  if (sub === 'rewards') {
    await reply(interaction, eph([
      '🔢 Counting rewards available:',
      `• Every correct count: **+${c.bucksPerCount} Swamp Bucks** (silent, check reaction only)`,
      '• First correct count: **Voodoo VIP** role + every channel it opens',
      `• Every ${c.milestoneEvery} counts: **+${c.milestoneBucks} Swamp Bucks** to whoever lands it + a claimable Mystery Box drop`,
      '• 500 correct counts: **Bayou Legend** title + role',
    ].join('\n')));
    return true;
  }
  if (sub === 'record') {
    await reply(interaction, eph(
      `🔢 Server counting record: **${c.highest}** (highest number ever landed)\n` +
      `Current count: **${c.current}** · Total correct counts all-time: **${c.totalCorrect}**` +
      (c.lastUserId ? `\nLast correct count by <@${c.lastUserId}>` : '')));
    return true;
  }
  if (sub === 'history') {
    const rows = u.rewardHistory
      .filter(h => /count|Voodoo VIP/i.test(h.text)).slice(-10).reverse()
      .map(h => `🔢 ${h.text} (<t:${Math.floor(h.at / 1000)}:R>)`);
    await reply(interaction, eph(
      `Your counting rewards: **${u.counts}** correct counts, **${u.countingBucks}** Swamp Bucks earned` +
      (u.counts > 0 ? ', **Voodoo VIP** role earned' : '') +
      (rows.length ? `\n${rows.join('\n')}` : '')));
    return true;
  }
  if (sub === 'rules') {
    await reply(interaction, { embeds: [embed('🔢 Counting rules', [
      'Count up one number at a time in the counting channel: 1, 2, 3...',
      `Correct number: **+${c.bucksPerCount} Swamp Bucks**, paid silently - the bot only reacts with a green check ✅, it never messages per count.`,
      'Wrong number: no reaction, and the count does **not** reset. Just post the right next number - only check marks in counting, never a red X.',
      'First correct count earns the **Voodoo VIP** role and every channel that role opens.',
      `Every ${c.milestoneEvery} counts pays a milestone bonus + spawns a Mystery Box drop.`,
      'Numbers only in the counting channel - chat goes in the chat channels.',
    ].join('\n'))] });
    return true;
  }
  return false;
}

/* ---------------- buttons ---------------- */
async function handleComponent(ctx, interaction) {
  const id = interaction.customId || '';
  if (!id.startsWith('rewards:')) return false;
  const [, action, arg] = id.split(':');
  const rec = recOf(ctx, interaction.user.id);
  const u = ensureUserRewards(rec);
  if (action === 'claimbox') { await claimSpawnedBox(ctx, interaction, arg); return true; }
  if (action === 'claimdrop') { await claimDrop(ctx, interaction, arg); return true; }
  if (action === 'queens' || action === 'dolls') {
    const kind = action === 'queens' ? 'queen' : 'doll';
    const cards = kind === 'queen' ? QUEENS : DOLLS;
    const posterRel = kind === 'queen' ? 'posters/swamp-queens-showcase.jpg' : 'posters/voodoo-dolls-showcase.jpg';
    const poster = attach(posterRel);
    const e = embed(kind === 'queen' ? '👑 Swamp Queens' : '🪡 Voodoo Dolls',
      cardListText(u, cards, 'all'));
    if (poster) e.setImage(`attachment://${path.basename(posterRel)}`);
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [], components: collectionButtons(), ephemeral: true });
    return true;
  }
  if (action === 'boxes') {
    const poster = attach('posters/mystery-boxes-collection.jpg');
    const e = embed('🎁 Mystery Boxes',
      BOX_DESIGNS.map(b => `${(u.boxes[b.id] || 0) > 0 ? '✅' : '🔒'} **${b.name}**${(u.boxes[b.id] || 0) > 1 ? ` ×${u.boxes[b.id]}` : ''}`).join('\n'));
    if (poster) e.setImage('attachment://mystery-boxes-collection.jpg');
    await reply(interaction, { embeds: [e], files: poster ? [poster] : [], components: collectionButtons(), ephemeral: true });
    return true;
  }
  if (action === 'missing') {
    await reply(interaction, { embeds: [embed('🔒 Missing collectibles', Object.values(COLLECTIONS).map(c => `**${c.emoji} ${c.title}**\n${cardListText(u, c.cards, 'missing')}`).join('\n\n'))], ephemeral: true });
    return true;
  }
  if (action === 'rare') {
    const rare = ALL_CARDS.filter(c => RARITY_RANK[c.rarity] >= RARITY_RANK.rare && ownedCount(u, c) > 0);
    await reply(interaction, eph(rare.length
      ? `💎 Your rare collectibles:\n${rare.map(c => cardLine(c, ownedCount(u, c))).join('\n')}`
      : '💎 No Rare-or-better cards yet.'));
    return true;
  }
  if (action === 'trade') {
    const dupes = ALL_CARDS.filter(c => ownedCount(u, c) > 1);
    await reply(interaction, eph(dupes.length
      ? `🔄 Your duplicates: ${dupes.map(c => `**${c.name}** ×${ownedCount(u, c)}`).join(', ')}\nOffer one with /trade offer user:@member item:queen:kb want:doll:nyx`
      : '🔄 No duplicates to trade yet. /trade browse shows what others could trade.'));
    return true;
  }
  if (action === 'leaderboard') {
    const rows = leaderboardRows(ctx).map((r, i) => `${i + 1}. <@${r.id}> - **${r.total}/${ALL_CARDS.length}** (${r.percent}%)`);
    await reply(interaction, eph(rows.length ? `🏆 Collection Leaderboard\n${rows.join('\n')}` : '🏆 No collections yet.'));
    return true;
  }
  if (action === 'savecards') {
    const owned = ALL_CARDS.filter(c => ownedCount(u, c) > 0);
    await reply(interaction, eph(owned.length
      ? `📥 Save your collectibles one by one:\n${owned.slice(0, 30).map(c => `• ${c.kind}:${c.key} - **${c.name}** (${COLLECTIONS[c.kind].title})`).join('\n')}${owned.length > 30 ? `\n…and ${owned.length - 30} more in /collection view` : ''}`
      : '📥 No cards owned yet - win a Mystery Box first.'));
    return true;
  }
  return false;
}

/* ---------------- sweep: expiry + schedules ----------------
 * Runs on the bot's minute tick. Removes expired VIP roles, fires
 * scheduled drops/boxes into the rewards channel only. Never DMs,
 * never posts anywhere else. */
async function rewardsSweep(ctx) {
  if (!ctx.config.guildId || !ctx.client) return;
  let guild;
  try { guild = await ctx.client.guilds.fetch(ctx.config.guildId); } catch { return; }
  const state = stateOf(ctx);
  const now = Date.now();
  let changed = false;
  for (const [id, rec] of Object.entries(ctx.store.data.users || {})) {
    const u = ensureUserRewards(rec);
    if (u.vipUntil && u.vipUntil <= now) {
      u.vipUntil = 0;
      changed = true;
      const member = await guild.members.fetch(id).catch(() => null);
      if (member) await removeRewardRole(ctx, guild, member, 'vip-access');
      audit(state, 'bot', 'vip-expired', id);
    }
  }
  for (const s of state.dropSchedule || []) {
    if (!s.done && s.at <= now) {
      s.done = true; changed = true; save(ctx); // stamp before spawn: restart/import never re-drops
      await spawnDrop(ctx, guild, s.reward, s.stock, { createdBy: 'schedule' });
    }
  }
  for (const s of state.boxSchedule || []) {
    if (!s.done && s.at <= now) {
      s.done = true; changed = true; save(ctx); // stamp before spawn
      await spawnBox(ctx, guild, s.design, s.stock, { createdBy: 'schedule', source: 'scheduled drop' });
    }
  }
  for (const d of state.drops) if (!d.ended && d.endsAt && d.endsAt <= now) { d.ended = true; changed = true; }
  for (const s of state.boxSpawns) if (!s.ended && s.endsAt && s.endsAt <= now) { s.ended = true; changed = true; }
  if (changed) save(ctx);
}

/* ---------------- router ---------------- */
const REWARD_COMMANDS = new Set([
  'mysterybox', 'queens', 'voodoodolls', 'collection', 'trade', 'gift', 'counting',
  'wishlist', 'weekly', 'drop', 'reward', 'booster', 'artwork', 'pfp',
  'banner', 'sticker', 'emoji', 'customdoll', 'roles', 'titles',
  'achievements', 'vip', 'host', 'season', 'christmas', 'gingerbread',
  'bunny', 'rewardadmin', 'dropadmin', 'boxadmin', 'hostadmin',
  'eventadmin', 'showcase', 'menscollection', 'menstickers', 'carousel',
  'swamphelp', 'swamprewards', 'swampprofile',
  'swampstats', 'swampnotifications', 'swampsupport',
]);
async function handleRewardsCommand(ctx, interaction) {
  const cmd = interaction.commandName;
  if (!REWARD_COMMANDS.has(cmd)) return false;
  if (cmd === 'counting') return handleCounting(ctx, interaction);
  if (cmd === 'mysterybox') return handleMysterybox(ctx, interaction);
  if (cmd === 'queens') return handleCardGroup(ctx, interaction, 'queen');
  if (cmd === 'voodoodolls') return handleCardGroup(ctx, interaction, 'doll');
  if (cmd === 'menscollection') return handleMens(ctx, interaction, ['king', 'mendoll', 'relic']);
  if (cmd === 'menstickers') return handleMens(ctx, interaction, ['sticker']);
  if (cmd === 'carousel') return require('./carousel').handleCarouselCommand(ctx, interaction);
  if (cmd === 'collection') return handleCollection(ctx, interaction);
  if (cmd === 'trade') return handleTrade(ctx, interaction);
  if (cmd === 'gift') return handleGift(ctx, interaction);
  if (cmd === 'wishlist') return handleWishlist(ctx, interaction);
  if (cmd === 'weekly') return handleWeekly(ctx, interaction);
  if (cmd === 'drop') return handleDrop(ctx, interaction);
  if (cmd === 'reward') return handleReward(ctx, interaction);
  if (cmd === 'booster') return handleBooster(ctx, interaction);
  if (REQUEST_GROUPS[cmd]) return handleRequestGroup(ctx, interaction, cmd);
  if (cmd === 'roles') return handleRoles(ctx, interaction);
  if (cmd === 'titles') return handleTitles(ctx, interaction);
  if (cmd === 'achievements') return handleAchievements(ctx, interaction);
  if (cmd === 'vip') return handleVip(ctx, interaction);
  if (cmd === 'host') return handleHost(ctx, interaction);
  if (cmd === 'season' || cmd === 'christmas' || cmd === 'gingerbread' || cmd === 'bunny') {
    return handleSeasonal(ctx, interaction, cmd);
  }
  if (['rewardadmin', 'dropadmin', 'boxadmin', 'hostadmin', 'eventadmin', 'showcase'].includes(cmd)) {
    return handleAdmin(ctx, interaction);
  }
  return handleGeneral(ctx, interaction);
}

module.exports = {
  RARITIES, rarityById, RARITY_RANK, QUEENS, DOLLS, KINGS, MENDOLLS, RELICS, STICKERS, CLAN_CARDS,
  COLLECTIONS, ALL_CARDS, ORGANS, organById, organDetailLines, organFlipButton, organFlipRow,
  LIGHTERS, lighterById, lighterDetailLines, lighterFlipButton, lighterFlipRow, lighterFlipRows, cardById, findCard, cardEmbed, recOf, embed, attach,
  BOX_DESIGNS, boxById, REWARD_ROLES, roleDefByKey, ACHIEVEMENTS, REWARD_ITEMS,
  itemById, WEEKLY_EVENTS, SEASONAL_COLLECTIONS,
  blankRewardsState, blankUserRewards, ensureRewardsState, ensureUserRewards,
  oddsFor, rollRarity, rollCard, ownedCount, collectionStats, grantCard, grantOrgan, grantLighter, takeCard,
  parseItemRef, ownsItemRef, moveItemRef, weekKeyInHalifax, halifaxHour, halifaxWeekday,
  parseRewardSpec, rewardLabel, collectionButtons, collectionPayload, HELP_LINES, REWARD_COMMANDS,
  handleRewardsCommand, handleComponent, handleCountingMessage, countingCheckEmoji, sweepCountingXReactions, maybeSweepCountingX, sweepCountingRewardSpam, isCountingRewardSpam, resolveCountingRewardChannelId, rewardsSweep,
  COUNTING_CHECK,
  handleEventRewards, winBox, spawnBox, spawnDrop, publishShowcases, ensureRewardsCollections, collectionsPayloads, handleShowcaseWomensCommand,
  checkAchievements, grantRewardRole, assetExists, miniGamesEmbed, refreshMiniGamesShowcase, ensureMiniGamesShowcase,
};
