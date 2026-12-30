'use strict';
const test = require('node:test');
const assert = require('node:assert');
const gg = require('../src/goldengator');
const { buildCommands } = require('../src/deploy-commands');
const panelpost = require('../src/panelpost');

const member = (id, username, display, roles) => ({ id, displayName: display,
  user: { id, username, bot: false },
  roles: { cache: new Map(roles.map((n, i) => [String(i), { name: n }])) } });
const guild = () => { const ms = [
  member('1', 'lucky', 'Lucky', ['🐊 Goldjaw']),
  member('2', 'dillon', 'Dillon', ['👑 King ・ King of Cypress Kush']),
  member('3', 'kb', 'KB', ['🎀 Gator with a Bow']),
  member('4', 'aria', 'Aria', ['👸 Queen ・ Queen of Voodoo Bloom']),
  member('5', 'nobody', 'Nobody', ['Verified']),
]; return { members: { fetch: async () => new Map(ms.map(m => [m.id, m])),
  cache: new Map(ms.map(m => [m.id, m])) } }; };
const ctx = () => ({ store: { data: {}, save() {} }, config: { throneChannelId: 'T' },
  client: { user: { id: 'BOT' } }, isAdmin: true });

test('/goldengator registered admin, 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 94); // 91 + /showcasebumprewards
  const c = cmds.find(x => x.name === 'goldengator');
  assert.ok(c); assert.deepEqual(c.options.map(o => o.name), ['panel', 'results']);
});
test('groups by exact role names incl emoji variants', async () => {
  assert.deepEqual((await gg.groupMembers(guild(), 'men')).map(m => m.username), ['dillon', 'lucky']);
  assert.deepEqual((await gg.groupMembers(guild(), 'women')).map(m => m.username), ['aria', 'kb']);
});
test('search /lu matches username', () => {
  const list = [{ id: '1', username: 'lucky', display: 'Lucky' }, { id: '2', username: 'dillon', display: 'Dillon' }];
  assert.deepEqual(gg.filterMembers(list, '/lu').map(m => m.id), ['1']);
});
test('payloads valid, panel has plaques + MEN/WOMEN buttons', () => {
  for (const p of [gg.frontPayload(), gg.flyerPayload(), gg.panelPayload()])
    assert.deepEqual(panelpost.validatePayload(p), []);
  const p = gg.panelPayload();
  assert.equal(p.embeds.length, 5); assert.equal(p.files.length, 5);
  const ids = panelpost.collectCustomIds(p);
  assert.deepEqual(ids, ['gg:group:men', 'gg:group:women']);
});
test('vote flow saves by account ID, latest replaces, confirmation text', async () => {
  const c = ctx(); const g = guild();
  const ix = (customId, extra = {}) => ({ customId, user: { id: 'V1' }, guild: g,
    isButton: () => true, isModalSubmit: () => false,
    reply: async (p) => { ix.last = p; }, update: async (p) => { ix.last = p; }, ...extra });
  await gg.handleComponent(c, ix('gg:group:men'));
  await gg.handleComponent(c, ix('gg:category', { values: ['best-aux'] }));
  await gg.handleComponent(c, ix('gg:candidate', { values: ['1'] }));
  await gg.handleComponent(c, ix('gg:cast'));
  assert.equal(c.store.data.goldenGator.votes['best-aux'].V1, '1');
  assert.match(ix.last.embeds[0].data.description, /Your vote for @lucky for Best Aux is in\./);
  await gg.handleComponent(c, ix('gg:candidate', { values: ['2'] }));
  await gg.handleComponent(c, ix('gg:cast'));
  assert.equal(c.store.data.goldenGator.votes['best-aux'].V1, '2');
  assert.match(gg.resultsText(c), /Best Aux.*1 votes/s);
});
test('panel posts front, flyer, panel once; rerun edits, no dupes', async () => {
  const c = ctx(); const sent = [];
  const channel = { id: 'T', messages: { fetchPinned: async () => new Map(),
      fetch: async () => new Map(sent.map(m => [m.id, m])) },
    send: async (p) => { const m = { id: String(sent.length + 1), author: { id: 'BOT' },
      embeds: p.embeds.map(e => ({ title: e.data.title })), pin: async () => {},
      edit: async (np) => { m.embeds = np.embeds.map(e => ({ title: e.data.title })); },
      delete: async () => { sent.splice(sent.indexOf(m), 1); } };
      sent.push(m); return m; } };
  const g = { ...guild(), channels: { fetch: async () => channel, cache: new Map([['T', channel]]) } };
  const ix = { guild: g, user: { id: 'A' }, options: { getSubcommand: () => 'panel' },
    reply: async (p) => { ix.last = p; } };
  await gg.handleCommand(c, ix);
  assert.equal(sent.length, 3);
  assert.match(sent[0].embeds[0].title, /Swamp Chronicle/);
  assert.match(sent[1].embeds[0].title, /Golden Gator Awards/);
  assert.match(sent[2].embeds[0].title, /Ballot Box/);
  await gg.handleCommand(c, ix);
  assert.equal(sent.length, 3);
});
test('auto-post croc-throne set once, scan-dedupe, no edits on rerun', async () => {
  const msgs = []; const sent = [];
  const channel = { id: 'T', messages: {
      fetchPinned: async () => new Map(msgs.filter(m => m.pinned).map(m => [m.id, m])),
      fetch: async () => new Map(msgs.map(m => [m.id, m])) },
    async send(p) { sent.push(p);
      const msg = { id: `m${sent.length}`, author: { id: 'BOT' }, pinned: false,
        embeds: p.embeds.map(e => ({ title: e.data.title })),
        async pin() { this.pinned = true; }, async edit() { this.edited = true; },
        async delete() { this.deleted = true; } };
      msgs.push(msg); return msg; } };
  const g = { channels: { fetch: async () => channel, cache: new Map([['T', channel]]) } };
  const c = ctx();
  c.config.guildId = 'g1';
  c.client.guilds = { cache: Object.assign(new Map([['g1', g]]), { first: () => g }), fetch: async () => g };
  const r1 = await gg.autoPost(c);
  assert.equal(r1.complete, true);
  assert.deepEqual(r1.posted, ['front', 'flyer', 'panel']);
  assert.equal(sent.length, 3);
  assert.match(sent[0].embeds[0].data.title, /Swamp Chronicle/);
  assert.match(sent[1].embeds[0].data.title, /Golden Gator Awards/);
  assert.match(sent[2].embeds[0].data.title, /Ballot Box/);
  assert.equal(msgs[2].pinned, true);
  const r2 = await gg.autoPost(c);
  assert.equal(r2.complete, true); assert.deepEqual(r2.posted, []);
  assert.equal(sent.length, 3); // no duplicates, no spam
  assert.ok(msgs.every(m => !m.edited && !m.deleted));
});
