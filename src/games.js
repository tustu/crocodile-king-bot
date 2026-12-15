'use strict';
/**
 * THE SWAMP games inside the Crocodile King.
 *
 * /highlifeplay  -> THE SWAMP: HIGH LIFE (grow game)
 * /pubgameplay      -> The Drowned Gator swamp pub game (18+)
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
  pubgame: {
    id: 'pubgame', command: 'pubgameplay', dir: 'pubgame',
    name: 'The Drowned Gator - Swamp Pub Game', emoji: '🍻', color: 0xef6c00,
    starter: 500, dailyGainCap: 500,
    blurb: '18+ virtual swamp pub: order from Vera, dirty joke punchlines, Swamp Chug, ' +
      'Truth or Dare: Bog Edition, Gator Darts. Your pub Bucks ARE your Swamp Bucks.',
  },
};
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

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
  const m = pathname.match(/^\/games\/(highlife|pubgame)(\/.*)?$/);
  if (m && req.method === 'GET') {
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
      `${game.blurb}\n\n💰 Your balance: **${rec.swampBucks} Swamp Bucks** (same money in the game and the server).\n` +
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
  ensureGamesState, ensureUserGames,
};
