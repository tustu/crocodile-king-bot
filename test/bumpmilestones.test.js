'use strict';
const test = require('node:test'); const assert = require('node:assert');
const bm = require('../src/bumpmilestones');
function ctx(sent) {
  const data = { users: {} };
  return { data, config: { rewardsChannelId: 'womens', bumpRewardsChannelId: 'rew', kingChannelId: 'throne', rewardRoleIds: { 'vip-access': 'vip1' }, guildId: 'g' },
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
test('/showcasebumprewards registered, 94 commands, staff-gated', async () => {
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
test('panel: 🏅 Bump rewards pick is its own setting, saves without touching other config', () => {
  const setup = require('../src/setup');
  const f = setup.fieldByKey('bumpRewardsChannelId');
  assert.ok(f && f.kind === 'channel' && f.optional);
  assert.match(f.label, /🏅 Bump rewards channel/);
  assert.equal(f.page, 'rewards', 'bump pick sits ON the Rewards channels page (Page 7)');
  assert.equal(setup.blankHomeConfig().bumpRewardsChannelId, null);
  assert.ok(!setup.missingFields(setup.blankHomeConfig()).some(m => /Bump rewards/.test(m)), 'optional: never nags as missing');
  const before = setup.mergeHomeConfig(null, { rewardsChannelId: 'rew', countingChannelId: 'cnt', welcomeChannelId: 'wel' });
  const parsed = setup.parseSetupCustomId('setup:chan:bumpRewardsChannelId');
  assert.deepEqual(parsed, { type: 'pick', kind: 'channel', key: 'bumpRewardsChannelId' });
  const after = setup.mergeHomeConfig(before, setup.patchForPick(parsed, 'medal-rewards'));
  assert.equal(after.bumpRewardsChannelId, 'medal-rewards');
  assert.equal(after.rewardsChannelId, 'rew', 'existing rewards pick + saved value untouched');
  assert.equal(after.countingChannelId, 'cnt'); assert.equal(after.welcomeChannelId, 'wel');
  const view = setup.buildPanel(before, f.page);
  assert.ok(view.components.length <= 5);
  const comps = JSON.stringify(view.components.map(r => r.toJSON()));
  assert.ok(comps.includes('setup:chan:bumpRewardsChannelId') && comps.includes('setup:chan:rewardsChannelId'), 'both picks on Page 7');
  assert.match(view.embeds[0].data.description, /not set — using 🏅rewards by name/);
  assert.match(setup.setupSummary(after), /🏅 Bump rewards channel.*<#medal-rewards>/);
  assert.match(setup.setupSummary(before), /🏅 Bump rewards channel:\*\* `not set — using 🏅rewards by name`/);
});
test('resolution: bump pick > 🏅rewards by name, NEVER general rewards channel', async () => {
  const sent = []; const c = ctx(sent); // rewardsChannelId='womens', bump pick='rew'
  assert.equal(bm.bumpChannelId(c), 'rew');
  const fetched = [];
  const chan = (id, name) => ({ id, name, send: async p => { sent.push([id, p]); return { id: 'm-' + id, pin: async () => {} }; },
    messages: { fetch: async () => null, fetchPinned: async () => new Map() } });
  const medal = chan('medal', '🏅rewards'), womens = chan('womens', 'womens-collection');
  c.client.channels.fetch = async id => { fetched.push(id); return id === 'medal' ? medal : id === 'womens' ? womens : chan(id, id); };
  c.client.guilds = { cache: new Map([['g', { channels: { cache: new Map([['medal', medal], ['womens', womens]]) } }]]) };
  c.config.bumpRewardsChannelId = 'medal';
  assert.equal((await bm.resolveBumpChannel(c, null)).id, 'medal', 'panel pick wins');
  c.config.bumpRewardsChannelId = null;
  assert.equal((await bm.resolveBumpChannel(c, null)).id, 'medal', 'no pick: 🏅rewards by name, not womens-collection');
  assert.ok(!fetched.includes('womens'), 'general rewards channel never even fetched');
  // claim card also lands only in 🏅rewards
  for (let i = 1; i <= 10; i++) await bm.recordBump(c, bumpMsg('cb' + i, 'u7'));
  assert.equal(sent.length, 1); assert.equal(sent[0][0], 'medal');
  // no pick + no 🏅rewards channel: posts NOWHERE though rewardsChannelId is set
  c.client.guilds = { cache: new Map([['g', { channels: { cache: new Map([['womens', womens]]) } }]]) };
  assert.equal(await bm.resolveBumpChannel(c, null), null);
  const sentBefore = sent.length;
  for (let i = 1; i <= 10; i++) await bm.recordBump(c, bumpMsg('nb' + i, 'u8'));
  assert.equal(sent.length, sentBefore, 'claim card posted nowhere');
  assert.equal((bm.state(c).milestones.u8 || {})[10], undefined, 'unstamped, retries later');
  const r = await bm.ensureShowcase(c, null, true);
  assert.equal(r.ok, false); assert.equal(sent.length, sentBefore, 'showcase posted nowhere');
});
test('misplaced showcase record abandoned WITHOUT touching womens-collection, reposted once in 🏅rewards', async () => {
  const sent = []; const c = ctx(sent);
  c.config.bumpRewardsChannelId = null; // resolve 🏅rewards by name
  let deleted = 0;
  const misplaced = { id: 'bad1', pinned: true, author: { id: 'bot' },
    embeds: [{ title: '🏅 THE SWAMP — Bump Rewards Showcase' }],
    delete: async () => { deleted++; }, edit: async () => misplaced };
  const bystander = { id: 'keep1', pinned: true, author: { id: 'someone' },
    embeds: [{ title: '🏅 THE SWAMP — Bump Rewards Showcase' }],
    delete: async () => { throw new Error('must never delete'); } };
  const goodMsg = { id: 'good1', pinned: false, author: { id: 'bot' }, embeds: [],
    pin: async () => { goodMsg.pinned = true; }, edit: async () => goodMsg };
  const medal = { id: 'medal', name: '🏅rewards',
    send: async p => { sent.push(p); return goodMsg; },
    messages: { fetch: async () => null, fetchPinned: async () => new Map() } };
  const womens = { id: 'womens', name: 'womens-collection',
    send: async p => { sent.push(['WOMENS', p]); return bystander; },
    messages: { fetch: async id => (id === 'bad1' ? misplaced : id === 'keep1' ? bystander : null),
      fetchPinned: async () => new Map([['bad1', misplaced], ['keep1', bystander]]) } };
  const fetchedIds = [];
  c.client.channels.fetch = async id => { fetchedIds.push(id); return id === 'medal' ? medal : id === 'womens' ? womens : null; };
  c.client.guilds = { cache: new Map([['g', { channels: { cache: new Map([['medal', medal], ['womens', womens]]) } }]]) };
  bm.state(c).showcase = { channelId: 'womens', messageId: 'bad1' };
  const r = await bm.ensureShowcase(c, null, true);
  assert.equal(r.ok, true); assert.equal(r.channelId, 'medal');
  assert.equal(deleted, 0, 'nothing deleted — womens-collection untouched');
  assert.ok(!fetchedIds.includes('womens'), 'womens-collection never even fetched');
  assert.equal(sent.length, 1, 'exactly one showcase posted, in 🏅rewards');
  assert.deepEqual(bm.state(c).showcase, { channelId: 'medal', messageId: 'good1' });
});
test('showcase adoption: existing pin adopted+edited, never duplicated, record repaired', async () => {
  const sent = []; const c = ctx(sent);
  const edits = [];
  const pin = { id: 'pin1', pinned: true, author: { id: 'bot' },
    embeds: [{ title: '🏅 THE SWAMP — Bump Rewards Showcase' }],
    pin: async () => {}, edit: async p => { edits.push(p); return pin; } };
  const other = { id: 'other1', pinned: false, author: { id: 'someone' },
    embeds: [{ title: '🏅 THE SWAMP — Bump Rewards Showcase' }], edit: async () => other };
  c.client.channels.fetch = async () => ({ id: 'rew',
    send: async p => { sent.push(p); return { id: 'new', pin: async () => {} }; },
    messages: { fetch: async () => { throw new Error('Unknown Message'); },
      fetchPinned: async () => new Map([['pin1', pin]]) } });
  // record missing entirely (books wiped): refresh adopts the pin, posts nothing
  const r1 = await bm.refreshShowcase(c);
  assert.equal(r1.ok, true); assert.equal(sent.length, 0); assert.equal(edits.length, 1);
  assert.deepEqual(bm.state(c).showcase, { channelId: 'rew', messageId: 'pin1' });
  // stale record pointing at a deleted message: scan adopts, still no duplicate
  bm.state(c).showcase = { channelId: 'rew', messageId: 'gone' };
  c.client.channels.fetch = async () => ({ id: 'rew',
    send: async p => { sent.push(p); return { id: 'new', pin: async () => {} }; },
    messages: { fetch: async arg => (arg && arg.limit ? new Map([['other1', other], ['pin1', pin]]) : null),
      fetchPinned: async () => new Map() } });
  const r2 = await bm.ensureShowcase(c, null, true);
  assert.equal(r2.ok, true); assert.equal(r2.messageId, 'pin1');
  assert.equal(sent.length, 0, 'no duplicate post'); assert.equal(edits.length, 2);
});
test('diagnostics: send 403 and unreachable pick recorded in books, claim unstamp retries', async () => {
  const sent = []; const c = ctx(sent);
  const denied = Object.assign(new Error('Missing Access'), { code: 50001 });
  c.client.channels.fetch = async () => { throw denied; };
  c.client.guilds = { cache: new Map([['g', { id: 'g', channels: { cache: new Map() } }]]) };
  const r = await bm.ensureShowcase(c, null, true);
  assert.equal(r.ok, false); assert.equal(r.stage, 'resolve');
  assert.equal(bm.state(c).showcaseError.stage, 'resolve');
  assert.equal(bm.state(c).showcaseError.pick, 'rew');
  assert.ok(bm.state(c).showcaseError.errors.some(e => e.code === 50001));
  // channel resolves but send denied: stage=send, code recorded
  const medal = { id: 'rew', name: '🏅rewards', send: async () => { throw denied; },
    messages: { fetch: async () => null, fetchPinned: async () => new Map() } };
  c.client.guilds = { cache: new Map([['g', { id: 'g', channels: { cache: new Map([['rew', medal]]) } }]]) };
  const r2 = await bm.ensureShowcase(c, null, true);
  assert.equal(r2.ok, false); assert.equal(r2.stage, 'send');
  assert.equal(bm.state(c).showcaseError.error.code, 50001);
  // claim card send denied: unstamped so sweep can retry
  for (let i = 1; i <= 10; i++) await bm.recordBump(c, bumpMsg('dx' + i, 'u9'));
  assert.equal((bm.state(c).milestones.u9 || {})[10], undefined);
  assert.equal(bm.state(c).showcaseError.stage, 'claim-send');
});
