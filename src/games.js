'use strict';
/**
 * THE SWAMP games inside the Crocodile King.
 *
 * /highlifeplay  -> THE SWAMP: HIGH LIFE (grow game)
 * /pubgameplay      -> Bayou Booze Cruze swamp pub game (18+)
 * /playbayouaftertaste -> The Bayou Aftertaste mushroom shop
 *
 * Discord cannot run a full HTML game inside a slash command, so the
 * King hosts both games on his own web server (same process, same
 * books) and the commands hand each member a private play link.
 * The link carries a one-member token (2 hours); the game talks back
 * to the bot's wallet API, so the money is ONE balance:
 * Bayou Bucks in HIGH LIFE and Bucks in the pub ARE the member's
 * Swamp Bucks in the server. Win in the game, spend it in /store.
 * Spend in the server, the game sees it on next load.
 *
 * The server is the bookkeeper: a game save posts its balance, the
 * bot applies only the delta. HIGH LIFE keeps its per-Halifax-day
 * gain cap; The Bayou Aftertaste and Bayou Booze Cruze have NO gain
 * cap (owner order: no caps in the pub game at all), so Bucks earned
 * there settle in full and never disappear on save. Bayou Booze
 * Cruze Daily Login Ticket pays exactly 5,000 once per Halifax day,
 * marker on the member's existing pubgame slot; game XP settles to
 * bot XP silently (no post, nothing outside the game touched).
 * Losses/spends apply in full, never below zero.
 * First link to each game grants its 500 Bucks starter once
 * (owner order: 500 a game, both games), into the same server balance.
 * Connecting Discord to The Bayou Aftertaste (token launch / identity /
 * /tastelink redeem) ALSO grants a one-time 2,500 Swamp Bucks link bonus
 * into that same balance - everyone, including members who already
 * started playing. Bayou players ALSO get another 5,000 Swamp Bucks
 * once per Halifax day on those same entry paths. Both Bayou grants
 * are idempotent: markers on the member's existing bayouaftertaste
 * slot, set before the credit, so reconnecting (or hitting several
 * connect paths at once) can never pay either one twice.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const xpLib = require('./xp');

const GAMES_DIR = path.join(__dirname, '..', 'games');
const GAMES = {
  highlife: {
    id: 'highlife', command: 'highlifeplay', dir: 'highlife',
    name: 'THE SWAMP: HIGH LIFE', emoji: '🌿', color: 0x2e7d32,
    starter: 500, dailyGainCap: 500,
    blurb: 'Grow in square planter beds, run the dispensary, feed the critters, play the Blazed Arcade. ' +
      'Your Bayou Bucks ARE your Swamp Bucks - one balance, game and server.',
  },
  bayouaftertaste: {
    id: 'bayouaftertaste', command: 'playbayouaftertaste', dir: 'bayouaftertaste',
    name: 'The Bayou Aftertaste', emoji: '🍄', color: 0x7a4a8e,
    starter: 500, dailyGainCap: null, // Bayou only: earned Bucks never clawed back
    blurb: 'Grow Swamp Shrooms, cook, brew tonics, feed cap critters and serve travellers in your ' +
      'psychedelic mushroom shop. Your Bayou Bucks ARE your Swamp Bucks - one balance, game and server.',
  },
  pubgame: {
    id: 'pubgame', command: 'pubgameplay', dir: 'pubgame',
    name: 'Bayou Booze Cruze', emoji: '🍻', color: 0xef6c00,
    starter: 500, dailyGainCap: null, // owner order: NO CAPS in this game at all
    blurb: '18+ swamp pub shift game: machine and hand pours, 40 pictured drinks, bar snacks, ' +
      'staff, tables, SwampGram phone, events and challenges. Your Swamp Bucks ARE your server Swamp Bucks - one balance, no caps.',
  },
};
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

/* Bayou Aftertaste ships as ONE archive (games/bayouaftertaste.tar.gz,
 * containing bayouaftertaste/...) instead of 665 loose files. On boot /
 * first use, if games/bayouaftertaste/index.html is missing, extract it
 * with the system tar (node:20-slim ships tar). Idempotent: a present
 * index.html means nothing to do. Entries are validated to stay inside
 * bayouaftertaste/ (no absolute paths, no .., no links) and extraction
 * lands in a temp dir first, then copies over, so a bad archive never
 * leaves a half game behind. */
