'use strict';
/**
 * THE SWAMP games inside the Crocodile King.
 *
 * /highlifeplay  -> THE SWAMP: HIGH LIFE (grow game)
 * /pubgameplay      -> The Drowned Gator swamp pub game (18+)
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
 * bot applies only the delta, capped per Halifax day so a tampered
 * client cannot print money. Losses apply in full, never below zero.
 * First link to each game grants its 500 Bucks starter once
 * (owner order: 500 a game, both games), into the same server balance.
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
    starter: 500, dailyGainCap: 500,
    blurb: 'Grow Swamp Shrooms, cook, brew tonics, feed cap critters and serve travellers in your ' +
      'psychedelic mushroom shop. Your Bayou Bucks ARE your Swamp Bucks - one balance, game and server.',
  },
  theswampmint: {
    id: 'theswampmint', command: 'playtheswampmint', dir: 'theswampmint',
    name: 'THE SWAMP MINT', emoji: '👑', color: 0xc9a227,
    starter: 0, dailyGainCap: 0, standalone: true,
    blurb: 'Dashboard idle clicker: tap the Bayou Coin, mint Swamp Bucks Bills, ' +
      'build your mint empire and play the Bayou Arcade (Voodoo Poker + Bayou Spin). ' +
      'Your fortune is saved to your Discord account. Bills exchange into server ' +
      'Swamp Bucks for the Black Market (100 bills = 1 Buck, up to 500/day) - ' +
      'use /link and pick THE SWAMP MINT to connect your Discord in the game.',
  },
  pubgame: {
    id: 'pubgame', command: 'pubgameplay', dir: 'pubgame',
    name: 'The Drowned Gator - Swamp Pub Game', emoji: '🍻', color: 0xef6c00,
    starter: 500, dailyGainCap: 500,
    blurb: '18+ virtual swamp pub: order from Vera, dirty joke punchlines, Swamp Chug, ' +
      'Truth or Dare: Bog Edition, Gator Darts. Your pub Bucks ARE your Swamp Bucks.',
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

/* THE SWAMP MINT ships the same way: games/theswampmint.tar.gz. */
const MINT_ARCHIVE = path.join(GAMES_DIR, 'theswampmint.tar.gz');
const MINT_DIR = path.join(GAMES_DIR, 'theswampmint');
function ensureSwampMintExtracted() {
  const indexHtml = path.join(MINT_DIR, 'index.html');
  if (fs.existsSync(indexHtml)) return { extracted: false, reason: 'already present' };
  if (!fs.existsSync(MINT_ARCHIVE)) {
    console.error('[games] theswampmint.tar.gz missing and no extracted game - /playtheswampmint will 404');
    return { extracted: false, reason: 'archive missing' };
  }
  const tmpDir = path.join(GAMES_DIR, `.theswampmint-extract-${process.pid}`);
  try {
    const listing = execFileSync('tar', ['-tzf', MINT_ARCHIVE], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const entries = listing.split('\n').filter(Boolean);
    for (const entry of entries) {
      const norm = entry.replace(/\/+$/, '');
      if (path.isAbsolute(entry) || norm.split('/').includes('..') ||
          (norm !== 'theswampmint' && !norm.startsWith('theswampmint/'))) {
        throw new Error(`unsafe archive entry: ${entry}`);
      }
    }
    if (!entries.some(e => e.replace(/\/+$/, '') === 'theswampmint/index.html')) {
      throw new Error('archive has no theswampmint/index.html');
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.mkdirSync(tmpDir, { recursive: true });
    execFileSync('tar', ['-xzf', MINT_ARCHIVE, '-C', tmpDir, '--no-same-owner', '--no-same-permissions'],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const staged = path.join(tmpDir, 'theswampmint');
    if (!fs.existsSync(path.join(staged, 'index.html'))) throw new Error('extracted game has no index.html');
    fs.cpSync(staged, MINT_DIR, { recursive: true, force: true });
    console.log(`[games] theswampmint extracted from tar.gz (${entries.length} entries)`);
    return { extracted: true, entries: entries.length };
  } catch (e) {
    console.error(`[games] theswampmint extract failed: ${e.message}`);
    return { extracted: false, reason: e.message };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
ensureSwampMintExtracted();

function ensureGamesState(storeData) {
  if (!storeData.gameTokens || typeof storeData.gameTokens !== 'object') storeData.gameTokens = {};
  return storeData.gameTokens;
}
function ensureUserGames(rec) {
  if (!rec.games || typeof rec.games !== 'object') rec.games = {};
  return rec.games;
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
  if (game.standalone) {
    /* THE SWAMP MINT: fortune lives in the game save only. No starter
       into the server balance, no one-wallet sync. Server Bucks move
       only through the capped bills exchange below. */
    ctx.store.save();
    return { state: slot.state, balance: rec.swampBucks, starter: 0,
      exchange: exchangeStatus(ctx, slot), username: slot.linkedUsername || null };
  }
  let starter = 0;
  if (game.starter > 0 && !slot.starterGranted) {
    slot.starterGranted = true;
    starter = game.starter;
    await ctx.bucksBridge.adjust(rec, starter, `${game.name} starter`);
  }
  ctx.store.save();
  return { state: slot.state, balance: rec.swampBucks, starter };
}

/** Save a game state + settle the money delta against the server book.
 *  Gains are capped per Halifax day; losses settle in full to zero. */
async function saveGame(ctx, userId, gameId, postedState) {
  const game = GAMES[gameId];
  const rec = ctx.store.user(userId);
  const games = ensureUserGames(rec);
  if (!games[gameId]) games[gameId] = { state: null, starterGranted: false, gainDay: '', gainedToday: 0 };
  const slot = games[gameId];
  if (game.standalone) {
    const posted = postedState && typeof postedState === 'object' ? postedState : {};
    const clean = { ...posted };
    for (const k of ['coins', 'bills', 'credits']) {
      clean[k] = Number.isFinite(clean[k]) ? Math.max(0, clean[k]) : 0;
    }
    slot.state = clean;
    slot.savedAt = Date.now();
    ctx.store.save();
    return { balance: rec.swampBucks, delta: 0, capped: false };
  }
  const today = xpLib.dateKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
  if (slot.gainDay !== today) { slot.gainDay = today; slot.gainedToday = 0; }
  const posted = postedState && typeof postedState === 'object' ? postedState : {};
  const postedBalance = Number.isFinite(posted.bucks) ? Math.floor(posted.bucks) : rec.swampBucks;
  let delta = postedBalance - rec.swampBucks;
  let capped = false;
  if (delta > 0) {
    const room = Math.max(0, game.dailyGainCap - slot.gainedToday);
    if (delta > room) { delta = room; capped = true; }
    slot.gainedToday += delta;
  } else if (delta < -rec.swampBucks) {
    delta = -rec.swampBucks;
  }
  if (delta !== 0) await ctx.bucksBridge.adjust(rec, delta, `${game.name} sync`);
  const cleanState = { ...posted, bucks: rec.swampBucks };
  slot.state = cleanState;
  slot.savedAt = Date.now();
  ctx.store.save();
  return { balance: rec.swampBucks, delta, capped };
}


/* ---------------- THE SWAMP MINT: bills exchange + Discord link ----------------
 * Bills are printed endlessly inside the game, so they must never sync
 * 1:1 into server money. The ONLY bridge: 100 bills = 1 server Swamp
 * Buck, max 500 server Bucks per member per Halifax day, settled here
 * bot-side against the SAVED bills balance, idempotent per nonce. */
const MINT_EXCHANGE_RATE = 100;   // bills per server Swamp Buck (placeholder, tunable)
const MINT_EXCHANGE_DAILY_CAP = 500; // server Bucks/day (placeholder, tunable)
function mintSlot(ctx, userId) {
  const rec = ctx.store.user(userId);
  const games = ensureUserGames(rec);
  if (!games.theswampmint) games.theswampmint = { state: null, starterGranted: false, gainDay: '', gainedToday: 0 };
  return { rec, slot: games.theswampmint };
}
function exchangeStatus(ctx, slot) {
  const today = xpLib.dateKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
  const used = slot.exchangeDay === today ? (slot.exchangedToday || 0) : 0;
  return { rate: MINT_EXCHANGE_RATE, cap: MINT_EXCHANGE_DAILY_CAP,
    exchangedToday: used, remaining: Math.max(0, MINT_EXCHANGE_DAILY_CAP - used) };
}
async function exchangeMintBills(ctx, userId, billsWanted, nonce) {
  const { rec, slot } = mintSlot(ctx, userId);
  const status = exchangeStatus(ctx, slot);
  const state = slot.state && typeof slot.state === 'object' ? slot.state : null;
  const savedBills = state && Number.isFinite(state.bills) ? Math.floor(state.bills) : 0;
  if (!nonce || typeof nonce !== 'string') {
    return { ok: false, reason: 'missing exchange id', bills: savedBills, balance: rec.swampBucks, remaining: status.remaining };
  }
  if (!Array.isArray(slot.exchangeNonces)) slot.exchangeNonces = [];
  const prior = slot.exchangeNonces.find(n => n && n.nonce === nonce);
  if (prior) { /* retry/double-tap: same answer, never double-credit */
    return { ok: true, duplicate: true, credited: prior.credited, billsUsed: prior.billsUsed,
      bills: savedBills, balance: rec.swampBucks, remaining: status.remaining };
  }
  const wanted = Math.floor(Number(billsWanted) || 0);
  let serverBucks = Math.floor(wanted / MINT_EXCHANGE_RATE);
  if (serverBucks <= 0) {
    return { ok: true, credited: 0, billsUsed: 0, reason: `exchange at least ${MINT_EXCHANGE_RATE} bills for 1 server Swamp Buck`,
      bills: savedBills, balance: rec.swampBucks, remaining: status.remaining };
  }
  if (status.remaining <= 0) {
    return { ok: true, credited: 0, billsUsed: 0, reason: 'daily exchange cap reached (500 server Bucks) - resets midnight Halifax',
      bills: savedBills, balance: rec.swampBucks, remaining: 0 };
  }
  serverBucks = Math.min(serverBucks, status.remaining, Math.floor(savedBills / MINT_EXCHANGE_RATE));
  if (serverBucks <= 0) {
    return { ok: true, credited: 0, billsUsed: 0, reason: 'not enough saved bills for that exchange',
      bills: savedBills, balance: rec.swampBucks, remaining: status.remaining };
  }
  const billsUsed = serverBucks * MINT_EXCHANGE_RATE;
  state.bills = savedBills - billsUsed;
  const today = xpLib.dateKeyInHalifax(new Date(), ctx.tz || 'America/Halifax');
  if (slot.exchangeDay !== today) { slot.exchangeDay = today; slot.exchangedToday = 0; }
  slot.exchangedToday += serverBucks;
  slot.lifetimeExchanged = (slot.lifetimeExchanged || 0) + serverBucks;
  slot.exchangeNonces.push({ nonce, credited: serverBucks, billsUsed, at: Date.now() });
  if (slot.exchangeNonces.length > 50) slot.exchangeNonces = slot.exchangeNonces.slice(-50);
  ctx.store.save();
  await ctx.bucksBridge.adjust(rec, serverBucks, 'THE SWAMP MINT exchange');
  ctx.store.save();
  return { ok: true, credited: serverBucks, billsUsed, bills: state.bills,
    balance: rec.swampBucks, remaining: exchangeStatus(ctx, slot).remaining };
}

/* /link game:THE SWAMP MINT - one-time code tying the game to the
 * member's Discord account. Separate from the Swampology /link flow:
 * own store key, codes stored hashed, 15 minutes, single use. */
const MINT_LINK_TTL_MS = 15 * 60 * 1000; // placeholder expiry
const MINT_LINK_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function mintLinkStore(ctx) {
  if (!ctx.store.data.mintLinkCodes || typeof ctx.store.data.mintLinkCodes !== 'object') {
    ctx.store.data.mintLinkCodes = {};
  }
  return ctx.store.data.mintLinkCodes;
}
const hashCode = code => crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');
function issueMintLinkCode(ctx, userId, username) {
  const codes = mintLinkStore(ctx);
  const now = Date.now();
  for (const [h, e] of Object.entries(codes)) {
    if (!e || e.expiresAt <= now || e.userId === userId) delete codes[h];
  }
  let code = 'MINT-';
  for (let i = 0; i < 6; i++) code += MINT_LINK_ALPHABET[crypto.randomInt(MINT_LINK_ALPHABET.length)];
  codes[hashCode(code)] = { userId, username: username || '', expiresAt: now + MINT_LINK_TTL_MS };
  ctx.store.save();
  return { code, expiresAt: now + MINT_LINK_TTL_MS };
}
let mintLinkFailures = []; // redemption rate limit (in-memory)
function redeemMintLinkCode(ctx, code, token) {
  const now = Date.now();
  mintLinkFailures = mintLinkFailures.filter(t => now - t < 60000);
  if (mintLinkFailures.length >= 20) return { ok: false, reason: 'too many tries - wait a minute' };
  const codes = mintLinkStore(ctx);
  const entry = codes[hashCode(code || '')];
  if (!entry || entry.expiresAt <= now) {
    mintLinkFailures.push(now);
    return { ok: false, reason: 'code not found or expired - run /link in the server for a fresh one' };
  }
  if (token) {
    const tok = verifyToken(ctx, token, 'theswampmint');
    if (tok && tok.userId !== entry.userId) {
      return { ok: false, reason: 'that code belongs to a different Discord account - nothing was merged or overwritten' };
    }
    if (tok && tok.userId === entry.userId) {
      delete codes[hashCode(code)];
      const { slot } = mintSlot(ctx, entry.userId);
      slot.linkedUsername = entry.username;
      ctx.store.save();
      return { ok: true, username: entry.username, alreadyLinked: true };
    }
  }
  delete codes[hashCode(code)]; // single use
  const { slot } = mintSlot(ctx, entry.userId);
  slot.linkedUsername = entry.username;
  const fresh = issueToken(ctx, entry.userId, 'theswampmint');
  ctx.store.save();
  return { ok: true, username: entry.username, token: fresh };
}
async function handleMintLinkCommand(ctx, interaction) {
  const { code } = issueMintLinkCode(ctx, interaction.user.id, interaction.user.username);
  await interaction.reply({
    content: [
      `👑 **Your THE SWAMP MINT link code is: ${code}**`,
      '',
      '1. Open THE SWAMP MINT (the Link Discord panel is on the Vault page).',
      '2. Type the code in to link the game to your Discord account.',
      '',
      'The code lives for 15 minutes and works once. Linking saves your fortune to your Discord account ' +
      'and lets you exchange bills into server Swamp Bucks for the Black Market (100 bills = 1 Buck, up to 500/day). ' +
      'Playing from /playtheswampmint already has you linked.',
    ].join('\n'),
    ephemeral: true,
  });
  return true;
}

/* ---------------- HTTP: static games + wallet API ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.css': 'text/css', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.json': 'application/json',
};
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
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
  if ((pathname === '/api/games/exchange' || pathname === '/api/games/mint-link') && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 64 * 1024) req.destroy(); });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        if (pathname === '/api/games/mint-link') {
          sendJson(res, 200, redeemMintLinkCode(ctx, data.code, data.token));
          return;
        }
        const entry = verifyToken(ctx, data.token, 'theswampmint');
        if (!entry) { sendJson(res, 401, { ok: false, reason: 'not linked - run /link in the server and link Discord in the game, or open it with /playtheswampmint' }); return; }
        sendJson(res, 200, await exchangeMintBills(ctx, entry.userId, data.bills, data.nonce));
      } catch (e) {
        sendJson(res, 400, { ok: false, reason: 'bad request' });
      }
    });
    return true;
  }
  const m = pathname.match(/^\/games\/(highlife|pubgame|bayouaftertaste|theswampmint)(\/.*)?$/);
  if (m && req.method === 'GET') {
    if (m[1] === 'bayouaftertaste') ensureBayouAftertasteExtracted();
    if (m[1] === 'theswampmint') ensureSwampMintExtracted();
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
  const game = Object.values(GAMES).find(g => g.command === interaction.commandName);
  if (!game) return false;
  const rec = ctx.store.user(interaction.user.id);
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
      `${game.blurb}\n\n💰 Your server balance: **${rec.swampBucks} Swamp Bucks**${game.standalone ? ' (Mint bills exchange into these for the Black Market)' : ' (same money in the game and the server)'}.\n` +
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
  ensureGamesState, ensureUserGames, ensureBayouAftertasteExtracted,
  ensureSwampMintExtracted, exchangeMintBills, exchangeStatus,
  issueMintLinkCode, redeemMintLinkCode, handleMintLinkCommand,
  MINT_EXCHANGE_RATE, MINT_EXCHANGE_DAILY_CAP,
};
