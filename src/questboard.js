'use strict';
/** Pinned quest board. Posts ONLY in config.questChannelId (setup panel
 *  -> Quests page); silent/ephemeral if unset. No DMs, no chat fallback.
 *  Buttons reply privately (ephemeral) by dispatching the EXISTING
 *  slash-command logic (ctx.dispatch) so quest/claim rules + owner
 *  cards are reused exactly, never duplicated. */
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const questCards = require('./questcards');
const panelPost = require('./panelpost');

const ACTIONS = [
  ['daily-quests', '🎯 Daily Quests'], ['side-quests', '🗺️ Side Quests'],
  ['sponsor-quests', '🤝 Sponsor Quests'], ['daily-claim', '☀️ Daily Claim'],
  ['weekly-claim', '📅 Weekly Claim'], ['monthly-claim', '🗓️ Monthly Claim'],
  ['streaks', '🔥 Streaks'], ['booster-claim', '💎 Booster Claim'],
  ['mystery-box-claim', '🎁 Mystery Box Claim'], ['seasonal-claim', '🎄 Seasonal Claim'],
  ['drop-claim', '🎉 Drop Claim'], ['quest-keys', '🔑 Quest Keys / My Prizes'],
  ['give-xp', '⭐ Give XP (staff)'],
];
/* board button -> existing command [name, subcommand] dispatched as-is */
const DISPATCH = {
  'daily-claim': ['daily', 'claim'], 'weekly-claim': ['weekly', 'claim'],
  'monthly-claim': ['booster', 'mysterybox'], 'streaks': ['daily', 'streak'],
  'booster-claim': ['booster', 'claim'], 'mystery-box-claim': ['mysterybox', 'claim'],
  'seasonal-claim': ['season', 'claim'], 'drop-claim': ['drop', 'claim'],
  'quest-keys': ['prize', null],
};
const SUBMENUS = {
  'daily-quests': [['quest', 'show', '🎯 Show Today\'s Quest'], ['quest', 'claim', '✅ Claim Quest Reward']],
  'side-quests': [['sidequest', 'get', '🗺️ Get Side Quest'], ['sidequest', 'show', '👀 My Side Quest'],
    ['sidequest', 'claim', '✅ Claim Side Quest'], ['sidequest', 'drop', '↩️ Drop Side Quest']],
};
function stateOf(ctx) {
  if (!ctx.store.data.questBoard) ctx.store.data.questBoard = { panelMessageId: null, panelChannelId: null };
  return ctx.store.data.questBoard;
}
function actionRows() {
  const rows = [];
  for (let i = 0; i < ACTIONS.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(ACTIONS.slice(i, i + 5).map(([id, label]) =>
      new ButtonBuilder().setCustomId(`questboard:${id}`).setLabel(label)
        .setStyle(id === 'give-xp' ? ButtonStyle.Danger : ButtonStyle.Secondary))));
  }
  return rows;
}
function panelPayload() {
  const e = new EmbedBuilder().setColor(0x8b0000)
    .setTitle('🎯👑 THE SWAMP QUEST BOARD')
    .setDescription([
      'Daily quests, side quests, sponsor quests and every claim in THE SWAMP 18+ — all from this one pinned board.',
      'Tap a button: your quest, progress and rewards reply **privately, only to you**. No command clutter, no spam.',
    ].join('\n'))
    .setFooter({ text: 'Quests reset midnight Atlantic • Claims pay XP + Swamp Bucks • Prize keys stay private' });
  return questCards.withCard({ embeds: [e], components: actionRows() }, 'quest-show');
}
/** Fake chat-input interaction wrapping the button tap, so the existing
 *  command handler runs unchanged. Reply forced ephemeral (private). */