const BAYOU_ARCHIVE = path.join(GAMES_DIR, 'bayouaftertaste.tar.gz');
const BAYOU_DIR = path.join(GAMES_DIR, 'bayouaftertaste');
function ensureBayouAftertasteExtracted() {
  const indexHtml = path.join(BAYOU_DIR, 'index.html');
  if (fs.existsSync(indexHtml)) return { extracted: false, reason: 'already present' };
  if (!fs.existsSync(BAYOU_ARCHIVE)) {
    console.error('[games] bayouaftertaste.tar.gz missing and no extracted game - /playbayouaftertaste will 404');
    return { extracted: false, reason: 'archive missing' };
  }
  const tmpDir = path.join(GAMES_DIR, `.bayouaftertaste-extract-${process.pid}`);
  try {
    const listing = execFileSync('tar', ['-tzf', BAYOU_ARCHIVE], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const entries = listing.split('\n').filter(Boolean);
    for (const entry of entries) {
      const norm = entry.replace(/\/+$/, '');
      if (path.isAbsolute(entry) || norm.split('/').includes('..') ||
          (norm !== 'bayouaftertaste' && !norm.startsWith('bayouaftertaste/'))) {
        throw new Error(`unsafe archive entry: ${entry}`);
      }
    }
    if (!entries.some(e => e.replace(/\/+$/, '') === 'bayouaftertaste/index.html')) {
      throw new Error('archive has no bayouaftertaste/index.html');
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.mkdirSync(tmpDir, { recursive: true });
    execFileSync('tar', ['-xzf', BAYOU_ARCHIVE, '-C', tmpDir, '--no-same-owner', '--no-same-permissions'],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const staged = path.join(tmpDir, 'bayouaftertaste');
    if (!fs.existsSync(path.join(staged, 'index.html'))) throw new Error('extracted game has no index.html');
    fs.cpSync(staged, BAYOU_DIR, { recursive: true, force: true });
    console.log(`[games] bayouaftertaste extracted from tar.gz (${entries.length} entries)`);
    return { extracted: true, entries: entries.length };
  } catch (e) {
    console.error(`[games] bayouaftertaste extract failed: ${e.message}`);
    return { extracted: false, reason: e.message };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
ensureBayouAftertasteExtracted();

/* Bayou Booze Cruze ships as games/pubgame.tar.gz (pubgame/...) like
 * Bayou. Extract when the version marker is missing/stale so the new
 * game replaces the old pub copy in place; saves live in the books,
 * never in these files, so nothing earned is touched. */
const PUB_ARCHIVE = path.join(GAMES_DIR, 'pubgame.tar.gz');
const PUB_DIR = path.join(GAMES_DIR, 'pubgame');
const PUB_VERSION = 'bayou-booze-cruze-2026-12-23';
function ensurePubGameExtracted() {
  try {
    const marker = path.join(PUB_DIR, '.bayou-booze-cruze-version');
    if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === PUB_VERSION) {
      return { extracted: false, reason: 'current' };
    }
    if (!fs.existsSync(PUB_ARCHIVE)) {
      console.error('[games] pubgame.tar.gz missing - /pubgameplay serves the old copy');
      return { extracted: false, reason: 'archive missing' };
    }
    const listing = execFileSync('tar', ['-tzf', PUB_ARCHIVE], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const entries = listing.split('\n').filter(Boolean);
    for (const entry of entries) {
      const norm = entry.replace(/\/+$/, '');
      if (path.isAbsolute(entry) || norm.split('/').includes('..') ||
          (norm !== 'pubgame' && !norm.startsWith('pubgame/'))) {
        throw new Error(`unsafe archive entry: ${entry}`);
      }
    }
    if (!entries.some(e => e.replace(/\/+$/, '') === 'pubgame/index.html')) {
      throw new Error('archive has no pubgame/index.html');
    }
    const tmpDir = path.join(GAMES_DIR, `.pubgame-extract-${process.pid}`);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.mkdirSync(tmpDir, { recursive: true });
      execFileSync('tar', ['-xzf', PUB_ARCHIVE, '-C', tmpDir, '--no-same-owner', '--no-same-permissions'],
        { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      const staged = path.join(tmpDir, 'pubgame');
      if (!fs.existsSync(path.join(staged, 'index.html'))) throw new Error('extracted game has no index.html');
      fs.cpSync(staged, PUB_DIR, { recursive: true, force: true });
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    console.log(`[games] pubgame (Bayou Booze Cruze) extracted from tar.gz (${entries.length} entries)`);
    return { extracted: true, entries: entries.length };
  } catch (e) {
    console.error(`[games] pubgame extract failed: ${e.message}`);
    return { extracted: false, reason: e.message };
  }
}
ensurePubGameExtracted();

function ensureGamesState(storeData) {
  if (!storeData.gameTokens || typeof storeData.gameTokens !== 'object') storeData.gameTokens = {};
  return storeData.gameTokens;
}
function ensureUserGames(rec) {
  if (!rec.games || typeof rec.games !== 'object') rec.games = {};
  return rec.games;
}
const DISCORD_LINK_BONUS = 2500;
/** One-time 2,500 Swamp Bucks for connecting Discord to The Bayou
 *  Aftertaste, into the one wallet (server Swamp Bucks = game Bayou
 *  Bucks). Additive only: one new flag on the member's existing game
 *  slot, nothing else in the books touched, existing progress kept.
 *  The flag is set synchronously BEFORE the awaited credit, so
 *  concurrent connect paths (state load + identity + tastelink) and
 *  later reconnects all see it and pay 0. Returns amount granted. */
async function grantDiscordLinkBonus(ctx, userId) {
  const { rec, slot } = bayouSlot(ctx, userId);
  if (slot.discordLinkBonusGranted) return 0;
  slot.discordLinkBonusGranted = true;
  slot.discordLinkBonusAmount = DISCORD_LINK_BONUS;
  slot.discordLinkBonusAt = Date.now();
  await ctx.bucksBridge.adjust(rec, DISCORD_LINK_BONUS, 'Bayou Aftertaste Discord link bonus');
  ctx.store.save();
  return DISCORD_LINK_BONUS;
}
const BAYOU_DAILY_GRANT = 5000;
/** Another 5,000 Swamp Bucks a day for everyone in The Bayou
 *  Aftertaste, into the one wallet. Once per Halifax day per Bayou
 *  player, on the existing Bayou entry paths only. Additive only:
 *  the day marker lives on the member's existing bayouaftertaste
 *  slot and is set synchronously BEFORE the awaited credit, so
 *  concurrent entry paths (command + state load + identity +
 *  tastelink) and same-day reconnects all see it and pay 0; the
 *  next Halifax day pays again. Returns amount granted. */
async function grantBayouDailyGrant(ctx, userId) {
  const { rec, slot } = bayouSlot(ctx, userId);
  const today = xpLib.dateKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
  if (slot.dailyBayouGrantDay === today) return 0;
  slot.dailyBayouGrantDay = today;
  slot.dailyBayouGrantAmount = BAYOU_DAILY_GRANT;
  slot.dailyBayouGrantAt = Date.now();
  await ctx.bucksBridge.adjust(rec, BAYOU_DAILY_GRANT, 'Bayou Aftertaste daily 5,000');
  ctx.store.save();
  return BAYOU_DAILY_GRANT;
}
function issueToken(ctx, userId, gameId) {
  const tokens = ensureGamesState(ctx.store.data);
  const now = Date.now();
  for (const [t, v] of Object.entries(tokens)) if (!v || v.expiresAt <= now) delete tokens[t];
  const token = crypto.randomBytes(24).toString('hex');
  tokens[token] = { userId, game: gameId, expiresAt: now + TOKEN_TTL_MS };
  ctx.store.save();
  return token;
}
function verifyToken(ctx, token, gameId) {
  if (!token) return null;
  const tokens = ensureGamesState(ctx.store.data);
  const entry = tokens[token];
  if (!entry || entry.expiresAt <= Date.now()) return null;
  if (gameId && entry.game !== gameId) return null;
  return entry;
}
function publicBase(ctx) {
  const raw = (ctx.config && (ctx.config.publicUrl || process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL)) || '';
  return raw.replace(/\/+$/, '');
}
function playUrl(ctx, gameId, token) {
  const base = publicBase(ctx);
  if (!base) return null;
  return `${base}/games/${GAMES[gameId].dir}/?token=${token}`;
}

/** Load a member's game: saved state + the one true balance.
 *  First load of each game grants its 500 starter once. */
async function loadGame(ctx, userId, gameId) {
  const game = GAMES[gameId];
  const rec = ctx.store.user(userId);
  const games = ensureUserGames(rec);
  if (!games[gameId]) games[gameId] = { state: null, starterGranted: false, gainDay: '', gainedToday: 0 };
  const slot = games[gameId];
  let starter = 0;
  if (game.starter > 0 && !slot.starterGranted) {
    slot.starterGranted = true;
    starter = game.starter;
    await ctx.bucksBridge.adjust(rec, starter, `${game.name} starter`);
  }
  // Token launch IS connecting Discord: grant the one-time 2,500 here
  // too, before the balance is returned, so the wallet bridge sets the
  // game's coins to a balance that already includes it (a later save
  // can never settle it back out). Already-started members included.
  const discordLinkBonus = gameId === 'bayouaftertaste'
    ? await grantDiscordLinkBonus(ctx, userId) : 0;
  const bayouDailyGrant = gameId === 'bayouaftertaste'
    ? await grantBayouDailyGrant(ctx, userId) : 0;
  ctx.store.save();
  const out = { state: slot.state, balance: rec.swampBucks, starter, discordLinkBonus, bayouDailyGrant };
  if (gameId === 'pubgame') {
    // Profile picture IS the Discord profile picture in Bayou Booze Cruze.
    out.username = rec.username || '';
    out.avatar = '';
    out.dailyTicketDay = slot.dailyTicketDay || null;
    try {
      const guildId = ctx.config && ctx.config.guildId;
      const guild = guildId && ctx.client ? await ctx.client.guilds.fetch(guildId).catch(() => null) : null;
      const member = guild ? await guild.members.fetch(userId).catch(() => null) : null;
      const user = member ? member.user : (ctx.client ? await ctx.client.users.fetch(userId).catch(() => null) : null);
      if (user) {
        out.username = user.username || out.username;
        out.avatar = typeof user.displayAvatarURL === 'function' ? user.displayAvatarURL({ size: 256 }) : '';
      }
    } catch { /* avatar is best-effort; game keeps its placeholder */ }
  }
  return out;
}

/** Save a game state + settle the money delta against the server book.
 *  HIGH LIFE/pub gains stay capped per Halifax day; Bayou gains
 *  (dailyGainCap: null) settle in full so earned Bucks never
 *  disappear. Losses/spends settle in full, floored at zero. */
async function saveGame(ctx, userId, gameId, postedState) {
  const game = GAMES[gameId];
  const rec = ctx.store.user(userId);
  const games = ensureUserGames(rec);
  if (!games[gameId]) games[gameId] = { state: null, starterGranted: false, gainDay: '', gainedToday: 0 };
  const slot = games[gameId];
  const today = xpLib.dateKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
  if (slot.gainDay !== today) { slot.gainDay = today; slot.gainedToday = 0; }
  const posted = postedState && typeof postedState === 'object' ? postedState : {};
  const postedBalance = Number.isFinite(posted.bucks) ? Math.floor(posted.bucks) : rec.swampBucks;
  let delta = postedBalance - rec.swampBucks;
  let dailyTicket = 0;
  if (gameId === 'pubgame') {
    // Daily Login Ticket: exactly 5,000 once per Halifax day. The game
    // adds it to its balance; the slot marker is the server truth, so a
    // refresh/re-claim the same day has the extra 5,000 denied here.
    const claimDay = typeof posted.dailyClaimDate === 'string'
      ? posted.dailyClaimDate.split('-').map((n, i) => i === 0 ? n : String(n).padStart(2, '0')).join('-') : '';
    const claimsTotal = Number.isFinite(posted.dailyClaimsTotal) ? Math.max(0, Math.floor(posted.dailyClaimsTotal)) : (slot.dailyClaimsSettled || 0);
    if (claimDay === today && claimsTotal > (slot.dailyClaimsSettled || 0)) {
      if (slot.dailyTicketDay !== today) {
        slot.dailyTicketDay = today;
        dailyTicket = 5000;
      } else {
        delta -= 5000; // same-day re-claim after a local reset: deny the second ticket
      }
      slot.dailyClaimsSettled = claimsTotal;
    }
  }
  let capped = false;
  if (delta > 0) {
    if (Number.isFinite(game.dailyGainCap)) {
      const room = Math.max(0, game.dailyGainCap - slot.gainedToday);
      if (delta > room) { delta = room; capped = true; }
    }
    slot.gainedToday += delta;
  } else if (delta < -rec.swampBucks) {
    delta = -rec.swampBucks;
  }
  if (delta !== 0) await ctx.bucksBridge.adjust(rec, delta, `${game.name} sync`);
  let xpSettled = 0;
  if (gameId === 'pubgame') {
    // Game XP settles to bot XP, silently: no level-up post, no roles,
    // nothing outside the pub game touched. Marker prevents re-settling.
    const postedXp = Number.isFinite(posted.xp) ? Math.max(0, Math.floor(posted.xp)) : (slot.xpSettled || 0);
    xpSettled = Math.max(0, postedXp - (slot.xpSettled || 0));
    if (xpSettled > 0) {
      rec.xp = (rec.xp || 0) + xpSettled;
      rec.level = xpLib.levelFromXp(rec.xp).level;
    }
    slot.xpSettled = Math.max(slot.xpSettled || 0, postedXp);
  }
  const cleanState = { ...posted, bucks: rec.swampBucks };
  slot.state = cleanState;
  slot.savedAt = Date.now();
  ctx.store.save();
  return { balance: rec.swampBucks, delta, capped, dailyTicket, xpSettled };
}

/* ---------------- HTTP: static games + wallet API ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.css': 'text/css', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.json': 'application/json',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
};
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

/* ---- Bayou Aftertaste Discord identity + Swamp Bucks exchange ----
 * Additive only: token launch IS the Discord link. Identity reads the
 * member from Discord (fallback: saved username); discoverable flag and
 * exchange refs live on the member's existing bayouaftertaste game slot.
 * Exchange is idempotent per ref (same ref never credits twice), no
 * daily/total limit. Nothing else in the books is touched. */
function bayouSlot(ctx, userId) {
  const rec = ctx.store.user(userId);
  const games = ensureUserGames(rec);
  if (!games.bayouaftertaste) games.bayouaftertaste = { state: null, starterGranted: false, gainDay: '', gainedToday: 0 };
  return { rec, slot: games.bayouaftertaste };
}
async function bayouIdentity(ctx, userId) {
  const discordLinkBonus = await grantDiscordLinkBonus(ctx, userId);
  const bayouDailyGrant = await grantBayouDailyGrant(ctx, userId);
  const { rec, slot } = bayouSlot(ctx, userId);
  let name = rec.username || 'Swamp Member';
  let handle = rec.username || '';
  let avatar = '';
  try {
    const guildId = ctx.config && ctx.config.guildId;
    const guild = guildId && ctx.client ? await ctx.client.guilds.fetch(guildId).catch(() => null) : null;
    const member = guild ? await guild.members.fetch(userId).catch(() => null) : null;
    const user = member ? member.user : (ctx.client ? await ctx.client.users.fetch(userId).catch(() => null) : null);
    if (user) {
      handle = user.username || handle;
      name = (member && member.displayName) || user.globalName || user.username || name;
      avatar = typeof user.displayAvatarURL === 'function' ? user.displayAvatarURL({ size: 128 }) : '';
    }
  } catch { /* saved name fallback */ }
  return { ok: true, linked: true, discordId: String(userId), id: String(userId),
    name, displayName: name, handle, username: handle, avatar,
    discoverable: !!slot.discoverable, balance: rec.swampBucks,
    discordLinkBonus, discordLinkBonusGranted: !!slot.discordLinkBonusGranted,
    bayouDailyGrant };
}
async function bayouExchange(ctx, userId, ref, amount) {
  const amt = Math.floor(Number(amount));
  if (!ref || typeof ref !== 'string' || ref.length > 128) return { code: 400, body: { ok: false, reason: 'bad ref' } };
  if (!Number.isFinite(amt) || amt <= 0) return { code: 400, body: { ok: false, reason: 'bad amount' } };
  const { rec, slot } = bayouSlot(ctx, userId);
  if (!slot.exchangeRefs || typeof slot.exchangeRefs !== 'object') slot.exchangeRefs = {};
  const prior = slot.exchangeRefs[ref];
  if (prior) return { code: 200, body: { ok: true, credited: true, duplicate: true, amount: prior.amount, balance: rec.swampBucks } };
  await ctx.bucksBridge.adjust(rec, amt, 'Bayou Aftertaste exchange');
  slot.exchangeRefs[ref] = { amount: amt, at: Date.now(), balance: rec.swampBucks };
  ctx.store.save();
  return { code: 200, body: { ok: true, credited: true, duplicate: false, amount: amt, balance: rec.swampBucks } };
}
/* /tastelink: one-time code (10 min) tied to Discord account, ephemeral
 * reply only. Redeem in game -> fresh play token + linked identity. */
const TASTELINK_TTL_MS = 10 * 60 * 1000;
function tasteCodes(ctx){ const d=ctx.store.data; if(!d.tasteLinkCodes||typeof d.tasteLinkCodes!=='object') d.tasteLinkCodes={}; return d.tasteLinkCodes; }
function issueTasteCode(ctx,userId){
  const codes=tasteCodes(ctx); const now=Date.now();
  for(const [c,v] of Object.entries(codes)) if(!v||v.expiresAt<=now||v.userId===String(userId)) delete codes[c];
  const alphabet='ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let code='';
  for(let i=0;i<8;i++) code+=alphabet[crypto.randomInt(alphabet.length)];
  codes[code]={userId:String(userId),expiresAt:now+TASTELINK_TTL_MS};
  ctx.store.save(); return code;
}
async function redeemTasteCode(ctx,raw){
  const code=String(raw||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  const codes=tasteCodes(ctx); const entry=codes[code];
  if(!entry||entry.expiresAt<=Date.now()){ if(entry){delete codes[code];ctx.store.save();} return {code:401,body:{ok:false,linked:false,reason:'code expired or already used - run /tastelink again in Discord'}}; }
  delete codes[code]; ctx.store.save();
  const token=issueToken(ctx,entry.userId,'bayouaftertaste');
  const id=await bayouIdentity(ctx,entry.userId);
  return {code:200,body:{ok:true,linked:true,token,discordId:id.discordId,name:id.name,handle:id.handle,avatar:id.avatar,discoverable:id.discoverable,balance:id.balance,discordLinkBonus:id.discordLinkBonus,discordLinkBonusGranted:id.discordLinkBonusGranted,bayouDailyGrant:id.bayouDailyGrant}};
}
function readJsonBody(req, cb) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; if (body.length > 64 * 1024) req.destroy(); });
  req.on('end', () => { try { cb(JSON.parse(body || '{}')); } catch { cb(null); } });
}

/** Returns true when the request was a game route (handled). */
async function handleGameHttp(ctx, req, res, pathname, url) {
  if (pathname === '/api/games/state' && req.method === 'GET') {
    const entry = verifyToken(ctx, url.searchParams.get('token'), url.searchParams.get('game'));
    if (!entry) { sendJson(res, 401, { ok: false, reason: 'link expired - run the command again in Discord' }); return true; }
    const out = await loadGame(ctx, entry.userId, entry.game);
    sendJson(res, 200, { ok: true, game: entry.game, ...out });
    return true;
  }
  if (pathname === '/api/games/save' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 512 * 1024) req.destroy(); });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        const entry = verifyToken(ctx, data.token, data.game);
        if (!entry) { sendJson(res, 401, { ok: false, reason: 'link expired - run the command again in Discord' }); return; }
        const out = await saveGame(ctx, entry.userId, entry.game, data.state);
        sendJson(res, 200, { ok: true, ...out });
      } catch (e) {
        sendJson(res, 400, { ok: false, reason: 'bad save' });
      }
    });
    return true;
  }

  if ((pathname === '/games/bayouaftertaste/identity' || pathname === '/api/games/identity') && req.method === 'GET') {
    const entry = verifyToken(ctx, url.searchParams.get('token'), 'bayouaftertaste');
    if (!entry) { sendJson(res, 401, { ok: false, linked: false, reason: 'link expired - run /playbayouaftertaste again in Discord' }); return true; }
    sendJson(res, 200, await bayouIdentity(ctx, entry.userId));
    return true;
  }
  if ((pathname === '/games/bayouaftertaste/identity/discoverable' || pathname === '/api/games/identity/discoverable') && req.method === 'POST') {
    readJsonBody(req, (data) => {
      const entry = data && verifyToken(ctx, data.token, 'bayouaftertaste');
      if (!entry) { sendJson(res, 401, { ok: false, reason: 'link expired' }); return; }
      const { slot } = bayouSlot(ctx, entry.userId);
      slot.discoverable = !!data.discoverable;
      ctx.store.save();
      sendJson(res, 200, { ok: true, discoverable: slot.discoverable });
    });
    return true;
  }
  if ((pathname === '/games/bayouaftertaste/exchange' || pathname === '/api/games/exchange') && req.method === 'POST') {
    readJsonBody(req, async (data) => {
      const entry = data && verifyToken(ctx, data.token, 'bayouaftertaste');
      if (!entry) { sendJson(res, 401, { ok: false, credited: false, reason: 'link expired' }); return; }
      const out = await bayouExchange(ctx, entry.userId, data.ref, data.amount);
      sendJson(res, out.code, out.body);
    });
    return true;
  }
  if ((pathname === '/games/bayouaftertaste/tastelink/redeem' || pathname === '/api/games/tastelink/redeem') && req.method === 'POST') {
    readJsonBody(req, async (data) => {
      const out = await redeemTasteCode(ctx, data && data.code);
      sendJson(res, out.code, out.body);
    });
    return true;
  }
  const m = pathname.match(/^\/games\/(highlife|pubgame|bayouaftertaste)(\/.*)?$/);
  if (m && req.method === 'GET') {
    if (m[1] === 'bayouaftertaste') ensureBayouAftertasteExtracted();
    if (m[1] === 'pubgame') ensurePubGameExtracted();
    const game = GAMES[m[1]];
    let rel = decodeURIComponent(m[2] || '/');
    if (rel === '/' || rel === '') rel = '/index.html';
    const filePath = path.normalize(path.join(GAMES_DIR, game.dir, rel));
    if (!filePath.startsWith(path.join(GAMES_DIR, game.dir))) {
      res.writeHead(403); res.end('nope'); return true;
    }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(data);
    });
    return true;
  }
  return false;
}

