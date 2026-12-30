'use strict';
/** Bump Milestones (owner 2026-12-28): count successful DISBOARD
 *  bumps per member; at 10/25/50/100 post a claim card in the panel's
 *  🏅 Bump rewards channel (else 🏅rewards by name, NEVER the general
 *  rewards channel) pinging only
 *  that member. Only they can claim, once per milestone. Flyer once
 *  in croc-throne, pinned. */
const path = require('path');
const { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const bumpLib = require('./bump');
const loansLib = require('./loans');
const avatarLib = require('./avatarframe');
const DIR = path.join(__dirname, '..', 'assets', 'bump');
const MILESTONES = [
  { at: 10, title: 'Bayou Rookie', bucks: 5000, badge: 'badge-10.jpg', bucksArt: 'bucks-5000.jpg', extras: ['Bumper Role', 'Mystery Stash'], owed: [] },
  { at: 25, title: 'Voodoo Vanguard', bucks: 15000, badge: 'badge-25.jpg', bucksArt: 'bucks-15000.jpg', extras: ['Exclusive Profile Frame', 'Bump Crate'], owed: ['Bump Crate (art not sent yet)'] },
  { at: 50, title: 'Royal Bumper', bucks: 25000, badge: 'badge-50.jpg', bucksArt: 'bucks-25000.jpg', extras: ['VIP Swamp Access (24 Hours)', 'Exclusive Bumper Collectible'], owed: ['Exclusive Bumper Collectible (art not sent yet)'] },
  { at: 100, title: 'Legend of the Swamp', bucks: 50000, badge: 'badge-100.jpg', bucksArt: 'bucks-50000.jpg', extras: ['Royal Bumper Role', 'Exclusive Throne Profile Banner', 'Legendary Mystery Crate'], owed: ['Exclusive Throne Profile Banner (art not sent yet)', 'Legendary Mystery Crate (art not sent yet)'] },
];
function state(ctx) {
  const d = ctx.store.data;
  if (!d.bumpMilestones) d.bumpMilestones = { counts: {}, milestones: {}, flyer: null, vipGrants: {}, owed: {}, items: {}, seen: [], showcase: null };
  const s = d.bumpMilestones;
  s.counts ||= {}; s.milestones ||= {}; s.vipGrants ||= {}; s.owed ||= {}; s.items ||= {}; s.seen ||= [];
  if (s.showcase === undefined) s.showcase = null; // {channelId, messageId} once owner runs /showcasebumprewards
  return s;
}
const milestoneAt = n => MILESTONES.find(m => m.at === n) || null;
function nextMilestone(count) { return MILESTONES.find(m => count < m.at) || null; }
function attach(file, name) { return new AttachmentBuilder(path.join(DIR, file), { name: name || file }); }
function claimPayload(userId, m) {
  const files = [attach(m.badge), attach(m.bucksArt)];
  const embeds = [
    new EmbedBuilder().setColor(0x7b1fa2).setTitle(`💨 ${m.at} BUMPS — ${m.title}!`)
      .setDescription(`<@${userId}> hit **${m.at} bumps** keeping THE SWAMP growing!\n\n**Rewards:**\n• ${m.bucks.toLocaleString()} Swamp Bucks\n${m.extras.map(e => `• ${e}`).join('\n')}\n\nOnly <@${userId}> can claim this.`)
      .setImage(`attachment://${m.badge}`),
    new EmbedBuilder().setColor(0xffd54f).setImage(`attachment://${m.bucksArt}`),
  ];
  if (m.at === 10) { files.push(attach('stash.jpg')); embeds.push(new EmbedBuilder().setColor(0x2e7d32).setTitle('🎁 Mystery Stash').setImage('attachment://stash.jpg')); }
  if (m.at === 25) { const f = avatarLib.framePath('bump-frame'); files.push(new AttachmentBuilder(f, { name: 'bump-frame.png' })); embeds.push(new EmbedBuilder().setColor(0x2e7d32).setTitle('🖼️ Exclusive Profile Frame').setImage('attachment://bump-frame.png')); }
  return { content: `<@${userId}>`, embeds, files, allowedMentions: { users: [userId] },
    components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`bump:claim:${userId}:${m.at}`).setLabel(`🎁 Claim ${m.at}-Bump Rewards`).setStyle(ButtonStyle.Success))] };
}
/** Count a DISBOARD bump; post claim card if a milestone is hit. */
async function recordBump(ctx, message) {
  const userId = bumpLib.bumperFromMessage(message);
  if (!userId) return false;
  const s = state(ctx);
  if (message.id && s.seen.includes(message.id)) return true;
  if (message.id) { s.seen.push(message.id); if (s.seen.length > 200) s.seen.splice(0, s.seen.length - 200); }
  s.counts[userId] = (s.counts[userId] || 0) + 1;
  loansLib.activityRepay(ctx, userId, 'bump', message.id || `${userId}:${s.counts[userId]}`).catch(() => {}); // 10 SB loan repayment, silent
  const m = milestoneAt(s.counts[userId]);
  ctx.store.save();
  if (m) await postClaim(ctx, userId, m);
  return true;
}
/** Bump channel wiring (owner 2026-12-29, absolute): the panel's own
 * 🏅 Bump rewards pick, else the channel named 🏅rewards — NEVER the
 * general rewards channel (that is womens-collection; bump rewards
 * must never post there). Null = nowhere (claim cards wait). */