function fakeCommand(interaction, commandName, sub, opts = {}) {
  /* Reply state machine over the real button interaction: first
   * reply/defer answers it, later editReply/followUp must not call
   * interaction.reply again (InteractionAlreadyReplied). */
  let state = 'fresh'; // fresh -> replied | deferred
  const norm = (payload) => typeof payload === 'string' ? { content: payload } : { ...payload };
  const reply = async (payload) => {
    const p = norm(payload);
    if (state === 'fresh') { state = 'replied'; return interaction.reply({ ...p, ephemeral: true }); }
    if (state === 'deferred') { state = 'replied'; return interaction.editReply(p); }
    return interaction.followUp({ ...p, ephemeral: true });
  };
  const deferReply = async () => {
    if (state !== 'fresh') return;
    state = 'deferred';
    if (interaction.deferReply) await interaction.deferReply({ ephemeral: true });
  };
  return {
    ...interaction,
    commandName, customId: undefined,
    user: interaction.user, member: interaction.member, guild: interaction.guild,
    channelId: interaction.channelId, channel: interaction.channel,
    memberPermissions: interaction.memberPermissions,
    isChatInputCommand: () => true, isButton: () => false,
    isStringSelectMenu: () => false, isAnySelectMenu: () => false,
    isRoleSelectMenu: () => false, isChannelSelectMenu: () => false,
    isUserSelectMenu: () => false, isModalSubmit: () => false,
    options: {
      getSubcommand: () => sub,
      getUser: (n) => opts[n] || null,
      getInteger: (n) => (opts[n] !== undefined ? opts[n] : null),
      getString: (n) => (opts[n] !== undefined ? opts[n] : null),
      getBoolean: () => null, getChannel: () => null,
    },
    reply,
    followUp: reply,
    deferReply,
    editReply: reply,
    get replied() { return state === 'replied'; },
    get deferred() { return state === 'deferred'; },
  };
}
async function dispatch(ctx, interaction, commandName, sub, opts) {
  if (!ctx.dispatch) return interaction.reply({ content: 'The quest board hiccuped — try the slash command instead.', ephemeral: true });
  return ctx.dispatch(fakeCommand(interaction, commandName, sub, opts));
}
async function handleQuestPanelCommand(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only — the quest board is crown business.');
  if (!ctx.config.questChannelId) return eph('Set the Quests channel first: /setup panel → Quests page.');
  const s = stateOf(ctx); let msg = null;
  if (s.panelMessageId && s.panelChannelId === ctx.config.questChannelId) {
    const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, ctx.config.questChannelId, s.panelMessageId, 'quest-board');
    if (old) { const r = await panelPost.editPanel(old, panelPayload(), 'quest-board');
      if (r.msg) msg = r.msg; else if (!r.gone) return eph(`Could not refresh the quest board: ${r.error}`); }
  }
  if (msg) return eph('Quest board already posted - refreshed in place, no duplicate.');
  const posted = await panelPost.postPanel(interaction.guild, ctx.config.questChannelId, panelPayload(), 'quest-board');
  msg = posted.msg;
  if (!msg) return eph(`Could not post in the set Quests channel: ${posted.error}`);
  s.panelMessageId = msg.id; s.panelChannelId = msg.channelId || ctx.config.questChannelId; ctx.store.save();
  try { await msg.pin(); } catch { /* best effort */ }
  return eph('🎯👑 Quest board posted + pinned in the Quests channel.');
}
async function handleQuestBoardComponent(ctx, interaction) {
  const id = (interaction.customId || '').replace(/^questboard:/, '');
  const eph = (payload) => interaction.reply(typeof payload === 'string'
    ? { content: payload, ephemeral: true } : { ...payload, ephemeral: true });

  if (interaction.isModalSubmit && interaction.isModalSubmit()) {
    // questboard:givexp:<targetId>
    const targetId = id.split(':')[1];
    const amount = parseInt(interaction.fields.getTextInputValue('amount'), 10);
    if (!targetId || !Number.isFinite(amount) || amount <= 0) return eph('⭐ Give XP needs a member and a positive amount.');
    const target = interaction.guild && interaction.guild.members
      ? await interaction.guild.members.fetch(targetId).catch(() => null) : null;
    const user = target ? target.user : { id: targetId, username: targetId };
    return dispatch(ctx, interaction, 'givexp', null, { member: user, amount });
  }
  if (interaction.isUserSelectMenu && interaction.isUserSelectMenu()) {
    const targetId = interaction.values[0];
    const modal = new ModalBuilder().setCustomId(`questboard:givexp:${targetId}`).setTitle('⭐ Give Member XP')
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('amount').setLabel('Base XP amount').setStyle(TextInputStyle.Short).setRequired(true)));
    return interaction.showModal(modal);
  }
  if (id.startsWith('sub:')) {
    const [, cmd, sub] = id.split(':');
    return dispatch(ctx, interaction, cmd, sub);
  }
  if (SUBMENUS[id]) {
    const row = new ActionRowBuilder().addComponents(SUBMENUS[id].map(([cmd, sub, label]) =>
      new ButtonBuilder().setCustomId(`questboard:sub:${cmd}:${sub}`).setLabel(label).setStyle(ButtonStyle.Primary)));
    const card = id === 'daily-quests' ? 'quest-show' : 'side-quests-start';
    return eph(questCards.withCard({ content: id === 'daily-quests' ? '🎯 **Daily Quests** — pick:' : '🗺️ **Side Quests** — pick:', components: [row] }, card));
  }
  if (id === 'sponsor-quests') {
    const sq = (ctx.store.data.sponsorQuests || []).filter(q => q.active).pop();
    if (!sq) return eph(questCards.withCard('🤝 No sponsored quest is live right now. When one drops, it shows here and winners collect keys with 🔑 Quest Keys.', 'sponsor-quests'));
    return eph(questCards.withCard(`🤝 **Sponsored quest:** ${sq.title}\nSponsor: **${sq.sponsor}**${sq.description ? `\n${sq.description}` : ''}\nReward: ${sq.rewardXp} XP + ${sq.rewardBucks} Swamp Bucks. Winners: your prize key waits under 🔑 Quest Keys.`, 'sponsor-quests'));
  }
  if (id === 'give-xp') {
    if (!ctx.isAdmin && !ctx.isMod) return eph('⭐ Give XP is staff only.');
    const menu = new UserSelectMenuBuilder().setCustomId('questboard:givexp-who').setPlaceholder('Give XP to…');
    return eph(questCards.withCard({ content: '⭐ **Give Member XP** — pick who:', components: [new ActionRowBuilder().addComponents(menu)] }, 'give-member-xp'));
  }
  if (DISPATCH[id]) {
    const [cmd, sub] = DISPATCH[id];
    return dispatch(ctx, interaction, cmd, sub);
  }
  return eph('The quest board hiccuped — try again.');
}
module.exports = { ACTIONS, DISPATCH, SUBMENUS, panelPayload, actionRows, fakeCommand,
  handleQuestPanelCommand, handleQuestBoardComponent, stateOf };
