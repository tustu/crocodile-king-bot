'use strict';
/**
 * The Crocodile King PROFILE SYSTEM - visual swamp profile cards.
 *
 * The card is a GENERATED IMAGE (800x400, @napi-rs/canvas), layered
 * bottom to top, no exceptions:
 *   (1) background banner (owned theme / custom URL / time-of-day gradient)
 *       + habitat strip along the bottom
 *   (2) user avatar (circular clip, top-left) + equipped frame ring
 *   (3) pet base sprite, bottom-right (64x64 grid, mood variant)
 *   (4) text & UI (username, level, bio, XP bar, stats, pet name + level,
 *       speech bubble, stamps, aura ring)
 * All layers load in parallel (Promise.all); export is canvas.encode('png')
 * as an AttachmentBuilder named profile.png. No pet cosmetics exist.
 *
 * The Discord reply pairs the image with a compact embed carrying the
 * showcase slots and the guestbook notes (text lives better there).
 * Pure logic (privacy, showcase, wall, timezone, rarity, moods) is
 * dependency-free and unit-tested; only renderProfileCard needs canvas.
 */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const xpLib = require('./xp');
const lootLib = require('./loot');
const titlesLib = require('./titles');
const avatarLib = require('./avatarframe');
const backgroundsLib = require('./backgrounds');
const petsLib = require('./pets');
const { ladderTitleFor } = require('./config');

const CARD_W = 1200;
const CARD_H = 675;
const BIO_MAX = 160;
const MOOD_MAX = 40;
const WALL_MAX = 20;
const WALL_NOTE_MAX = 200;
const SHOWCASE_MAX = 4;

/* ---------------- profile record ---------------- */
function blankProfile() {
  return {
    bio: '',
    favColor: null,        // '#RRGGBB' card accent, or null
    privacy: { rank: true, inventory: true, activity: true, balance: true },
    banner: null,          // owned background id, or null (equipped default)
    bannerUrl: null,       // custom banner image URL, or null
    style: 'trading',      // 'trading' | 'passport'
    timezone: 'America/Halifax',
    mood: null,            // mood id from MOODS, or null
    showcase: [],          // [{ kind, value }] max 4, pinned order
    pet: null,             // { species, name, xp, fedAt, adoptedAt }
    wall: [],              // [{ by, name, text, stamp, at }] newest first, max 20
    habitat: 'bayou',      // habitat strip theme
    layout: { preset: 'classic', petCorner: 'bottom-right', bioPos: 'top', badgesPos: 'top-right' },
    postedMessageId: null, // the permanent card post (Save & post), or null
    postedChannelId: null, // channel holding that post
    // Royal Swamp Player Card (2026-12-16 redesign)
    likes: [],             // userIds who liked this card
    visitors: 0,           // profile view count (not owner)
    lastVisitorId: null,
    featured: [],          // up to 3 collectible names, trophy shelf
    cardBg: null,          // PROFILE_BACKGROUNDS id, or null = clan theme
    cardBgsOwned: [],      // bought shop/seasonal background ids
    levelFrame: null,      // LEVEL_FRAMES id equipped, or null
    signature: '',         // animated signature line
    animated: true,        // GIF card with fireflies/fog/shimmer
    bond: null,            // { type:'married'|'best-friend', partnerId, partnerName }
    bondPending: null,     // { type, fromId, fromName } awaiting accept
  };
}

function ensureProfile(rec) {
  if (!rec.profile || typeof rec.profile !== 'object') rec.profile = blankProfile();
  // Fill missing keys IN PLACE - callers hold a reference to rec.profile
  // and must see later writes (never replace the object identity).
  const p = rec.profile;
  const d = blankProfile();
  for (const k of Object.keys(d)) if (p[k] === undefined) p[k] = d[k];
  p.privacy = Object.assign({ rank: true, inventory: true, activity: true, balance: true }, p.privacy || {});
  if (!Array.isArray(p.showcase)) p.showcase = [];
  if (!Array.isArray(p.wall)) p.wall = [];
  if (!Array.isArray(p.likes)) p.likes = [];
  if (!Array.isArray(p.featured)) p.featured = [];
  if (!Array.isArray(p.cardBgsOwned)) p.cardBgsOwned = [];
  if (typeof p.visitors !== 'number') p.visitors = 0;
  if (!['trading', 'passport'].includes(p.style)) p.style = 'trading';
  p.layout = Object.assign({ preset: 'classic', petCorner: 'bottom-right', bioPos: 'top', badgesPos: 'top-right' }, p.layout || {});
  if (!LAYOUT_PRESETS.some(pr => pr.id === p.layout.preset)) p.layout.preset = 'classic';
  if (!['bottom-right', 'bottom-left', 'top-right'].includes(p.layout.petCorner)) p.layout.petCorner = 'bottom-right';
  if (!['top', 'bottom'].includes(p.layout.bioPos)) p.layout.bioPos = 'top';
  if (!['top-right', 'bottom-left', 'hidden'].includes(p.layout.badgesPos)) p.layout.badgesPos = 'top-right';
  return p;
}

/* ---------------- card layout (interactive editor) ----------------
 * Discord has no mouse-drag on a card, so the layout editor is
 * buttons/selects on the owner's own card: three named presets plus
 * per-element slot picks. Every pick re-renders the card live and saves
 * to rec.profile.layout. Collision rules live in the renderer: a pet in
 * the top-right pushes badges to the bottom-left, and bottom-left badges
 * slide right when the pet sits bottom-left. */
const LAYOUT_PRESETS = [
  { id: 'classic', name: 'Classic', blurb: 'Pet bottom-right, bio under your name, badges top-right.', layout: { petCorner: 'bottom-right', bioPos: 'top', badgesPos: 'top-right' } },
  { id: 'pet-first', name: 'Pet First', blurb: 'Pet bottom-left in the spotlight, bio along the bottom, badges tucked away.', layout: { petCorner: 'bottom-left', bioPos: 'bottom', badgesPos: 'hidden' } },
  { id: 'badges-front', name: 'Badges Up Front', blurb: 'Your milestone badges ride the bottom of the card, pet bottom-right.', layout: { petCorner: 'bottom-right', bioPos: 'top', badgesPos: 'bottom-left' } },
];
function layoutPresetById(id) { return LAYOUT_PRESETS.find(pr => pr.id === id) || null; }
/** Apply a preset: sets all three slot picks at once. */
function applyLayoutPreset(profile, presetId) {
  const pr = layoutPresetById(presetId);
  if (!pr) return { ok: false, reason: 'That preset is not on the shelf.' };
  profile.layout = Object.assign({}, profile.layout, pr.layout, { preset: pr.id });
  return { ok: true, preset: pr };
}
const LAYOUT_FIELDS = {
  pet: { key: 'petCorner', values: ['bottom-right', 'bottom-left', 'top-right'] },
  bio: { key: 'bioPos', values: ['top', 'bottom'] },
  badges: { key: 'badgesPos', values: ['top-right', 'bottom-left', 'hidden'] },
};
/** Set one slot pick. A manual pick clears the preset name (it is custom now). */
function setLayoutField(profile, field, value) {
  const def = LAYOUT_FIELDS[field];
  if (!def) return { ok: false, reason: 'That is not a layout slot.' };
  if (!def.values.includes(value)) return { ok: false, reason: 'That is not a slot for this element.' };
  profile.layout[def.key] = value;
  profile.layout.preset = 'custom';
  return { ok: true };
}
function layoutPresetLabel(profile) {
  const pr = layoutPresetById(profile.layout && profile.layout.preset);
  return pr ? pr.name : 'Custom';
}

/* ---------------- privacy ----------------
 * The owner always sees everything. Anyone else sees only the fields
 * the owner left visible. Privacy applies to the PROFILE CARD only. */