function bumpChannelId(ctx) {
  // Fresh from the books first: a panel pick saved seconds ago must
  // count even if the live config snapshot has not caught up.
  try {
    const fresh = ctx && ctx.store && ctx.store.getConfig && ctx.store.getConfig();
    if (fresh && fresh.bumpRewardsChannelId) return fresh.bumpRewardsChannelId;
  } catch { /* fall through to ctx.config */ }
  const c = (ctx && ctx.config) || {};
  return c.bumpRewardsChannelId || null;
}
async function postClaim(ctx, userId, m) {
  const s = state(ctx);
  s.milestones[userId] ||= {};
  if (s.milestones[userId][m.at]) return false; // already posted/claimed
  const { ch, diag } = await resolveBumpChannelDiag(ctx, null);
  if (!ch) { recordBumpError(ctx, 'claim-resolve', diag); return false; } // nowhere, unstamped, retry on next bump/sweep
  s.milestones[userId][m.at] = { postedAt: Date.now(), messageId: null, claimedAt: null };
  ctx.store.save(); // stamp before send: never duplicates
  try {
    const msg = await ch.send(claimPayload(userId, m));
    s.milestones[userId][m.at].messageId = msg.id; ctx.store.save();
    await refreshShowcase(ctx).catch(() => {}); // pinned showcase shows them awaiting claim
    return true;
  } catch (e) {
    console.warn('[bump-milestones] claim post failed:', e.message);
    // Unstamp a card that never landed so the sweep retries it (a
    // stamped-but-unsent card would otherwise wait forever).
    if (s.milestones[userId][m.at] && !s.milestones[userId][m.at].messageId && !s.milestones[userId][m.at].claimedAt)
      delete s.milestones[userId][m.at];
    recordBumpError(ctx, 'claim-send', { ...diag, error: errInfo(e) });
    return false;
  }
}
/** Retry unposted milestones (channel was unset at hit time). */
async function sweep(ctx) {
  const s = state(ctx);
  for (const [userId, count] of Object.entries(s.counts))
    for (const m of MILESTONES) if (count >= m.at && !(s.milestones[userId] || {})[m.at]) await postClaim(ctx, userId, m);
  await refreshShowcase(ctx).catch(() => {}); // self-heal: move/repost showcase into the panel-picked channel
  await vipSweep(ctx);
}
async function findOrCreateRole(guild, name, color) {
  if (!guild || !guild.roles) return null;
  let role = guild.roles.cache && guild.roles.cache.find(r => r.name === name);
  if (!role && guild.roles.create) { try { role = await guild.roles.create({ name, color, reason: 'THE SWAMP Bump Milestones' }); } catch { role = null; } }
  return role;
}
async function grantRole(member, guild, name, color) {
  const role = await findOrCreateRole(guild, name, color);
  if (!role || !member) return false;
  try { if (!member.roles.cache.has(role.id)) await member.roles.add(role.id, 'THE SWAMP Bump Milestones'); return true; } catch { return false; }
}
async function handleComponent(ctx, interaction) {
  const parts = (interaction.customId || '').split(':');
  if (parts[0] !== 'bump' || parts[1] !== 'claim') return false;
  const [, , userId, atStr] = parts; const m = milestoneAt(Number(atStr));
  if (!m) return true;
  if (interaction.user.id !== userId) {
    await interaction.reply({ content: '🚫 This bump reward belongs to the member who earned it — only they can claim it.', ephemeral: true }).catch(() => {});
    return true;
  }
  const s = state(ctx);
  const rec = (s.milestones[userId] || {})[m.at];
  if (!rec || rec.claimedAt) {
    await interaction.reply({ content: '✅ Already claimed — these rewards are yours and saved.', ephemeral: true }).catch(() => {});
    return true;
  }
  rec.claimedAt = Date.now(); // stamp before paying: never double-claims
  if (m.owed.length) { s.owed[userId] = [...(s.owed[userId] || []), ...m.owed]; }
  s.items[userId] = [...(s.items[userId] || []), `${m.at}-Bump ${m.title} Badge`, ...m.extras];
  ctx.store.save();
  const userRec = ctx.store.user(userId);
  if (ctx.bucksBridge) await ctx.bucksBridge.adjust(userRec, m.bucks, `bump milestone ${m.at}`).catch(() => {});
  const guild = interaction.guild, member = interaction.member;
  const notes = [`💰 **${m.bucks.toLocaleString()} Swamp Bucks** added.`];
  if (m.at === 10) notes.push(await grantRole(member, guild, 'Bumper', 0x2e7d32) ? '🏷️ **Bumper Role** on you.' : '🏷️ Bumper Role recorded (role grant hiccuped).', '🎁 **Mystery Stash** recorded in your items.');
  if (m.at === 25) { avatarLib.grantFrame(userRec, 'bump-frame'); avatarLib.equipFrame(userRec, 'bump-frame'); notes.push('🖼️ **Exclusive Profile Frame** in your wardrobe and equipped — /avatarframe apply wears it.'); }
  if (m.at === 50) {
    const vipId = ctx.config && ctx.config.rewardRoleIds && ctx.config.rewardRoleIds['vip-access'];
    let granted = false;
    if (vipId && member) { try { if (!member.roles.cache.has(vipId)) await member.roles.add(vipId, 'Bump Milestones VIP 24h'); granted = true; } catch {} }
    if (granted) s.vipGrants[userId] = { until: Date.now() + 24 * 3600000, grantedByBump: true };
    notes.push(granted ? '👑 **VIP Swamp Access** for 24 hours.' : '👑 VIP Swamp Access recorded (VIP role not wired yet).');
  }
  if (m.at === 100) notes.push(await grantRole(member, guild, 'Royal Bumper', 0xffd54f) ? '👑 **Royal Bumper Role** on you.' : '👑 Royal Bumper Role recorded (role grant hiccuped).');
  if (m.owed.length) notes.push(`📦 Still owed to you (art coming): ${m.owed.join(', ')}. Recorded in the books.`);
  ctx.store.save();
  await interaction.reply({ content: `🎉 **${m.at} Bumps — ${m.title} claimed!**\n${notes.join('\n')}`, ephemeral: true }).catch(() => {});
  try { await interaction.message.edit({ components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`bump:claim:${userId}:${m.at}`).setLabel('✅ Claimed').setStyle(ButtonStyle.Secondary).setDisabled(true))] }); } catch {}
  await refreshShowcase(ctx, interaction.guild).catch(() => {}); // pinned showcase moves them to claimed
  return true;
}
/** Remove bump-granted VIP after 24h (only if this system granted it). */
async function vipSweep(ctx) {
  const s = state(ctx); const now = Date.now();
  const vipId = ctx.config && ctx.config.rewardRoleIds && ctx.config.rewardRoleIds['vip-access'];
  for (const [userId, g] of Object.entries(s.vipGrants)) {
    if (!g.grantedByBump || g.until > now) continue;
    delete s.vipGrants[userId]; ctx.store.save();
    if (!vipId || !ctx.client) continue;
    try {
      const guild = ctx.config.guildId ? await ctx.client.guilds.fetch(ctx.config.guildId) : ctx.client.guilds.cache.first();
      const member = guild && await guild.members.fetch(userId);
      if (member) await member.roles.remove(vipId, 'Bump Milestones VIP 24h expired').catch(() => {});
    } catch {}
  }
}
/* ---- Bump rewards showcase (owner 2026-12-29): ONE pinned post in
 * the rewards channel, created only when the owner runs
 * /showcasebumprewards, edited in place every time someone earns or
 * claims a bump reward. Never a second post, never pings. ---- */