/* ---------------- slash commands ---------------- */
async function handleGameCommand(ctx, interaction) {
  if (interaction.commandName === 'tastelink') {
    const code = issueTasteCode(ctx, interaction.user.id);
    await interaction.reply({ content: `🍄 **The Bayou Aftertaste link code:** \`${code}\`\nEnter it in the game (My Profile → Link Discord) within 10 minutes. One use only, tied to your Discord account.`, ephemeral: true });
    return true;
  }
  const game = Object.values(GAMES).find(g => g.command === interaction.commandName);
  if (!game) return false;
  const rec = ctx.store.user(interaction.user.id);
  const discordLinkBonus = game.id === 'bayouaftertaste'
    ? await grantDiscordLinkBonus(ctx, interaction.user.id) : 0;
  const bayouDailyGrant = game.id === 'bayouaftertaste'
    ? await grantBayouDailyGrant(ctx, interaction.user.id) : 0;
  const token = issueToken(ctx, interaction.user.id, game.id);
  const url = playUrl(ctx, game.id, token);
  if (!url) {
    await interaction.reply({
      content: `${game.emoji} **${game.name}** is built into the King, but his public web address is not set yet. ` +
        'Staff: set PUBLIC_URL to the bot\'s public address and this command hands out play links. ' +
        'Nothing is charged, nothing is hosted anywhere else - the game runs on the bot itself.',
      ephemeral: true,
    });
    return true;
  }
  const embed = new EmbedBuilder()
    .setTitle(`${game.emoji} ${game.name}`)
    .setDescription(
      `${game.blurb}\n\n💰 Your balance: **${rec.swampBucks} Swamp Bucks** (same money in the game and the server).` +
      (discordLinkBonus ? `\n🍄 **+${discordLinkBonus} Swamp Bucks** Discord link bonus added to start you in the game.` : '') +
      (bayouDailyGrant ? `\n🍄 **+${bayouDailyGrant} Swamp Bucks** daily Bayou Bucks added for today.` : '') + '\n' +
      'Your private play link is below - it is yours alone and lasts 2 hours. Run the command again any time for a fresh one.')
    .setColor(game.color)
    .setFooter({ text: 'THE SWAMP 18+ • played through the Crocodile King' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel(`Play ${game.name}`).setStyle(ButtonStyle.Link).setURL(url));
  await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
  return true;
}

module.exports = {
  GAMES, TOKEN_TTL_MS, issueToken, verifyToken, publicBase, playUrl,
  loadGame, saveGame, handleGameHttp, handleGameCommand,
  ensureGamesState, ensureUserGames, ensureBayouAftertasteExtracted, ensurePubGameExtracted, bayouIdentity, bayouExchange, issueTasteCode, redeemTasteCode,
  DISCORD_LINK_BONUS, grantDiscordLinkBonus,
  BAYOU_DAILY_GRANT, grantBayouDailyGrant,
};