function canView(rec, viewerId, field) {
  if (!rec || rec.userId === viewerId) return true;
  const p = ensureProfile(rec);
  return p.privacy[field] !== false;
}

/* ---------------- moods (/moodpick) ---------------- */
const MOODS = [
  { id: 'chill', name: 'Chill', color: 0x26a69a, css: '#26a69a', pet: 'happy', blurb: 'Drifting slow on still water.' },
  { id: 'hyped', name: 'Hyped', color: 0xff7043, css: '#ff7043', pet: 'streak', blurb: 'The swamp is LOUD today.' },
  { id: 'lurking', name: 'Lurking', color: 0x5c6bc0, css: '#5c6bc0', pet: 'happy', blurb: 'Watching from the reeds.' },
  { id: 'salty', name: 'Salty', color: 0x9ccc65, css: '#9ccc65', pet: 'streak', blurb: 'Seasoned by the murk.' },
  { id: 'royal', name: 'Royal', color: 0xffb300, css: '#ffb300', pet: 'streak', blurb: 'The throne notices you.' },
  { id: 'sleepy', name: 'Sleepy', color: 0x3949ab, css: '#3949ab', pet: 'sleeping', blurb: 'Half sunk in the mud, dreaming.' },
];
function moodById(id) { return MOODS.find(m => m.id === id) || null; }

const PRESENCE_COLORS = { online: 0x43b581, idle: 0xfaa61a, dnd: 0xf04747, offline: 0x747f8d };
/** The aura color: picked mood wins, else live presence, else swamp green. */
function auraColor(profile, presenceStatus) {
  const mood = moodById(profile && profile.mood);
  if (mood) return { color: mood.color, css: mood.css, label: mood.name, source: 'mood' };
  if (presenceStatus && PRESENCE_COLORS[presenceStatus]) {
    return { color: PRESENCE_COLORS[presenceStatus], css: '#' + PRESENCE_COLORS[presenceStatus].toString(16).padStart(6, '0'), label: presenceStatus, source: 'presence' };
  }
  return { color: 0x2e7d32, css: '#2e7d32', label: 'swamp', source: 'default' };
}

/** Pet mood resolution: a recent feeding wins; else the owner's picked
 *  mood maps to a sprite; else the derived state (offline/streak/happy). */
function resolvePetMood(pet, profile, ctx = {}) {
  const now = ctx.now || Date.now();
  if (pet && pet.fedAt && now - pet.fedAt < petsLib.EATING_WINDOW_MS) return 'eating';
  const mood = moodById(profile && profile.mood);
  if (mood) return mood.pet;
  return petsLib.petMood(pet, ctx);
}

/* ---------------- time of day ---------------- */
function timeOfDay(date = new Date(), timeZone = 'America/Halifax') {
  let hour = 12;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    hour = parseInt((parts.find(p => p.type === 'hour') || {}).value || '12', 10) % 24;
  } catch { /* invalid zone -> noon */ }
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}
const TIME_LABELS = { dawn: 'Dawn over the bayou', day: 'High sun on the water', dusk: 'Dusk in the reeds', night: 'Neon night in the murk' };
function validTimezone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
function localTimeString(date = new Date(), timeZone = 'America/Halifax') {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date);
  } catch { return ''; }
}

/* ---------------- rarity (trading card border, by level) ---------------- */
const RARITIES = [
  { min: 50, name: 'Crocodile King', color: '#ef5350', int: 0xef5350 },
  { min: 35, name: 'Murk Royalty', color: '#ffb300', int: 0xffb300 },
  { min: 20, name: 'Cypress Guard', color: '#ab47bc', int: 0xab47bc },
  { min: 10, name: 'Gator Friend', color: '#42a5f5', int: 0x42a5f5 },
  { min: 5, name: 'Mud Runner', color: '#26a69a', int: 0x26a69a },
  { min: 1, name: 'Cypress Sprout', color: '#66bb6a', int: 0x66bb6a },
];
function rarityFor(level) {
  return RARITIES.find(r => level >= r.min) || RARITIES[RARITIES.length - 1];
}

/* ---------------- banner URL validation ---------------- */
const IMAGE_EXT = /\.(png|jpe?g|gif|webp)(\?.*)?$/i;
const IMAGE_HOSTS = ['cdn.discordapp.com', 'media.discordapp.net', 'i.imgur.com', 'images.unsplash.com'];
function validateBannerUrl(url) {
  if (!url || typeof url !== 'string') return { ok: false, reason: 'Give me a link to a picture.' };
  let parsed;
  try { parsed = new URL(url.trim()); } catch { return { ok: false, reason: 'That is not a link I can open.' }; }
  if (!['http:', 'https:'].includes(parsed.protocol)) return { ok: false, reason: 'The banner link must start with http(s).' };
  if (IMAGE_EXT.test(parsed.pathname) || IMAGE_HOSTS.includes(parsed.hostname)) return { ok: true, url: parsed.toString() };
  return { ok: false, reason: 'That link does not look like a picture - it needs to end in .png, .jpg, .gif or .webp (or come from Discord/Imgur).' };
}

/* ---------------- showcase slots ---------------- */
const SHOWCASE_KINDS = ['achievement', 'title', 'loot', 'emoji', 'score'];
function addShowcase(profile, kind, value, rec) {
  if (!SHOWCASE_KINDS.includes(kind)) return { ok: false, reason: `Kind must be one of: ${SHOWCASE_KINDS.join(', ')}.` };
  const v = String(value || '').trim();
  if (!v) return { ok: false, reason: 'Say what you are pinning.' };
  if (profile.showcase.length >= SHOWCASE_MAX) return { ok: false, reason: `All ${SHOWCASE_MAX} showcase slots are pinned. Remove one first with /profile showcase remove.` };
  if (profile.showcase.some(s => s.kind === kind && s.value.toLowerCase() === v.toLowerCase())) {
    return { ok: false, reason: 'That one is already pinned.' };
  }
  if (kind === 'achievement' || kind === 'title') {
    const owned = titlesLib.ownedTitles(rec);
    if (!owned.some(t => t.toLowerCase() === v.toLowerCase())) {
      return { ok: false, reason: `You do not own the title "${v}". /title show lists what you actually hold.` };
    }
  }
  if (kind === 'loot') {
    const name = lootLib.LOOT_TABLE.find(i => i.name.toLowerCase() === v.toLowerCase());
    if (!name || lootLib.countItem(rec, name.name) < 1) {
      return { ok: false, reason: `No "${v}" in your bag to pin. Loot drops from /daily, level-ups and events.` };
    }
  }
  if (kind === 'emoji' && v.length > 10) return { ok: false, reason: 'One emoji per slot - keep it short.' };
  if (kind === 'score' && v.length > 40) return { ok: false, reason: 'Scores fit 40 characters. Keep it tight.' };
  profile.showcase.push({ kind, value: v });
  return { ok: true, slot: profile.showcase.length };
}
function removeShowcase(profile, slot) {
  const i = Math.floor(slot) - 1;
  if (i < 0 || i >= profile.showcase.length) return { ok: false, reason: `Slot ${slot} is empty. You have ${profile.showcase.length} pinned.` };
  const removed = profile.showcase.splice(i, 1)[0];
  return { ok: true, removed };
}
const SHOWCASE_ICONS = { achievement: '🏆', title: '✨', loot: '🎒', emoji: '', score: '🎯' };
function showcaseLines(profile) {
  if (!profile.showcase.length) return '';
  return profile.showcase.map((s, i) => `${i + 1}. ${SHOWCASE_ICONS[s.kind] || '📌'} ${s.value}`).join('\n');
}

