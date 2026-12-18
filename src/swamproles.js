'use strict';
/** /setswamproles - ADDITIVE module, nothing existing replaced.
 * Admin/mod posts+pins the Swamp role panels ONLY in the channel
 * named king-coms-and-roles (owner screenshot, under Swamp
 * Factions - a separate channel from CROC-THRONE, which is the
 * saved config.kingChannelId). Resolved by normalized channel
 * name from the guild channel list, preferred over kingChannelId;
 * not found = ephemeral notice, posts nowhere, NEVER a throne /
 * kingChannelId / chat fallback.
 * Re-run edits each panel in place, no duplicates: before posting
 * it scans king-coms-and-roles (pinned + recent + saved ids),
 * adopts the existing panel per category even if saved state was
 * lost on a deploy/import, and deletes duplicate copies of its
 * OWN panels only - never user, other-bot or non-panel messages.
 * Banner image on
 * top of each panel, role buttons underneath; a click toggles that
 * role on the clicker only, ephemeral confirm. Roles are adopted by
 * exact name or created (colour roles get their colour; the rest a
 * swamp palette - builder-chosen, owner can recolour). Other bots'
 * roles are never touched. Smoke + Music panels use the owner's
 * exact banners and role lists. Gaming is split into Gamer /
 * Sports-Interest / Gaming Console panels, Colors its own panel,
 * all with the owner's exact list images; old combined Gaming/Vibe
 * panels are deleted as duplicates once the new keepers post.
 * Age Roles and King/Queen gender roles are their own separate
 * panels, each with the owner's exact banner on top. The women's + men's Croc Throne role
 * pickers are also posted+pinned here (exact banners, same toggle
 * buttons, shared picker state) via rolepicker.postPickerPanel -
 * their throne-channel panels and saved state stay untouched. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');
const panelPost = require('./panelpost');
const rolePicker = require('./rolepicker');

const ASSET_DIR = path.join(__dirname, '..', 'assets', 'roles');
/* Builder-chosen swamp palette for non-colour roles (flagged). */
const PALETTE = [0x2e8b57, 0x6a0dad, 0xd4a017, 0x1f7a6d, 0x8b1a4a, 0x3f6212, 0x7c2d12, 0x155e75];
const r = (label, color) => ({ label, ...(color ? { color } : {}) });

