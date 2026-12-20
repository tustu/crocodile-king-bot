'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const games = require('../src/games');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx() {
  const users = {};
  return {
    tz: 'America/Halifax',
    config: { publicUrl: 'https://king.example.com' },
    store: {
      data: { users },
      user(id) {
        if (!users[id]) users[id] = { swampBucks: 0, xp: 0, unlockedTitles: [] };
        return users[id];
      },
      save() {},
    },
    bucksBridge: { adjust: async (rec, amount) => { rec.swampBucks += amount; } },
  };
}

test('/highlifeplay, /pubgameplay and /playbayouaftertaste are registered', () => {
  const names = buildCommands().map(c => c.name);
  assert.ok(names.includes('highlifeplay'));
  assert.ok(names.includes('pubgameplay'));
  assert.ok(names.includes('playbayouaftertaste'));
  assert.ok(names.length <= 100);
});
test('both games are hosted by the bot with the wallet bridge inside', () => {
  for (const dir of ['highlife', 'pubgame', 'bayouaftertaste']) {
    const html = fs.readFileSync(path.join(__dirname, '..', 'games', dir, 'index.html'), 'utf8');
    assert.match(html, /Crocodile King wallet bridge/);
    assert.match(html, /\/api\/games/);
    assert.ok(fs.readdirSync(path.join(__dirname, '..', 'games', dir, 'assets')).length > 0);
  }
});
test('500 starter a game, both games, once each, into the server balance', async () => {
  const ctx = fakeCtx();
  const first = await games.loadGame(ctx, 'u1', 'highlife');
  assert.equal(first.starter, 500);
  assert.equal(first.balance, 500);
  const again = await games.loadGame(ctx, 'u1', 'highlife');
  assert.equal(again.starter, 0);
  assert.equal(again.balance, 500);
  const pub = await games.loadGame(ctx, 'u1', 'pubgame');
  assert.equal(pub.starter, 500);
  assert.equal(pub.balance, 1000);
  const after = await games.loadGame(ctx, 'u1', 'bayouaftertaste');
  assert.equal(after.starter, 500);
  assert.equal(after.balance, 1500);
  const afterAgain = await games.loadGame(ctx, 'u1', 'bayouaftertaste');
  assert.equal(afterAgain.starter, 0);
});
test('game money is server money: wins settle in, spending settles out', async () => {
  const ctx = fakeCtx();
  await games.loadGame(ctx, 'u1', 'highlife'); // 500
  const win = await games.saveGame(ctx, 'u1', 'highlife', { bucks: 800, beds: [] });
  assert.equal(win.balance, 800);
  assert.equal(ctx.store.user('u1').swampBucks, 800);
  const spend = await games.saveGame(ctx, 'u1', 'pubgame', { bucks: 750 });
  assert.equal(spend.balance, 750);
  // server-side spend is seen by the game on next load
  ctx.store.user('u1').swampBucks -= 250;
  const load = await games.loadGame(ctx, 'u1', 'highlife');
  assert.equal(load.balance, 500);
});
test('tampered client cannot print money: daily gain cap + floor at zero', async () => {
  const ctx = fakeCtx();
  await games.loadGame(ctx, 'u1', 'highlife'); // 500
  const cheat = await games.saveGame(ctx, 'u1', 'highlife', { bucks: 999999 });
  assert.equal(cheat.capped, true);
  assert.equal(cheat.balance, 500 + games.GAMES.highlife.dailyGainCap);
  const drain = await games.saveGame(ctx, 'u1', 'highlife', { bucks: -5000 });
  assert.equal(drain.balance, 0);
});
test('play tokens are per member, per game, and expire', () => {
  const ctx = fakeCtx();
  const token = games.issueToken(ctx, 'u1', 'highlife');
  assert.equal(games.verifyToken(ctx, token, 'highlife').userId, 'u1');
  assert.equal(games.verifyToken(ctx, token, 'pubgame'), null);
  assert.equal(games.verifyToken(ctx, 'nope', 'highlife'), null);
  ctx.store.data.gameTokens[token].expiresAt = Date.now() - 1;
  assert.equal(games.verifyToken(ctx, token, 'highlife'), null);
  assert.match(games.playUrl(ctx, 'pubgame', 'abc'), /^https:\/\/king\.example\.com\/games\/pubgame\/\?token=abc$/);
});

test('bump shout-out: DISBOARD bump pings bumper in croc throne only', async () => {
  const bump = require('../src/bump');
  const sent = [];
  const ctx = { config: { kingChannelId: 'throne' }, fetchChannel: async (id) => ({ send: async (m) => sent.push([id, m]) }) };
  const msg = { author: { id: bump.DISBOARD_ID }, content: '', embeds: [{ description: 'Bump done! :thumbsup:' }], interactionMetadata: { user: { id: 'u9' } } };
  assert.equal(await bump.handleBumpMessage(ctx, msg), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'throne');
  assert.ok(sent[0][1].content.includes('<@u9>'));
  assert.deepEqual(sent[0][1].allowedMentions.users, ['u9']);
  assert.equal(bump.bumperFromMessage({ author: { id: 'someone' }, content: 'Bump done', embeds: [] }), null);
});

test('bayouaftertaste ships as one tar.gz and extraction is idempotent', () => {
  const { execFileSync } = require('child_process');
  const archive = path.join(__dirname, '..', 'games', 'bayouaftertaste.tar.gz');
  assert.ok(fs.existsSync(archive), 'games/bayouaftertaste.tar.gz exists');
  const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(entries.length > 100, 'archive carries the whole game');
  for (const e of entries) {
    assert.ok(!path.isAbsolute(e) && !e.split('/').includes('..'), `safe entry ${e}`);
    assert.ok(e === 'bayouaftertaste/' || e.startsWith('bayouaftertaste/'), `entry inside game dir ${e}`);
  }
  assert.ok(entries.includes('bayouaftertaste/index.html'));
  // requiring games.js already extracted on boot; a second call is a no-op
  const again = games.ensureBayouAftertasteExtracted();
  assert.equal(again.extracted, false);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'games', 'bayouaftertaste', 'index.html')));
});
