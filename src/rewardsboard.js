'use strict';
/** Pinned rewards board. Posts ONLY in config.rewardsChannelId
 *  (setup panel -> Rewards page); silent/ephemeral if unset.
 *  No DMs, no chat fallback. Buttons reply privately (ephemeral)
 *  by dispatching EXISTING slash-command logic (ctx.dispatch). */
const fs = require('fs'); const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  AttachmentBuilder, UserSelectMenuBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle } = require('discord.js');
const panelPost = require('./panelpost');
const rewards = require('./rewards');
const { fakeCommand } = require('./questboard');

const ACTIONS = [
  ['mystery-box', '🎁 Mystery Box'], ['collection', '💎 Collection'],
  ['queens', '👑 Queens'], ['dolls', '🪡 Voodoo Dolls'],
  ['mens', "🃏 Men's Collection"], ['stickers', '🏷️ Stickers'],
  ['carousel', '🎠 Carousel'], ['daily-claim', '☀️ Daily Claim'],
  ['weekly-claim', '📅 Weekly Claim'], ['drops', '🎉 Drops'],
  ['counting', '🔢 Counting Stats'], ['achievements', '🏆 Achievements'],
  ['titles', '✨ Titles'], ['roles', '🎭 Roles'],
  ['vip', '👑 VIP'], ['booster', '💎 Booster'],
  ['wishlist', '❤️ Wishlist'], ['trade', '🤝 Trade'], ['gift', '🎁 Gift'],
];
const DIRECT = { 'daily-claim': ['daily', 'claim'], 'weekly-claim': ['weekly', 'claim'] };
/* submenu: [command, subcommand, label] ; carousel carries collection opt */
const SUBMENUS = {
  'mystery-box': [['mysterybox', 'claim', '🎁 Claim Box'], ['mysterybox', 'reveal', '🎆 Reveal Box'],
    ['mysterybox', 'collection', '📦 My Boxes'], ['mysterybox', 'showcase', '👀 Box Showcase'],
    ['mysterybox', 'rarity', '💎 Rarity + Odds']],
  collection: [['collection', 'view', '💎 My Collection'], ['collection', 'missing', '🔒 Missing'],
    ['collection', 'stats', '📊 Stats'], ['collection', 'rare', '✨ Rarest'],
    ['collection', 'inventory', '🎒 Inventory']],
  queens: [['queens', 'collection', '👑 My Queens'], ['queens', 'showcase', '👀 Showcase'],
    ['queens', 'missing', '🔒 Missing'], ['queens', 'progress', '📊 Progress']],
  dolls: [['voodoodolls', 'collection', '🪡 My Dolls'], ['voodoodolls', 'showcase', '👀 Showcase'],
    ['voodoodolls', 'missing', '🔒 Missing'], ['voodoodolls', 'progress', '📊 Progress']],
  mens: [['menscollection', 'collection', '🃏 My Collection'], ['menscollection', 'showcase', '👀 Showcase'],
    ['menscollection', 'missing', '🔒 Missing'], ['menscollection', 'carousel', '🎠 Carousel']],
  stickers: [['menstickers', 'collection', '🏷️ My Stickers'], ['menstickers', 'showcase', '👀 Showcase'],
    ['menstickers', 'missing', '🔒 Missing'], ['menstickers', 'carousel', '🎠 Carousel']],
  drops: [['drop', 'claim', '🎉 Claim Drop'], ['drop', 'active', '👀 Active Drops'],
    ['drop', 'countdown', '⏳ Next Drop'], ['drop', 'history', '🧾 My Drops']],
  counting: [['counting', 'stats', '🔢 My Stats'], ['counting', 'leaderboard', '🏆 Top Counters'],
    ['counting', 'next', '🎯 Next Milestone'], ['counting', 'rewards', '🎁 Milestone Rewards'],
    ['counting', 'rules', '📜 Rules']],
  achievements: [['achievements', 'view', '🏆 My Achievements'], ['achievements', 'missing', '🔒 Locked'],
    ['achievements', 'leaderboard', '👑 Rankings']],
  titles: [['titles', 'owned', '✨ My Titles'], ['titles', 'showcase', '👀 All Titles'],
    ['titles', 'unequip', '↩️ Unequip']],
  roles: [['roles', 'owned', '🎭 My Roles'], ['roles', 'showcase', '👀 Reward Roles']],
  vip: [['vip', 'status', '👑 My VIP'], ['vip', 'claim', '🎟️ Claim VIP'],
    ['vip', 'perks', '✨ Perks'], ['vip', 'lounge', '🛋️ Lounge'], ['vip', 'history', '🧾 History']],
  booster: [['booster', 'vault', '💎 Booster Vault'], ['booster', 'claim', '🎁 Weekly Claim'],
    ['booster', 'mysterybox', '📦 Monthly Box'], ['booster', 'status', '📊 My Status'],
    ['booster', 'perks', '✨ Perks']],
  wishlist: [['wishlist', 'view', '❤️ My Wishlist']],
  trade: [['trade', 'browse', '👀 Browse Trades'], ['trade', 'wishlist', '❤️ Wanted'],
    ['trade', 'history', '🧾 My Trades'], ['trade', 'accept', '✅ Accept Latest'],
    ['trade', 'decline', '❌ Decline Latest']],
};
const CAROUSELS = [['queens', '👑 Queens'], ['dolls', '🪡 Dolls'], ['kings', '🃏 Kings'],
  ['mendolls', "🪡 Men's Dolls"], ['relics', '🔮 Relics'], ['stickers', '🏷️ Stickers'],
  ['organs', '🫀 Swamp Organs'], ['lighters', '🔥 Lighter Collection']];