function showcaseEntries(s) {
  const out = [];
  for (const [userId, byAt] of Object.entries(s.milestones || {}))
    for (const [at, rec] of Object.entries(byAt || {})) {
      const m = milestoneAt(Number(at));
      if (!m || !rec) continue;
      out.push({ userId, m, claimedAt: rec.claimedAt || null, postedAt: rec.postedAt || null });
    }
  out.sort((a, b) => (b.claimedAt || b.postedAt || 0) - (a.claimedAt || a.postedAt || 0));
  return out;
}
const fmtDay = ts => ts ? new Date(ts).toISOString().slice(0, 10) : '';
function showcaseLines(entries, cap) {
  const lines = entries.slice(0, cap).map(e =>
    `<@${e.userId}> — **${e.m.at} bumps · ${e.m.title}**: ${e.m.bucks.toLocaleString()} Swamp Bucks + ${e.m.extras.join(', ')}` +
    (e.claimedAt ? ` (${fmtDay(e.claimedAt)})` : ''));
  if (entries.length > cap) lines.push(`…and ${entries.length - cap} more (totals above count everyone).`);
  return lines.join('\n').slice(0, 1024);
}
function showcasePayload(ctx) {
  const s = state(ctx);
  const entries = showcaseEntries(s);
  const claimed = entries.filter(e => e.claimedAt);
  const awaiting = entries.filter(e => !e.claimedAt);
  const table = MILESTONES.map(m =>
    `💨 **${m.at} bumps — ${m.title}**: ${m.bucks.toLocaleString()} Swamp Bucks + ${m.extras.join(', ')}`).join('\n');
  const e = new EmbedBuilder().setColor(0xffd54f)
    .setTitle('🏅 THE SWAMP — Bump Rewards Showcase')
    .setDescription('Bump THE SWAMP on DISBOARD, earn exclusive rewards. Claim cards land in this channel — only the bumper can claim.\n\n' +
      table + `\n\n**Given so far: ${claimed.length} claimed · ${awaiting.length} awaiting claim**`);
  if (!entries.length) e.addFields({ name: '🏆 Bump reward winners', value: 'No bump rewards given yet — be the first! Bump the server and climb to 10.' });
  if (claimed.length) e.addFields({ name: `✅ Claimed (${claimed.length})`, value: showcaseLines(claimed, 12) });
  if (awaiting.length) e.addFields({ name: `⏳ Earned, awaiting claim (${awaiting.length})`, value: showcaseLines(awaiting, 12) });
  e.setFooter({ text: 'THE SWAMP 18+ • SMOKE • DRINK • GAME • /bumps shows your count' });
  return { embeds: [e], allowedMentions: { parse: [] } };
}
async function resolveGuild(ctx, guild) {
  if (guild) return guild;
  if (!ctx.client || !ctx.client.guilds) return null;
  const gid = ctx.config && ctx.config.guildId;
  if (gid && ctx.client.guilds.cache && ctx.client.guilds.cache.get(gid)) return ctx.client.guilds.cache.get(gid);
  if (gid && ctx.client.guilds.fetch) { const g = await ctx.client.guilds.fetch(gid).catch(() => null); if (g) return g; }
  return (ctx.client.guilds.cache && ctx.client.guilds.cache.first()) || null;
}
/* ---- Diagnostics (owner 2026-12-29): every showcase/claim attempt
 * records its outcome in the books (bumpMilestones.showcaseError /
 * showcaseDiag) so a silent failure is readable via /backup/export
 * instead of guessed at. Stages: resolve / send / edit / pin. ---- */
