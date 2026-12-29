'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rb = require('../src/rewardsboard');
const panelPost = require('../src/panelpost');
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
  const data = { users: {} };
  return { store: { data, user: (id) => (data.users[id] ||= {}), save() {} },
    config, isAdmin: true, isMod: true, dispatched: [],
    dispatch: async function (fake) { this.dispatched.push([fake.commandName, fake.options.getSubcommand(),
      fake.options.getString('collection'), fake.options.getString('item'),
      fake.options.getUser('user') && fake.options.getUser('user').id]); },
    ...extra };
}
const ix = (over = {}) => ({ guild: { channels: { cache: new Map() } }, user: { id: 'u1', username: 'u1' },
  replies: [], reply: async function (p) { this.replies.push(p); },
  isButton: () => true, isUserSelectMenu: () => false, isModalSubmit: () => false, ...over });

test('/rewards panel registered, 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 92); // 91 + /showcasebumprewards
  const r = cmds.find(c => c.name === 'rewards');
  assert.ok(r && r.options.some(o => o.name === 'panel'));
});

test('board: all 19 buttons, owner rewards art, payload valid', () => {
  const p = rb.panelPayload();
  const ids = p.components.flatMap(r => r.toJSON().components.map(c => c.custom_id));
  assert.equal(ids.length, 19);
  for (const [id] of rb.ACTIONS) assert.ok(ids.includes(`rewardsboard:${id}`), id);
  assert.ok(p.files && p.files.length === 1, 'rewards-and-drops art');
  assert.deepEqual(panelPost.validatePayload(p), []);
});

test('posts+pins only in rewards channel (fetch-first, cache miss); re-run edits', async () => {
  const ch = channel('chan-r'); const other = channel('chat');
  const ctx = ctxWith({ rewardsChannelId: 'chan-r' });
  const guild = { channels: { cache: new Map([['chat', other]]),
    fetch: async (id) => (id === 'chan-r' ? ch : null) } };
  await rb.handleRewardsPanelCommand(ctx, ix({ guild }));
  await rb.handleRewardsPanelCommand(ctx, ix({ guild }));
  assert.equal(ch.sends, 1); assert.equal(ch.pins, 1); assert.equal(ch.edits, 1);
  assert.equal(other.sends, 0, 'never chat fallback');
});

test('unset = ephemeral nowhere; non-admin refused; error reason surfaced', async () => {
  const ch = channel('chat');
  const guild = { channels: { cache: new Map([['chat', ch]]) } };
  const a = ix({ guild }); await rb.handleRewardsPanelCommand(ctxWith({}), a);
  assert.match(a.replies[0].content, /Rewards channel first/);
  assert.equal(a.replies[0].ephemeral, true); assert.equal(ch.sends, 0);
  const b = ix({ guild }); await rb.handleRewardsPanelCommand(ctxWith({ rewardsChannelId: 'chat' }, { isAdmin: false, isMod: false }), b);
  assert.match(b.replies[0].content, /Admins only/); assert.equal(ch.sends, 0);
  const denied = { id: 'chan-r', send: async () => { const e = new Error('Missing Permissions'); e.code = 50013; throw e; } };
  const c = ix({ guild: { channels: { cache: new Map(), fetch: async () => denied } } });
  await rb.handleRewardsPanelCommand(ctxWith({ rewardsChannelId: 'chan-r' }), c);
  assert.match(c.replies[0].content, /missing permissions/);
});

test('direct claims + every submenu ephemeral, sub-buttons dispatch existing', async () => {
  const ctx = ctxWith({});
  await rb.handleRewardsBoardComponent(ctx, ix({ customId: 'rewardsboard:daily-claim' }));
  await rb.handleRewardsBoardComponent(ctx, ix({ customId: 'rewardsboard:weekly-claim' }));
  assert.deepEqual(ctx.dispatched.map(d => d.slice(0, 2)), [['daily', 'claim'], ['weekly', 'claim']]);
  for (const id of Object.keys(rb.SUBMENUS)) {
    const a = ix({ customId: `rewardsboard:${id}` });
    await rb.handleRewardsBoardComponent(ctxWith({}), a);
    assert.equal(a.replies[0].ephemeral, true, id);
    assert.ok(a.replies[0].components.length >= 1, id);
  }
  for (const [id, subs] of Object.entries(rb.SUBMENUS))
    for (const [cmd, sub] of subs) {
      const c2 = ctxWith({});
      await rb.handleRewardsBoardComponent(c2, ix({ customId: `rewardsboard:sub:${cmd}:${sub}` }));
      assert.deepEqual(c2.dispatched[0].slice(0, 2), [cmd, sub], `${id} ${cmd} ${sub}`);
    }
});

test('carousel picker dispatches collection opt; gift/trade/wishlist flows', async () => {
  const ctx = ctxWith({});
  const a = ix({ customId: 'rewardsboard:carousel' });
  await rb.handleRewardsBoardComponent(ctx, a);
  assert.equal(a.replies[0].ephemeral, true);
  await rb.handleRewardsBoardComponent(ctx, ix({ customId: 'rewardsboard:carousel:queens' }));
  assert.deepEqual(ctx.dispatched[0].slice(0, 3), ['carousel', 'open', 'queens']);

  const g = ix({ customId: 'rewardsboard:gift' });
  await rb.handleRewardsBoardComponent(ctxWith({}), g);
  assert.match(g.replies[0].content, /Gift/); assert.equal(g.replies[0].ephemeral, true);

  const modal = (customId, item) => ix({ customId, isButton: () => false, isModalSubmit: () => true,
    fields: { getTextInputValue: () => item },
    guild: { channels: { cache: new Map() }, members: { fetch: async (id) => ({ user: { id, username: id } }) } } });
  const c2 = ctxWith({});
  await rb.handleRewardsBoardComponent(c2, modal('rewardsboard:gift:u9', 'queen:kb'));
  await rb.handleRewardsBoardComponent(c2, modal('rewardsboard:trade-offer:u8', 'doll:nyx'));
  await rb.handleRewardsBoardComponent(c2, modal('rewardsboard:wishlist-add', 'king:lucky'));
  assert.deepEqual(c2.dispatched, [['gift', 'card', null, 'queen:kb', 'u9'],
    ['trade', 'offer', null, 'doll:nyx', 'u8'], ['wishlist', 'add', null, 'king:lucky', null]]);
});
