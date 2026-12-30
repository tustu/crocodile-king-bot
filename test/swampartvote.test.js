'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const sa = require('../src/swampartvote');
const { buildCommands } = require('../src/deploy-commands');
const panelpost = require('../src/panelpost');
const { ANNOUNCE_KEY } = require('../src/swampartchallenge');

const entryMsg = (id, authorId, username, at, extra = {}) => ({
  id, channelId: 'art1', createdTimestamp: at, content: `Piece ${id}`,
  url: `https://discord.com/channels/g/art1/${id}`,
  author: { id: authorId, username, bot: false },
  member: { displayName: username.toUpperCase() },
  attachments: new Map([['a', { url: `https://cdn/${id}.jpg`, name: `${id}.jpg`, contentType: 'image/jpeg' }]]),
  ...extra,
});
function fakeCtx(msgs = []) {
  const sent = [];
  const channel = { id: 'art1',
    messages: {
      fetchPinned: async () => new Map(),
      fetch: async (arg) => {
        if (arg && typeof arg === 'string') return msgs.find(m => m.id === arg) || null;
        return new Map(msgs.map(m => [m.id, m]));
      },
    },
    async send(p) {
      sent.push(p);
      const msg = { id: `sent${sent.length}`, author: { id: 'BOT' },
        embeds: (p.embeds || []).map(e => ({ title: e.data.title })),
        pinned: false, async pin() { this.pinned = true; },
        async edit(p2) { this.edited = p2; }, async delete() { this.deleted = true; } };
      msgs.push(msg);
      return msg;
    } };
  const guild = { id: 'g1', channels: { fetch: async () => channel, cache: new Map([['art1', channel]]) } };
  const ctx = { store: { data: { announces: { [ANNOUNCE_KEY]: { messageId: '100' } } }, save() {} },
    config: { guildId: 'g1', artChannelId: 'art1' },
    client: { user: { id: 'BOT' }, guilds: {
      cache: Object.assign(new Map([['g1', guild]]), { first: () => guild }),
      fetch: async () => guild } },
    isAdmin: true };
  return { ctx, sent, channel, msgs, guild };
}
const ix = (guild, extra = {}) => ({ guild, user: { id: 'V1' },
  reply: async (p) => { ix.last = p; }, update: async (p) => { ix.last = p; }, ...extra });