function errInfo(e) {
  if (!e) return null;
  return { code: e.code ?? e.status ?? null, message: String(e.message || e).slice(0, 200) };
}
function recordBumpError(ctx, stage, diag) {
  try {
    const s = state(ctx);
    s.showcaseError = { at: Date.now(), stage, ...(diag || {}) };
    ctx.store.save();
  } catch { /* diagnostics never break the feature */ }
  console.warn('[bump-milestones]', stage, JSON.stringify(diag || {}));
}
function channelPerms(ch, guild) {
  try {
    const me = (guild && guild.members && guild.members.me)
      || (ch && ch.guild && ch.guild.members && ch.guild.members.me) || null;
    if (!me || !ch || typeof ch.permissionsFor !== 'function') return null;
    const p = ch.permissionsFor(me);
    if (!p || typeof p.has !== 'function') return null;
    return { view: p.has('ViewChannel'), send: p.has('SendMessages'),
      pin: p.has('PinMessages') || p.has('ManageMessages'), manageMessages: p.has('ManageMessages') };
  } catch { return null; }
}
/** THE bump channel: panel 🏅 Bump rewards pick if set, else the
 * channel named 🏅rewards. NEVER the general rewards channel.
 * Never creates one. Claim cards and showcase both resolve here.
 * Returns { ch, diag } — diag names the route taken and every
 * route error, so "unreachable" is never a silent guess. */
