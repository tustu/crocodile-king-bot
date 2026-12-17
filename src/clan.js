'use strict';
/** Clan Rivalries - King's Court vs Cypress Clan vs Glowshroom Circle.
 * ALL clan posts go ONLY to config.clanChannelId; silent if unset.
 * No DMs. Virtual points/tokens only. Factions = clan membership. */
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');
const factionsLib = require('./factions');
const { FACTIONS, factionById } = factionsLib;
const rewards = require('./rewards');
const activityCodes = require('./activitycodes');
const panelPost = require('./panelpost');

const CLANS = [
  { id: 'kings-court', name: "King's Court", emoji: '👑' },
  { id: 'cypress-clan', name: 'Cypress Clan', emoji: '🌳' },
  { id: 'glowshroom-circle', name: 'Glowshroom Circle', emoji: '🍄' },
];
const clanById = (id) => CLANS.find(c => c.id === id) || null;

const GAMES = [
  ['gator-grab', '🐊 Gator Grab', 'Catch the gator before rival clans do - pick a spot!'],
  ['shroom-hunt', '🍄 Shroom Hunt', 'Find hidden psychedelic mushrooms - pick where to search!'],
  ['voodoo-revenge', '💀 Voodoo Revenge', 'Send a virtual curse - rivals must counter it!'],
  ['steal-crown', '👑 Steal the Crown', 'Steal the crown from the holding clan!'],
  ['rabbit-roulette', '🐇 Rabbit Roulette', 'Pick a voodoo rabbit: reward, curse or surprise!'],
  ['cypress-climb', '🌳 Cypress Climb', 'Climb higher with every right move!'],
  ['bayou-brainrot', '🧩 Bayou Brainrot', 'Ridiculous riddles and scrambled words!'],
  ['swamp-soundcheck', '🎵 Swamp Soundcheck', 'Guess the song, artist or lyric!'],
  ['meme-massacre', '😂 Meme Massacre', 'Drop your best meme energy for votes!'],
  ['card-wars', '🃏 Swamp Card Wars', 'Battle with your collectible cards!'],
  ['snake-treasure', '🐍 Snake or Treasure', 'Choose one of five mysterious swamp holes!'],
  ['box-mayhem', '📦 Mystery Box Mayhem', 'Unlock exclusive clan mystery boxes!'],
  ['rob-royals', '🪙 Rob the Royals', 'Steal virtual treasure from a rival treasury!'],
  ['hatchling-havoc', '🥚 Hatchling Havoc', 'Collect, hatch and raise baby gators!'],
  ['voodoo-predictions', '🔮 Voodoo Predictions', 'Predict the randomized daily event!'],
  ['gaming-rivalries', '🎮 Gaming Rivalries', 'Represent your clan in gaming battles!'],
  ['box-heist', '📦 Mystery Box Heist', 'Win mystery boxes with collectible cards and clan bonuses!'],
  ['protect-king', '🐊 Protect the Crocodile King', 'Defend the King in the button defence game!'],
  ['bayou-bounty', '💰 Bayou Bounty', 'The random bounty challenge of the day!'],
  ['karaoke', '🎤 Clan Karaoke Battles', 'Sing for your clan in voice chat!'],
  ['drunk-logic', '🍺 Drunk Logic', 'Ridiculous riddles and comedy questions!'],
  ['after-dark', '🌙 Swamp After Dark', 'Late-night randomized clan challenge (11 PM)!'],
].map(([id, name, how]) => ({ id, name, how }));

const CHOICES = ['🌿 Left bank', '🐊 Deep murk', '🍄 Glowshrooms', '👑 Throne side', '🪡 Voodoo doll'];

