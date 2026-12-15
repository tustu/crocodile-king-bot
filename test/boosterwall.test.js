const test = require('node:test');
const assert = require('node:assert');
const bw = require('../src/boosterwall');

test('boosterwall: 8 plaque designs render with username', async () => {
  for (let s = 1; s <= 8; s++) {
    const buf = await bw.renderPlaque('MommaKB444', s);
    assert.ok(buf.length > 10000, `plaque ${s} rendered`);
    assert.equal(buf.slice(1, 4).toString(), 'PNG');
  }
});
test('boosterwall: sync posts only in set channel, removes ended boosters', async () => {
  const sent = [];
  const channel = { id: 'wall1', messages: { fetch: async () => null, delete: async () => {} },
    send: async (m) => { const msg = { id: 'm' + sent.length, edit: async () => {} }; sent.push(m); return msg; } };
  const member = (id, name, boost) => ({ id, user: { id, username: name, bot: false }, premiumSince: boost ? new Date() : null });
  const guild = { members: { fetch: async () => {}, cache: new Map([['u1', member('u1', 'Aria', true)], ['u2', member('u2', 'Bob', false)]]) },
    channels: { cache: new Map([['wall1', channel]]), fetch: async () => channel } };
  const ctx = { store: { data: {}, save() {} }, isBooster: (m) => !!m.premiumSince };
  // unset channel: sends nowhere
  let r = await bw.syncWall(ctx, guild);
  assert.equal(r.ok, false); assert.equal(sent.length, 0);
  bw.stateOf(ctx).channelId = 'wall1';
  r = await bw.syncWall(ctx, guild);
  assert.equal(r.total, 1); assert.equal(sent.length, 2); // header + 1 plaque
  guild.members.cache.get('u1').premiumSince = null;
  r = await bw.syncWall(ctx, guild);
  assert.equal(r.removed, 1); assert.equal(r.total, 0);
});
