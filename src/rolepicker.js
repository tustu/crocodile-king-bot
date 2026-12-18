'use strict';
/** Croc Throne role picker - ADDITIVE module, nothing existing replaced.
 * Permanent pinned message in the set Croc Throne channel ONLY:
 * owner banner on top, the four roles left-to-right as in the banner,
 * a toggle button per role (everyone, own roles only) and an
 * admin-only ⭐ Pick for Us button that randomly chooses one hex
 * colour from EACH role's row and applies it to that role.
 * Colour changes are limited to these four roles, ever. No DMs,
 * no posts outside the throne channel. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');
const panelPost = require('./panelpost');

const BANNER = path.join(__dirname, '..', 'assets', 'throne', 'role-picker-banner.jpg');
const MENS_BANNER = path.join(__dirname, '..', 'assets', 'throne', 'mens-role-picker-banner.jpg');
/* Owner table, left-to-right as in the banner. First colour in each
 * row is the owner's pick (used when a role is first created). */
const PICKER_ROLES = [
  { id: 'gator-bow', emoji: '🎀', name: 'Gator with a Bow', colours: [
    { name: 'Bubblegum Pink', hex: '#FF85BC' },
    { name: 'Gator Green', hex: '#79C267' },
    { name: 'Satin Bow Pink', hex: '#FFB7D5' } ] },
  { id: 'bayou-belle', emoji: '🪷', name: 'Bayou Belle', colours: [
    { name: 'Magnolia Blush', hex: '#EBA4AD' },
    { name: 'Water Lily', hex: '#EABBE8' },
    { name: 'Southern Peach', hex: '#FFBA92' } ] },
  { id: 'cypress-covenant', emoji: '🕯️', name: 'Cypress Covenant', colours: [
    { name: 'Dark Orchid', hex: '#B45AC9' },
    { name: 'Candle Flame', hex: '#F3A45D' },
    { name: 'Midnight Mauve', hex: '#AE82AE' } ] },
  { id: 'moonshine-missy', emoji: '🥃', name: 'Moonshine Missy', colours: [
    { name: 'Moonshine Gold', hex: '#E9AE50' },
    { name: 'Peach Schnapps', hex: '#FFAB83' },
    { name: 'Spiced Amber', hex: '#DA904A' } ] },
];
/* Men's badges, left-to-right as in the men's banner. One badge
 * colour each - Pick for Us applies exactly these. */
const MENS_ROLES = [
  { id: 'goldjaw', emoji: '🐊', name: 'Goldjaw',
    desc: 'A scarred gator flashing a gold fang and a heavy chain',
    colours: [{ name: 'Old Gold', hex: '#D4A638' }] },
  { id: 'mud-motor', emoji: '⚙️', name: 'Mud Motor',
    desc: 'A beat-up outboard that still gets the boat home',
    colours: [{ name: 'Engine Teal', hex: '#368D85' }] },
  { id: 'bayou-cardsharp', emoji: '♠️', name: 'Bayou Cardsharp',
    desc: 'A black gambler’s hat pulled low over a winning hand',
    colours: [{ name: 'Deep Violet', hex: '#9264C8' }] },
  { id: 'backwoods-shiner', emoji: '🥃', name: 'Backwoods Shiner',
    desc: 'A hammered copper still catching the firelight',
    colours: [{ name: 'Burnt Copper', hex: '#C77942' }] },
];
const PICKERS = {
  womens: { key: 'womens', roles: PICKER_ROLES, banner: BANNER, bannerName: 'role-picker-banner.jpg',
    stateKey: 'rolePicker', tag: 'role-picker', title: '👑 Croc Throne Role Picker',
    label: 'Croc Throne role picker', bannerColour: 0xff85bc, embedColour: 0xb45ac9,
    pickLine: '⭐ **Pick for Us** (admin) rolls a fresh colour for every role from its row.',
    pickTitle: '⭐ **Pick for Us** — fresh colours rolled from each row:' },
  mens: { key: 'mens', roles: MENS_ROLES, banner: MENS_BANNER, bannerName: 'mens-role-picker-banner.jpg',
    stateKey: 'mensRolePicker', tag: 'mens-role-picker', title: '👑 Croc Throne Men’s Role Picker',
    label: 'Croc Throne men’s role picker', bannerColour: 0xd4a638, embedColour: 0x368d85,
    intro: 'Pick your Swamp badge. The four men’s badges line up with the banner from left to right.',
    pickLine: '⭐ **Pick for Us** (admin) applies the badge colours to the four men’s roles.',
    pickTitle: '⭐ **Pick for Us** — badge colours applied:' },
};
const pickerOf = (picker) => (typeof picker === 'string' ? PICKERS[picker] : picker) || PICKERS.womens;
const roleById = (id, picker) => pickerOf(picker).roles.find(r => r.id === id) || null;
const fullName = (def) => `${def.emoji} ${def.name}`;