const PANELS = [
  { key: 'clan', title: '👑 Clan Roles', banner: 'clan-roles.jpg', colour: 0x6a0dad,
    sections: [{ name: 'Clans', roles: [
      { label: "👑 King's Court", factionId: 'kings-court', color: 0xd4a017 },
      { label: '🌳 Cypress Clan', factionId: 'cypress-clan', color: 0x2e8b57 },
      { label: '🍄 Glowshroom Circle', factionId: 'glowshroom-circle', color: 0x8b5cf6 },
    ] }] },
  { key: 'country', title: '🌎 Countries', banner: 'country-roles.jpg', colour: 0x1f7a6d,
    sections: [{ name: 'Countries', roles: [
      r('🇵🇭 Philippines ・ Isla Afterglow'), r('🇳🇴 Norway ・ Northern Lights Kush'),
      r('🇸🇪 Sweden ・ Midnight Sun Sesh'), r('🇵🇹 Portugal ・ Atlantic Purple Haze'),
      r('🇩🇪 Germany ・ Black Forest Bud'), r('🇳🇱 Netherlands ・ Canal Kush'),
      r('🇲🇽 Mexico ・ Marigold Moon Smoke'), r('🏴󠁧󠁢󠁳󠁣󠁴󠁿 Scotland ・ Highland Haze'),
      r('🇮🇪 Ireland ・ Emerald Bog Bloom'), r('🇬🇷 Greece ・ Mount Olympus OG'),
      r('🇹🇷 Turkey ・ Crescent Moon Kush'), r('🇨🇳 China ・ Jade Lotus Haze'),
      r('🇵🇱 Poland ・ Baltic Amber Resin'), r('🇯🇲 Jamaica ・ Dub After Dark'),
      r('🇳🇿 New Zealand ・ Glowworm Grove'), r('🇬🇧 United Kingdom ・ Royal Purple Haze'),
      r('🇦🇺 Australia ・ Down Under Thunder'), r('🇺🇸 America ・ Stars & Swamp Stripes'),
      r('🇨🇦 Canada ・ Maple Kush'),
    ] }] },
  { key: 'gamer', title: '🎮 Gamer Roles', banner: 'gamer-roles.jpg', colour: 0x7c3aed,
    sections: [{ name: 'Games', roles: [
        r('🎯 Call of Duty ・ Kush & Clutch'), r('🪂 Apex Legends ・ Hot Drop Hotbox'),
        r('🔮 RuneScape ・ Swamp Rune Roller'), r('💎 Redemption RSPS ・ Purple Haze Drop Chaser'),
        r('👑 Fortnite ・ Victory Reefer'), r('🌿 League of Legends ・ Kush in the Brush'),
        r('😈 Diablo 4 ・ Hellbloom Harvester'), r('🌀 Path of Exile ・ Chaos Orb Toker'),
        r('🍄 World of Warcraft ・ Glowshroom Guildie'), r('🚀 Rocket League ・ Bongwater Boost'),
        r('🛠️ ARC Raiders ・ Resin Rustler'), r('⚡ Rivals ・ Neon Knockout'),
        r("🎲 Baldur's Gate ・ Rolling Nat 420s"), r('🐊 GTA ・ Five Star Swamp Rat'),
    ] }] },
  { key: 'sports', title: '🏆 Sports / Interest Roles', banner: 'sports-roles.jpg', colour: 0xe25822,
    sections: [{ name: 'Sports / Interests', roles: [
        r('🏈 Football ・ Fourth & Twenty'), r('🏒 Hockey ・ The Hotbox Penalty Box'),
        r('💪 Fitness ・ Swamp Pump Crew'), r('🏀 Basketball ・ Bayou Rim Rattlers'),
        r('🥊 UFC ・ Octagon OGs'),
    ] }] },
  { key: 'console', title: '🕹️ Gaming Console Roles', banner: 'console-roles.jpg', colour: 0x155e75,
    sections: [{ name: 'Consoles', roles: [
        r('🔵 PlayStation ・ Blue Dream DualSense'), r('🟢 Xbox ・ Green Kush Game Pass'),
        r('🖥️ PC ・ Overclocked on Swamp Gas'),
    ] }] },
  { key: 'colors', title: '🎨 Colors', banner: 'colors-roles.jpg', colour: 0xdb2777,
    sections: [{ name: 'Colours', roles: [
        r('🍷 Crimson ・ Blood Moon Kush', 0xdc143c), r("🎃 Pumpkin Orange ・ Jack O' Lantern Haze", 0xff7518),
        r('🔥 Ember Orange ・ Slow Burn Sesh', 0xe25822), r('⚡ Electric Yellow ・ Firefly Flashback', 0xffff00),
        r("👑 Royal Gold ・ Croc King's Honey Oil", 0xd4af37), r('🐸 Swamp Green ・ Bullfrog Bud', 0x2e8b57),
        r('🧪 Acid Lime ・ Glowshroom Slime', 0xb0bf1a), r('💎 Sapphire Blue ・ Blue Dream Bayou', 0x0f52ba),
        r('🌧️ Rain Blue ・ Cypress Rain', 0x5b8db8), r('🔮 Voodoo Purple ・ Voodoo Velvet', 0x6a0dad),
        r('🌸 Pink ・ Pink Kush in Bloom', 0xffc0cb), r('🍄 Brown ・ Muddy Shroom Cap', 0x8b5a2b),
        r('👻 Ghost White ・ Ghost of the Hotbox', 0xf8f8ff), r('🖤 Onyx ・ Blackwater Resin', 0x0f0f0f),
    ] }] },
  { key: 'smoke', title: '💨 Smoke Roles', banner: 'smoke-roles.jpg', colour: 0xe25822,
    sections: [{ name: 'Smoke', roles: [
      r('🍃 Backwoods Roller'), r('🫧 Bogwater Bong Ripper'),
      r('🍯 Bayou Dabber'), r('🚐 Hotbox Heron'),
      r('🔥 Cypress Joint Chief'),
    ] }] },
  { key: 'music', title: '🎧 Music Roles', banner: 'music-roles.jpg', colour: 0x2e8b57,
    sections: [{ name: 'Music', roles: [
      r('🔊 Bayou Basshead'), r('🎙️ Cypress Cypher MC'),
      r('🎸 Sludge Riff Junkie'), r('💿 Gator Crate Digger'),
      r('🎧 Swamp After Dark DJ'),
    ] }] },
  /* Age and King/Queen are separate roles - they do not go with the
   * colours. Both use the owner's exact banners. */
  { key: 'age', title: '🎂 Age Roles', banner: 'age-roles.jpg', colour: 0xd4a017,
    sections: [{ name: 'Age', roles: [
      r('✨ 18–20 ・ Neon Fireflies'), r('🌙 21–30 ・ Midnight Haze Crew'),
      r('🍯 30–40 ・ Bayou Resin Reserve'), r('🌲 50–60 ・ Old Growth OGs'),
    ] }] },
  { key: 'gender', title: '👑 King / Queen Roles', banner: 'gender-roles.jpg', colour: 0x2e8b57,
    sections: [{ name: 'King / Queen', roles: [
      r('👑 King ・ King of Cypress Kush'), r('👸 Queen ・ Queen of Voodoo Bloom'),
    ] }] },
];
/* Flat role list per panel, index = button index. */
for (const p of PANELS) p.roles = p.sections.flatMap(s => s.roles);
const panelByKey = (key) => PANELS.find(p => p.key === key) || null;

