'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const announces = require('../src/announces');
const clan = require('../src/clan');

function fakeStore(data = {}) {
  return { data, saves: 0, save() { this.saves++; }, user(id) { return (this.data.users ||= {})[id] ||= { userId: id }; } };
}
function questDeps(store, sent, channelId = 'q1') {
  return {
    store, config: { questChannelId: channelId }, today: '2026-12-17',
    questLabel: 'Spend 20 minutes in a voice channel.',
    text: 'New day, new mud.',
    fetchChannel: async (id) => ({ id, isTextBased: () => true, send: async (t) => { sent.push(t); } }),
  };
}

test('daily quest announces once, stamp saved before send', async () => {
  const store = fakeStore(); const sent = [];
  assert.equal(await announces.questAnnouncementSweep(questDeps(store, sent)), true);
  assert.equal(sent.length, 1);
  assert.ok(store.data.announces['quest:2026-12-17'].at > 0);
  assert.ok(store.saves >= 1);
  // same process, every minute tick after
  for (let i = 0; i < 5; i++) assert.equal(await announces.questAnnouncementSweep(questDeps(store, sent)), false);
  assert.equal(sent.length, 1);
});

test('restart + books import same day: no re-announce', async () => {
  const store = fakeStore(); const sent = [];
  await announces.questAnnouncementSweep(questDeps(store, sent));
  // restart: brand-new store object from the saved books (JSON round-trip)
  const restarted = fakeStore(JSON.parse(JSON.stringify(store.data)));
  assert.equal(await announces.questAnnouncementSweep(questDeps(restarted, sent)), false);
  // books import: live data replaced wholesale with the exported books
  const live = fakeStore({ users: {} });
  live.data = JSON.parse(JSON.stringify(store.data));
  assert.equal(await announces.questAnnouncementSweep(questDeps(live, sent)), false);
  assert.equal(sent.length, 1, 'exactly one post all day');
  // next day announces again, once
  const deps = questDeps(live, sent); deps.today = '2026-12-18';
  assert.equal(await announces.questAnnouncementSweep(deps), true);
  assert.equal(await announces.questAnnouncementSweep(deps), false);
  assert.equal(sent.length, 2);
});

test('quest channel unset: silent, not stamped, sends once when wired', async () => {
  const store = fakeStore(); const sent = [];
  assert.equal(await announces.questAnnouncementSweep(questDeps(store, sent, null)), false);
  assert.equal(sent.length, 0);
  assert.equal(announces.hasAnnounced(store, 'quest:2026-12-17'), false);
  assert.equal(await announces.questAnnouncementSweep(questDeps(store, sent)), true);
  assert.equal(sent.length, 1);
});

test('clan sweep never auto-posts (owner: clans when we want)', async () => {
  const store = fakeStore({ users: {} });
  const ctx = { store, config: { clanChannelId: 'c1' } };
  let sent = 0;
  const ch = { id: 'c1', isTextBased: () => true, send: async () => { sent++; return { id: 'm1' }; } };
  const guild = { channels: { cache: new Map([['c1', ch]]), fetch: async () => ch }, roles: { cache: new Map() } };
  for (let i = 0; i < 20; i++) await clan.clanSweep(ctx, guild);
  assert.equal(sent, 0, 'no forced clan posts');
  // standings still calculate silently on demand
  assert.equal(clan.standings(ctx).length, 3);
});
