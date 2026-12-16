'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const pp = require('../src/panelpost');
const bm = require('../src/blackmarket');
const throne = require('../src/throne');
const clan = require('../src/clan');
const qb = require('../src/questboard');

function channel(id, over = {}) {
  const ch = { id, sends: 0, pins: 0, msgs: new Map(),
    send: async (p) => { ch.sends++; const m = { id: `${id}-m${ch.sends}`, channelId: id,
      edit: async () => m, pin: async () => { ch.pins++; } }; ch.msgs.set(m.id, m); return m; },
    messages: { fetch: async (mid) => ch.msgs.get(mid) || null }, ...over };
  return ch;
}
const err = (code, message) => Object.assign(new Error(message), { code });
/* New channel: NOT in cache, only reachable via fetch. */
const cacheMissGuild = (ch) => ({ channels: {
  cache: new Map(),
  fetch: async (id) => { if (id !== ch.id) throw err(10003, 'Unknown Channel'); return ch; } } });
const ctx = (config) => ({ store: { data: { users: {} }, user: (id) => ({}), save() {} },
  config, isAdmin: true, isMod: true });
const ix = (guild) => ({ guild, user: { id: 'u1', username: 'u1' }, replies: [],
  reply: async function (p) { this.replies.push(p); return p; },
  options: { getSubcommand: () => 'panel' } });

test('cache-miss: store panel posts via fetch (new #swamp-black-market)', async () => {
  const ch = channel('store1');
  const c = ctx({ storeChannelId: 'store1' });
  const out = await bm.handleStorePanel(c, ix(cacheMissGuild(ch)));
  assert.equal(ch.sends, 1); assert.equal(ch.pins, 1);
  assert.match(out.content, /posted \+ pinned/);
});
test('cache-miss: throne, clan, quest panels post via fetch', async () => {
  const t = channel('throne1');
  const tc = ctx({ throneChannelId: 'throne1' });
  const tout = await throne.handleThroneCommand(tc, ix(cacheMissGuild(t)));
  assert.equal(t.sends, 1); assert.match(tout.content, /posted \+ pinned/);

  const cl = channel('clan1');
  const cc = ctx({ clanChannelId: 'clan1' }); cc.store.data.users = {};
  const cout = await clan.handleClanCommand(cc, { ...ix(cacheMissGuild(cl)),
    options: { getSubcommand: () => 'panel' } });
  assert.equal(cl.sends, 1); assert.match(cout.content, /posted \+ pinned/);

  const q = channel('quest1');
  const qc = ctx({ questChannelId: 'quest1' });
  const qix = ix(cacheMissGuild(q));
  await qb.handleQuestPanelCommand(qc, qix);
  assert.equal(q.sends, 1); assert.match(qix.replies[0].content, /posted \+ pinned/);
});
test('error surfacing: missing access / permissions / unknown channel in ephemeral reply', async () => {
  for (const [code, msg, re] of [
    [50001, 'Missing Access', /missing access/],
    [50013, 'Missing Permissions', /missing permissions.*Send Messages/],
    [10003, 'Unknown Channel', /unknown channel.*re-pick/],
  ]) {
    const guild = { channels: { cache: new Map(), fetch: async () => { throw err(code, msg); } } };
    const out = await bm.handleStorePanel(ctx({ storeChannelId: 'x' }), ix(guild));
    assert.match(out.content, /Could not post in the set Swamp Store channel:/);
    assert.match(out.content, re);
    assert.equal(out.ephemeral, true);
  }
  // send-time permission failure also surfaces, not swallowed
  const ch = channel('store2', { send: async () => { throw err(50013, 'Missing Permissions'); } });
  const out = await bm.handleStorePanel(ctx({ storeChannelId: 'store2' }), ix(cacheMissGuild(ch)));
  assert.match(out.content, /missing permissions/);
});
test('fetch fails but cache has channel: falls back to cache', async () => {
  const ch = channel('store3');
  const guild = { channels: { cache: new Map([['store3', ch]]),
    fetch: async () => { throw err(50001, 'Missing Access'); } } };
  const r = await pp.postPanel(guild, 'store3', { content: 'hi' }, 'test');
  assert.ok(r.msg); assert.equal(ch.sends, 1);
});
test('payload limits validated before send', async () => {
  assert.deepEqual(pp.validatePayload(bm.panelPayload()), []);
  assert.deepEqual(pp.validatePayload(qb.panelPayload()), []);
  assert.ok(pp.validatePayload({ content: 'x'.repeat(2001) }).length);
  assert.ok(pp.validatePayload({ components: Array(6).fill({ components: [] }) }).length);
  assert.ok(pp.validatePayload({ embeds: [{ data: { description: 'x'.repeat(4097) } }] }).length);
  const ch = channel('store4');
  const r = await pp.postPanel(cacheMissGuild(ch), 'store4', { content: 'x'.repeat(2001) }, 'test');
  assert.equal(r.msg, null); assert.match(r.error, /invalid payload/); assert.equal(ch.sends, 0);
});
test('describeError maps Discord codes', () => {
  assert.match(pp.describeError(err(50035, 'Invalid Form Body')), /invalid payload/);
  assert.match(pp.describeError(err(99999, 'Boom')), /Discord 99999: Boom/);
});
