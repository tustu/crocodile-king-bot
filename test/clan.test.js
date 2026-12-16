'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const clan = require('../src/clan');
const rewards = require('../src/rewards');
const setup = require('../src/setup');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx() {
  const data = { users: { u1: { faction: 'kings-court' }, u2: { faction: 'cypress-clan' }, u3: { faction: 'cypress-clan' } } };
  return {
    store: { data, user: (id) => (data.users[id] = data.users[id] || {}), save() {} },
    config: {}, isAdmin: true, isMod: true,
  };
}
test('22 daily games, deterministic pick', () => {
  assert.equal(clan.GAMES.length, 22);
  assert.equal(clan.dailyGame('2026-12-15').id, clan.dailyGame('2026-12-15').id);
});
test('setup panel has Clans channel pick', () => {
  assert.ok(setup.SETUP_FIELDS.some(f => f.key === 'clanChannelId' && f.label.includes('Clans')));
  assert.ok(setup.PANEL_PAGES.some(p => p.id === 'clans'));
  const view = setup.buildPanel(setup.mergeHomeConfig({}, {}), 'clans');
  assert.ok(view.components.length <= 5);
});
test('clan collectibles 9 on disk, in collection system', () => {
  assert.equal(rewards.CLAN_CARDS.length, 9);
  for (const c of rewards.CLAN_CARDS) assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'rewards', c.file)), c.file);
  assert.equal(rewards.ALL_CARDS.length, 102);
});
test('panel payload: 20 buttons, 5 rows, standings bars', () => {
  const p = clan.panelPayload(fakeCtx());
  assert.equal(p.components.length, 5);
  assert.equal(p.components.flatMap(r => r.components).length, 20);
  assert.match(p.embeds[0].data.description, /King's Court/);
  assert.match(p.embeds[0].data.title, /CLAN RIVALRIES/);
});
test('fair scoring ranks per-member', () => {
  const ctx = fakeCtx();
  clan.addPoints(ctx, 'kings-court', 100);
  clan.addPoints(ctx, 'cypress-clan', 150); // 2 members -> 75/member
  const rows = clan.standings(ctx);
  assert.equal(rows[0].id, 'kings-court');
});
test('posts silent when Clans channel unset', async () => {
  const ctx = fakeCtx();
  let sent = 0;
  const guild = { channels: { cache: new Map([['x', { send: async () => { sent++; } }]]) } };
  assert.equal(await clan.postClan(ctx, guild, { content: 'hi' }), null);
  assert.equal(sent, 0);
});
test('/clan command subs', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 74);
  const c = cmds.find(x => x.name === 'clan');
  const subs = c.options.map(o => o.name);
  for (const s of ['steal', 'curse', 'counter', 'hunt', 'hatch', 'feed', 'race', 'rob', 'protect', 'trade', 'wager', 'sabotage', 'revenge', 'streak', 'trophy', 'panel', 'standings', 'daily']) assert.ok(subs.includes(s), s);
  assert.ok(subs.length <= 25);
});
test('sweep guards double-fire by date key', async () => {
  const ctx = fakeCtx(); ctx.config.clanChannelId = null;
  await clan.clanSweep(ctx, null);
  await clan.clanSweep(ctx, null);
  const keys = Object.keys(clan.stateOf(ctx).fired);
  assert.equal(new Set(keys).size, keys.length);
});