/* ---------------- guestbook / wall ---------------- */
function addWallNote(profile, note) {
  const text = String(note.text || '').trim().slice(0, WALL_NOTE_MAX);
  if (!text) return { ok: false, reason: 'The note is empty - write something first.' };
  profile.wall.unshift({
    by: note.by, name: String(note.name || 'A swamp friend').slice(0, 32),
    text, stamp: String(note.stamp || '').trim().slice(0, 10), at: Date.now(),
  });
  if (profile.wall.length > WALL_MAX) profile.wall.length = WALL_MAX;
  return { ok: true };
}
function removeWallNote(profile, index, requesterId, ownerId, isMod) {
  if (requesterId !== ownerId && !isMod) return { ok: false, reason: 'Only the card owner or a mod can pull a note off the wall.' };
  const i = Math.floor(index) - 1;
  if (i < 0 || i >= profile.wall.length) return { ok: false, reason: `Note ${index} is not on the wall. There are ${profile.wall.length}.` };
  const removed = profile.wall.splice(i, 1)[0];
  return { ok: true, removed };
}
function wallLines(profile, count = 3) {
  if (!profile.wall.length) return '';
  return profile.wall.slice(0, count).map((n, i) => {
    const stamp = n.stamp ? ` ${n.stamp}` : '';
    return `${i + 1}. "${n.text}" - ${n.name}${stamp}`;
  }).join('\n');
}

/* ---------------- stateless customIds (pf:...) ----------------
 * Same durability rule as the storefront: nothing stored on the message,
 * routing is purely the customId.
 * Guestbook buttons: pf:wall:note:<ownerId>, pf:wall:list:<ownerId>.
 * Guestbook modal: pf:wall:submit:<ownerId>.
 * Layout editor selects: pf:layout:preset|pet|bio|badges:<ownerId>.
 * Save & post button: pf:save:post:<ownerId>. */
function parseCustomId(customId) {
  if (typeof customId !== 'string') return null;
  const parts = customId.split(':');
  if (parts.length !== 4 || parts[0] !== 'pf' || !parts[3]) return null;
  if (parts[1] === 'wall' && ['note', 'list', 'submit'].includes(parts[2])) {
    return { kind: 'wall', action: parts[2], ownerId: parts[3] };
  }
  if (parts[1] === 'layout' && ['preset', 'pet', 'bio', 'badges'].includes(parts[2])) {
    return { kind: 'layout', field: parts[2], ownerId: parts[3] };
  }
  if (parts[1] === 'save' && parts[2] === 'post') {
    return { kind: 'save', action: 'post', ownerId: parts[3] };
  }
  if (parts[1] === 'btn' && PROFILE_BUTTONS.some(b => b.action === parts[2])) {
    return { kind: 'btn', action: parts[2], ownerId: parts[3] };
  }
  if (parts[1] === 'page' && ['1', '2', '3'].includes(parts[2])) {
    return { kind: 'page', page: Number(parts[2]), ownerId: parts[3] };
  }
  if (parts[1] === 'sel' && parts[2]) return { kind: 'sel', field: parts[2], ownerId: parts[3] };
  if (parts[1] === 'modal' && parts[2]) return { kind: 'modal', field: parts[2], ownerId: parts[3] };
  return null;
}
const wallNoteId = (ownerId) => `pf:wall:note:${ownerId}`;
const wallListId = (ownerId) => `pf:wall:list:${ownerId}`;
const wallSubmitId = (ownerId) => `pf:wall:submit:${ownerId}`;
const layoutId = (field, ownerId) => `pf:layout:${field}:${ownerId}`;
const saveId = (ownerId) => `pf:save:post:${ownerId}`;

/* ---------------- layout editor controls ----------------
 * Four select menus, one per row (Discord: one select per row). Only ever
 * attached to the OWNER's own card - strangers get the note button only.
 * Current picks are marked default. */
function buildLayoutControls(ownerId, layout) {
  const { StringSelectMenuBuilder } = require('discord.js');
  const row = (field, placeholder, options) => {
    const select = new StringSelectMenuBuilder()
      .setCustomId(layoutId(field, ownerId))
      .setPlaceholder(placeholder);
    for (const o of options) select.addOptions(o);
    return new ActionRowBuilder().addComponents(select);
  };
  const preset = layout.preset === 'custom' ? null : layout.preset;
  return [
    row('preset', '🎨 Layout preset', LAYOUT_PRESETS.map(pr => ({
      label: pr.name, value: pr.id, description: pr.blurb.slice(0, 100),
      default: preset === pr.id,
    }))),
    row('pet', '🐾 Pet corner', [
      { label: 'Pet: bottom-right', value: 'bottom-right', default: layout.petCorner === 'bottom-right' },
      { label: 'Pet: bottom-left', value: 'bottom-left', default: layout.petCorner === 'bottom-left' },
      { label: 'Pet: top-right', value: 'top-right', default: layout.petCorner === 'top-right' },
    ]),
    row('bio', '✍️ Bio position', [
      { label: 'Bio: under your name', value: 'top', default: layout.bioPos === 'top' },
      { label: 'Bio: along the bottom', value: 'bottom', default: layout.bioPos === 'bottom' },
    ]),
    row('badges', '🏅 Badges position', [
      { label: 'Badges: top-right', value: 'top-right', default: layout.badgesPos === 'top-right' },
      { label: 'Badges: bottom-left', value: 'bottom-left', default: layout.badgesPos === 'bottom-left' },
      { label: 'Badges: hidden', value: 'hidden', default: layout.badgesPos === 'hidden' },
    ]),
  ];
}