function stateOf(ctx) {
  if (!ctx.store.data.rewardsBoard) ctx.store.data.rewardsBoard = { panelMessageId: null, panelChannelId: null };
  return ctx.store.data.rewardsBoard;
}
function actionRows() {
  const rows = [];
  for (let i = 0; i < ACTIONS.length; i += 5)
    rows.push(new ActionRowBuilder().addComponents(ACTIONS.slice(i, i + 5).map(([id, label]) =>
      new ButtonBuilder().setCustomId(`rewardsboard:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary))));
  return rows;
}
function panelPayload() {
  const e = new EmbedBuilder().setColor(0x8b0000)
    .setTitle('🎁👑 THE SWAMP REWARDS BOARD')
    .setDescription([
      'Mystery boxes, collectibles, claims, drops and every reward in THE SWAMP 18+ — all from this one pinned board.',
      'Tap a button: your rewards reply **privately, only to you**. No command clutter, no spam.',
    ].join('\n'))
    .setFooter({ text: 'Swamp Bucks only, no cash value • Claims reset midnight Atlantic • Boxes stay sealed until you reveal' });
  const art = path.join(__dirname, '..', 'assets', 'rewards', 'posters', 'rewards-and-drops.jpg');
  const payload = { embeds: [e], components: actionRows() };
  if (fs.existsSync(art)) {
    e.setImage('attachment://rewards-and-drops.jpg');
    payload.files = [new AttachmentBuilder(art, { name: 'rewards-and-drops.jpg' })];
  }
  return payload;
}
async function dispatch(ctx, interaction, cmd, sub, opts) {
  if (!ctx.dispatch) return interaction.reply({ content: 'The rewards board hiccuped — try the slash command instead.', ephemeral: true });
  return ctx.dispatch(fakeCommand(interaction, cmd, sub, opts));
}
async function handleRewardsPanelCommand(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only — the rewards board is crown business.');
  if (!ctx.config.rewardsChannelId) return eph('Set the Rewards channel first: /setup panel → Rewards page.');
  const s = stateOf(ctx); let msg = null;
  if (s.panelMessageId && s.panelChannelId === ctx.config.rewardsChannelId) {
    const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, ctx.config.rewardsChannelId, s.panelMessageId, 'rewards-board');
    if (old) { const r = await panelPost.editPanel(old, panelPayload(), 'rewards-board');
      if (r.msg) msg = r.msg; else if (!r.gone) return eph(`Could not refresh the rewards board: ${r.error}`); }
  }
  if (msg) return eph('Rewards board already posted - refreshed in place, no duplicate.');
  const posted = await panelPost.postPanel(interaction.guild, ctx.config.rewardsChannelId, panelPayload(), 'rewards-board');
  msg = posted.msg;
  if (!msg) return eph(`Could not post in the set Rewards channel: ${posted.error}`);
  s.panelMessageId = msg.id; s.panelChannelId = msg.channelId || ctx.config.rewardsChannelId; ctx.store.save();
  try { await msg.pin(); } catch { /* best effort */ }
  return eph('🎁👑 Rewards board posted + pinned in the Rewards channel.');
}
function itemModal(customId, title, label) {
  return new ModalBuilder().setCustomId(customId).setTitle(title)
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('item').setLabel(label).setStyle(TextInputStyle.Short).setRequired(true)
        .setPlaceholder('e.g. queen:kb, doll:nyx, king:lucky')));
}
async function handleRewardsBoardComponent(ctx, interaction) {
  const id = (interaction.customId || '').replace(/^rewardsboard:/, '');
  const eph = (payload) => interaction.reply(typeof payload === 'string'
    ? { content: payload, ephemeral: true } : { ...payload, ephemeral: true });

  if (interaction.isModalSubmit && interaction.isModalSubmit()) {
    const item = interaction.fields.getTextInputValue('item').trim();
    const [kind, targetId] = id.split(':');
    if (!item) return eph('Name the collectible first, e.g. queen:kb.');
    if (kind === 'wishlist-add') return dispatch(ctx, interaction, 'wishlist', 'add', { item });
    if (kind === 'wishlist-remove') return dispatch(ctx, interaction, 'wishlist', 'remove', { item });
    if (kind === 'gift' || kind === 'trade-offer') {
      const target = interaction.guild && interaction.guild.members
        ? await interaction.guild.members.fetch(targetId).catch(() => null) : null;
      const user = target ? target.user : { id: targetId, username: targetId };
      return kind === 'gift'
        ? dispatch(ctx, interaction, 'gift', 'card', { user, item })
        : dispatch(ctx, interaction, 'trade', 'offer', { user, item });
    }
    return eph('The rewards board hiccuped — try again.');
  }
  if (interaction.isUserSelectMenu && interaction.isUserSelectMenu()) {
    const kind = id; // gift-who | trade-who
    const targetId = interaction.values[0];
    return interaction.showModal(itemModal(`rewardsboard:${kind === 'gift-who' ? 'gift' : 'trade-offer'}:${targetId}`,
      kind === 'gift-who' ? '🎁 Gift a Collectible' : '🤝 Offer a Trade', 'Collectible you give / offer'));
  }
  if (id.startsWith('sub:')) {
    const [, cmd, sub] = id.split(':');
    return dispatch(ctx, interaction, cmd, sub);
  }
  if (id.startsWith('carousel:')) {
    return dispatch(ctx, interaction, 'carousel', 'open', { collection: id.split(':')[1] });
  }
  if (id === 'carousel') {
    const rows = [];
    for (let i = 0; i < CAROUSELS.length; i += 4)
      rows.push(new ActionRowBuilder().addComponents(CAROUSELS.slice(i, i + 4).map(([v, label]) =>
        new ButtonBuilder().setCustomId(`rewardsboard:carousel:${v}`).setLabel(label).setStyle(ButtonStyle.Primary))));
    rows.push(rewards.organFlipRow()); // flip every Swamp Organ
    rows.push(...rewards.lighterFlipRows()); // flip every Lighter
    return eph({ content: '🎠 **Card Carousel** — pick a collection:', components: rows });
  }
  if (id === 'gift' || id === 'trade-offer') {
    const menu = new UserSelectMenuBuilder().setCustomId(`rewardsboard:${id === 'gift' ? 'gift-who' : 'trade-who'}`)
      .setPlaceholder(id === 'gift' ? 'Gift to…' : 'Trade with…');
    return eph({ content: id === 'gift' ? '🎁 **Gift** — pick who receives it:' : '🤝 **Trade offer** — pick who:',
      components: [new ActionRowBuilder().addComponents(menu)] });
  }
  if (id === 'wishlist-add' || id === 'wishlist-remove') {
    return interaction.showModal(itemModal(`rewardsboard:${id}`,
      id === 'wishlist-add' ? '❤️ Add to Wishlist' : '💔 Remove from Wishlist', 'Collectible'));
  }
  if (DIRECT[id]) return dispatch(ctx, interaction, DIRECT[id][0], DIRECT[id][1]);
  if (SUBMENUS[id]) {
    const btns = SUBMENUS[id].map(([cmd, sub, label]) =>
      new ButtonBuilder().setCustomId(`rewardsboard:sub:${cmd}:${sub}`).setLabel(label).setStyle(ButtonStyle.Primary));
    if (id === 'wishlist') {
      btns.push(new ButtonBuilder().setCustomId('rewardsboard:wishlist-add').setLabel('➕ Add').setStyle(ButtonStyle.Success));
      btns.push(new ButtonBuilder().setCustomId('rewardsboard:wishlist-remove').setLabel('➖ Remove').setStyle(ButtonStyle.Danger));
    }
    if (id === 'trade')
      btns.push(new ButtonBuilder().setCustomId('rewardsboard:trade-offer').setLabel('🤝 Make Offer').setStyle(ButtonStyle.Success));
    const label = (ACTIONS.find(([a]) => a === id) || [])[1] || id;
    const rows = [];
    for (let i = 0; i < btns.length; i += 5) rows.push(new ActionRowBuilder().addComponents(btns.slice(i, i + 5)));
    return eph({ content: `${label} — pick:`, components: rows });
  }
  return eph('The rewards board hiccuped — try again.');
}
module.exports = { ACTIONS, DIRECT, SUBMENUS, CAROUSELS, panelPayload, actionRows,
  handleRewardsPanelCommand, handleRewardsBoardComponent, stateOf };
