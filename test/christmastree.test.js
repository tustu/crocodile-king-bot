'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const tree = require('../src/christmastree');
const panelPost = require('../src/panelpost');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx(artChannelId = 'art1') {
  return { store: { data: {}, save() {} }, config: { artChannelId },
    isAdmin: true, isMod: true };
}
function fakeGuild() {
  const sent = [];
  const msg = { id: 'm1', pinned: false,
    pin: async () => { msg.pinned = true; },
    edit: async (p) => { msg.edits = (msg.edits || 0) + 1; msg.lastPayload = p; return msg; } };
  const channel = { id: 'art1', send: async (p) => { sent.push(p); return msg; },
    messages: { fetch: async () => msg } };
  return { guild: { channels: { fetch: async () => channel, cache: new Map() } },
    sent, msg, channel };
}
function fakeIx(sub, guild, user = { id: 'u1', username: 'Raven' }) {
  const replies = [];
  return { options: { getSubcommand: () => sub }, guild, user, replies,
    reply: async (p) => { replies.push(p); return p; },
    deferReply: async () => {}, editReply: async (p) => { replies.push(p); return p; } };
}

test('/start tree|newtree registered, 81 commands total', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 81);
  const start = cmds.find(c => c.name === 'start');
  assert.deepEqual(start.options.map(o => o.name), ['tree', 'newtree']);
  assert.ok(start.default_member_permissions); // admin/mod only
});

test('7 exact decorations + tree art on disk, 12 hooks', () => {
  assert.equal(tree.DECORATIONS.length, 7);
  assert.equal(tree.HOOKS.length, 12);
  for (const f of ['tree.jpg', ...tree.DECORATIONS.map(d => d.file)]) {
    const p = path.join(__dirname, '..', 'assets', 'christmas', f);
    assert.ok(fs.statSync(p).size > 100000, f);
  }
  assert.deepEqual(tree.DECORATIONS.map(d => d.id),
    ['gator', 'frog-picker', 'firefly-lantern', 'glowshrooms', 'moonshine-jug', 'rabbit', 'snowy-heron']);
});

test('claim: next hook, once per member per day, full refused', () => {
  const t = tree.newTreeState(1, 'art1');
  const r = tree.claimPick(t, { userId: 'u1', username: 'Raven', decoration: 'gator', date: '2026-12-18' });
  assert.equal(r.ok, true); assert.equal(r.index, 0);
  const again = tree.claimPick(t, { userId: 'u1', username: 'Raven', decoration: 'rabbit', date: '2026-12-18' });
  assert.equal(again.ok, false); assert.equal(again.reason, 'already-today');
  const tomorrow = tree.claimPick(t, { userId: 'u1', username: 'Raven', decoration: 'rabbit', date: '2026-12-19' });
  assert.equal(tomorrow.ok, true); assert.equal(tomorrow.index, 1);
  for (let i = 2; i < 12; i++)
    assert.equal(tree.claimPick(t, { userId: 'u' + i, username: 'M' + i, decoration: 'gator', date: '2026-12-18' }).ok, true);
  assert.equal(tree.isFull(t), true);
  assert.equal(tree.claimPick(t, { userId: 'late', username: 'Late', decoration: 'gator', date: '2026-12-20' }).reason, 'full');
});

test('payload: 7 choice buttons + view, unique ids, disabled when full', async () => {
  const t = tree.newTreeState(1, 'art1');
  const p = await tree.treePayload(t);
  assert.deepEqual(panelPost.validatePayload(p), []);
  const ids = panelPost.collectCustomIds(p);
  assert.equal(ids.length, 8);
  assert.ok(ids.includes('ctree:view'));
  for (const d of tree.DECORATIONS) assert.ok(ids.includes(`ctree:pick:${d.id}`));
  assert.match(p.embeds[0].data.description, /0 of 12/);
  t.spots = t.spots.map((_, i) => ({ userId: 'u' + i, username: 'M' + i, decoration: 'gator', date: '2026-12-18' }));
  const full = await tree.treePayload(t);
  assert.match(full.embeds[0].data.description, /tree full/);
  const btns = full.components.flatMap(r => r.components);
  assert.ok(btns.filter(b => b.data.custom_id.startsWith('ctree:pick:')).every(b => b.data.disabled));
  assert.match(full.embeds[0].data.footer.text, /M0/);
});

test('gallery + confirm carry exact decoration art, ephemeral', () => {
  const g = tree.galleryPayload();
  assert.equal(g.ephemeral, true);
  assert.equal(g.files.length, 7); assert.equal(g.embeds.length, 7);
  const t = tree.newTreeState(1, 'art1');
  tree.claimPick(t, { userId: 'u1', username: 'Raven', decoration: 'snowy-heron', date: '2026-12-18' });
  const c = tree.confirmPayload(tree.decorationById('snowy-heron'), t, 0);
  assert.equal(c.ephemeral, true);
  assert.match(c.content, /Snowy Heron/);
  assert.equal(c.files[0].name, 'snowy-heron.jpg');
});