async function resolveBumpChannelDiag(ctx, guild) {
  const setId = bumpChannelId(ctx);
  const g = await resolveGuild(ctx, guild);
  const diag = { pick: setId || null, guildId: (g && g.id) || null, route: null, errors: [] };
  if (setId) {
    // Cache first (private channel: a REST fetch can 403 even when the
    // bot can post via its roles), then guild fetch, then client fetch.
    const routes = [
      ['guild-cache', () => g && g.channels && g.channels.cache && g.channels.cache.get(setId)],
      ['client-cache', () => ctx.client && ctx.client.channels && ctx.client.channels.cache && ctx.client.channels.cache.get(setId)],
      ['interaction', () => (ctx._interactionChannel && ctx._interactionChannel.id === setId ? ctx._interactionChannel : null)],
    ];
    for (const [route, get] of routes) {
      let ch = null;
      try { ch = get(); } catch (e) { diag.errors.push({ route, ...errInfo(e) }); }
      if (ch && ch.send) { diag.route = route; diag.perms = channelPerms(ch, g); return { ch, diag }; }
      if (ch) diag.errors.push({ route, code: null, message: 'channel found but no send()' });
    }
    const fetches = [
      ['guild-fetch', () => g && g.channels && g.channels.fetch && g.channels.fetch(setId)],
      ['client-fetch', () => ctx.client && ctx.client.channels && ctx.client.channels.fetch && ctx.client.channels.fetch(setId)],
    ];
    for (const [route, run] of fetches) {
      try {
        const ch = await run();
        if (ch && ch.send) { diag.route = route; diag.perms = channelPerms(ch, g); return { ch, diag }; }
        diag.errors.push({ route, code: null, message: ch ? 'channel found but no send()' : 'fetch returned nothing' });
      } catch (e) { diag.errors.push({ route, ...errInfo(e) }); }
    }
    diag.reason = 'pick-set-channel-unreachable';
    return { ch: null, diag }; // pick set: NEVER fall through to another channel
  }
  diag.reason = 'pick-unset';
  if (!g || !g.channels) { diag.errors.push({ route: 'guild', code: null, message: 'no guild/channels' }); return { ch: null, diag }; }
  let all = g.channels.cache ? [...g.channels.cache.values()] : [];
  diag.cacheSize = all.length;
  if (!all.length && g.channels.fetch) {
    try {
      const fetched = await g.channels.fetch();
      if (fetched) all = [...fetched.values()];
    } catch (e) { diag.errors.push({ route: 'guild-fetch-all', ...errInfo(e) }); }
  }
  const norm = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ch = all.filter(c => c && c.send && c.messages).find(c => norm(c.name) === 'rewards') || null;
  if (ch) { diag.route = 'by-name'; diag.perms = channelPerms(ch, g); }
  return { ch, diag };
}
async function resolveBumpChannel(ctx, guild) {
  return (await resolveBumpChannelDiag(ctx, guild)).ch;
}
const resolveShowcaseChannel = resolveBumpChannel;
function isShowcasePost(msg, botId) {
  if (!msg || !msg.author || !botId || msg.author.id !== botId) return false;
  return (msg.embeds || []).some(e => {
    const t = (e && (e.title || (e.data && e.data.title))) || '';
    return t.includes('Bump Rewards Showcase');
  });
}
/** Adoption scan (mirrors the mini-games showcase ensure): pins +
 * recent 100 for the King's own bump showcase embed in this channel.
 * Adopts the pinned one (or the recorded one) and edits it in place —
 * never posts a duplicate, never deletes anything. */
