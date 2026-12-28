'use strict';
/** Bayou Sports (owner 2026-12-28), #bayou-sports ONLY.
 * Banner once pinned + ONE live scoreboard message edited in place.
 * ESPN unofficial scoreboard endpoints (no key; availability not
 * guaranteed). Refresh 60s (30s would hammer Discord edits). Daily
 * schedule lands in the same board from 8 AM Halifax; the board
 * resets to the new day at midnight Halifax. No pings ever. If no
 * bayou-sports channel exists, posts NOWHERE (never creates one). */
const path = require('path');
const crypto = require('crypto');
const { EmbedBuilder, AttachmentBuilder, ChannelType } = require('discord.js');
const DIR = path.join(__dirname, '..', 'assets', 'bayousports');
const TZ = 'America/Halifax';
const LEAGUES = {
  nhl: { id: 'nhl', label: 'NHL', emoji: '🏒', color: 0x00bfa5,
    scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard',
    standings: 'https://site.api.espn.com/apis/v2/sports/hockey/nhl/standings' },
  nfl: { id: 'nfl', label: 'NFL', emoji: '🏈', color: 0xffd54f,
    scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
    standings: 'https://site.api.espn.com/apis/v2/sports/football/nfl/standings' },
};
const BOARD_MARKER = '🐊 BAYOU SPORTS — LIVE SCOREBOARD';
function state(ctx) {
  const d = ctx.store.data;
  if (!d.bayouSports) d.bayouSports = { channelId: null, banner: null, board: null };
  return d.bayouSports;
}
/* ---------- Halifax day helpers ---------- */
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
const timeFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
function halifaxDay(now = new Date()) { return dayFmt.format(now); } // YYYY-MM-DD
function halifaxHour(now = new Date()) { return Number(hourFmt.format(now)) % 24; }
const espnDate = day => day.replace(/-/g, '');
/* ---------- ESPN fetch (cached, timeout, graceful) ---------- */
const cache = new Map();
async function fetchJson(url, fetchImpl) {
  const f = fetchImpl || globalThis.fetch;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await f(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res || !res.ok) throw new Error(`ESPN ${res ? res.status : 'no response'}`);
    return await res.json();
  } finally { clearTimeout(t); }
}
async function fetchLeague(leagueId, day, opts = {}) {
  const key = `${leagueId}:${day}`;
  const hit = cache.get(key);
  if (!opts.fresh && hit && Date.now() - hit.at < 45000) return hit.data;
  const data = await fetchJson(`${LEAGUES[leagueId].scoreboard}?dates=${espnDate(day)}`, opts.fetchImpl);
  cache.set(key, { at: Date.now(), data });
  return data;
}
/* ---------- formatting ---------- */
const ORD = ['1st', '2nd', '3rd', '4th', '5th'];
function periodLabel(leagueId, status) {
  const p = status.period || 0;
  const detail = (status.type && (status.type.detail || status.type.shortDetail)) || '';
  if (leagueId === 'nhl') {
    if (/shootout|\bSO\b/i.test(detail) || p >= 5) return 'Shootout';
    if (p === 4) return 'Overtime';
    return p >= 1 ? `${ORD[p - 1]} period` : 'Live';
  }
  if (p >= 5) return 'Overtime';
  if (/halftime/i.test(detail)) return 'Halftime';
  return p >= 1 ? `${ORD[p - 1]} quarter` : 'Live';
}
function parseEvent(leagueId, e) {
  const comp = (e.competitions || [])[0] || {};
  const cs = comp.competitors || [];
  const away = cs.find(c => c.homeAway === 'away') || cs[1] || {};
  const home = cs.find(c => c.homeAway === 'home') || cs[0] || {};
  const name = c => (c.team && (c.team.shortDisplayName || c.team.displayName || c.team.abbreviation)) || '?';
  const status = e.status || comp.status || {};
  const type = status.type || {};
  return { id: e.id, date: new Date(e.date), away: name(away), home: name(home),
    awayScore: away.score, homeScore: home.score,
    awaySO: away.shootoutScore, homeSO: home.shootoutScore,
    state: type.state || 'pre', detail: type.detail || type.shortDetail || '',
    period: status.period || 0, clock: status.displayClock || '', status };
}
function gameLine(leagueId, g) {
  const score = `${g.away} ${g.awayScore ?? 0} — ${g.homeScore ?? 0} ${g.home}`;
  if (g.state === 'pre')
    return `🕐 ${g.away} @ ${g.home} · ${dateFmt.format(g.date)} ${timeFmt.format(g.date)} Halifax`;
  if (g.state === 'in') {
    const clock = g.clock && g.clock !== '0:00' ? ` · ${g.clock}` : '';
    return `🔴 ${score} · ${periodLabel(leagueId, g.status)}${clock}`;
  }
  let fin = 'Final';
  if (/shootout|\bSO\b/i.test(g.detail) || (leagueId === 'nhl' && g.period >= 5)) fin = 'Final/SO';
  else if (/\bOT\b|overtime/i.test(g.detail) || g.period > (leagueId === 'nhl' ? 3 : 4)) fin = 'Final/OT';
  const so = (g.awaySO != null || g.homeSO != null) ? ` (SO ${g.awaySO ?? 0}–${g.homeSO ?? 0})` : '';
  return `🏁 ${score} · ${fin}${so}`;
}
/** Today's games (Halifax day); if none, the next upcoming ones. */
function todaysGames(leagueId, data, day) {
  const all = ((data && data.events) || []).map(e => parseEvent(leagueId, e))
    .filter(g => !isNaN(g.date)).sort((a, b) => a.date - b.date);
  const today = all.filter(g => halifaxDay(g.date) === day);
  if (today.length) return { games: today, upcomingOnly: false };
  return { games: all.filter(g => g.state === 'pre').slice(0, 8), upcomingOnly: true };
}
function leagueField(leagueId, data, day) {
  const L = LEAGUES[leagueId];
  if (!data) return { name: `${L.emoji} ${L.label}`, value: 'Score feed unavailable right now — it refreshes itself.' };
  const { games, upcomingOnly } = todaysGames(leagueId, data, day);
  if (!games.length) return { name: `${L.emoji} ${L.label}`, value: 'No games on the board today.' };
  const lines = games.map(g => gameLine(leagueId, g));
  if (upcomingOnly) lines.unshift('Upcoming:');
  let value = lines.join('\n');
  if (value.length > 1024) value = value.slice(0, 1000).replace(/\n[^\n]*$/, '') + '\n…more in `/sports`';
  return { name: `${L.emoji} ${L.label} SCOREBOARD`, value };
}
function boardPayload(boards, now = new Date()) {
  const day = halifaxDay(now);
  const embed = new EmbedBuilder().setColor(0x4a148c)
    .setTitle('🐊 BAYOU SPORTS')
    .setDescription(`THESWAMP18+ • Live Scoreboard • ${dateFmt.format(now)}\nNHL + NFL — schedules, live scores, period/quarter updates, finals.`)
    .addFields(leagueField('nhl', boards.nhl, day), leagueField('nfl', boards.nfl, day))
    .setFooter({ text: `Auto refresh every 60 seconds • Updated ${timeFmt.format(now)} Halifax • /sports /nhl /nfl /games /standings` });
  return { content: BOARD_MARKER, embeds: [embed], allowedMentions: { parse: [] } };
}
function bannerPayload() {
  return { content: '🏁 **BAYOU SPORTS** — the official sports hub of THESWAMP18+. NHL + NFL schedules, live scores and finals, right here. One channel. Two leagues. All the action. 🐊',
    files: [new AttachmentBuilder(path.join(DIR, 'banner.jpg'), { name: 'bayou-sports-banner.jpg' })],
    allowedMentions: { parse: [] } };
}
/* ---------- channel: find by name, NEVER create, nowhere else ---------- */
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
async function findChannel(ctx) {
  if (!ctx.client) return null;
  const guild = ctx.config && ctx.config.guildId
    ? await ctx.client.guilds.fetch(ctx.config.guildId).catch(() => null)
    : (ctx.client.guilds.cache && ctx.client.guilds.cache.first());
  if (!guild) return null;
  let chans = guild.channels.cache ? [...guild.channels.cache.values()] : [];
  if (!chans.some(c => norm(c.name) === 'bayousports') && guild.channels.fetch) {
    const fetched = await guild.channels.fetch().catch(() => null);
    if (fetched) chans = [...fetched.values()].filter(Boolean);
  }
  return chans.find(c => norm(c.name) === 'bayousports'
    && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === undefined)
    && c.send) || null;
}
async function scanOwn(ctx, ch) {
  const pins = ch.messages && ch.messages.fetchPinned ? await ch.messages.fetchPinned().catch(() => null) : null;
  const recent = ch.messages && ch.messages.fetch ? await ch.messages.fetch({ limit: 100 }).catch(() => null) : null;
  const own = m => m && m.author && ctx.client.user && m.author.id === ctx.client.user.id;
  return [...(pins ? pins.values() : []), ...(recent ? recent.values() : [])].filter(own);
}
const isBanner = m => [...(m.attachments || new Map()).values()].some(a => /bayou-sports-banner/.test(a.name || ''));
const isBoard = m => typeof m.content === 'string' && m.content.includes(BOARD_MARKER);
/** Banner once pinned + board message kept/edited. 60s sweep calls this. */
async function sweep(ctx, opts = {}) {
  const now = opts.now || new Date();
  const s = state(ctx);
  const ch = await findChannel(ctx);
  if (!ch) return { complete: false, reason: 'no-bayou-sports-channel' };
  s.channelId = ch.id;
  const own = await scanOwn(ctx, ch);
  // Banner: once, pinned, scan-deduped.
  if (!s.banner || !s.banner.messageId) {
    const found = own.find(isBanner);
    if (found) { s.banner = { messageId: found.id, channelId: ch.id }; ctx.store.save(); }
    else {
      s.banner = { messageId: null, channelId: ch.id, postedAt: Date.now() }; ctx.store.save(); // stamp before send
      const msg = await ch.send(bannerPayload());
      s.banner.messageId = msg.id; ctx.store.save();
      await msg.pin().catch(() => {});
    }
  }
  // Live board data.
  const day = halifaxDay(now);
  const boards = {};
  for (const id of Object.keys(LEAGUES))
    boards[id] = await fetchLeague(id, day, opts).catch(e => { console.warn(`[bayou-sports] ${id} feed failed:`, e.message); return null; });
  const payload = boardPayload(boards, now);
  const hash = crypto.createHash('sha256')
    .update(JSON.stringify(payload.embeds[0].data.fields)).digest('hex');
  const scheduleDue = halifaxHour(now) >= 8 && (!s.board || s.board.scheduleDay !== day);
  let boardMsg = null;
  if (s.board && s.board.messageId && ch.messages.fetch) {
    try { boardMsg = await ch.messages.fetch(s.board.messageId); }
    catch (e) { if (e.code !== 10008) return { complete: false, reason: 'board-fetch-failed' }; }
  }
  if (!boardMsg) boardMsg = own.find(isBoard) || null;
  if (!boardMsg) {
    s.board = { messageId: null, channelId: ch.id, day, hash, scheduleDay: halifaxHour(now) >= 8 ? day : null };
    ctx.store.save(); // stamp before send
    boardMsg = await ch.send(payload);
    s.board.messageId = boardMsg.id; s.board.lastEditAt = Date.now(); ctx.store.save();
    return { complete: true, posted: true };
  }
  const dayChanged = !s.board || s.board.day !== day;
  if (dayChanged || scheduleDue || !s.board || s.board.hash !== hash) {
    await boardMsg.edit(payload).catch(e => console.warn('[bayou-sports] board edit failed:', e.message));
    s.board = { messageId: boardMsg.id, channelId: ch.id, day, hash,
      scheduleDay: scheduleDue || halifaxHour(now) >= 8 ? day : (s.board && s.board.scheduleDay) || null,
      lastEditAt: Date.now() };
    ctx.store.save();
    return { complete: true, edited: true };
  }
  if (!s.board || s.board.messageId !== boardMsg.id) {
    s.board = { ...(s.board || {}), messageId: boardMsg.id, channelId: ch.id, day, hash };
    ctx.store.save();
  }
  return { complete: true, unchanged: true };
}
/* ---------- standings ---------- */
function standingsLines(data) {
  const groups = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.standings && Array.isArray(node.standings.entries))
      groups.push({ name: node.name || node.abbreviation || 'Standings', entries: node.standings.entries });
    for (const c of node.children || []) walk(c);
  };
  walk(data);
  return groups.map(g => {
    const rows = g.entries.slice(0, 10).map((e, i) => {
      const team = (e.team && (e.team.shortDisplayName || e.team.displayName)) || '?';
      const stat = n => { const s = (e.stats || []).find(x => x.name === n || x.abbreviation === n); return s ? (s.displayValue ?? s.value) : null; };
      const w = stat('wins'), l = stat('losses'), otl = stat('otLosses') ?? stat('ties');
      const pts = stat('points');
      const rec = w != null ? `${w}-${l ?? 0}${otl != null ? `-${otl}` : ''}` : '';
      return `${i + 1}. ${team}${rec ? ` (${rec})` : ''}${pts != null ? ` · ${pts} pts` : ''}`;
    });
    return { name: g.name, value: rows.join('\n').slice(0, 1024) || '—' };
  }).filter(f => f.value !== '—').slice(0, 6);
}
async function standingsPayload(leagueIds, opts = {}) {
  const embeds = [];
  for (const id of leagueIds) {
    const L = LEAGUES[id];
    const data = await fetchJson(L.standings, opts.fetchImpl).catch(() => null);
    const fields = data ? standingsLines(data) : [];
    embeds.push(new EmbedBuilder().setColor(L.color).setTitle(`${L.emoji} ${L.label} Standings`)
      .setDescription(fields.length ? null : 'Standings feed unavailable right now — try again in a bit.')
      .addFields(fields));
  }
  return { embeds, ephemeral: true, allowedMentions: { parse: [] } };
}
/* ---------- commands (private replies, no pings) ---------- */
async function handleCommand(ctx, interaction, opts = {}) {
  const cmd = interaction.commandName;
  await interaction.deferReply({ ephemeral: true });
  const now = opts.now || new Date();
  const day = halifaxDay(now);
  try {
    if (cmd === 'standings') {
      const pick = interaction.options && interaction.options.getString
        ? interaction.options.getString('league') : null;
      return interaction.editReply(await standingsPayload(pick ? [pick] : ['nhl', 'nfl'], opts));
    }
    const ids = cmd === 'nhl' ? ['nhl'] : cmd === 'nfl' ? ['nfl'] : ['nhl', 'nfl'];
    const boards = {};
    for (const id of ids)
      boards[id] = await fetchLeague(id, day, opts).catch(() => null);
    if (cmd === 'games') {
      const fields = ids.map(id => {
        const L = LEAGUES[id];
        if (!boards[id]) return { name: `${L.emoji} ${L.label}`, value: 'Schedule feed unavailable right now.' };
        const { games, upcomingOnly } = todaysGames(id, boards[id], day);
        const lines = games.map(g => gameLine(id, g));
        if (upcomingOnly && lines.length) lines.unshift('Upcoming:');
        return { name: `${L.emoji} ${L.label} — ${dateFmt.format(now)}`,
          value: (lines.join('\n') || 'No games today.').slice(0, 1024) };
      });
      return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x4a148c)
        .setTitle('🐊 BAYOU SPORTS — Today\'s Games').addFields(fields)
        .setFooter({ text: 'Times Halifax • Live board in #bayou-sports' })],
        allowedMentions: { parse: [] } });
    }
    const payload = boardPayload({ nhl: boards.nhl || null, nfl: boards.nfl || null }, now);
    if (ids.length === 1) payload.embeds[0].data.fields = [leagueField(ids[0], boards[ids[0]], day)];
    return interaction.editReply({ embeds: payload.embeds, allowedMentions: { parse: [] } });
  } catch (e) {
    console.warn('[bayou-sports] command failed:', e.message);
    return interaction.editReply({ content: '🏁 The sports feed hiccuped — try again in a bit. The live board is in #bayou-sports.', allowedMentions: { parse: [] } });
  }
}
module.exports = { LEAGUES, BOARD_MARKER, state, halifaxDay, halifaxHour, parseEvent, gameLine,
  todaysGames, leagueField, boardPayload, bannerPayload, findChannel, sweep,
  standingsLines, standingsPayload, handleCommand, fetchLeague, _cache: cache };
