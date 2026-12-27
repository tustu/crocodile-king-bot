'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { cleanupChristmasTree } = require('../src/treecleanup');
const { buildCommands } = require('../src/deploy-commands');

function fakeMsg(id, authorId, title, deleted) {
  return { id, author: { id: authorId }, embeds: title ? [{ title }] : [],
    delete: async () => { deleted.push(id); } };
}
function fakeCtx(msgs, pinned) {
  const deleted = [];
  const channel = { id: 'art1', messages: {
    fetchPinned: async () => new Map(pinned.map(m => [m.id, m])),
    fetch: async () => new Map(msgs.map(m => [m.id, m])),
  } };
  const guild = { id: 'g1', channels: {
    fetch: async () => channel, cache: new Map([['art1', channel]]) } };
  return { deleted, ctx: {
    client: { user: { id: 'bot1' }, guilds: {
      cache: Object.assign(new Map([['g1', guild]]), { first: () => guild }),
      fetch: async () => guild } },
    config: { guildId: 'g1', artChannelId: 'art1' },
    store: { data: { christmasTree: { number: 1 }, christmasTrees: [{ number: 1 }] },
      saved: 0, save() { this.saved++; } },
  } };
}

test('/start command gone, 82 commands total', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 82);
  assert.ok(!cmds.some(c => c.name === 'start'));
});

test('cleanup deletes only bot tree posts in art channel, clears state, idempotent', async () => {
  const deleted = [];
  const treePin = fakeMsg('m1', 'bot1', '🎄 THE SWAMP Christmas Tree', deleted);
  const treeDup = fakeMsg('m2', 'bot1', '🎄 THE SWAMP Christmas Tree No. 2', deleted);
  const other = fakeMsg('m3', 'user1', '🎄 THE SWAMP Christmas Tree', deleted);
  const panel = fakeMsg('m4', 'bot1', '🎨 Swamp Art', deleted);
  const { ctx } = fakeCtx([treePin, treeDup, other, panel], [treePin]);
  const r1 = await cleanupChristmasTree(ctx);
  assert.equal(r1.deleted, 2);
  assert.deepEqual(deleted.sort(), ['m1', 'm2']);
  assert.ok(!('christmasTree' in ctx.store.data));
  assert.ok(!('christmasTrees' in ctx.store.data));
  const r2 = await cleanupChristmasTree(ctx);
  assert.equal(r2.cleared, false);
});

test('hanging fetchPinned: state clears first, cleanup times out and returns', async () => {
  const { ctx } = fakeCtx([], []);
  const guild = ctx.client.guilds.cache.get('g1');
  const channel = await guild.channels.fetch();
  channel.messages.fetchPinned = () => new Promise(() => {}); // never resolves
  const p = cleanupChristmasTree(ctx);
  // State is cleared synchronously, before any Discord call settles.
  assert.ok(!('christmasTree' in ctx.store.data));
  assert.ok(!('christmasTrees' in ctx.store.data));
  assert.equal(ctx.store.saved, 1);
  const r = await p; // resolves via 5s timeout race, never hangs
  assert.equal(r.deleted, 0);
  assert.equal(r.cleared, true);
});

test('cleanup with no art channel posts/deletes nowhere, still clears state', async () => {
  const { ctx } = fakeCtx([], []);
  ctx.config.artChannelId = null;
  const r = await cleanupChristmasTree(ctx);
  assert.equal(r.deleted, 0);
  assert.ok(!('christmasTree' in ctx.store.data));
});
