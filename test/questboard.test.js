'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const qb = require('../src/questboard');
const setup = require('../src/setup');
const { buildCommands } = require('../src/deploy-commands');

function channel(id) {
  const ch = { id, sends: 0, edits: 0, pins: 0, msgs: new Map(),
    send: async () => { ch.sends++; const m = { id: `${id}-m${ch.sends}`, channelId: id,
      edit: async () => { ch.edits++; return m; }, pin: async () => { ch.pins++; } };
      ch.msgs.set(m.id, m); return m; },
    messages: { fetch: async (mid) => ch.msgs.get(mid) || null } };
  return ch;
}
function ctxWith(config = {}, extra = {}) {
  const data = { users: {}, sponsorQuests: [] };
  return { store: { data, user: (id) => (data.users[id] ||= {}), save() {} },
    config, isAdmin: true, isMod: true, dispatched: [],
    dispatch: async function (fake) { this.dispatched.push([fake.commandName, fake.options.getSubcommand()]); },
    ...extra };
}
const ix = (over = {}) => ({ guild: { channels: { cache: new Map() } }, user: { id: 'u1', username: 'u1' },
  replies: [], reply: async function (p) { this.replies.push(p); },
  isButton: () => true, isUserSelectMenu: () => false, isModalSubmit: () => false, ...over });

test('setup panel has Quests page with questChannelId pick', () => {
  const f = setup.fieldByKey('questChannelId');
  assert.equal(f.page, 'quests');
  assert.ok(setup.PANEL_PAGES.some(p => p.id === 'quests' && p.label === 'Quests'));
  const view = setup.buildPanel({ questChannelId: 'chan-q' }, 'quests');
  assert.ok(JSON.stringify(view.components.map(r => r.toJSON())).includes('setup:chan:questChannelId'));
});

test('/quest panel subcommand exists, 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 93); // 91 + /showcasebumprewards
  const quest = cmds.find(c => c.name === 'quest');
  assert.ok(quest.options.some(o => o.name === 'panel'));
});

test('panel posts+pins only in Quests channel; re-run edits in place', async () => {
  const ch = channel('chan-q'); const other = channel('chat');
  const ctx = ctxWith({ questChannelId: 'chan-q' });
  const guild = { channels: { cache: new Map([['chan-q', ch], ['chat', other]]) } };
  await qb.handleQuestPanelCommand(ctx, ix({ guild }));
  await qb.handleQuestPanelCommand(ctx, ix({ guild }));
  assert.equal(ch.sends, 1); assert.equal(ch.pins, 1); assert.equal(ch.edits, 1);
  assert.equal(other.sends, 0, 'never posts in chat channel');
});

test('panel unset = ephemeral notice, posts nowhere; non-admin refused', async () => {
  const ch = channel('chat');
  const guild = { channels: { cache: new Map([['chat', ch]]) } };
  const a = ix({ guild }); await qb.handleQuestPanelCommand(ctxWith({}), a);
  assert.match(a.replies[0].content, /Quests channel first/);
  assert.equal(a.replies[0].ephemeral, true); assert.equal(ch.sends, 0);
  const b = ix({ guild }); await qb.handleQuestPanelCommand(ctxWith({ questChannelId: 'chat' }, { isAdmin: false, isMod: false }), b);
  assert.match(b.replies[0].content, /Admins only/); assert.equal(ch.sends, 0);
});

test('board has all 13 buttons, owner quest art attached', () => {
  const p = qb.panelPayload();
  const ids = p.components.flatMap(r => r.toJSON().components.map(c => c.custom_id));
  assert.equal(ids.length, 13);
  for (const [id] of qb.ACTIONS) assert.ok(ids.includes(`questboard:${id}`), id);
  assert.ok(p.files && p.files.length >= 1, 'quest card art on board');
});

test('claim buttons dispatch existing commands, replies private', async () => {
  for (const [id, cmd, sub] of [['daily-claim', 'daily', 'claim'], ['weekly-claim', 'weekly', 'claim'],
    ['monthly-claim', 'booster', 'mysterybox'], ['streaks', 'daily', 'streak'],
    ['booster-claim', 'booster', 'claim'], ['mystery-box-claim', 'mysterybox', 'claim'],
    ['seasonal-claim', 'season', 'claim'], ['drop-claim', 'drop', 'claim'], ['quest-keys', 'prize', null]]) {
    const ctx = ctxWith({ questChannelId: 'chan-q' });
    await qb.handleQuestBoardComponent(ctx, ix({ customId: `questboard:${id}` }));
    assert.deepEqual(ctx.dispatched, [[cmd, sub]], id);
  }
});

test('daily/side submenus ephemeral with cards; sub-buttons dispatch', async () => {
  const ctx = ctxWith({});
  const a = ix({ customId: 'questboard:daily-quests' });
  await qb.handleQuestBoardComponent(ctx, a);
  assert.equal(a.replies[0].ephemeral, true);
  assert.ok(a.replies[0].files.length >= 1);
  await qb.handleQuestBoardComponent(ctx, ix({ customId: 'questboard:sub:sidequest:claim' }));
  assert.deepEqual(ctx.dispatched, [['sidequest', 'claim']]);
});

test('sponsor button shows live sponsor quest privately, none = quiet notice', async () => {
  const ctx = ctxWith({});
  const a = ix({ customId: 'questboard:sponsor-quests' });
  await qb.handleQuestBoardComponent(ctx, a);
  assert.match(a.replies[0].content, /No sponsored quest/);
  ctx.store.data.sponsorQuests.push({ title: 'Big Hunt', sponsor: 'Acme', description: 'Do it', rewardXp: 100, rewardBucks: 25, active: true });
  const b = ix({ customId: 'questboard:sponsor-quests' });
  await qb.handleQuestBoardComponent(ctx, b);
  assert.match(b.replies[0].content, /Big Hunt/);
  assert.equal(b.replies[0].ephemeral, true);
});

test('give XP staff-only; member refused, staff gets picker', async () => {
  const member = ix({ customId: 'questboard:give-xp' });
  await qb.handleQuestBoardComponent(ctxWith({}, { isAdmin: false, isMod: false }), member);
  assert.match(member.replies[0].content, /staff only/);
  const staff = ix({ customId: 'questboard:give-xp' });
  await qb.handleQuestBoardComponent(ctxWith({}), staff);
  assert.match(staff.replies[0].content, /Give Member XP/);
  assert.equal(staff.replies[0].ephemeral, true);
});

test('fakeCommand forces ephemeral and carries options', async () => {
  const a = ix({});
  const fake = qb.fakeCommand(a, 'givexp', null, { member: { id: 't1' }, amount: 50 });
  assert.equal(fake.isChatInputCommand(), true);
  assert.equal(fake.options.getInteger('amount'), 50);
  await fake.reply('hello');
  assert.equal(a.replies[0].ephemeral, true);
});