async function findShowcasePost(ctx, ch, savedId) {
  if (!ch || !ch.messages) return null;
  const botId = ctx.client && ctx.client.user && ctx.client.user.id;
  if (!botId) return null;
  const found = new Map();
  const collect = (coll) => {
    if (!coll) return;
    const vals = typeof coll.values === 'function' ? coll.values() : coll;
    for (const m of vals) if (isShowcasePost(m, botId)) found.set(m.id, m);
  };
  if (typeof ch.messages.fetchPinned === 'function')
    collect(await ch.messages.fetchPinned().catch(() => null));
  if (typeof ch.messages.fetch === 'function')
    collect(await ch.messages.fetch({ limit: 100 }).catch(() => null));
  const posts = [...found.values()];
  return posts.find(m => m.id === savedId) || posts.find(m => m.pinned) || posts[0] || null;
}
/** Owner 2026-12-29 (absolute): "Don't touch my woman collection at
 * all." A showcase recorded in a DIFFERENT channel than the panel
 * pick is simply abandoned in the books — the old channel is never
 * fetched, read, or deleted from. The showcase reposts in the
 * picked 🏅rewards channel and the record moves. Nothing deleted. */
function abandonMisplacedRecord(ctx, s, resolvedCh) {
  if (s.showcaseCleanup) s.showcaseCleanup = null; // bookkeeping only, old channel untouched
  if (s.showcase && s.showcase.channelId && s.showcase.channelId !== resolvedCh.id) {
    s.showcase = { channelId: resolvedCh.id, messageId: null, movedFrom: s.showcase.channelId };
    ctx.store.save();
  }
}
let showcaseInFlight = null;
/** Post+pin the showcase, or edit the pinned one in place. With
 * create=false (auto-refresh) it only runs once the owner has
 * created it; a deleted pinned post is reposted+repinned exactly once. */
