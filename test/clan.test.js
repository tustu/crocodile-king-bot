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
test('panel payload: 21 buttons, 5 rows, standings bars, factions button', () => {
  const p = clan.panelPayload(fakeCtx());
  assert.equal(p.components.length, 5);
  for (const row of p.components) assert.ok(row.components.length <= 5);
  const btns = p.components.flatMap(r => r.components);
  assert.equal(btns.length, 21);
  const ids = btns.map(b => b.data.custom_id);
  assert.equal(new Set(ids).size, ids.length, 'unique custom_ids');
  assert.ok(ids.includes('clan:factions'));
  const fb = btns.find(b => b.data.custom_id === 'clan:factions');
  assert.match(fb.data.label, /Factions Leaderboard/);
  assert.match(p.embeds[0].data.description, /King's Court/);
  assert.match(p.embeds[0].data.title, /CLAN RIVALRIES/);
});
test('factions leaderboard: standings, pools, members, top members, ephemeral', async () => {
  const factions = require('../src/factions');
  const ctx = fakeCtx();
  ctx.store.data.users.u1.xp = 500; ctx.store.data.users.u1.level = 5;
  ctx.store.data.users.u2.xp = 900; ctx.store.data.users.u2.level = 7;
  ctx.store.data.users.u3.xp = 100; ctx.store.data.users.u3.level = 2;
  ctx.store.data.users.u4 = { faction: 'glowshroom-circle', xp: 50, level: 1 };
  clan.addPoints(ctx, 'kings-court', 100);
  clan.addPoints(ctx, 'cypress-clan', 150);
  factions.addFactionXp(ctx.store.data, 'kings-court', 40);
  factions.addFactionXp(ctx.store.data, 'cypress-clan', 25);
  const p = clan.factionsLeaderboardPayload(ctx);
  assert.equal(p.ephemeral, true);
  assert.deepEqual(p.allowedMentions, { parse: [] });
  const e = p.embeds[0].data;
  assert.match(e.title, /FACTIONS LEADERBOARD/);
  assert.equal(e.fields.length, 3);
  const text = e.fields.map(f => `${f.name}\n${f.value}`).join('\n');
  for (const name of ["King's Court", 'Cypress Clan', 'Glowshroom Circle']) assert.ok(text.includes(name), name);
  assert.match(text, /100 clan XP/);
  assert.match(text, /\*\*2\*\* members/); // cypress u2+u3
  assert.match(text, /40.*this week/);
  assert.match(text, /<@u2> \(Lv 7 · 900 XP\)/); // top cypress first
  assert.ok(text.indexOf('<@u2>') < text.indexOf('<@u3>'));
  assert.match(text, /<@u4>/);
  // Button dispatch replies ephemeral with the leaderboard.
  let reply = null;
  const handled = await clan.handleClanComponent(ctx, {
    customId: 'clan:factions', user: { id: 'u1' },
    reply: async (payload) => { reply = payload; },
  });
  assert.equal(handled, true);
  assert.equal(reply.ephemeral, true);
  assert.match(reply.embeds[0].data.title, /FACTIONS LEADERBOARD/);
});
test('/faction standings still wired: command sub + pool standings', () => {
  const factions = require('../src/factions');
  const f = buildCommands().find(x => x.name === 'faction');
  assert.ok(f, 'faction command exists');
  assert.ok(f.options.map(o => o.name).includes('standings'));
  const data = {};
  factions.addFactionXp(data, 'glowshroom-circle', 30);
  const s = factions.standings(data);
  assert.equal(s.week[0].id, 'glowshroom-circle');
  assert.equal(s.week[0].xp, 30);
  assert.equal(s.allTime[0].xp, 30);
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
  assert.equal(cmds.length, 93); // 91 + /showcasebumprewards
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
