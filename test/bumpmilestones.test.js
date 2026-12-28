'use strict';
const test = require('node:test'); const assert = require('node:assert');
const bm = require('../src/bumpmilestones');
function ctx(sent) {
  const data = { users: {} };
  return { data, config: { rewardsChannelId: 'rew', kingChannelId: 'throne', rewardRoleIds: { 'vip-access': 'vip1' }, guildId: 'g' },
    store: { data, save() {}, user(id) { return data.users[id] ||= { userId: id, frames: [] }; } },
    bucksBridge: { paid: [], async adjust(rec, amt) { this.paid.push([rec.userId, amt]); } },
    client: { user: { id: 'bot' }, channels: { fetch: async () => ({ send: async p => { sent.push(p); return { id: 'm' + sent.length, pin: async () => {} }; },
      messages: { fetchPinned: async () => new Map(), fetch: async () => new Map() } }) } } };
}
const bumpMsg = (id, uid) => ({ id, author: { id: '302050872383242240' }, content: 'Bump done!', embeds: [], interactionMetadata: { user: { id: uid } } });
test('counts bumps, dedupes message, claim card at 10 only once', async () => {
  const sent = []; const c = ctx(sent);
  for (let i = 1; i <= 10; i++) await bm.recordBump(c, bumpMsg('b' + i, 'u1'));
  await bm.recordBump(c, bumpMsg('b10', 'u1'));
  assert.equal(bm.state(c).counts.u1, 10); assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].allowedMentions, { users: ['u1'] });
  assert.equal(sent[0].components[0].components[0].data.custom_id, 'bump:claim:u1:10');
  await bm.sweep(c); assert.equal(sent.length, 1);
});
test('only earner claims, once, pays exact bucks + owed recorded', async () => {
  const sent = []; const c = ctx(sent); const s = bm.state(c);
  s.counts.u1 = 25; s.milestones.u1 = { 25: { postedAt: 1, messageId: 'x', claimedAt: null } };
  const replies = [];
  const ix = uid => ({ user: { id: uid }, customId: 'bump:claim:u1:25', guild: null, member: null,
    reply: async p => replies.push(p), message: { edit: async () => {} } });
  await bm.handleComponent(c, ix('u2')); assert.match(replies[0].content, /only they can claim/);
  await bm.handleComponent(c, ix('u1'));
  assert.deepEqual(c.bucksBridge.paid, [['u1', 15000]]);
  assert.match(replies[1].content, /Bump Crate/); assert.ok(c.data.users.u1.frames.includes('bump-frame'));
  await bm.handleComponent(c, ix('u1')); assert.equal(c.bucksBridge.paid.length, 1);
});
test('milestone rewards exact flyer amounts', () => {
  assert.deepEqual(bm.MILESTONES.map(m => [m.at, m.title, m.bucks]),
    [[10, 'Bayou Rookie', 5000], [25, 'Voodoo Vanguard', 15000], [50, 'Royal Bumper', 25000], [100, 'Legend of the Swamp', 50000]]);
  assert.equal(bm.nextMilestone(9).at, 10); assert.equal(bm.nextMilestone(100), null);
});
test('flyer posts once', async () => {
  const sent = []; const c = ctx(sent);
  assert.equal((await bm.autoPost(c)).complete, true);
  assert.equal((await bm.autoPost(c)).complete, true); assert.equal(sent.length, 1);
});