function stateOf(ctx, picker) {
  const key = pickerOf(picker).stateKey;
  if (!ctx.store.data[key] || typeof ctx.store.data[key] !== 'object')
    ctx.store.data[key] = { panelMessageId: null, panelChannelId: null, lastPick: null };
  return ctx.store.data[key];
}
function panelPayload(ctx, picker) {
  const pk = pickerOf(picker);
  const s = stateOf(ctx, pk);
  const files = [];
  const embeds = [];
  if (fs.existsSync(pk.banner)) {
    files.push(new AttachmentBuilder(pk.banner, { name: pk.bannerName }));
    embeds.push(new EmbedBuilder().setColor(pk.bannerColour).setImage(`attachment://${pk.bannerName}`));
  }
  const lines = [
    pk.roles.map(fullName).join(' · '),
    '',
    ...(pk.intro ? [pk.intro, ''] : []),
    ...pk.roles.filter(d => d.desc).map(d => `${fullName(d)} — ${d.desc} (${d.colours[0].name} \`${d.colours[0].hex}\`)`),
    ...(pk.roles.some(d => d.desc) ? [''] : []),
    'Tap a button to take that role on or off — your own roles only.',
    pk.pickLine,
  ];
  if (s.lastPick && Array.isArray(s.lastPick.colours) && s.lastPick.colours.length) {
    lines.push('', '**Current colours**',
      ...s.lastPick.colours.map(c => `${c.emoji} **${c.name}** — ${c.colourName} \`${c.hex}\``));
  }
  embeds.push(new EmbedBuilder().setColor(pk.embedColour)
    .setTitle(pk.title)
    .setDescription(lines.join('\n'))
    .setFooter({ text: 'THE SWAMP 18+ • Croc Throne roles • Tap again to take a role off' }));
  const rows = [
    new ActionRowBuilder().addComponents(pk.roles.map(def =>
      new ButtonBuilder().setCustomId(pk.key === 'mens' ? `rolepicker:mens:toggle:${def.id}` : `rolepicker:toggle:${def.id}`)
        .setLabel(fullName(def)).setStyle(ButtonStyle.Secondary))),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(pk.key === 'mens' ? 'rolepicker:mens:pick' : 'rolepicker:pick')
        .setLabel('⭐ Pick for Us').setStyle(ButtonStyle.Primary)),
  ];
  return { embeds, files, components: rows };
}
/** Adopt by exact name (emoji name first, then plain name), else create
 *  with the owner's pick colour. Only ever these four roles. */