test('/start tree pins only in art channel; re-run refreshes, no duplicate', async () => {
  const ctx = fakeCtx(); const { guild, sent, msg } = fakeGuild();
  await tree.handleStartCommand(ctx, fakeIx('tree', guild));
  assert.equal(sent.length, 1); assert.equal(msg.pinned, true);
  assert.equal(ctx.store.data.christmasTree.channelId, 'art1');
  assert.equal(ctx.store.data.christmasTree.messageId, 'm1');
  const ix2 = fakeIx('tree', guild);
  await tree.handleStartCommand(ctx, ix2);
  assert.equal(sent.length, 1); // edited in place
  assert.equal(msg.edits, 1);
  assert.match(ix2.replies[0].content, /already pinned/);
});

test('unset art channel: ephemeral, posts nowhere; non-admin refused', async () => {
  const ctx = fakeCtx(null); const { guild, sent } = fakeGuild();
  const ix = fakeIx('tree', guild);
  await tree.handleStartCommand(ctx, ix);
  assert.equal(sent.length, 0);
  assert.match(ix.replies[0].content, /No Swamp Art channel/);
  const ctx2 = fakeCtx(); ctx2.isAdmin = false; ctx2.isMod = false;
  const ix2 = fakeIx('tree', guild);
  await tree.handleStartCommand(ctx2, ix2);
  assert.equal(sent.length, 0);
  assert.match(ix2.replies[0].content, /Admins only/);
});

test('pick button hangs ornament, edits pinned, once-a-day enforced', async () => {
  const ctx = fakeCtx(); const { guild, msg } = fakeGuild();
  await tree.handleStartCommand(ctx, fakeIx('tree', guild));
  const ix = fakeIx(null, guild); ix.customId = 'ctree:pick:gator';
  await tree.handleTreeComponent(ctx, ix);
  assert.equal(tree.filledCount(ctx.store.data.christmasTree), 1);
  assert.equal(msg.edits, 1);
  assert.match(ix.replies[0].content, /Gator/);
  const ix2 = fakeIx(null, guild); ix2.customId = 'ctree:pick:rabbit';
  await tree.handleTreeComponent(ctx, ix2);
  assert.equal(tree.filledCount(ctx.store.data.christmasTree), 1);
  assert.match(ix2.replies[0].content, /already hung/);
});

test('/start newtree only when full; archives + pins next, picks carry', async () => {
  const ctx = fakeCtx(); const { guild, sent } = fakeGuild();
  await tree.handleStartCommand(ctx, fakeIx('tree', guild));
  const early = fakeIx('newtree', guild);
  await tree.handleStartCommand(ctx, early);
  assert.match(early.replies[0].content, /not full yet/);
  assert.equal(ctx.store.data.christmasTree.number, 1);
  const t = ctx.store.data.christmasTree;
  for (let i = 0; i < 12; i++)
    tree.claimPick(t, { userId: 'u' + i, username: 'M' + i, decoration: 'gator', date: '2026-12-18' });
  const ix = fakeIx('newtree', guild);
  await tree.handleStartCommand(ctx, ix);
  assert.equal(ctx.store.data.christmasTrees.length, 1);
  assert.equal(ctx.store.data.christmasTrees[0].number, 1);
  assert.equal(ctx.store.data.christmasTree.number, 2);
  assert.equal(tree.filledCount(ctx.store.data.christmasTree), 0);
  assert.equal(sent.length, 2); // new tree posted + pinned
  // same-day pick still blocked on the new tree
  const r = tree.claimPick(ctx.store.data.christmasTree,
    { userId: 'u0', username: 'M0', decoration: 'rabbit', date: '2026-12-18' });
  assert.equal(r.reason, 'already-today');
});

test('renderTree produces a PNG with ornaments hung', async () => {
  const t = tree.newTreeState(1, 'art1');
  tree.claimPick(t, { userId: 'u1', username: 'Raven', decoration: 'gator', date: '2026-12-18' });
  const buf = await tree.renderTree(t, { size: 512 });
  assert.equal(buf.slice(1, 4).toString(), 'PNG');
  assert.ok(buf.length > 50000);
  assert.match(tree.halifaxDate(new Date('2026-12-18T12:00:00Z')), /^2026-12-18$/);
});

test('whole ornament fits inside gold circle, nothing clipped', () => {
  for (const d of tree.DECORATIONS) {
    assert.ok(Array.isArray(d.crop) && d.crop.length === 4, d.id);
    const r = 53, f = tree.ornamentFit(d, 1024, 1024, r);
    assert.ok(f.dw <= r * 2 && f.dh <= r * 2, d.id + ' ornament box inside circle bounds');
    assert.ok(f.dw < r * 2 && f.dh < r * 2, d.id);
  }
});

test('ornament tag hangs under filled circle, small enough to fit row gap', () => {
  const size = 1024, r = size * 0.052, tag = tree.tagFit(1024, 1024, size);
  assert.ok(tag.dw <= size * 0.11 && tag.dh <= size * 0.05);
  for (const [, hy] of tree.HOOKS) {
    const bottom = hy * size + r + size * 0.012 + r + size * 0.004 + tag.dh;
    assert.ok(bottom < size * 0.83, 'tag clears the sign');
  }
  // row gap: tag bottom stays above next row circle top
  const rowGap = (0.336 - 0.180) * size;
  assert.ok(r * 2 + size * 0.016 + tag.dh < rowGap + r, 'fits between rows');
});