function stateOf(ctx) {
  if (!ctx.store.data.swampRoles || typeof ctx.store.data.swampRoles !== 'object')
    ctx.store.data.swampRoles = { panels: {} };
  if (!ctx.store.data.swampRoles.panels) ctx.store.data.swampRoles.panels = {};
  return ctx.store.data.swampRoles;
}
/** "📄・king-coms-and-roles" / "King Coms and Roles" /
 *  "king's coms and roles" all normalize to the same key. */
function normalizeChannelName(name) {
  return String(name || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
const TARGET_CHANNEL_KEYS = new Set([
  'king coms and roles', 'kings coms and roles',
  'king comms and roles', 'kings comms and roles',
]);
function isTargetChannelName(name) {
  return TARGET_CHANNEL_KEYS.has(normalizeChannelName(name));
}
function channelListValues(list) {
  if (!list) return [];
  if (Array.isArray(list)) return list;
  if (typeof list.values === 'function') {
    try { return [...list.values()]; } catch { return []; }
  }
  if (typeof list[Symbol.iterator] === 'function') {
    try { return [...list].map(x => (Array.isArray(x) ? x[1] : x)); } catch { return []; }
  }
  return [];
}
/** Resolve king-coms-and-roles by name. Fetches the guild channel
 *  list (cache alone can miss a renamed/new channel), merges cache,
 *  exact normalized-name match only. config.kingChannelId
 *  (CROC-THRONE) is never used as a fallback. Returns channel|null. */
async function resolveSwampRolesChannel(guild) {
  if (!guild || !guild.channels) return null;
  const byId = new Map();
  const add = (ch) => { if (ch && ch.id && !byId.has(String(ch.id))) byId.set(String(ch.id), ch); };
  if (typeof guild.channels.fetch === 'function') {
    try { channelListValues(await guild.channels.fetch()).forEach(add); }
    catch { /* fall through to cache */ }
  }
  channelListValues(guild.channels.cache).forEach(add);
  const matches = [...byId.values()].filter(ch =>
    isTargetChannelName(ch.name)
    // Text/announcement only when the type is known (0/5); a
    // category/voice/forum with this name is not the panel home.
    && (ch.type === undefined || ch.type === null || ch.type === 0 || ch.type === 5));
  if (!matches.length) return null;
  matches.sort((a, b) =>
    (String(b.name).trim().toLowerCase() === 'king-coms-and-roles')
      - (String(a.name).trim().toLowerCase() === 'king-coms-and-roles')
    || ((a.position ?? 0) - (b.position ?? 0)));
  return matches[0];
}
function buttonLabel(label) {
  const s = String(label);
  return s.length <= 80 ? s : s.slice(0, 79) + '…';
}
function panelPayload(panel) {
  const files = [];
  const embeds = [];
  const bannerPath = panel.banner ? path.join(ASSET_DIR, panel.banner) : null;
  if (bannerPath && fs.existsSync(bannerPath)) {
    files.push(new AttachmentBuilder(bannerPath, { name: panel.banner }));
    embeds.push(new EmbedBuilder().setColor(panel.colour).setImage(`attachment://${panel.banner}`));
  }
  const lines = ['Tap a button to take that role on or off — your own roles only.'];
  for (const s of panel.sections) {
    lines.push('', `**${s.name}**`, s.roles.map(x => x.label).join(' · '));
  }
  embeds.push(new EmbedBuilder().setColor(panel.colour)
    .setTitle(panel.title)
    .setDescription(lines.join('\n'))
    .setFooter({ text: 'THE SWAMP 18+ • Swamp Roles • Tap again to take a role off' }));
  const rows = [];
  for (let i = 0; i < panel.roles.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(panel.roles.slice(i, i + 5).map((def, j) =>
      new ButtonBuilder().setCustomId(`swamproles:toggle:${panel.key}:${i + j}`)
        .setLabel(buttonLabel(def.label)).setStyle(ButtonStyle.Secondary))));
  }
  return { embeds, files, components: rows };
}
/** Clan roles come from the saved faction wiring when set; every role
 *  is adopted by exact name or created. Nothing else is touched. */
async function ensureRole(ctx, guild, panel, def, index) {
  const cache = guild && guild.roles && guild.roles.cache;
  if (def.factionId && ctx.config && ctx.config.factionRoleIds && ctx.config.factionRoleIds[def.factionId] && cache) {
    const wired = typeof cache.get === 'function' ? cache.get(ctx.config.factionRoleIds[def.factionId]) : null;
    if (wired) return wired;
  }
  let role = null;
  if (cache && typeof cache.find === 'function')
    role = cache.find(x => x && x.name === def.label) || null;
  if (role) return role;
  if (!guild || !guild.roles || typeof guild.roles.create !== 'function')
    throw new Error('the King cannot create roles here');
  return guild.roles.create({
    name: def.label,
    color: def.color || PALETTE[index % PALETTE.length],
    hoist: false, mentionable: false, permissions: [],
    reason: 'Swamp Roles panel (/setswamproles)',
  });
}
function hierarchyProblem(guild, role) {
  if (!role) return 'role not found';
  if (role.managed) return `**${role.name}** is managed by an integration, so the King cannot touch it`;
  if (role.editable === false)
    return `**${role.name}** sits at or above the Crocodile King's own role — move his role above it in Server Settings → Roles, then try again`;
  const me = guild && guild.members && guild.members.me;
  const highest = me && me.roles && me.roles.highest;
  if (highest && typeof role.position === 'number' && typeof highest.position === 'number'
      && role.position >= highest.position)
    return `**${role.name}** sits at or above the Crocodile King's own role — move his role above it in Server Settings → Roles, then try again`;
  return null;
}
/* ---- Duplicate-panel cleanup -------------------------------------
 * Panel message ids live in saved state; a deploy/import that loses
 * them used to make /setswamproles post a second copy of every
 * panel (owner screenshots: Smoke Roles twice, Vibe Roles twice).
 * So every run first scans king-coms-and-roles - pinned messages,
 * recent history and any saved panel ids - identifies the King's
 * OWN panels by their button ids (or exact embed title + banner),
 * keeps ONE per category (pinned first, then oldest), adopts it
 * into state so it is edited to current, and deletes the duplicate
 * copies once the keeper has refreshed. A message is only ever
 * deleted when its author is this bot AND it classifies cleanly as
 * one category's panel; user messages, other bots' messages and
 * non-panel bot messages are never touched. */
const PICKER_KEYS = ['womens', 'mens'];
/* Old combined panels replaced by split ones: classified as
 * legacy so dedupe deletes them once new keepers are posted. */
const LEGACY = [
  { key: 'legacy:gaming', title: '🎮 Gaming Roles', banner: 'gaming-roles.jpg', replacedBy: ['gamer', 'sports', 'console'] },
  { key: 'legacy:vibe', title: '🎨 Vibe Roles', banner: 'vibe-roles.jpg', replacedBy: ['colors'] },
];
function categoryDescriptors() {
  return [
    ...PANELS.map(p => ({ key: p.key, title: p.title, banner: p.banner })),
    ...LEGACY,
    ...PICKER_KEYS.map(key => ({ key, title: rolePicker.PICKERS[key].title,
      banner: rolePicker.PICKERS[key].bannerName })),
  ];
}
function buttonCategory(id) {
  let m = /^swamproles:toggle:([a-z]+):\d+$/.exec(id);
  if (m) return panelByKey(m[1]) ? m[1] : (LEGACY.some(l => l.key === `legacy:${m[1]}`) ? `legacy:${m[1]}` : null);
  if (/^rolepicker:mens:(toggle:.+|pick)$/.test(id)) return 'mens';
  if (/^rolepicker:(toggle:.+|pick)$/.test(id)) return 'womens';
  return null;
}
function embedField(embed, field) {
  if (!embed) return null;
  const d = embed.data || embed;
  return d[field] ?? embed[field] ?? null;
}
function messageBannerNames(msg) {
  const names = new Set();
  const add = (v) => { if (v) names.add(String(v).split('/').pop().split('?')[0]); };
  for (const e of msg.embeds || []) {
    const img = embedField(e, 'image');
    add(img && (img.url || img.proxy_url || img.proxyUrl));
  }
  const atts = msg.attachments;
  const list = !atts ? [] : Array.isArray(atts) ? atts
    : typeof atts.values === 'function' ? [...atts.values()] : [];
  for (const a of list) { add(a && a.name); add(a && a.url); }
  return names;
}
/** Category key if msg is cleanly one of the 12 role panels, else
 *  null. Button ids are decisive (all must agree on one category);
 *  with no buttons, exact embed title AND banner must both match. */
function classifyPanelMessage(msg) {
  if (!msg) return null;
  const ids = panelPost.collectCustomIds({ components: msg.components || [] });
  if (ids.length) {
    const cats = new Set(ids.map(buttonCategory));
    return cats.size === 1 && !cats.has(null) ? [...cats][0] : null;
  }
  const titles = new Set((msg.embeds || []).map(e => embedField(e, 'title')).filter(Boolean));
  const banners = messageBannerNames(msg);
  const hits = categoryDescriptors().filter(d => titles.has(d.title) && banners.has(d.banner));
  return hits.length === 1 ? hits[0].key : null;
}
function botIdOf(ctx, interaction) {
  const guild = interaction && interaction.guild;
  const me = guild && guild.members && guild.members.me;
  return String((ctx.client && ctx.client.user && ctx.client.user.id)
    || (interaction.client && interaction.client.user && interaction.client.user.id)
    || (me && (me.id || (me.user && me.user.id))) || '') || null;
}
function savedPanelIds(ctx, state, channelId) {
  const out = [];
  for (const panel of PANELS) {
    const s = state.panels[panel.key];
    if (s && s.messageId && s.channelId === channelId) out.push(String(s.messageId));
  }
  for (const key of PICKER_KEYS) {
    const s = rolePicker.stateOf(ctx, rolePicker.PICKERS[key]);
    if (s.kingPanelMessageId && s.kingPanelChannelId === channelId)
      out.push(String(s.kingPanelMessageId));
  }
  return out;
}
/** Scan pinned + recent (5x100) + saved ids in the target channel.
 *  Returns { keepers: Map key->msg, duplicates: Map key->[msg] }.
 *  With no verifiable bot id, returns empty - nothing is adopted or
 *  deleted on a guess. */
async function scanExistingPanels(ctx, interaction, target, state) {
  const keepers = new Map(), duplicates = new Map();
  const botId = botIdOf(ctx, interaction);
  if (!botId || !target || !target.messages) return { keepers, duplicates };
  const found = new Map(); // id -> { msg, pinned }
  const add = (msg, pinned) => {
    if (!msg || !msg.id) return;
    const prev = found.get(String(msg.id));
    found.set(String(msg.id), { msg, pinned: !!(pinned || msg.pinned || (prev && prev.pinned)) });
  };
  const mgr = target.messages;
  try {
    if (typeof mgr.fetchPins === 'function') {
      let before;
      for (let page = 0; page < 10; page++) {
        const res = await mgr.fetchPins({ limit: 50, ...(before ? { before } : {}) });
        const items = (res && res.items) || channelListValues(res);
        for (const item of items) add(item && item.message ? item.message : item, true);
        if (!res || !res.hasMore || !items.length) break;
        const last = items[items.length - 1];
        before = last && (last.pinnedTimestamp || last.pinnedAt);
        if (!before) break;
      }
    } else if (typeof mgr.fetchPinned === 'function') {
      channelListValues(await mgr.fetchPinned()).forEach(m => add(m, true));
    }
  } catch { /* pins unreadable - recent scan below still runs */ }
  try {
    if (typeof mgr.fetch === 'function') {
      let before;
      for (let page = 0; page < 5; page++) {
        const res = await mgr.fetch({ limit: 100, ...(before ? { before } : {}) });
        const msgs = channelListValues(res);
        msgs.forEach(m => add(m, false));
        if (msgs.length < 100) break;
        const oldest = msgs.reduce((a, m) =>
          (!a || String(m.id).length < String(a.id).length
            || (String(m.id).length === String(a.id).length && String(m.id) < String(a.id))) ? m : a, null);
        if (!oldest || String(oldest.id) === before) break;
        before = String(oldest.id);
      }
    }
  } catch { /* history unreadable - saved-id fetch below still runs */ }
  for (const id of savedPanelIds(ctx, state, String(target.id))) {
    if (found.has(id) || typeof mgr.fetch !== 'function') continue;
    try { add(await mgr.fetch(id), false); } catch { /* gone - repost path handles it */ }
  }
  const byKey = new Map();
  for (const { msg, pinned } of found.values()) {
    if (!msg.author || String(msg.author.id) !== botId) continue; // own panels only, ever
    const key = classifyPanelMessage(msg);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ msg, pinned });
  }
  const age = (m) => (typeof m.createdTimestamp === 'number' ? m.createdTimestamp
    : Number(String(m.id).slice(0, 15)) || 0);
  for (const [key, list] of byKey) {
    list.sort((a, b) => (b.pinned - a.pinned) || (age(a.msg) - age(b.msg)));
    if (key.startsWith('legacy:')) { duplicates.set(key, list.map(x => x.msg)); continue; }
    keepers.set(key, list[0].msg);
    if (list.length > 1) duplicates.set(key, list.slice(1).map(x => x.msg));
  }
  return { keepers, duplicates };
}
async function handleSetSwampRolesCommand(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only — posting the Swamp Roles is crown business.');
  /* king-coms-and-roles by NAME only. kingChannelId is CROC-THRONE -
   * a different channel; never fall back to it. */
  const target = await resolveSwampRolesChannel(interaction.guild);
  if (!target) return eph('Could not find the **king-coms-and-roles** channel in this server, so the Swamp Roles post nowhere. Nothing was posted in CROC-THRONE.');
  const channelId = String(target.id);
  const state = stateOf(ctx);
  state.channelId = channelId;
  state.channelName = target.name || 'king-coms-and-roles';
  /* Adopt the panel already in the channel per category (state may
   * have been lost on a deploy/import); duplicates of the King's
   * own panels are deleted below, once their keeper has refreshed. */
  const { keepers, duplicates } = await scanExistingPanels(ctx, interaction, target, state);
  for (const panel of PANELS) {
    const keeper = keepers.get(panel.key);
    if (keeper) state.panels[panel.key] = { messageId: keeper.id, channelId };
  }
  for (const key of PICKER_KEYS) {
    const keeper = keepers.get(key);
    if (keeper) {
      const s = rolePicker.stateOf(ctx, rolePicker.PICKERS[key]);
      s.kingPanelMessageId = keeper.id;
      s.kingPanelChannelId = channelId;
    }
  }
  ctx.store.save();
  const done = [], failed = [];
  let removedDuplicates = 0;
  const cleanupDuplicates = async (key, title) => {
    const keeper = keepers.get(key);
    if (keeper && !keeper.pinned && typeof keeper.pin === 'function') {
      try { await keeper.pin(); keeper.pinned = true; } catch { /* best effort */ }
    }
    for (const dup of duplicates.get(key) || []) {
      try { await dup.delete(); removedDuplicates++; }
      catch (e) { failed.push(`${title} duplicate could not be deleted: ${panelPost.describeError(e)}`); }
    }
  };
  for (const panel of PANELS) {
    const saved = state.panels[panel.key];
    let handled = false, handledOk = false;
    if (saved && saved.messageId && saved.channelId === channelId) {
      const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, channelId, saved.messageId, `swamp-roles-${panel.key}`);
      if (old) {
        const res = await panelPost.editPanel(old, panelPayload(panel), `swamp-roles-${panel.key}`);
        if (res.msg) { done.push(`${panel.title} refreshed`); handled = true; handledOk = true; }
        else if (!res.gone) { failed.push(`${panel.title}: ${res.error}`); handled = true; }
      }
    }
    if (handled) {
      // Duplicates go only once the keeper itself refreshed - a
      // failed keeper never costs the channel its working panel.
      if (handledOk) await cleanupDuplicates(panel.key, panel.title);
      continue;
    }
    const posted = await panelPost.postPanel(interaction.guild, channelId, panelPayload(panel), `swamp-roles-${panel.key}`);
    if (!posted.msg) { failed.push(`${panel.title}: ${posted.error}`); continue; }
    state.panels[panel.key] = { messageId: posted.msg.id, channelId: posted.msg.channelId || channelId };
    ctx.store.save();
    try { await posted.msg.pin(); } catch { /* best effort */ }
    done.push(`${panel.title} posted + pinned`);
    await cleanupDuplicates(panel.key, panel.title);
  }
  /* Old combined Gaming/Vibe panels: delete once every replacement
   * panel posted/refreshed successfully. */
  for (const leg of LEGACY) {
    const ok = leg.replacedBy.every(k => done.some(d => d.startsWith(panelByKey(k).title)));
    if (ok) await cleanupDuplicates(leg.key, leg.title);
  }
  /* Women's + men's throne role pickers, same exact banners/buttons,
   * king-channel slot in their existing picker state. */
  for (const key of ['womens', 'mens']) {
    const pk = rolePicker.PICKERS[key];
    const label = key === 'womens' ? '🎀 Women’s Roles' : '🐊 Men’s Roles';
    const r = await rolePicker.postPickerPanel(ctx, interaction.guild, pk, channelId, 'king');
    if (r.status === 'failed') failed.push(`${label}: ${r.error}`);
    else {
      done.push(`${label} ${r.status === 'refreshed' ? 'refreshed' : 'posted + pinned'}`);
      await cleanupDuplicates(key, label);
    }
  }
  const parts = [];
  if (done.length) parts.push(`👑 Swamp Roles in <#${channelId}> (king-coms-and-roles): ${done.join(' · ')}.`);
  if (removedDuplicates)
    parts.push(`Removed ${removedDuplicates} duplicate panel${removedDuplicates === 1 ? '' : 's'} - one of each now.`);
  if (failed.length) parts.push(`Could not post: ${failed.join(' · ')}`);
  return eph(parts.join('\n') || 'Nothing posted.');
}
async function handleSwampRolesComponent(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  const parts = String(interaction.customId || '').split(':');
  if (parts[0] !== 'swamproles' || parts[1] !== 'toggle') return;
  const panel = panelByKey(parts[2]);
  const index = Number(parts[3]);
  const def = panel && panel.roles[index];
  if (!def) return eph('That role button is stale — ask an admin to run /setswamproles again.');
  const member = interaction.member;
  if (!member || !member.roles) return eph('That only works inside the server, royalty.');
  let role;
  try { role = await ensureRole(ctx, interaction.guild, panel, def, index); }
  catch (e) { return eph(`Could not set up **${def.label}**: ${panelPost.describeError(e)}`); }
  const problem = hierarchyProblem(interaction.guild, role);
  if (problem) return eph(`Could not change **${def.label}**: ${problem}.`);
  const has = !!(member.roles.cache && typeof member.roles.cache.has === 'function' && member.roles.cache.has(role.id));
  try {
    if (has) await member.roles.remove(role, 'Swamp Roles panel');
    else await member.roles.add(role, 'Swamp Roles panel');
  } catch (e) { return eph(`Could not change **${def.label}**: ${panelPost.describeError(e)}`); }
  return eph(has
    ? `**${def.label}** taken off. Tap again any time to put it back on.`
    : `**${def.label}** is yours. Wear it royal. 👑`);
}
module.exports = { PANELS, panelByKey, panelPayload, ensureRole, stateOf,
  normalizeChannelName, isTargetChannelName, resolveSwampRolesChannel,
  classifyPanelMessage, scanExistingPanels,
  handleSetSwampRolesCommand, handleSwampRolesComponent };