async function ensureRole(guild, def) {
  const cache = guild && guild.roles && guild.roles.cache;
  let role = null;
  if (cache && typeof cache.find === 'function')
    role = cache.find(r => r && r.name === fullName(def))
        || cache.find(r => r && r.name === def.name) || null;
  if (role) return role;
  if (!guild || !guild.roles || typeof guild.roles.create !== 'function')
    throw new Error('the King cannot create roles here');
  return guild.roles.create({
    name: fullName(def),
    color: parseInt(def.colours[0].hex.slice(1), 16),
    hoist: false, mentionable: false, permissions: [],
    reason: 'Croc Throne role picker',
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
function friendlyError(e, def) {
  const msg = (e && e.message) || String(e);
  if ((e && e.code === 50013) || /missing permissions/i.test(msg))
    return `the King is missing permission for **${fullName(def)}** — he needs Manage Roles, and his own role must sit above it in Server Settings → Roles`;
  return panelPost.describeError(e);
}
/* Panel slots: the original Croc Throne panel (panelMessageId) and
 * the king's commands channel copy posted by /setswamproles
 * (kingPanelMessageId). Same picker state (incl. lastPick colours)
 * drives both; neither slot ever overwrites the other. */
const SLOTS = {
  throne: { idKey: 'panelMessageId', chanKey: 'panelChannelId' },
  king: { idKey: 'kingPanelMessageId', chanKey: 'kingPanelChannelId' },
};
/** Post+pins (or refreshes in place) one picker panel in a channel.
 *  Returns { status: 'posted'|'refreshed'|'failed', error? }. */
async function postPickerPanel(ctx, guild, picker, channelId, slot) {
  const pk = pickerOf(picker);
  const { idKey, chanKey } = SLOTS[slot] || SLOTS.throne;
  const s = stateOf(ctx, pk);
  if (s[idKey] && s[chanKey] === channelId) {
    const { msg: old } = await panelPost.fetchPanelMessage(guild, channelId, s[idKey], pk.tag);
    if (old) {
      const r = await panelPost.editPanel(old, panelPayload(ctx, pk), pk.tag);
      if (r.msg) return { status: 'refreshed' };
      if (!r.gone) return { status: 'failed', error: r.error };
    }
  }
  const posted = await panelPost.postPanel(guild, channelId, panelPayload(ctx, pk), pk.tag);
  if (!posted.msg) return { status: 'failed', error: posted.error };
  s[idKey] = posted.msg.id;
  s[chanKey] = posted.msg.channelId || channelId;
  ctx.store.save();
  try { await posted.msg.pin(); } catch { /* best effort */ }
  return { status: 'posted' };
}
async function handleRolePickerCommand(ctx, interaction, picker) {
  const pk = pickerOf(picker);
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only — posting the role picker is crown business.');
  if (!ctx.config.throneChannelId) return eph('Set the Croc Throne channel first: /setup panel → Croc Throne page.');
  const r = await postPickerPanel(ctx, interaction.guild, pk, ctx.config.throneChannelId, 'throne');
  if (r.status === 'refreshed')
    return eph(`👑 ${pk.label} already posted - refreshed in place, no duplicate.`);
  if (r.status === 'failed')
    return eph(`Could not post in the set Croc Throne channel: ${r.error}`);
  return eph(`👑 ${pk.label} posted + pinned in the Croc Throne channel.`);
}
async function refreshPanel(ctx, guild, picker) {
  const pk = pickerOf(picker);
  const s = stateOf(ctx, pk);
  for (const { idKey, chanKey } of Object.values(SLOTS)) {
    if (!s[idKey] || !s[chanKey]) continue;
    const { msg } = await panelPost.fetchPanelMessage(guild, s[chanKey], s[idKey], pk.tag);
    if (msg) await panelPost.editPanel(msg, panelPayload(ctx, pk), pk.tag);
  }
}
async function toggleRole(ctx, interaction, def) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  const member = interaction.member;
  if (!member || !member.roles) return eph('That only works inside the server, royalty.');
  let role;
  try { role = await ensureRole(interaction.guild, def); }
  catch (e) { return eph(`Could not set up **${fullName(def)}**: ${friendlyError(e, def)}`); }
  const problem = hierarchyProblem(interaction.guild, role);
  if (problem) return eph(`Could not change **${fullName(def)}**: ${problem}.`);
  const has = !!(member.roles.cache && typeof member.roles.cache.has === 'function' && member.roles.cache.has(role.id));
  try {
    if (has) await member.roles.remove(role, 'Croc Throne role picker');
    else await member.roles.add(role, 'Croc Throne role picker');
  } catch (e) { return eph(`Could not change **${fullName(def)}**: ${friendlyError(e, def)}`); }
  return eph(has
    ? `${def.emoji} **${def.name}** taken off. Tap again any time to put it back on.`
    : `${def.emoji} **${def.name}** is yours. Wear it royal. 👑`);
}
async function pickForUs(ctx, interaction, picker) {
  const pk = pickerOf(picker);
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin) return eph('⭐ Pick for Us is for the crown only — admins roll the colours.');
  const random = typeof ctx.random === 'function' ? ctx.random : Math.random;
  const chosen = [], failed = [];
  for (const def of pk.roles) {
    const colour = def.colours[Math.min(def.colours.length - 1, Math.floor(random() * def.colours.length))];
    try {
      const role = await ensureRole(interaction.guild, def);
      const problem = hierarchyProblem(interaction.guild, role);
      if (problem) { failed.push(`${def.emoji} **${def.name}** — ${problem}`); continue; }
      await role.setColor(parseInt(colour.hex.slice(1), 16), 'Croc Throne Pick for Us');
      chosen.push({ id: def.id, emoji: def.emoji, name: def.name, colourName: colour.name, hex: colour.hex });
    } catch (e) { failed.push(`${def.emoji} **${def.name}** — ${friendlyError(e, def)}`); }
  }
  if (chosen.length) {
    const s = stateOf(ctx, pk);
    s.lastPick = { at: Date.now(), by: interaction.user && interaction.user.id, colours: chosen };
    ctx.store.save();
    await refreshPanel(ctx, interaction.guild, pk).catch(() => {});
  }
  const lines = [pk.pickTitle];
  for (const c of chosen) lines.push(`${c.emoji} **${c.name}** — ${c.colourName} \`${c.hex}\``);
  if (failed.length) lines.push('', '⚠️ Could not change:', ...failed);
  return eph(lines.join('\n'));
}
async function handleRolePickerComponent(ctx, interaction) {
  const id = interaction.customId || '';
  if (id === 'rolepicker:mens:pick') return pickForUs(ctx, interaction, 'mens');
  if (id.startsWith('rolepicker:mens:toggle:')) {
    const def = roleById(id.slice('rolepicker:mens:toggle:'.length), 'mens');
    if (!def) return interaction.reply({ content: 'That role is not on the picker.', ephemeral: true });
    return toggleRole(ctx, interaction, def);
  }
  if (id === 'rolepicker:pick') return pickForUs(ctx, interaction);
  if (id.startsWith('rolepicker:toggle:')) {
    const def = roleById(id.slice('rolepicker:toggle:'.length));
    if (!def) return interaction.reply({ content: 'That role is not on the picker.', ephemeral: true });
    return toggleRole(ctx, interaction, def);
  }
  return interaction.reply({ content: 'The role picker hiccuped — try again.', ephemeral: true });
}
module.exports = { PICKER_ROLES, MENS_ROLES, PICKERS, BANNER, MENS_BANNER, roleById, fullName, stateOf, panelPayload,
  ensureRole, hierarchyProblem, handleRolePickerCommand, handleRolePickerComponent, pickForUs, toggleRole,
  postPickerPanel, refreshPanel };