function atlanticParts(date = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(date).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: Number(p.minute), weekday: p.weekday };
}
function dailyGame(dateStr) {
  let h = 0; for (const ch of dateStr) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return GAMES[h % GAMES.length];
}
function blankClan() {
  return {
    points: {}, daily: {}, crown: { holder: 'kings-court', since: 0, lockedUntil: 0 },
    curses: {}, treasury: {}, hatchlings: {}, history: [], trophies: [], hallOfLegends: [],
    fired: {}, lastAnnounceAt: 0, panelMessageId: null, panelChannelId: null,
  };
}
function stateOf(ctx) {
  if (!ctx.store.data.clan) ctx.store.data.clan = blankClan();
  const s = ctx.store.data.clan;
  for (const [k, v] of Object.entries(blankClan())) if (s[k] === undefined) s[k] = v;
  return s;
}
function userClan(ctx, userId) {
  const rec = ctx.store.user(userId);
  if (!rec.clan) rec.clan = { tokens: 100, streak: 0, lastPlayDate: null, trophies: 0 };
  return { rec, u: rec.clan, faction: rec.faction || null };
}
function memberCounts(ctx) {
  const counts = {}; for (const c of CLANS) counts[c.id] = 0;
  for (const r of Object.values(ctx.store.data.users || {})) if (counts[r.faction] !== undefined) counts[r.faction]++;
  return counts;
}
function standings(ctx) {
  const s = stateOf(ctx); const counts = memberCounts(ctx);
  const today = atlanticParts().date;
  const day = s.daily[today] || { points: {} };
  return CLANS.map(c => {
    const xp = s.points[c.id] || 0; const members = Math.max(1, counts[c.id]);
    return { ...c, xp, members: counts[c.id], perMember: Math.round(xp / members), today: (day.points || {})[c.id] || 0 };
  }).sort((a, b) => b.perMember - a.perMember || b.xp - a.xp);
}
function addPoints(ctx, factionId, pts, userId) {
  const s = stateOf(ctx); const today = atlanticParts().date;
  if (!s.daily[today]) s.daily[today] = { points: {}, plays: {}, game: dailyGame(today).id };
  s.points[factionId] = (s.points[factionId] || 0) + pts;
  s.daily[today].points[factionId] = (s.daily[today].points[factionId] || 0) + pts;
  if (userId) s.daily[today].plays[userId] = (s.daily[today].plays[userId] || 0) + 1;
  return s;
}
async function postClanResult(ctx, guild, payload) {
  const channelId = ctx.config && ctx.config.clanChannelId;
  if (!channelId || !guild) return { msg: null, error: 'no Clans channel set' };
  return panelPost.postPanel(guild, channelId, payload, 'clan');
}
async function postClan(ctx, guild, payload) { return (await postClanResult(ctx, guild, payload)).msg; }
async function announce(ctx, guild, text, force = false) {
  const s = stateOf(ctx);
  if (!force && Date.now() - s.lastAnnounceAt < 30 * 60 * 1000) return null;
  const msg = await postClan(ctx, guild, { content: text, allowedMentions: { parse: [] } });
  if (msg) { s.lastAnnounceAt = Date.now(); ctx.store.save(); }
  return msg;
}
function bar(xp, max) {
  const n = max > 0 ? Math.round((xp / max) * 12) : 0;
  return '█'.repeat(n) + '░'.repeat(12 - n);
}
function panelPayload(ctx) {
  const rows = standings(ctx); const max = Math.max(1, ...rows.map(r => r.xp));
  const today = atlanticParts().date; const game = dailyGame(today);
  const s = stateOf(ctx); const holder = clanById(s.crown.holder);
  const e = new EmbedBuilder().setColor(0xf1c40f)
    .setTitle('🐊 THE SWAMP 18+ · CLAN RIVALRIES')
    .setDescription([
      ...rows.map(r => `${r.emoji} **${r.name}** — **${r.xp.toLocaleString()} XP**\n${bar(r.xp, max)} (${r.perMember}/member · ${r.members} members · today +${r.today})`),
      '',
      `🔥 **Today's rivalry: ${game.name}**`,
      game.how,
      `👑 Crown held by **${holder ? holder.name : "King's Court"}** — steal it before midnight!`,
      'Fair scoring: standings rank by XP per member, so smaller clans have a real chance. Spam/AFK/alts earn nothing.',
    ].join('\n'))
    .setFooter({ text: 'Daily winner 11:59 PM Atlantic · Weekly championship Sundays · Virtual points only' });
  const btn = (id, label) => new ButtonBuilder().setCustomId(`clan:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary);
  const labels = [
    ['daily', '⚔️ Daily Challenge'], ['rewards', '🎁 Clan Rewards'], ['leaderboard', '🏆 Leaderboard'], ['factions', '⚔️ Factions Leaderboard'], ['missions', '📜 Daily Missions'],
    ['hall', '🏛️ Hall of Fame'], ['myclan', '👥 My Clan'], ['turf', '🗺️ Turf Wars'], ['inventory', '🎒 Clan Inventory'],
    ['collection', '🃏 Clan Collection'], ['history', '📜 Clan History'], ['steal', '👑 Steal Crown'], ['protect', '🛡️ Protect Crown'],
    ['curse', '💀 Curse Rival'], ['counter', '🔮 Counter Curse'], ['claim', '🎁 Claim Rewards'], ['standings', '🏆 Clan Standings'],
    ['boxes', '📦 Mystery Boxes'], ['mycollection', '🃏 My Collection'], ['hatchlings', '🐊 My Hatchlings'], ['challenges', '📜 Daily Challenges'],
  ];
  // 21 buttons in Discord's 5 rows: first row 5, the rest 4 each.
  const components = [];
  const rowSizes = [5, 4, 4, 4, 4];
  let at = 0;
  for (const size of rowSizes) {
    components.push(new ActionRowBuilder().addComponents(labels.slice(at, at + size).map(([id, l]) => btn(id, l))));
    at += size;
  }
  return { embeds: [e], components };
}
/** Top members of one faction by XP (level breaks ties). */
function topMembers(ctx, factionId, limit = 3) {
  return Object.entries(ctx.store.data.users || {})
    .filter(([, r]) => r && r.faction === factionId)
    .map(([id, r]) => ({ id, xp: r.xp || 0, level: r.level || 1 }))
    .sort((a, b) => b.xp - a.xp || b.level - a.level)
    .slice(0, limit);
}
/**
 * Factions leaderboard (ephemeral): King's Court / Cypress Clan /
 * Glowshroom Circle clan points + faction XP pools (this week and
 * all-time, same books as /faction standings), member counts, and
 * the top members flying each banner.
 */
function factionsLeaderboardPayload(ctx) {
  const rows = standings(ctx);
  const pools = factionsLib.standings(ctx.store.data);
  const weekXp = Object.fromEntries(pools.week.map(r => [r.id, r.xp]));
  const allXp = Object.fromEntries(pools.allTime.map(r => [r.id, r.xp]));
  const medals = ['🥇', '🥈', '🥉'];
  const e = new EmbedBuilder().setColor(0xf1c40f)
    .setTitle('⚔️ FACTIONS LEADERBOARD')
    .setDescription(`The three banners of THE SWAMP · week ${pools.weekKey}\nRanked by clan XP per member, so smaller banners have a real chance.`)
    .setFooter({ text: 'Every XP you earn feeds your faction war chest · /faction standings for the pool table' });
  rows.forEach((r, i) => {
    const top = topMembers(ctx, r.id);
    e.addFields({
      name: `${medals[i] || ''} ${r.emoji} ${r.name} — ${r.xp.toLocaleString()} clan XP`,
      value: [
        `👥 **${r.members}** member${r.members === 1 ? '' : 's'} · ${r.perMember}/member · today +${r.today}`,
        `⚔️ Faction XP: **${(weekXp[r.id] || 0).toLocaleString()}** this week · **${(allXp[r.id] || 0).toLocaleString()}** all-time`,
        top.length
          ? `🏆 Top: ${top.map((m, j) => `${j + 1}. <@${m.id}> (Lv ${m.level} · ${m.xp.toLocaleString()} XP)`).join(' · ')}`
          : '🏆 Top: no members yet — /faction join to fly this banner.',
      ].join('\n'),
    });
  });
  return { embeds: [e], ephemeral: true, allowedMentions: { parse: [] } };
}
function playPayload(ctx) {
  const today = atlanticParts().date; const game = dailyGame(today);
  const e = new EmbedBuilder().setColor(0xab47bc).setTitle(`🔥 ${game.name}`)
    .setDescription(`${game.how}\n\nPick one — points go to your clan. Win a clan collectible on a lucky roll!`);
  const row = new ActionRowBuilder().addComponents(CHOICES.map((c, i) =>
    new ButtonBuilder().setCustomId(`clan:play:${i}`).setLabel(c).setStyle(ButtonStyle.Primary)));
  return { embeds: [e], components: [row], ephemeral: true };
}
function grantClanCard(ctx, userId) {
  const card = rewards.rollCard('clan', rewards.ensureRewardsState(ctx.store.data));
  const rec = ctx.store.user(userId);
  rewards.grantCard(rewards.ensureUserRewards(rec), card);
  return card;
}
async function doPlay(ctx, interaction, choiceIdx) {
  const { rec, u, faction } = userClan(ctx, interaction.user.id);
  if (!faction) return interaction.reply({ content: 'Join a clan first with /faction join — King\'s Court 👑, Cypress Clan 🌳 or Glowshroom Circle 🍄.', ephemeral: true });
  const today = atlanticParts().date; const s = stateOf(ctx);
  const plays = ((s.daily[today] || {}).plays || {})[interaction.user.id] || 0;
  if (plays >= 10) return interaction.reply({ content: 'Daily clan plays maxed (10). Come back tomorrow — spam earns nothing.', ephemeral: true });
  const game = dailyGame(today);
  const winSpot = Math.floor(Math.random() * CHOICES.length);
  const hit = choiceIdx === winSpot;
  const pts = hit ? 50 : 10 + Math.floor(Math.random() * 20);
  addPoints(ctx, faction, pts, interaction.user.id);
  u.tokens += hit ? 20 : 5;
  if (u.lastPlayDate !== today) { u.streak = u.lastPlayDate ? u.streak + 1 : 1; u.lastPlayDate = today; }
  let cardLine = '';
  if (Math.random() < (hit ? 0.35 : 0.1)) { const card = grantClanCard(ctx, interaction.user.id); cardLine = `\n🐊 Clan collectible won: **${card.name}** (${card.rarity})!`; }
  // Activity code: THRESHOLDS.clanPlaysPerDay plays in one day (plays
  // counter was already bumped by addPoints above). Reply is ephemeral,
  // so the code itself can be shown privately here.
  const playsToday = (((stateOf(ctx).daily[today] || {}).plays || {})[interaction.user.id]) || 0;
  if (playsToday >= activityCodes.THRESHOLDS.clanPlaysPerDay)
    cardLine += activityCodes.privateNote(activityCodes.earnActivityCode(ctx, rec, interaction.user.id, 'clan', today));
  ctx.store.save();
  const clan = clanById(faction);
  return interaction.reply({ content: `${hit ? '🎉' : '🌿'} **${game.name}** — ${clan.emoji} ${clan.name} +${pts} XP, you +${hit ? 20 : 5} clan tokens.${cardLine}`, ephemeral: true });
}
async function doSteal(ctx, interaction) {
  const { faction } = userClan(ctx, interaction.user.id);
  if (!faction) return interaction.reply({ content: 'Join a clan first with /faction join.', ephemeral: true });
  const s = stateOf(ctx);
  if (s.crown.holder === faction) return interaction.reply({ content: '👑 Your clan already holds the crown — protect it!', ephemeral: true });
  if (Date.now() < s.crown.lockedUntil) return interaction.reply({ content: '🔒 The crown is locked away for now. Try again later!', ephemeral: true });
  const ok = Math.random() < 0.35;
  if (ok) {
    const old = clanById(s.crown.holder); s.crown.holder = faction; s.crown.since = Date.now();
    s.crown.lockedUntil = Date.now() + 30 * 60 * 1000;
    addPoints(ctx, faction, 100, interaction.user.id); ctx.store.save();
    await announce(ctx, interaction.guild, `👑 **THE CROWN HAS BEEN STOLEN!** ${clanById(faction).name} has robbed ${old.name} of their precious crown. Rivals have 30 minutes before it locks away!`, true);
    return interaction.reply({ content: '👑 Crown stolen! +100 clan XP.', ephemeral: true });
  }
  addPoints(ctx, faction, 5, interaction.user.id); ctx.store.save();
  return interaction.reply({ content: '🐊 The gators spotted you — steal failed, +5 clan XP for trying.', ephemeral: true });
}
async function handleClanCommand(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const { rec, u, faction } = userClan(ctx, interaction.user.id);
  const s = stateOf(ctx);
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (sub === 'panel') {
    if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only — the command centre is crown business.');
    if (!ctx.config.clanChannelId) return eph('Set the Clans channel first: /setup panel → Clans page.');
    let msg = null;
    if (s.panelMessageId && s.panelChannelId === ctx.config.clanChannelId) {
      const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, ctx.config.clanChannelId, s.panelMessageId, 'clan');
      if (old) { const r = await panelPost.editPanel(old, panelPayload(ctx), 'clan');
        if (r.msg) msg = r.msg; else if (!r.gone) return eph(`Could not refresh the clan command centre: ${r.error}`); }
    }
    if (!msg) {
      const posted = await postClanResult(ctx, interaction.guild, panelPayload(ctx)); msg = posted.msg;
      if (!msg) return eph(`Could not post in the set Clans channel: ${posted.error}`);
      s.panelMessageId = msg.id; s.panelChannelId = msg.channelId || ctx.config.clanChannelId; ctx.store.save();
      try { await msg.pin(); } catch { /* pin best effort */ }
      return eph('🐊 Clan command centre posted + pinned in the Clans channel.');
    }
    return eph('🐊 Clan command centre already posted - refreshed in place, no duplicate.');
  }
  if (sub === 'standings') {
    const rows = standings(ctx);
    return eph(rows.map((r, i) => `${i + 1}. ${r.emoji} **${r.name}** — ${r.xp} XP (${r.perMember}/member, today +${r.today})`).join('\n'));
  }
  if (sub === 'daily') return interaction.reply(playPayload(ctx));
  if (sub === 'steal') return doSteal(ctx, interaction);
  if (!faction && !['trophy', 'streak'].includes(sub)) return eph('Join a clan first with /faction join.');
  const clan = clanById(faction);
  if (sub === 'protect') {
    if (s.crown.holder !== faction) return eph('Your clan does not hold the crown — steal it first!');
    s.crown.lockedUntil = Date.now() + 60 * 60 * 1000; addPoints(ctx, faction, 25, interaction.user.id); ctx.store.save();
    return eph('🛡️ Crown protected and locked for 1 hour. +25 clan XP.');
  }
  if (sub === 'curse' || sub === 'sabotage' || sub === 'revenge') {
    const rivals = CLANS.filter(c => c.id !== faction);
    const target = rivals[Math.floor(Math.random() * rivals.length)];
    s.curses[target.id] = { by: faction, until: Date.now() + 2 * 60 * 60 * 1000 };
    addPoints(ctx, faction, 20, interaction.user.id); ctx.store.save();
    await announce(ctx, interaction.guild, `💀 **SOMEONE'S BEEN CURSED!** ${clan.name} has unleashed a voodoo curse on ${target.name}. Counter it before losing clan points!`);
    return eph(`💀 Cursed ${target.name}! +20 clan XP.`);
  }
  if (sub === 'counter') {
    if (!s.curses[faction]) return eph('No curse on your clan right now.');
    delete s.curses[faction]; addPoints(ctx, faction, 30, interaction.user.id); ctx.store.save();
    return eph('🔮 Curse countered! +30 clan XP.');
  }
  if (sub === 'hunt') {
    const card = Math.random() < 0.4 ? grantClanCard(ctx, interaction.user.id) : null;
    addPoints(ctx, faction, 15, interaction.user.id); ctx.store.save();
    return eph(card ? `🐊 Hunt success: **${card.name}** (${card.rarity}) +15 clan XP!` : '🌿 Nothing but murk this time. +15 clan XP.');
  }
  if (sub === 'hatch') {
    if (s.hatchlings[interaction.user.id]) return eph(`🥚 You already raise **${s.hatchlings[interaction.user.id].name}** (level ${s.hatchlings[interaction.user.id].level}). /clan feed it!`);
    const names = ['Murk', 'Gumbo', 'Cypress', 'Glow', 'Bayou', 'Voodoo'];
    const name = names[Math.floor(Math.random() * names.length)];
    s.hatchlings[interaction.user.id] = { name, level: 1, fedAt: Date.now(), clan: faction };
    addPoints(ctx, faction, 30, interaction.user.id); ctx.store.save();
    await announce(ctx, interaction.guild, `🥚 **SOMETHING IS HATCHING!** A baby gator named ${name} hatched for ${clan.name}!`);
    return eph(`🥚 Hatched **${name}**! +30 clan XP. Feed it with /clan feed.`);
  }
  if (sub === 'feed') {
    const h = s.hatchlings[interaction.user.id];
    if (!h) return eph('No hatchling yet — /clan hatch first.');
    h.level += 1; h.fedAt = Date.now(); addPoints(ctx, faction, 10, interaction.user.id); ctx.store.save();
    return eph(`🐊 **${h.name}** is now level ${h.level}! +10 clan XP.`);
  }
  if (sub === 'race') {
    const h = s.hatchlings[interaction.user.id];
    const win = Math.random() < 0.4 + Math.min(0.3, ((h && h.level) || 1) * 0.02);
    const pts = win ? 60 : 10; addPoints(ctx, faction, pts, interaction.user.id); ctx.store.save();
    return eph(win ? `🏁 ${h ? h.name : 'Your gator'} wins the race! +${pts} clan XP.` : `🐊 Out-splashed this time. +${pts} clan XP.`);
  }
  if (sub === 'rob') {
    const rivals = CLANS.filter(c => c.id !== faction);
    const target = rivals[Math.floor(Math.random() * rivals.length)];
    const ok = Math.random() < 0.4; const pts = ok ? 75 : 5;
    if (ok) s.points[target.id] = Math.max(0, (s.points[target.id] || 0) - 25);
    addPoints(ctx, faction, pts, interaction.user.id); ctx.store.save();
    return eph(ok ? `🪙 Robbed ${target.name}'s treasury! +${pts} clan XP.` : `🚨 Caught robbing ${target.name}! +${pts} clan XP.`);
  }
  if (sub === 'wager') {
    const amount = Math.min(100, Math.max(1, interaction.options.getInteger('amount') || 10));
    if (u.tokens < amount) return eph(`You hold ${u.tokens} clan tokens — not enough.`);
    const win = Math.random() < 0.5;
    u.tokens += win ? amount : -amount;
    if (win) addPoints(ctx, faction, amount, interaction.user.id);
    ctx.store.save();
    return eph(win ? `🎲 Wager won! +${amount} tokens, +${amount} clan XP.` : `🎲 Wager lost. -${amount} tokens. Virtual only, always.`);
  }
  if (sub === 'trade') return eph('🃏 Trade clan collectibles with /trade offer item:clan:royal-hatchling — both members confirm.');
  if (sub === 'streak') return eph(`🔥 Clan streak: **${u.streak} day(s)** · Tokens: **${u.tokens}**`);
  if (sub === 'trophy') {
    const rows = s.trophies.slice(-10).reverse();
    return eph(rows.length ? rows.map(t => `🏆 ${t}`).join('\n') : '🏆 No trophies yet — weekly champions land here every Sunday.');
  }
  return eph('🐊 /clan daily to play today\'s rivalry.');
}
async function handleClanComponent(ctx, interaction) {
  const parts = String(interaction.customId || '').split(':');
  if (parts[0] !== 'clan') return false;
  const action = parts[1];
  if (action === 'play') { await doPlay(ctx, interaction, Number(parts[2]) || 0); return true; }
  if (action === 'daily' || action === 'challenges' || action === 'missions') { await interaction.reply(playPayload(ctx)); return true; }
  if (action === 'steal') { await doSteal(ctx, interaction); return true; }
  const { u, faction } = userClan(ctx, interaction.user.id);
  const s = stateOf(ctx);
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (action === 'factions') { await interaction.reply(factionsLeaderboardPayload(ctx)); return true; }
  if (action === 'standings' || action === 'leaderboard') {
    await eph(standings(ctx).map((r, i) => `${i + 1}. ${r.emoji} **${r.name}** — ${r.xp} XP (${r.perMember}/member)`).join('\n')); return true;
  }
  if (action === 'myclan') { await eph(faction ? `Your clan: ${clanById(faction).emoji} **${clanById(faction).name}** · Tokens ${u.tokens} · Streak ${u.streak}` : 'No clan yet — /faction join.'); return true; }
  if (action === 'collection' || action === 'mycollection') {
    const ru = rewards.ensureUserRewards(ctx.store.user(interaction.user.id));
    const owned = rewards.CLAN_CARDS.filter(c => rewards.ownedCount(ru, c) > 0);
    await eph(`🐊 Clan collectibles: **${owned.length}/9**${owned.length ? '\n' + owned.map(c => `✅ ${c.name}`).join('\n') : ''}\nWin more in /clan daily and /clan hunt.`); return true;
  }
  if (action === 'hatchlings') {
    const h = s.hatchlings[interaction.user.id];
    await eph(h ? `🐊 **${h.name}** level ${h.level} — /clan feed · /clan race` : 'No hatchling yet — /clan hatch.'); return true;
  }
  if (action === 'hall') {
    await eph([...s.hallOfLegends.slice(-5).map(x => `🏛️ ${x}`), ...s.trophies.slice(-5).map(x => `🏆 ${x}`)].join('\n') || '🏛️ Hall of Legends fills monthly; trophies weekly on Sundays.'); return true;
  }
  if (action === 'history') { await eph(s.history.slice(-10).reverse().join('\n') || 'No clan history yet.'); return true; }
  if (action === 'boxes' || action === 'claim' || action === 'rewards') {
    if (!faction) { await eph('Join a clan first with /faction join.'); return true; }
    const card = grantClanCard(ctx, interaction.user.id); addPoints(ctx, faction, 20, interaction.user.id); ctx.store.save();
    await eph(`📦 Clan mystery box: **${card.name}** (${card.rarity}) +20 clan XP!`); return true;
  }
  if (action === 'protect' || action === 'curse' || action === 'counter') {
    await eph(`Use /clan ${action} for that move.`); return true;
  }
  if (action === 'turf') {
    const rows = standings(ctx);
    await eph(`🗺️ **Turf Wars** — territory follows the standings:\n`
      + rows.map((r, i) => `${i + 1}. ${r.emoji} **${r.name}** holds ${r.xp} XP of swamp (${r.perMember}/member)`).join('\n')
      + `\nPlay ⚔️ Daily Challenge to take ground for your banner.`); return true;
  }
  if (action === 'inventory') {
    const ru = rewards.ensureUserRewards(ctx.store.user(interaction.user.id));
    const owned = rewards.CLAN_CARDS.filter(c => rewards.ownedCount(ru, c) > 0);
    await eph(`🎒 **Clan Inventory**\n🪙 Tokens: **${u.tokens}** · 🔥 Streak: **${u.streak} day(s)**`
      + `\n🐊 Clan collectibles: **${owned.length}/9**${owned.length ? ' — ' + owned.map(c => c.name).join(', ') : ''}`
      + `\n👑 Crown: **${(clanById(s.crown.holder) || {}).name || "King's Court"}**`); return true;
  }
  await eph('🐊 /clan daily to play, /clan standings for the table.'); return true;
}
async function clanSweep(ctx, guild) {
  const s = stateOf(ctx); const now = atlanticParts();
  const fire = async (key, fn) => { if (s.fired[key]) return; s.fired[key] = true; ctx.store.save(); await fn(); };
  if (now.hour === 23 && now.minute >= 0 && now.minute < 30) {
    await fire(`afterdark-${now.date}`, () => announce(ctx, guild, '🌙 **Swamp After Dark!** Late-night clan challenge is live — /clan daily before midnight!', true));
  }
  if (now.hour === 23 && now.minute >= 59) {
    await fire(`daily-${now.date}`, async () => {
      const day = s.daily[now.date] || { points: {} };
      const winner = CLANS.map(c => ({ c, pts: (day.points || {})[c.id] || 0 })).sort((a, b) => b.pts - a.pts)[0];
      const line = `🏆 Daily winner ${now.date}: ${winner.c.emoji} **${winner.c.name}** (+${winner.pts} XP today)`;
      s.history.push(line); ctx.store.save();
      await announce(ctx, guild, line, true);
    });
  }
  if (now.weekday === 'Sun' && now.hour === 20) {
    await fire(`weekly-${now.date}`, async () => {
      const winner = standings(ctx)[0];
      const line = `👑 Weekly champions ${now.date}: ${winner.emoji} **${winner.name}** — Rulers of the Swamp!`;
      s.trophies.push(line); s.history.push(line); ctx.store.save();
      await announce(ctx, guild, `${line}\n🏆 Trophy on the clan wall of fame + exclusive mystery boxes via the panel.`, true);
      // Adopt Rulers of the Swamp role by exact name if it exists.
      try {
        const role = guild && guild.roles.cache.find(r => r.name === 'Rulers of the Swamp');
        if (role) {
          const members = await guild.members.fetch().catch(() => null);
          if (members) for (const m of members.values()) {
            const rec = ctx.store.data.users[m.id];
            if (rec && rec.faction === winner.id && !m.user.bot) await m.roles.add(role).catch(() => {});
            else if (m.roles.cache.has(role.id)) await m.roles.remove(role).catch(() => {});
          }
        }
      } catch { /* role best effort */ }
    });
  }
  const [y, m, d] = now.date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d === lastDay && now.hour === 21) {
    await fire(`monthly-${y}-${m}`, async () => {
      const winner = standings(ctx)[0];
      const line = `🏛️ ${now.date.slice(0, 7)} Hall of Legends: ${winner.emoji} **${winner.name}**`;
      s.hallOfLegends.push(line); ctx.store.save();
      await announce(ctx, guild, line, true);
    });
  }
  // Random Bayou Bounty announcement, rate-limited inside announce().
  if (Math.random() < 0.01) {
    await announce(ctx, guild, '💰 **Bayou Bounty!** A random clan challenge just surfaced — /clan daily, first clan to splash wins the glory!');
  }
}
module.exports = {
  CLANS, GAMES, atlanticParts, dailyGame, blankClan, stateOf, standings,
  addPoints, postClan, announce, panelPayload, playPayload,
  topMembers, factionsLeaderboardPayload,
  handleClanCommand, handleClanComponent, clanSweep,
};