test('/swampart registered admin, 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 94); // 91 + /showcasebumprewards
  const c = cmds.find(x => x.name === 'swampart');
  assert.ok(c); assert.deepEqual(c.options.map(o => o.name), ['panel', 'results']);
});
test('prize assets exist, grouped 1st/2nd/3rd x3', () => {
  for (const place of sa.PLACES) for (const f of place.files)
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'swampart', f)), f);
});
test('entries: only member image posts in swamp-art after challenge post', () => {
  const { ctx } = fakeCtx();
  assert.equal(sa.trackMessage(ctx, entryMsg('101', 'u1', 'aria', 1000)), true);
  assert.equal(sa.trackMessage(ctx, entryMsg('99', 'u2', 'old', 900)), false); // before challenge
  assert.equal(sa.trackMessage(ctx, entryMsg('102', 'u3', 'chat', 1100, { attachments: new Map() })), false);
  assert.equal(sa.trackMessage(ctx, entryMsg('103', 'u4', 'elsewhere', 1200, { channelId: 'other' })), false);
  assert.equal(sa.trackMessage(ctx, entryMsg('104', 'BOT', 'bot', 1300,
    { author: { id: 'BOT', username: 'bot', bot: true } })), false);
  assert.deepEqual(sa.entryList(ctx).map(e => e.id), ['101']);
});
test('panel payload: ballot box + MEN/WOMEN art, prize sets, plaques, group buttons', () => {
  const { ctx } = fakeCtx();
  sa.state(ctx).panel = { channelId: 'art1', messageId: 'p1', openedAt: 0, closeAt: Date.now() + sa.WEEK_MS };
  const p = sa.panelPayload(ctx);
  assert.deepEqual(panelpost.validatePayload(p), []);
  assert.equal(p.embeds.length, 7); assert.equal(p.files.length, 7);
  assert.deepEqual(panelpost.collectCustomIds(p), ['sa:group:men', 'sa:group:women']);
  assert.equal(p.files[0].name, 'vote-panel.jpg'); // ballot box top, MEN/WOMEN side by side
  assert.match(p.embeds[0].data.description, /Votes close <t:\d+:F>/);
  assert.match(p.embeds[1].data.title, /1st place prizes/);
  assert.match(p.embeds[2].data.title, /1st place winner plaque/);
  assert.match(p.embeds[6].data.title, /3rd place winner plaque/);
  for (const f of ['ballot.jpg','men.jpg','women.jpg','vote-panel.jpg','plaque-1.jpg','plaque-2.jpg','plaque-3.jpg'])
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'swampart', f)), f);
});
test('auto-post panel once, dedupe, opens 1-week window', async () => {
  const { ctx, sent } = fakeCtx();
  const now = 2000000;
  const r1 = await sa.autoPost(ctx, now);
  assert.equal(r1.complete, true); assert.equal(r1.posted, true); assert.equal(sent.length, 1);
  assert.equal(sa.state(ctx).panel.closeAt, now + sa.WEEK_MS);
  const r2 = await sa.autoPost(ctx, now + 60000);
  assert.equal(r2.complete, true); assert.equal(r2.posted, false); assert.equal(sent.length, 1);
});
test('MEN/WOMEN buttons filter entries by author role group', async () => {
  const { ctx, guild } = fakeCtx();
  sa.state(ctx).panel = { channelId: 'art1', messageId: 'p1', openedAt: 0, closeAt: Date.now() + sa.WEEK_MS };
  const roles = (name) => ({ roles: { cache: new Map([['r', { name }]]) } });
  sa.trackMessage(ctx, entryMsg('101', 'u1', 'aria', 1000, { member: { displayName: 'ARIA', ...roles('👸 Queen') } }));
  sa.trackMessage(ctx, entryMsg('102', 'u2', 'lucky', 2000, { member: { displayName: 'LUCKY', ...roles('👑 King') } }));
  guild.members = { fetch: async () => new Map() };
  await sa.handleComponent(ctx, ix(guild, { customId: 'sa:group:women' }));
  assert.match(ix.last.embeds[0].data.description, /@aria/);
  assert.doesNotMatch(ix.last.embeds[0].data.description, /@lucky/);
  await sa.handleComponent(ctx, ix(guild, { customId: 'sa:group:men' }));
  assert.match(ix.last.embeds[0].data.description, /@lucky/);
  assert.doesNotMatch(ix.last.embeds[0].data.description, /@aria/);
});
test('panel first post persists 1-week closeAt before send, pinned, rerun edits no dupes', async () => {
  const { ctx, sent, guild } = fakeCtx([entryMsg('101', 'u1', 'aria', 1000)]);
  const now = 1000000;
  await sa.postPanel(ctx, ix(guild), now);
  const s = sa.state(ctx);
  assert.equal(s.panel.openedAt, now);
  assert.equal(s.panel.closeAt, now + sa.WEEK_MS);
  assert.equal(sent.length, 1);
  assert.equal(s.entries['101'].username, 'aria'); // scanned on panel open
  await sa.postPanel(ctx, ix(guild), now + 1000);
  assert.equal(sent.length, 1); // edited keeper
  assert.equal(s.panel.closeAt, now + sa.WEEK_MS); // window unchanged
});
test('vote flow: one vote, changeable, self-vote blocked, closed blocked', async () => {
  const { ctx, guild } = fakeCtx();
  sa.state(ctx).panel = { channelId: 'art1', messageId: 'p1', openedAt: 0, closeAt: Date.now() + sa.WEEK_MS };
  sa.trackMessage(ctx, entryMsg('101', 'u1', 'aria', 1000));
  sa.trackMessage(ctx, entryMsg('102', 'u2', 'kb', 2000));
  await sa.handleComponent(ctx, ix(guild, { customId: 'sa:vote' }));
  assert.match(ix.last.embeds[0].data.description, /ARIA.*@aria/s);
  await sa.handleComponent(ctx, ix(guild, { customId: 'sa:pick', values: ['101'] }));
  assert.equal(sa.state(ctx).votes.V1, '101');
  await sa.handleComponent(ctx, ix(guild, { customId: 'sa:pick', values: ['102'] }));
  assert.equal(sa.state(ctx).votes.V1, '102'); // changed
  await sa.handleComponent(ctx, ix(guild, { customId: 'sa:pick', values: ['101'], user: { id: 'u1' } }));
  assert.equal(sa.state(ctx).votes.u1, undefined); // self-vote blocked
  assert.match(ix.last.embeds[0].data.description, /No self-vote/);
  sa.state(ctx).panel.closeAt = Date.now() - 1;
  await sa.handleComponent(ctx, ix(guild, { customId: 'sa:pick', values: ['101'] }));
  assert.equal(sa.state(ctx).votes.V1, '102'); // closed: unchanged
});
test('tally: top3 distinct members, ties by earliest entry', () => {
  const { ctx } = fakeCtx();
  for (const [id, u, at] of [['101', 'u1', 1000], ['102', 'u1', 1100], ['103', 'u2', 1200], ['104', 'u3', 1300], ['105', 'u4', 1400]])
    sa.trackMessage(ctx, entryMsg(id, u, u, at));
  sa.state(ctx).votes = { a: '102', b: '102', c: '101', d: '101', e: '103', f: '103', g: '104', h: '105' };
  const { winners } = sa.tally(ctx);
  // u1 best entry 101 (2 votes, earliest) wins; u2 2 votes 2nd; u3/u4 tie 1 -> earliest u3 3rd
  assert.deepEqual(winners.map(w => [w.place, w.authorId, w.votes]), [[1, 'u1', 2], [2, 'u2', 2], [3, 'u3', 1]]);
});
test('close sweep announces once, pings only winners, attaches 9 prizes, stamps before send', async () => {
  const msgs = [entryMsg('101', 'u1', 'aria', 1000), entryMsg('102', 'u2', 'kb', 2000), entryMsg('103', 'u3', 'merf', 3000)];
  const { ctx, sent, channel, guild } = fakeCtx(msgs);
  const rewardSent = [];
  const rewardsChannel = { id: 'rew1', messages: { fetchPinned: async () => new Map(), fetch: async () => new Map() },
    async send(p) { rewardSent.push(p); return { id: 'plaques1' }; } };
  ctx.config.rewardsChannelId = 'rew1';
  guild.channels.fetch = async (id) => id === 'rew1' ? rewardsChannel : channel;
  const closeAt = 5000000;
  sa.state(ctx).panel = { channelId: 'art1', messageId: 'p1', openedAt: closeAt - sa.WEEK_MS, closeAt };
  sa.state(ctx).votes = { a: '101', b: '101', c: '102', d: '103' };
  let stampedBeforeSend = false;
  const origSend = channel.send.bind(channel);
  channel.send = async (p) => { stampedBeforeSend = !!sa.state(ctx).announcedAt; return origSend(p); };
  const r1 = await sa.closeSweep(ctx, closeAt + 1);
  assert.equal(r1.closed, true);
  assert.equal(stampedBeforeSend, true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].allowedMentions.users, ['u1', 'u2', 'u3']);
  assert.equal(sent[0].files.length, 9);
  assert.match(sent[0].content, /1st place: <@u1>/);
  assert.deepEqual(sa.state(ctx).winners.map(w => w.authorId), ['u1', 'u2', 'u3']);
  // plaques into rewards channel once, @handle rendered, ping only winners
  assert.equal(rewardSent.length, 1);
  assert.deepEqual(rewardSent[0].allowedMentions.users, ['u1', 'u2', 'u3']);
  assert.equal(rewardSent[0].files.length, 3);
  assert.deepEqual(rewardSent[0].files.map(f => f.name),
    ['plaque-1-aria.png', 'plaque-2-kb.png', 'plaque-3-merf.png']);
  assert.ok(rewardSent[0].files[0].attachment.length > 100000); // rendered PNG
  assert.ok(sa.state(ctx).plaquesAnnouncedAt);
  const r2 = await sa.closeSweep(ctx, closeAt + 2000);
  assert.equal(r2.closed, false);
  assert.equal(sent.length, 1); // never re-announces
  assert.equal(rewardSent.length, 1); // plaques never re-post
});
test('close sweep before closeAt does nothing; results text', async () => {
  const { ctx, sent } = fakeCtx();
  sa.state(ctx).panel = { channelId: 'art1', messageId: 'p1', openedAt: 0, closeAt: Date.now() + sa.WEEK_MS };
  assert.equal((await sa.closeSweep(ctx)).closed, false);
  assert.equal(sent.length, 0);
  assert.match(sa.resultsText(ctx), /Swamp Art Challenge/);
});
