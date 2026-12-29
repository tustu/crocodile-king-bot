'use strict';
/* THE SWAMP MINT mini game: standalone fortune, capped bills exchange
 * into server Swamp Bucks, /link game:THE SWAMP MINT codes. The plain
 * Swampology /link flow must stay exactly as it was. */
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

test('/playtheswampmint registered; /link keeps plain form plus optional game choice', () => {
  const cmds = buildCommands();
  const names = cmds.map(c => c.name);
  assert.ok(names.includes('playtheswampmint'));
  assert.ok(names.length <= 100);
  const link = cmds.find(c => c.name === 'link');
  assert.match(link.description, /Swampology/);
  const opt = (link.options || []).find(o => o.name === 'game');
  assert.ok(opt, '/link has optional game option');
  assert.equal(opt.required, false);
  assert.deepEqual(opt.choices.map(c => c.value), ['theswampmint']);
});

test('mint fortune is standalone: no starter, save never moves server Bucks', async () => {
  const ctx = fakeCtx();
  ctx.store.user('u1').swampBucks = 777;
  const load = await games.loadGame(ctx, 'u1', 'theswampmint');
  assert.equal(load.starter, 0);
  assert.equal(load.balance, 777);
  assert.equal(load.exchange.remaining, 500);
  const save = await games.saveGame(ctx, 'u1', 'theswampmint', { coins: 999999, bills: 12345, credits: 100 });
  assert.equal(save.balance, 777);
  assert.equal(ctx.store.user('u1').swampBucks, 777);
  const again = await games.loadGame(ctx, 'u1', 'theswampmint');
  assert.equal(again.state.bills, 12345);
});

test('exchange: 100 bills = 1 server Buck, saved-balance validated, nonce idempotent', async () => {
  const ctx = fakeCtx();
  await games.saveGame(ctx, 'u1', 'theswampmint', { coins: 0, bills: 100000, credits: 0 });
  const out = await games.exchangeMintBills(ctx, 'u1', 1000, 'nonce-1');
  assert.equal(out.ok, true);
  assert.equal(out.credited, 10);
  assert.equal(out.billsUsed, 1000);
  assert.equal(out.bills, 99000);
  assert.equal(ctx.store.user('u1').swampBucks, 10);
  const retry = await games.exchangeMintBills(ctx, 'u1', 1000, 'nonce-1');
  assert.equal(retry.duplicate, true);
  assert.equal(retry.credited, 10);
  assert.equal(ctx.store.user('u1').swampBucks, 10, 'no double credit');
  const slot = ctx.store.user('u1').games.theswampmint;
  assert.equal(slot.state.bills, 99000, 'no double deduct');
  assert.equal(slot.lifetimeExchanged, 10);
});

test('exchange: daily cap 500 clamps, never silently eats bills', async () => {
  const ctx = fakeCtx();
  await games.saveGame(ctx, 'u1', 'theswampmint', { coins: 0, bills: 1000000, credits: 0 });
  const big = await games.exchangeMintBills(ctx, 'u1', 1000000, 'nonce-big');
  assert.equal(big.credited, 500);
  assert.equal(big.billsUsed, 50000);
  assert.equal(big.remaining, 0);
  const more = await games.exchangeMintBills(ctx, 'u1', 10000, 'nonce-more');
  assert.equal(more.credited, 0);
  assert.match(more.reason, /cap/);
  assert.equal(ctx.store.user('u1').games.theswampmint.state.bills, 950000);
  const poor = await games.exchangeMintBills(ctx, 'u2', 10000, 'nonce-poor');
  assert.equal(poor.credited, 0);
  assert.equal(ctx.store.user('u2').swampBucks, 0);
});

test('mint link codes: hashed, single-use, wrong account never merges', () => {
  const ctx = fakeCtx();
  const { code } = games.issueMintLinkCode(ctx, 'u1', 'alice');
  assert.match(code, /^MINT-[A-Z2-9]{6}$/);
  assert.ok(!JSON.stringify(ctx.store.data.mintLinkCodes).includes(code), 'code stored hashed only');
  const bad = games.redeemMintLinkCode(ctx, 'MINT-ZZZZZZ', null);
  assert.equal(bad.ok, false);
  const otherToken = games.issueToken(ctx, 'u2', 'theswampmint');
  const conflict = games.redeemMintLinkCode(ctx, code, otherToken);
  assert.equal(conflict.ok, false);
  assert.match(conflict.reason, /different Discord account/);
  const ok = games.redeemMintLinkCode(ctx, code, null);
  assert.equal(ok.ok, true);
  assert.equal(ok.username, 'alice');
  assert.equal(games.verifyToken(ctx, ok.token, 'theswampmint').userId, 'u1');
  const reuse = games.redeemMintLinkCode(ctx, code, null);
  assert.equal(reuse.ok, false, 'single use');
});

test('mint ships as tar.gz with the whole game; showcase lists it', () => {
  const { execFileSync } = require('child_process');
  const archive = path.join(__dirname, '..', 'games', 'theswampmint.tar.gz');
  assert.ok(fs.existsSync(archive), 'games/theswampmint.tar.gz exists');
  const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const e of entries) {
    assert.ok(!path.isAbsolute(e) && !e.split('/').includes('..'), `safe entry ${e}`);
    assert.ok(e === 'theswampmint/' || e.startsWith('theswampmint/'), `entry inside game dir ${e}`);
  }
  assert.ok(entries.includes('theswampmint/index.html'));
  assert.ok(entries.includes('theswampmint/game.js'));
  assert.ok(entries.some(e => e.includes('img/00_main_bayou_coin_button.webp')));
  const rewards = fs.readFileSync(path.join(__dirname, '..', 'src', 'rewards.js'), 'utf8');
  assert.match(rewards, /THE SWAMP MINT/);
  assert.match(rewards, /\/playtheswampmint/);
  assert.match(rewards, /100 bills = 1 Buck, up to 500\/day/);
});
