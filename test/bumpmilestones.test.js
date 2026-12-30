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
test('showcase payload: honest empty state, milestone table, no pings', () => {
  const c = ctx([]);
  const p = bm.showcasePayload(c);
  assert.deepEqual(p.allowedMentions, { parse: [] });
  const e = p.embeds[0].data;
  assert.match(e.title, /Bump Rewards Showcase/);
  assert.match(e.description, /10 bumps — Bayou Rookie\*\*: 5,000 Swamp Bucks/);
  assert.match(e.description, /100 bumps — Legend of the Swamp\*\*: 50,000 Swamp Bucks/);
  assert.match(e.fields[0].value, /No bump rewards given yet/);
});
test('showcase payload lists already-given claimed + awaiting, with totals', () => {
  const c = ctx([]); const s = bm.state(c);
  s.milestones.u1 = { 10: { postedAt: 1000, messageId: 'a', claimedAt: Date.UTC(2026, 11, 28) } };
  s.milestones.u2 = { 25: { postedAt: 2000, messageId: 'b', claimedAt: null } };
  const e = bm.showcasePayload(c).embeds[0].data;
  assert.match(e.description, /1 claimed · 1 awaiting claim/);
  assert.match(e.fields[0].name, /Claimed \(1\)/);
  assert.match(e.fields[0].value, /<@u1> — \*\*10 bumps · Bayou Rookie\*\*: 5,000 Swamp Bucks \+ Bumper Role, Mystery Stash \(2026-12-28\)/);
  assert.match(e.fields[1].name, /awaiting claim \(1\)/);
  assert.match(e.fields[1].value, /<@u2> — \*\*25 bumps · Voodoo Vanguard\*\*: 15,000 Swamp Bucks/);
});
test('showcase posts+pin once, refresh edits in place, never duplicates', async () => {
  const sent = []; const c = ctx(sent);
  const edits = []; let pinned = false;
  const msg = { id: 'show1', pinned: false, pin: async () => { pinned = true; msg.pinned = true; },
    edit: async p => { edits.push(p); return msg; } };
  c.client.channels.fetch = async () => ({ id: 'rew', send: async p => { sent.push(p); return msg; },
    messages: { fetch: async id => (id === 'show1' ? msg : null) } });
  assert.equal((await bm.refreshShowcase(c)).ok, false); // never creates before owner runs command
  assert.equal(sent.length, 0);
  const r1 = await bm.ensureShowcase(c, null, true);
  assert.equal(r1.ok, true); assert.equal(sent.length, 1); assert.equal(pinned, true);
  assert.deepEqual(bm.state(c).showcase, { channelId: 'rew', messageId: 'show1' });
  bm.state(c).milestones.u9 = { 10: { postedAt: 1, messageId: 'x', claimedAt: Date.now() } };
  const r2 = await bm.ensureShowcase(c, null, true); // re-run refreshes same post
  assert.equal(r2.ok, true); assert.equal(sent.length, 1); assert.equal(edits.length, 1);
  assert.match(edits[0].embeds[0].data.fields[0].value, /<@u9>/);
  assert.deepEqual(edits[0].allowedMentions, { parse: [] });
});
test('/showcasebumprewards registered, 92 commands, staff-gated', async () => {
  const { buildCommands } = require('../src/deploy-commands');
  const cmds = buildCommands();
  assert.equal(cmds.length, 94);
  const sc = cmds.find(c => c.name === 'showcasebumprewards');
  assert.ok(sc); assert.ok(sc.default_member_permissions);
  const sent = []; const c = ctx(sent); c.isMod = false;
  const replies = [];
  await bm.handleShowcaseCommand(c, { guild: null, reply: async p => replies.push(p) });
  assert.match(replies[0].content, /Staff only/); assert.equal(sent.length, 0);
});