async function ensureShowcase(ctx, guild, create) {
  if (showcaseInFlight) return showcaseInFlight;
  showcaseInFlight = (async () => {
    const s = state(ctx);
    const hadRecord = !!(s.showcase && (s.showcase.messageId || s.showcase.movedFrom));
    const { ch, diag } = await resolveBumpChannelDiag(ctx, guild);
    if (!ch) {
      recordBumpError(ctx, 'resolve', diag);
      return { ok: false, stage: 'resolve', reason: diag.reason || 'no bump rewards channel set', diag };
    }
    abandonMisplacedRecord(ctx, s, ch); // old channel never touched; record moves to the pick
    const payload = showcasePayload(ctx);
    let msg = null;
    if (s.showcase && s.showcase.messageId && s.showcase.channelId === ch.id && ch.messages && ch.messages.fetch)
      msg = await ch.messages.fetch(s.showcase.messageId).catch(() => null);
    if (!msg) msg = await findShowcasePost(ctx, ch, s.showcase && s.showcase.messageId); // adopt existing pin, never duplicate
    // Auto-refresh never creates the FIRST post, but once the owner has
    // created it (record exists) it reposts itself in the picked
    // channel — no rerun needed.
    const mayCreate = create || hadRecord;
    if (!msg && !mayCreate) return { ok: false, stage: 'resolve', reason: 'not created yet', diag };
    if (msg) {
      try { await msg.edit(payload); }
      catch (e) {
        recordBumpError(ctx, 'edit', { ...diag, resolvedChannelId: ch.id, error: errInfo(e) });
        return { ok: false, stage: 'edit', reason: e.message, diag };
      }
    } else {
      try { msg = await ch.send(payload); }
      catch (e) {
        recordBumpError(ctx, 'send', { ...diag, resolvedChannelId: ch.id, error: errInfo(e) });
        return { ok: false, stage: 'send', reason: e.message, diag };
      }
      s.showcase = { channelId: ch.id, messageId: msg.id };
      ctx.store.save();
    }
    let pinError = null;
    if (!msg.pinned && msg.pin) {
      try { await msg.pin(); msg.pinned = true; }
      catch (e) { pinError = errInfo(e); }
    }
    if (!s.showcase || s.showcase.messageId !== msg.id || s.showcase.channelId !== ch.id) {
      s.showcase = { channelId: ch.id, messageId: msg.id }; ctx.store.save();
    }
    s.showcaseDiag = { at: Date.now(), ok: !pinError, stage: pinError ? 'pin' : 'done',
      pick: diag.pick, route: diag.route, perms: diag.perms || null,
      channelId: ch.id, messageId: msg.id, pinned: !!msg.pinned, pinError };
    if (pinError) s.showcaseError = { at: Date.now(), stage: 'pin', ...diag, resolvedChannelId: ch.id, error: pinError };
    else if (s.showcaseError) s.showcaseError = null;
    ctx.store.save();
    return { ok: !pinError, stage: pinError ? 'pin' : 'done', channelId: ch.id, messageId: msg.id, pinned: !!msg.pinned, diag };
  })().catch(e => {
    recordBumpError(ctx, 'ensure', { error: errInfo(e) });
    return { ok: false, stage: 'ensure', reason: e.message };
  }).finally(() => { showcaseInFlight = null; });
  return showcaseInFlight;
}
const refreshShowcase = (ctx, guild) => ensureShowcase(ctx, guild, false);
async function handleShowcaseCommand(ctx, interaction) {
  if (!ctx.isMod) {
    await interaction.reply({ content: 'Staff only, that one. The King guards the vault.', ephemeral: true }).catch(() => {});
    return true;
  }
  ctx._interactionChannel = interaction.channel || null;
  const res = await ensureShowcase(ctx, interaction.guild, true);
  const noAccess = '🏅 Your 🏅 Bump rewards pick is saved, but Crocodile King can\'t view/post in that channel yet — add Crocodile King to 🏅rewards with View Channel + Send Messages + Pin/Manage Messages. It retries itself every minute once he can get in; nothing was posted anywhere else.';
  let content;
  if (res.ok) content = '📌 Bump rewards showcase posted and pinned in the 🏅 bump rewards channel — it updates itself every time someone earns or claims a bump reward.';
  else if (res.stage === 'resolve' && res.reason === 'pick-unset')
    content = '🏅 No bump rewards channel set yet — set the bumping rewards channel to 🏅rewards in the panel, then run /showcasebumprewards again. Nothing was posted anywhere.';
  else if (res.stage === 'pin')
    content = '📌 Bump rewards showcase posted in 🏅rewards, but Crocodile King couldn\'t pin it — give him Pin/Manage Messages in that channel and it will pin itself on the next sweep.';
  else if (res.stage === 'resolve' || res.stage === 'send' || res.stage === 'edit') content = noAccess;
  else content = `🏅 Bump rewards showcase hiccuped (${res.reason || res.stage || 'unknown'}). Nothing was posted anywhere else; it retries itself every minute.`;
  await interaction.reply({ ephemeral: true, content }).catch(() => {});
  return true;
}
async function handleCommand(ctx, interaction) {
  const s = state(ctx); const count = s.counts[interaction.user.id] || 0;
  const next = nextMilestone(count);
  const owed = s.owed[interaction.user.id] || [];
  await interaction.reply({ ephemeral: true, content:
    `💨 **Your bumps: ${count}**\n` + (next
      ? `Next milestone: **${next.at} bumps — ${next.title}** (${next.at - count} to go): ${next.bucks.toLocaleString()} Swamp Bucks + ${next.extras.join(', ')}.`
      : '👑 Every milestone earned — Legend of the Swamp!')
    + (owed.length ? `\n📦 Owed to you: ${owed.join(', ')}.` : '') }).catch(() => {});
  return true;
}
/** Flyer once in croc-throne, pinned, scan-deduped. */
async function autoPost(ctx) {
  const s = state(ctx);
  if (s.flyer && s.flyer.messageId) return { complete: true };
  const channelId = ctx.config && (ctx.config.kingChannelId || ctx.config.throneChannelId);
  if (!channelId || !ctx.client) return { complete: false };
  try {
    const ch = await ctx.client.channels.fetch(channelId);
    const pins = ch.messages && ch.messages.fetchPinned ? await ch.messages.fetchPinned().catch(() => null) : null;
    const recent = ch.messages && ch.messages.fetch ? await ch.messages.fetch({ limit: 100 }).catch(() => null) : null;
    const isFlyer = msg => msg.author && ctx.client.user && msg.author.id === ctx.client.user.id
      && [...(msg.attachments || new Map()).values()].some(a => /bump-milestones-flyer/.test(a.name || ''));
    const found = [...(pins ? pins.values() : []), ...(recent ? recent.values() : [])].find(isFlyer);
    if (found) { s.flyer = { messageId: found.id, channelId }; ctx.store.save(); return { complete: true }; }
    s.flyer = { messageId: null, channelId, postedAt: Date.now() }; ctx.store.save(); // stamp before send
    const msg = await ch.send({ content: '💨 **BUMP MILESTONES** — bump THE SWAMP, earn exclusive rewards at 10, 25, 50 and 100 bumps. Claim cards land in the rewards channel, only the bumper can claim. BUMP • EARN • UNLOCK 🐊',
      files: [attach('flyer.jpg', 'bump-milestones-flyer.jpg')], allowedMentions: { parse: [] } });
    s.flyer.messageId = msg.id; ctx.store.save();
    await msg.pin().catch(() => {});
    return { complete: true };
  } catch (e) { console.warn('[bump-milestones] flyer failed:', e.message); return { complete: false }; }
}
module.exports = { MILESTONES, state, milestoneAt, nextMilestone, claimPayload, recordBump, postClaim, sweep, handleComponent, handleCommand, autoPost, vipSweep,
  showcaseEntries, showcasePayload, bumpChannelId, resolveBumpChannel, resolveBumpChannelDiag, resolveShowcaseChannel, isShowcasePost, findShowcasePost,
  ensureShowcase, refreshShowcase, handleShowcaseCommand };