/* ---------------- canvas helpers ---------------- */
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
function drawCover(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
async function safeLoad(loadImage, src) {
  if (!src) return null;
  try { return await loadImage(src); } catch { return null; }
}

/* ---------------- Royal Swamp Player Card (2026-12-16) ----------------
 * Collectible card redesign matching the owner's example: THE SWAMP 18+
 * header, ornate gold frame, avatar in ornate circle, big username,
 * Level • Title, clan pill + booster gem, glowing XP bar, bottom stats
 * (Swamp Bucks / Streak / Rep), crowned croc + red moon swamp right.
 * Clan themes, animated GIF (fireflies/fog/water shimmer, booster border
 * pulse), trophy shelf, equipped pet, likes/visitors, bond badge,
 * holographic edition. Public card shows ONLY equipped stuff. */
const CLAN_THEMES = {
  'kings-court': { name: "King's Court", emoji: '👑', sky: ['#1a0205', '#4a0710', '#12030a'], moon: '#ff2233', accent: '#e0112f', glow: '#ff3355', gold: '#d4af37', water: '#2a0a12', pill: '#7a0d1e' },
  'cypress-clan': { name: 'Cypress Clan', emoji: '🌳', sky: ['#02140c', '#0b3d26', '#04150d'], moon: '#b8ffd9', accent: '#17b978', glow: '#3dffb0', gold: '#c9a84c', water: '#06281a', pill: '#0d4d2e' },
  'glowshroom-circle': { name: 'Glowshroom Circle', emoji: '🍄', sky: ['#12021f', '#3b0a5e', '#0d0221'], moon: '#ff4dff', accent: '#b026ff', glow: '#ff5df2', gold: '#d4af37', water: '#1d0636', pill: '#4a1178' },
  none: { name: 'No Clan', emoji: '🐊', sky: ['#050d08', '#123524', '#06120c'], moon: '#e8f5d0', accent: '#2e9e5b', glow: '#7dff9e', gold: '#d4af37', water: '#0a2417', pill: '#173d28' },
};
function themeFor(rec, profile) {
  const bg = profile && profile.cardBg ? profileBgById(profile.cardBg) : null;
  if (bg && bg.theme) return Object.assign({}, CLAN_THEMES[rec.faction] || CLAN_THEMES.none, bg.theme);
  return CLAN_THEMES[rec.faction] || CLAN_THEMES.none;
}
/* Backgrounds: clan (free, auto), seasonal (free in season), shop (Bucks).
 * Prices builder-set placeholders, flagged in delivery. */
const PROFILE_BACKGROUNDS = [
  { id: 'clan', name: 'Clan Theme', kind: 'clan', price: 0 },
  { id: 'christmas', name: '🎄 Christmas Swamp', kind: 'seasonal', months: [11, 0], price: 0, theme: { sky: ['#0a1410', '#173d2a', '#2a0a12'], moon: '#ffd9d9', accent: '#d92638', glow: '#ff5566' } },
  { id: 'halloween', name: '🎃 Halloween Murk', kind: 'seasonal', months: [9], price: 0, theme: { sky: ['#140802', '#3d1a05', '#12030a'], moon: '#ff8c1a', accent: '#ff7b00', glow: '#ffa53d' } },
  { id: 'valentine', name: '💘 Valentine Bayou', kind: 'seasonal', months: [1], price: 0, theme: { sky: ['#1a0210', '#4d0a2e', '#12030a'], moon: '#ff6fa5', accent: '#ff2e7e', glow: '#ff7eb0' } },
  { id: 'blood-moon', name: '🩸 Blood Moon', kind: 'shop', price: 500, theme: { sky: ['#0d0000', '#3d0505', '#0a0000'], moon: '#ff0000', accent: '#cc0000', glow: '#ff2222' } },
  { id: 'golden-throne', name: '👑 Golden Throne', kind: 'shop', price: 1000, theme: { sky: ['#171002', '#4d3605', '#120a02'], moon: '#ffd54f', accent: '#f1c40f', glow: '#ffe082' } },
  { id: 'neon-abyss', name: '🌌 Neon Abyss', kind: 'shop', price: 750, theme: { sky: ['#020617', '#0a2a5e', '#02121f'], moon: '#4dd8ff', accent: '#00b8ff', glow: '#5df2ff' } },
  { id: 'emerald-mist', name: '🌿 Emerald Mist', kind: 'shop', price: 400, theme: { sky: ['#02140c', '#0b4d33', '#04150d'], moon: '#a7ffcb', accent: '#00c853', glow: '#69f0ae' } },
];
function profileBgById(id) { return PROFILE_BACKGROUNDS.find(b => b.id === id) || null; }
function bgAvailable(bg, profile, now = new Date()) {
  if (!bg || bg.kind === 'clan') return true;
  if (bg.kind === 'seasonal') return bg.months.includes(now.getMonth()) || (profile.cardBgsOwned || []).includes(bg.id);
  return (profile.cardBgsOwned || []).includes(bg.id);
}
function buyProfileBg(rec, profile, bgId, now = new Date()) {
  const bg = profileBgById(bgId);
  if (!bg) return { ok: false, reason: 'That background is not on the shelf.' };
  if (bgAvailable(bg, profile, now)) { profile.cardBg = bg.id === 'clan' ? null : bg.id; return { ok: true, bg, charged: 0 }; }
  if (bg.kind === 'seasonal') return { ok: false, reason: `${bg.name} is out of season right now.` };
  if ((rec.swampBucks || 0) < bg.price) return { ok: false, reason: `${bg.name} costs ${bg.price} Swamp Bucks - you have ${rec.swampBucks || 0}.` };
  rec.swampBucks -= bg.price;
  profile.cardBgsOwned.push(bg.id);
  profile.cardBg = bg.id;
  return { ok: true, bg, charged: bg.price };
}
/* Ornate avatar frames unlocked by level (plus owned shop frames). */
const LEVEL_FRAMES = [
  { id: 'bronze', name: '🥉 Bronze Ring', minLevel: 1, color: '#b08d57' },
  { id: 'silver', name: '🥈 Silver Ring', minLevel: 5, color: '#cfd8dc' },
  { id: 'gold', name: '🥇 Royal Gold', minLevel: 10, color: '#f1c40f' },
  { id: 'ruby', name: '♦️ Ruby Crown Ring', minLevel: 20, color: '#e0112f' },
  { id: 'emerald', name: '💚 Emerald Royal', minLevel: 35, color: '#00c853' },
  { id: 'diamond', name: '💎 Diamond Holographic', minLevel: 50, color: '#7df9ff' },
];
function levelFrameById(id) { return LEVEL_FRAMES.find(f => f.id === id) || null; }
function equipLevelFrame(profile, frameId, level) {
  const f = levelFrameById(frameId);
  if (!f) return { ok: false, reason: 'That frame is not in the wardrobe.' };
  if (level < f.minLevel) return { ok: false, reason: `${f.name} unlocks at Level ${f.minLevel} - you are Level ${level}.` };
  profile.levelFrame = f.id;
  return { ok: true, frame: f };
}
function toggleLike(profile, userId, ownerId) {
  if (userId === ownerId) return { ok: false, reason: 'You cannot like your own card.' };
  const i = profile.likes.indexOf(userId);
  if (i >= 0) { profile.likes.splice(i, 1); return { ok: true, liked: false, count: profile.likes.length }; }
  profile.likes.push(userId);
  return { ok: true, liked: true, count: profile.likes.length };
}
function recordVisit(profile, viewerId, ownerId) {
  if (!viewerId || viewerId === ownerId) return profile.visitors;
  profile.visitors = (profile.visitors || 0) + 1;
  profile.lastVisitorId = viewerId;
  return profile.visitors;
}
function setFeatured(profile, slot, name) {
  const i = Math.floor(slot) - 1;
  if (i < 0 || i > 2) return { ok: false, reason: 'Trophy shelf has 3 slots (1-3).' };
  const v = String(name || '').trim().slice(0, 40);
  if (!v) { profile.featured.splice(i, 1); return { ok: true, cleared: true }; }
  profile.featured[i] = v;
  profile.featured = profile.featured.filter(Boolean).slice(0, 3);
  return { ok: true, featured: profile.featured };
}
/* Marriage / best-friend: propose -> other accepts (mutual). */
function proposeBond(profile, type, fromId, fromName) {
  if (!['married', 'best-friend'].includes(type)) return { ok: false, reason: 'Pick married or best-friend.' };
  if (profile.bond) return { ok: false, reason: 'Already bonded - remove the bond first.' };
  profile.bondPending = { type, fromId, fromName: String(fromName || '').slice(0, 32), at: Date.now() };
  return { ok: true };
}
function acceptBond(profile, accepterId, accepterName) {
  const pend = profile.bondPending;
  if (!pend) return { ok: false, reason: 'No bond request waiting.' };
  if (pend.fromId === accepterId) return { ok: false, reason: 'The other member has to accept.' };
  profile.bond = { type: pend.type, partnerId: pend.fromId, partnerName: pend.fromName };
  profile.bondPending = null;
  return { ok: true, bond: profile.bond, accepterName };
}
function bondLabel(profile) {
  if (!profile.bond) return '';
  return profile.bond.type === 'married' ? `💍 Married to ${profile.bond.partnerName}` : `🤝 Best friends with ${profile.bond.partnerName}`;
}
function isHolographic(rec, ctx = {}) {
  const lvl = xpLib.levelFromXp(rec.xp || 0).level;
  return lvl >= 20 || !!ctx.isBooster;
}
function presenceActivity(member) {
  try {
    const acts = (member && member.presence && member.presence.activities) || [];
    const a = acts.find(x => x && x.name && x.type !== 4) || acts[0];
    if (!a || !a.name) return '';
    const verb = { 0: 'Playing', 1: 'Streaming', 2: 'Listening to', 3: 'Watching', 5: 'Competing in' }[a.type] || 'Playing';
    return `${verb} ${a.name}`.slice(0, 60);
  } catch { return ''; }
}

/* ---------------- ALL options as buttons (paginated) ----------------
 * Every profile feature reachable from buttons/selects under the card.
 * Page 1 public, page 2 owner customize, page 3 owner more. customId:
 * pf:btn:<action>:<ownerId> | pf:page:<n>:<ownerId> |
 * pf:sel:<field>:<ownerId> | pf:modal:<field>:<ownerId> */
const PROFILE_BUTTONS = [
  // page 1 - everyone
  { action: 'achievements', label: '🏆 Achievements', page: 1 },
  { action: 'collection', label: '💎 Collection', page: 1 },
  { action: 'pets', label: '🐊 Pets', page: 1 },
  { action: 'guestbook', label: '📖 Guestbook', page: 1 },
  { action: 'gift', label: '🎁 Send Gift', page: 1 },
  { action: 'rep', label: '⭐ Give Rep', page: 1 },
  { action: 'stats', label: '📊 Statistics', page: 1 },
  { action: 'clan', label: '⚔️ Clan', page: 1 },
  { action: 'inventory', label: '🔑 Inventory', page: 1 },
  { action: 'like', label: '❤️ Like', page: 1 },
  // page 2 - owner customize
  { action: 'customize', label: '🎨 Customize Profile', page: 2, owner: true },
  { action: 'background', label: '🖼️ Change Background', page: 2, owner: true },
  { action: 'frame', label: '👑 Equip Frame', page: 2, owner: true },
  { action: 'showcase', label: '📌 Edit Showcase', page: 2, owner: true },
  { action: 'bio', label: '✍️ Edit Bio', page: 2, owner: true },
  { action: 'title', label: '✨ Equip Title', page: 2, owner: true },
  { action: 'pet-equip', label: '🐾 Pet Equip', page: 2, owner: true },
  { action: 'shop', label: '🛒 Background Shop', page: 2, owner: true },
  { action: 'signature', label: '🖋️ Signature', page: 2, owner: true },
  { action: 'animated', label: '🎞️ Animated On/Off', page: 2, owner: true },
  // page 3 - owner more
  { action: 'bond', label: '💍 Marriage / Best Friend', page: 3, owner: true },
  { action: 'seasonal', label: '🎄 Seasonal Edition', page: 3, owner: true },
  { action: 'holographic', label: '🌈 Holographic', page: 3, owner: true },
  { action: 'privacy', label: '🔐 Privacy', page: 3, owner: true },
  { action: 'mood', label: '🎭 Mood', page: 3, owner: true },
  { action: 'layout', label: '🧩 Layout', page: 3, owner: true },
  { action: 'color', label: '🎨 Accent Color', page: 3, owner: true },
  { action: 'save', label: '💾 Save & Post', page: 3, owner: true },
];
const btnId = (action, ownerId) => `pf:btn:${action}:${ownerId}`;
const pageId = (n, ownerId) => `pf:page:${n}:${ownerId}`;
const selId = (field, ownerId) => `pf:sel:${field}:${ownerId}`;
const modalId = (field, ownerId) => `pf:modal:${field}:${ownerId}`;
function buildProfileButtons(ownerId, isOwner, page = 1, profile = null) {
  const maxPage = isOwner ? 3 : 1;
  const pg = Math.min(Math.max(1, page), maxPage);
  const defs = PROFILE_BUTTONS.filter(b => b.page === pg && (!b.owner || isOwner));
  const rows = [];
  for (let i = 0; i < defs.length; i += 5) {
    const row = new ActionRowBuilder();
    for (const b of defs.slice(i, i + 5)) {
      let label = b.label;
      if (b.action === 'like' && profile) label = `❤️ Like (${(profile.likes || []).length})`;
      row.addComponents(new ButtonBuilder().setCustomId(btnId(b.action, ownerId)).setLabel(label.slice(0, 80))
        .setStyle(b.action === 'save' ? ButtonStyle.Success : ButtonStyle.Secondary));
    }
    rows.push(row);
  }
  if (maxPage > 1) {
    const nav = new ActionRowBuilder();
    if (pg > 1) nav.addComponents(new ButtonBuilder().setCustomId(pageId(pg - 1, ownerId)).setLabel('◀ Back').setStyle(ButtonStyle.Primary));
    nav.addComponents(new ButtonBuilder().setCustomId(pageId(pg, ownerId)).setLabel(`Page ${pg}/${maxPage}`).setStyle(ButtonStyle.Secondary).setDisabled(true));
    if (pg < maxPage) nav.addComponents(new ButtonBuilder().setCustomId(pageId(pg + 1, ownerId)).setLabel('More ▶').setStyle(ButtonStyle.Primary));
    rows.push(nav);
  }
  return rows.slice(0, 5);
}

/* ---------------- card drawing ---------------- */
function seededRand(seed) { let s = seed || 12345; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }
function drawScene(c, W, H, theme, phase, bannerImg) {
  const grad = c.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, theme.sky[0]); grad.addColorStop(0.55, theme.sky[1]); grad.addColorStop(1, theme.sky[2]);
  c.fillStyle = grad; c.fillRect(0, 0, W, H);
  if (bannerImg) { drawCover(c, bannerImg, 0, 0, W, H); c.fillStyle = 'rgba(5,2,8,0.62)'; c.fillRect(0, 0, W, H); }
  // moon + glow (right, behind croc)
  const mx = W * 0.82, my = H * 0.24, mr = H * 0.13;
  const mg = c.createRadialGradient(mx, my, mr * 0.3, mx, my, mr * 2.6);
  mg.addColorStop(0, theme.moon); mg.addColorStop(0.35, theme.glow + '55'); mg.addColorStop(1, 'transparent');
  c.fillStyle = mg; c.beginPath(); c.arc(mx, my, mr * 2.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = theme.moon; c.beginPath(); c.arc(mx, my, mr, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(0,0,0,0.18)';
  [[-0.3, -0.2, 0.18], [0.25, 0.3, 0.14], [0.1, -0.45, 0.1]].forEach(([dx, dy, r]) => { c.beginPath(); c.arc(mx + dx * mr, my + dy * mr, r * mr, 0, Math.PI * 2); c.fill(); });
  // cypress silhouettes + hanging moss
  const rnd = seededRand(777);
  c.fillStyle = 'rgba(2,8,5,0.85)';
  for (let i = 0; i < 9; i++) {
    const x = (i / 8) * W + (rnd() - 0.5) * 60, tw = 14 + rnd() * 22, top = H * (0.05 + rnd() * 0.12);
    c.beginPath(); c.moveTo(x - tw, H * 0.78); c.lineTo(x - tw * 0.35, top); c.lineTo(x + tw * 0.35, top); c.lineTo(x + tw, H * 0.78); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(2,8,5,0.7)'; c.lineWidth = 3;
    for (let m = 0; m < 5; m++) {
      const mxp = x + (rnd() - 0.5) * 90;
      c.beginPath(); c.moveTo(mxp, top + rnd() * 40);
      c.quadraticCurveTo(mxp + Math.sin(phase + m) * 6, top + 90, mxp, top + 130 + rnd() * 70); c.stroke();
    }
  }
  // water + shimmer
  const wy = H * 0.74;
  const wg = c.createLinearGradient(0, wy, 0, H);
  wg.addColorStop(0, theme.water); wg.addColorStop(1, '#020604');
  c.fillStyle = wg; c.fillRect(0, wy, W, H - wy);
  c.strokeStyle = theme.glow; c.globalAlpha = 0.35;
  for (let i = 0; i < 26; i++) {
    const y = wy + 8 + rnd() * (H - wy - 90);
    const x = mx - mr * 1.4 + rnd() * mr * 2.8 + Math.sin(phase * 2 + i) * 10;
    c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 18 + rnd() * 46, y); c.stroke();
  }
  c.globalAlpha = 1;
  // fog bands (drift with phase)
  for (let i = 0; i < 3; i++) {
    const fy = H * (0.55 + i * 0.11), off = Math.sin(phase * 0.7 + i * 2) * 60;
    const fg = c.createLinearGradient(0, fy - 26, 0, fy + 26);
    fg.addColorStop(0, 'transparent'); fg.addColorStop(0.5, 'rgba(220,230,220,0.13)'); fg.addColorStop(1, 'transparent');
    c.fillStyle = fg; c.fillRect(off - 80, fy - 26, W + 160, 52);
  }
  // fireflies
  const fr = seededRand(4242);
  for (let i = 0; i < 42; i++) {
    const fx = fr() * W + Math.sin(phase * 1.6 + i * 1.7) * 14;
    const fy = H * 0.15 + fr() * H * 0.6 + Math.cos(phase * 1.3 + i) * 10;
    const a = 0.35 + 0.65 * Math.abs(Math.sin(phase * 2 + i * 2.3));
    c.fillStyle = `rgba(255,240,150,${a})`;
    c.shadowColor = '#ffe97a'; c.shadowBlur = 9;
    c.beginPath(); c.arc(fx, fy, 2.4, 0, Math.PI * 2); c.fill();
  }
  c.shadowBlur = 0;
}
function drawCroc(c, W, H, theme) {
  // Crowned croc head, right side (drawn silhouette with gold crown)
  const x = W * 0.775, y = H * 0.335, s = (H / 675) * 0.80;
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = '#1d2b18';
  c.beginPath(); // head + snout pointing left
  c.moveTo(330, 190); c.quadraticCurveTo(340, 60, 230, 10);
  c.quadraticCurveTo(120, -30, 40, 30); c.quadraticCurveTo(-120, 55, -190, 85);
  c.quadraticCurveTo(-205, 105, -180, 118); c.lineTo(30, 128);
  c.quadraticCurveTo(-60, 150, -150, 168); c.quadraticCurveTo(-185, 185, -150, 200);
  c.quadraticCurveTo(60, 235, 220, 232); c.quadraticCurveTo(330, 228, 330, 190);
  c.closePath(); c.fill();
  c.fillStyle = '#31482a';
  c.beginPath(); c.ellipse(190, 70, 120, 62, -0.15, 0, Math.PI * 2); c.fill();
  // scales
  c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 3;
  for (let i = 0; i < 7; i++) { c.beginPath(); c.arc(90 + i * 34, 52 + (i % 2) * 26, 20, 0.2, 2.6); c.stroke(); }
  // teeth
  c.fillStyle = '#f5ecd7';
  for (let i = 0; i < 11; i++) {
    const tx = -175 + i * 30;
    c.beginPath(); c.moveTo(tx, 122); c.lineTo(tx + 9, 148 + (i % 3) * 5); c.lineTo(tx + 18, 122); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(tx + 6, 176); c.lineTo(tx + 14, 152); c.lineTo(tx + 22, 176); c.closePath(); c.fill();
  }
  // eye
  c.fillStyle = '#ffb300'; c.shadowColor = '#ff8f00'; c.shadowBlur = 14;
  c.beginPath(); c.arc(120, 48, 13, 0, Math.PI * 2); c.fill(); c.shadowBlur = 0;
  c.fillStyle = '#120a02'; c.beginPath(); c.ellipse(120, 48, 4, 11, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#1b2b16'; c.beginPath(); c.arc(-168, 92, 7, 0, Math.PI * 2); c.fill(); // nostril
  // crown
  c.translate(205, -38); c.rotate(0.10);
  c.fillStyle = theme.gold; c.strokeStyle = '#8a6d1f'; c.lineWidth = 3;
  c.beginPath();
  c.moveTo(-72, 34); c.lineTo(-78, -34); c.lineTo(-38, 2); c.lineTo(-14, -52); c.lineTo(12, 0); c.lineTo(40, -46); c.lineTo(58, 4); c.lineTo(82, -28); c.lineTo(76, 34);
  c.closePath(); c.fill(); c.stroke();
  c.fillRect(-72, 34, 148, 20); c.strokeRect(-72, 34, 148, 20);
  [[-50, 44, theme.accent], [0, 44, '#e0112f'], [50, 44, theme.accent], [-14, -58, '#e0112f'], [40, -52, '#00c853']].forEach(([gx, gy, col]) => {
    c.fillStyle = col; c.beginPath(); c.arc(gx, gy, 8, 0, Math.PI * 2); c.fill();
  });
  c.restore();
}
function ornateFrame(c, W, H, theme, pulse) {
  c.strokeStyle = theme.gold; c.lineWidth = 7;
  roundRectPath(c, 10, 10, W - 20, H - 20, 26); c.stroke();
  c.lineWidth = 2; c.strokeStyle = '#8a6d1f';
  roundRectPath(c, 24, 24, W - 48, H - 48, 18); c.stroke();
  if (pulse > 0) {
    c.save(); c.strokeStyle = theme.glow; c.globalAlpha = pulse; c.lineWidth = 4;
    c.shadowColor = theme.glow; c.shadowBlur = 22;
    roundRectPath(c, 17, 17, W - 34, H - 34, 22); c.stroke(); c.restore();
  }
  // corner gems + flourishes
  [[26, 26], [W - 26, 26], [26, H - 26], [W - 26, H - 26]].forEach(([x, y]) => {
    c.fillStyle = theme.accent; c.shadowColor = theme.glow; c.shadowBlur = 12;
    c.beginPath(); c.moveTo(x, y - 13); c.lineTo(x + 10, y); c.lineTo(x, y + 13); c.lineTo(x - 10, y); c.closePath(); c.fill();
    c.shadowBlur = 0;
  });
}
async function loadCardImages(ctx, rec, profile) {
  const { loadImage } = require('@napi-rs/canvas');
  const bannerSrc = profile.bannerUrl
    || (profile.banner && backgroundsLib.backgroundPath(profile.banner))
    || (backgroundsLib.equippedBackground(rec) && backgroundsLib.backgroundPath(backgroundsLib.equippedBackground(rec).id))
    || null;
  const avatarSrc = ctx.user.displayAvatarURL ? ctx.user.displayAvatarURL({ extension: 'png', size: 256 }) : null;
  const frame = avatarLib.equippedFrame(rec);
  const pet = profile.pet;
  const petMood = pet ? resolvePetMood(pet, profile, { ownerStatus: ctx.presence, streak: rec.streak || 0, now: Date.now() }) : null;
  const petSrc = pet && petsLib.speciesById(pet.species) ? petsLib.petSpritePath(pet.species, petMood) : null;
  const [bannerImg, avatarImg, frameImg, petImg] = await Promise.all([
    safeLoad(loadImage, bannerSrc), safeLoad(loadImage, avatarSrc),
    safeLoad(loadImage, frame ? avatarLib.framePath(frame.id) : null), safeLoad(loadImage, petSrc),
  ]);
  return { bannerImg, avatarImg, frameImg, frame, petImg, petMood };
}
function drawCardFrame(c, W, H, ctx, imgs, phase) {
  const { user, rec } = ctx;
  const profile = ensureProfile(rec);
  const theme = themeFor(rec, profile);
  const lvl = xpLib.levelFromXp(rec.xp || 0);
  const isOwner = ctx.viewerId === user.id;
  const show = (f) => isOwner || profile.privacy[f] !== false;
  const booster = !!ctx.isBooster;
  const holo = isHolographic(rec, ctx);
  const S = W / 1200;
  c.save(); c.scale(S, S);
  const w = 1200, h = 675;
  drawScene(c, w, h, theme, phase, imgs.bannerImg);
  drawCroc(c, w, h, theme);
  // dark panel left for readability
  const pg = c.createLinearGradient(0, 0, w * 0.72, 0);
  pg.addColorStop(0, 'rgba(0,0,0,0.72)'); pg.addColorStop(1, 'transparent');
  c.fillStyle = pg; c.fillRect(0, 0, w * 0.72, h);
  // header
  c.textAlign = 'center'; c.fillStyle = theme.gold;
  c.font = 'bold 34px Georgia, serif';
  c.fillText('✦ THE SWAMP 18+ ✦', w / 2, 58);
  c.strokeStyle = theme.gold; c.lineWidth = 2;
  c.beginPath(); c.moveTo(w / 2 - 260, 74); c.lineTo(w / 2 + 260, 74); c.stroke();
  // avatar ornate circle
  const acx = 185, acy = 235, ar = 118;
  c.save();
  c.beginPath(); c.arc(acx, acy, ar, 0, Math.PI * 2); c.clip();
  if (imgs.avatarImg) c.drawImage(imgs.avatarImg, acx - ar, acy - ar, ar * 2, ar * 2);
  else {
    c.fillStyle = theme.pill; c.fillRect(acx - ar, acy - ar, ar * 2, ar * 2);
    c.fillStyle = '#fff'; c.font = 'bold 110px Georgia, serif'; c.textAlign = 'center';
    c.fillText((user.username || '?')[0].toUpperCase(), acx, acy + 40);
  }
  c.restore();
  const lf = levelFrameById(profile.levelFrame);
  const ringCol = lf ? lf.color : theme.gold;
  c.strokeStyle = ringCol; c.lineWidth = 9; c.shadowColor = ringCol; c.shadowBlur = 16;
  c.beginPath(); c.arc(acx, acy, ar + 6, 0, Math.PI * 2); c.stroke(); c.shadowBlur = 0;
  c.strokeStyle = '#8a6d1f'; c.lineWidth = 3;
  c.beginPath(); c.arc(acx, acy, ar + 17, 0, Math.PI * 2); c.stroke();
  for (let i = 0; i < 12; i++) { // ornate beads
    const a = (i / 12) * Math.PI * 2 + phase * 0.15;
    c.fillStyle = i % 3 === 0 ? theme.accent : theme.gold;
    c.beginPath(); c.arc(acx + Math.cos(a) * (ar + 17), acy + Math.sin(a) * (ar + 17), 6, 0, Math.PI * 2); c.fill();
  }
  if (imgs.frameImg && imgs.frame) { // owned shop frame ring over avatar
    try {
      const { createCanvas } = require('@napi-rs/canvas');
      const R = 300, ring = createCanvas(R, R), rc = ring.getContext('2d');
      rc.drawImage(imgs.frameImg, 0, 0, R, R);
      rc.globalCompositeOperation = 'destination-in';
      rc.beginPath(); rc.arc(R / 2, R / 2, R / 2, 0, Math.PI * 2); rc.fill();
      rc.globalCompositeOperation = 'destination-out';
      rc.beginPath(); rc.arc(R / 2, R / 2, (imgs.frame.hole || 0.56) * R / 2, 0, Math.PI * 2); rc.fill();
      c.drawImage(ring, acx - R / 2, acy - R / 2, R, R);
    } catch { /* frame never breaks card */ }
  }
  // username + level/title
  c.textAlign = 'left'; c.fillStyle = '#fff8e7';
  let nameSize = 84;
  const uname = (user.username || 'Swamp Member').slice(0, 24);
  do { c.font = `bold ${nameSize}px Georgia, serif`; nameSize -= 4; } while (c.measureText(uname).width > 560 && nameSize > 36);
  c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 8;
  c.fillText(uname, 345, 215); c.shadowBlur = 0;
  c.font = 'bold 37px Georgia, serif'; c.fillStyle = theme.gold;
  const title = rec.activeTitle || ladderTitleFor(lvl.level);
  c.fillText(show('rank') ? `Level ${lvl.level}  •  ${title}` : title, 348, 268);
  // clan pill + booster
  const pillY = 292;
  c.font = 'bold 27px sans-serif';
  const clanText = `${theme.emoji} ${theme.name}`;
  const pillW = c.measureText(clanText).width + 44;
  roundRectPath(c, 345, pillY, pillW, 46, 23);
  c.fillStyle = theme.pill; c.fill();
  c.strokeStyle = theme.gold; c.lineWidth = 2; c.stroke();
  c.fillStyle = '#fff'; c.fillText(clanText, 367, pillY + 32);
  if (booster) {
    c.fillStyle = '#7df9ff'; c.font = 'bold 27px sans-serif';
    c.fillText('💎 Swamp Booster', 345 + pillW + 22, pillY + 32);
  }
  // bio / activity / bond / signature - only if set
  let ty = 382;
  c.font = '25px sans-serif'; c.fillStyle = 'rgba(255,248,231,0.92)';
  if (profile.bio) { wrapText(c, profile.bio, 540).slice(0, 2).forEach(ln => { c.fillText(ln, 348, ty); ty += 31; }); }
  const activity = ctx.activity || presenceActivity(ctx.member);
  if (activity) { c.fillStyle = theme.glow; c.font = '23px sans-serif'; c.fillText(`🎧 ${activity}`, 348, ty); ty += 30; }
  const bond = bondLabel(profile);
  if (bond) { c.fillStyle = '#ffb7d5'; c.font = 'bold 24px sans-serif'; c.fillText(bond, 348, ty); ty += 30; }
  if (profile.signature) {
    c.save(); c.translate(348, ty + 6); c.rotate(-0.03);
    c.font = 'italic bold 30px Georgia, serif';
    c.fillStyle = `rgba(255,213,79,${0.75 + 0.25 * Math.sin(phase * 2)})`;
    c.fillText(profile.signature.slice(0, 40), 0, 0); c.restore(); ty += 34;
  }
  // XP bar glowing
  const barX = 70, barY = 452, barW = 700, barH = 30;
  c.font = 'bold 25px sans-serif'; c.fillStyle = theme.gold; c.textAlign = 'left';
  if (show('rank')) c.fillText(`${lvl.xpIntoLevel} / ${lvl.xpForNext} XP`, barX, barY - 14);
  c.textAlign = 'right';
  if (show('rank')) c.fillText(`Level ${lvl.level + 1}`, barX + barW, barY - 14);
  c.textAlign = 'left';
  roundRectPath(c, barX, barY, barW, barH, 15);
  c.fillStyle = 'rgba(0,0,0,0.65)'; c.fill();
  c.strokeStyle = theme.gold; c.lineWidth = 2; c.stroke();
  const pct = show('rank') ? Math.max(0, Math.min(1, lvl.xpIntoLevel / Math.max(1, lvl.xpForNext))) : 0;
  if (pct > 0) {
    const xg = c.createLinearGradient(barX, 0, barX + barW, 0);
    xg.addColorStop(0, theme.accent); xg.addColorStop(1, theme.glow);
    roundRectPath(c, barX + 3, barY + 3, Math.max(24, (barW - 6) * pct), barH - 6, 12);
    c.fillStyle = xg; c.shadowColor = theme.glow; c.shadowBlur = 18 + Math.sin(phase * 3) * 7;
    c.fill(); c.shadowBlur = 0;
  }
  // trophy shelf - only if featured
  if (profile.featured.length) {
    c.font = 'bold 22px sans-serif'; c.fillStyle = theme.gold;
    c.fillText('🏆 Trophy Shelf', 800, 452);
    profile.featured.slice(0, 3).forEach((f, i) => {
      const fx = 800 + i * 122;
      roundRectPath(c, fx, 466, 112, 62, 10);
      c.fillStyle = 'rgba(0,0,0,0.55)'; c.fill();
      c.strokeStyle = theme.gold; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#fff8e7'; c.font = 'bold 17px sans-serif'; c.textAlign = 'center';
      wrapText(c, f, 100).slice(0, 2).forEach((ln, j) => c.fillText(ln, fx + 56, 492 + j * 20));
      c.textAlign = 'left';
    });
  }
  // equipped pet beside member - only if pet
  if (profile.pet && imgs.petImg) {
    c.drawImage(imgs.petImg, 800, 330, 104, 104);
    c.font = 'bold 21px sans-serif'; c.fillStyle = '#fff8e7';
    c.fillText(`${(profile.pet.name || 'Pet').slice(0, 16)} Lv ${petsLib.petLevel(profile.pet)}`, 800, 458 - (profile.featured.length ? 118 : 0));
  }
  // bottom stats bar
  const sy = 545;
  roundRectPath(c, 42, sy, w - 84, 96, 16);
  c.fillStyle = 'rgba(3,6,4,0.88)'; c.fill();
  c.strokeStyle = theme.gold; c.lineWidth = 2; c.stroke();
  const stats = [
    { icon: '🪙', value: show('balance') ? `${rec.swampBucks || 0}` : 'Hidden', label: 'Swamp Bucks' },
    { icon: '🔥', value: show('activity') ? `${rec.streak || 0} Day${rec.streak === 1 ? '' : 's'}` : 'Hidden', label: 'Streak' },
    { icon: '⭐', value: `${rec.rep || 0}`, label: 'Rep' },
  ];
  stats.forEach((st, i) => {
    const sx = 90 + i * 370;
    c.font = '44px sans-serif'; c.fillText(st.icon, sx, sy + 62);
    c.font = 'bold 46px Georgia, serif'; c.fillStyle = '#fff8e7';
    c.fillText(st.value, sx + 66, sy + 52);
    c.font = '23px sans-serif'; c.fillStyle = theme.gold;
    c.fillText(st.label, sx + 68, sy + 82);
    if (i < 2) { c.strokeStyle = 'rgba(212,175,55,0.5)'; c.beginPath(); c.moveTo(sx + 330, sy + 16); c.lineTo(sx + 330, sy + 80); c.stroke(); }
  });
  // likes / visitors / holo
  c.font = 'bold 22px sans-serif'; c.fillStyle = 'rgba(255,248,231,0.9)'; c.textAlign = 'right';
  const meta = [`❤️ ${(profile.likes || []).length}`, `👁️ ${profile.visitors || 0}`];
  if (holo) meta.push('🌈 HOLOGRAPHIC');
  c.fillText(meta.join('   '), w - 52, 108);
  c.textAlign = 'left';
  if (holo) { // rainbow sheen sweeping
    c.save(); roundRectPath(c, 10, 10, w - 20, h - 20, 26); c.clip();
    const off = ((phase * 180) % 1600) - 400;
    const hg = c.createLinearGradient(off, 0, off + 420, h);
    hg.addColorStop(0, 'transparent'); hg.addColorStop(0.3, 'rgba(255,0,128,0.10)');
    hg.addColorStop(0.5, 'rgba(0,255,255,0.13)'); hg.addColorStop(0.7, 'rgba(255,255,0,0.10)'); hg.addColorStop(1, 'transparent');
    c.fillStyle = hg; c.fillRect(0, 0, w, h); c.restore();
  }
  ornateFrame(c, w, h, theme, booster ? 0.45 + 0.4 * Math.sin(phase * 3) : 0);
  c.restore();
}
async function renderProfileCard(ctx) {
  const { createCanvas } = require('@napi-rs/canvas');
  const profile = ensureProfile(ctx.rec);
  const imgs = await loadCardImages(ctx, ctx.rec, profile);
  const animated = profile.animated !== false && ctx.animated !== false;
  if (animated) {
    try {
      const { encodeGif } = require('./carousel');
      const W = 800, H = 450, frames = [];
      for (let i = 0; i < 6; i++) {
        const canvas = createCanvas(W, H);
        drawCardFrame(canvas.getContext('2d'), W, H, ctx, imgs, i * (Math.PI / 3));
        frames.push({ data: canvas.getContext('2d').getImageData(0, 0, W, H).data, delay: 18 });
      }
      return new AttachmentBuilder(encodeGif(W, H, frames), { name: 'profile.gif' });
    } catch { /* fall through to PNG */ }
  }
  const canvas = createCanvas(CARD_W, CARD_H);
  drawCardFrame(canvas.getContext('2d'), CARD_W, CARD_H, ctx, imgs, 0.8);
  return new AttachmentBuilder(await canvas.encode('png'), { name: 'profile.png' });
}
async function buildProfileReply(ctx) {
  const { user, rec } = ctx;
  const profile = ensureProfile(rec);
  const attachment = await renderProfileCard(ctx);
  const isOwner = ctx.viewerId === user.id;
  const lvl = xpLib.levelFromXp(rec.xp || 0);
  const theme = themeFor(rec, profile);
  const ext = attachment.name.endsWith('.gif') ? 'gif' : 'png';
  const embed = new EmbedBuilder()
    .setTitle(`👑 ${user.username} — Royal Swamp Player Card`)
    .setColor(parseInt(theme.accent.replace('#', ''), 16))
    .setImage(`attachment://profile.${ext}`)
    .setFooter({ text: `${theme.name} • Level ${lvl.level} ${ladderTitleFor(lvl.level)}${isHolographic(rec, ctx) ? ' • 🌈 Holographic edition' : ''} • ❤️ ${(profile.likes || []).length} • 👁️ ${profile.visitors || 0}` });
  // Only equipped stuff - no empty showcase/guestbook/bio/pet fields.
  const fields = [];
  if (profile.showcase.length) fields.push({ name: '📌 Showcase', value: showcaseLines(profile), inline: false });
  if (profile.wall.length) fields.push({ name: '📖 Guestbook', value: wallLines(profile, 3), inline: false });
  if (fields.length) embed.addFields(fields);
  return { embeds: [embed], files: [attachment], components: buildProfileButtons(user.id, isOwner, ctx.page || 1, profile) };
}

module.exports = {
  CARD_W, CARD_H, BIO_MAX, MOOD_MAX, WALL_MAX, WALL_NOTE_MAX, SHOWCASE_MAX,
  blankProfile, ensureProfile, canView,
  MOODS, moodById, auraColor, resolvePetMood,
  timeOfDay, TIME_LABELS, validTimezone, localTimeString,
  RARITIES, rarityFor,
  validateBannerUrl,
  SHOWCASE_KINDS, addShowcase, removeShowcase, showcaseLines,
  addWallNote, removeWallNote, wallLines,
  parseCustomId, wallNoteId, wallListId, wallSubmitId, layoutId, saveId,
  LAYOUT_PRESETS, layoutPresetById, applyLayoutPreset, setLayoutField, layoutPresetLabel,
  buildLayoutControls,
  CLAN_THEMES, themeFor, PROFILE_BACKGROUNDS, profileBgById, bgAvailable, buyProfileBg,
  LEVEL_FRAMES, levelFrameById, equipLevelFrame, toggleLike, recordVisit, setFeatured,
  proposeBond, acceptBond, bondLabel, isHolographic, presenceActivity,
  PROFILE_BUTTONS, btnId, pageId, selId, modalId, buildProfileButtons,
  renderProfileCard, buildProfileReply,
};
