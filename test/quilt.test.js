'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const quilt = require('../src/quilt');
const panelPost = require('../src/panelpost');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx() {
  return { store: { data: {}, save() {} }, isAdmin: true, isMod: true };
}
function pngBuffer(w, h, color) {
  const { createCanvas } = require('@napi-rs/canvas');
  const c = createCanvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 40px sans-serif'; ctx.fillText('ART', 10, 50);
  return c.toBuffer('image/png');
}
const fakeFetch = (buf) => async () => ({ ok: true, arrayBuffer: async () => buf });

test('/quilt registered with start/add/view/remove/reset, 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 92); // 91 + /showcasebumprewards
  const q = cmds.find(c => c.name === 'quilt');
  assert.deepEqual(q.options.map(o => o.name), ['start', 'add', 'view', 'remove', 'reset']);
  const add = q.options.find(o => o.name === 'add');
  assert.equal(add.options.find(o => o.name === 'image').type, 11); // attachment
  assert.equal(add.options.find(o => o.name === 'square').choices.length, 16);
  assert.ok(add.options.find(o => o.name === 'thread').choices.length >= 8);
});

test('contain-fit keeps FULL artwork inside patch (no crop)', () => {
  const wide = quilt.containFit(2000, 500, 300, 300);
  assert.equal(wide.w, 300); assert.equal(wide.h, 75); assert.equal(wide.y, 113);
  const tall = quilt.containFit(400, 1600, 300, 300);
  assert.equal(tall.h, 300); assert.equal(tall.w, 75);
  const sq = quilt.containFit(800, 800, 300, 300);
  assert.deepEqual([sq.x, sq.y, sq.w, sq.h], [0, 0, 300, 300]);
});

test('upload validation: PNG/JPG/WebP only, 8MB cap', () => {
  assert.equal(quilt.validateUpload({ contentType: 'image/png', size: 10 }), null);
  assert.equal(quilt.validateUpload({ contentType: 'image/jpeg', size: 10 }), null);
  assert.equal(quilt.validateUpload({ name: 'art.webp', size: 10 }), null);
  assert.match(quilt.validateUpload({ contentType: 'image/gif', size: 10 }), /PNG, JPG or WebP/);
  assert.match(quilt.validateUpload({ contentType: 'image/png', size: 9 * 1024 * 1024 }), /8MB/);
});

test('race: second claim on same square is refused with open list', () => {
  const q = { patches: {} };
  assert.equal(quilt.claimSquare(q, 'B2', { imageB64: 'x' }).ok, true);
  const second = quilt.claimSquare(q, 'B2', { imageB64: 'y' });
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'taken');
  assert.ok(!second.open.includes('B2'));
  assert.equal(second.open.length, 15);
  assert.equal(quilt.claimSquare(q, 'Z9', {}).ok, false);
});

test('submitPatch stitches, counts, edits same pinned message', async () => {
  const ctx = fakeCtx();
  const q = { channelId: 'c1', messageId: 'm1', number: 1, patches: {} };
  ctx.store.data.quilts = { c1: q };
  let edits = 0, sends = 0;
  const msg = { id: 'm1', edit: async (p) => { edits++; assert.equal(p.attachments.length, 0); return msg; } };
  const channel = { send: async () => { sends++; return msg; },
    messages: { fetch: async () => msg } };
  const guild = { channels: { fetch: async () => channel, cache: new Map() } };
  const att = { url: 'https://cdn/art.png', contentType: 'image/png', size: 100, name: 'art.png' };
  const r = await quilt.submitPatch(ctx, guild, q, {
    user: { id: 'u1', username: 'Raven' }, square: 'A1', thread: 'gold',
    attachment: att, fetchImpl: fakeFetch(pngBuffer(1200, 600, '#7c3aed')) });
  assert.equal(r.ok, true);
  assert.equal(quilt.patchCount(q), 1);
  assert.equal(quilt.countLine(q), '1 of 16 patches stitched');
  assert.equal(edits, 1); assert.equal(sends, 0); // same pinned message edited
  assert.ok(q.patches.A1.imageB64.length > 100);
  assert.ok(q.patches.A1.width === 1200);
  // taken square via submit too
  const r2 = await quilt.submitPatch(ctx, guild, q, {
    user: { id: 'u2', username: 'KB' }, square: 'A1', thread: 'gold',
    attachment: att, fetchImpl: fakeFetch(pngBuffer(10, 10, '#000')) });
  assert.equal(r2.ok, false); assert.equal(r2.reason, 'taken');
  assert.equal(quilt.patchCount(q), 1);
});

test('bad image releases the square', async () => {
  const ctx = fakeCtx();
  const q = { channelId: 'c1', messageId: null, number: 1, patches: {} };
  const r = await quilt.submitPatch(ctx, null, q, {
    user: { id: 'u1', username: 'X' }, square: 'C3', thread: 'gold',
    attachment: { url: 'https://cdn/x.png', contentType: 'image/png', size: 5 },
    fetchImpl: fakeFetch(Buffer.from('not an image')) });
  assert.equal(r.ok, false);
  assert.ok(quilt.openSquares(q).includes('C3'));
});

test('flat + draped renders are real PNGs; payload ids unique', async () => {
  const q = { channelId: 'c1', messageId: 'm1', number: 1, patches: {} };
  const img = await quilt.fetchPatchImage(
    { url: 'https://cdn/a.png', contentType: 'image/png', size: 5 },
    fakeFetch(pngBuffer(600, 900, '#0d9488')));
  for (const sq of quilt.SQUARES)
    q.patches[sq] = { userId: 'u', username: 'Artist', thread: 'hot-pink', imageB64: img.imageB64 };
  assert.equal(quilt.isComplete(q), true);
  assert.equal(quilt.countLine(q), '16 of 16 patches stitched • Quilt complete');
  const flat = await quilt.renderFlat(q, { labels: true });
  const draped = await quilt.renderDraped(q);
  for (const buf of [flat, draped]) {
    assert.equal(buf.subarray(1, 4).toString(), 'PNG');
    assert.ok(buf.length > 50000, `render too small: ${buf.length}`);
  }
  const payload = await quilt.quiltPayload(q);
  assert.equal(payload.files.length, 2); // draped + full-res flat
  assert.deepEqual(panelPost.duplicateCustomIds(payload), []);
  assert.deepEqual(panelPost.validatePayload(payload), []);
  const addBtn = payload.components[0].components[0];
  assert.equal(addBtn.data.disabled, true); // complete: no more patches
});

test('in-progress payload: one image, Add Your Patch enabled', async () => {
  const q = { channelId: 'c1', messageId: null, number: 2, patches: {} };
  const payload = await quilt.quiltPayload(q);
  assert.equal(payload.files.length, 1);
  assert.match(payload.embeds[0].data.description, /0 of 16 patches stitched/);
  assert.equal(payload.components[0].components[0].data.custom_id, 'quilt:add');
  assert.ok(!payload.components[0].components[0].data.disabled);
});

test('reward: 200 Bucks + 50 XP once per member/quilt/square, no farm', async () => {
  const users = {};
  const ctx = { isAdmin: true, store: { data: {}, save() {},
    user: (id) => users[id] || (users[id] = { userId: id, swampBucks: 0, xp: 0 }) },
    bucksBridge: { adjust: async (rec, amt) => { rec.swampBucks += amt; } },
    grantXp: async (ix, xp) => { ctx.store.user(ix.user.id).xp += xp; } };
  const q = { channelId: 'c1', messageId: null, number: 3, patches: {}, rewarded: [] };
  const guild = { channels: { fetch: async () => null, cache: new Map() } };
  const att = { url: 'https://cdn/a.png', contentType: 'image/png', size: 5 };
  const sub = (square) => quilt.submitPatch(ctx, guild, q, {
    user: { id: 'u1', username: 'Raven' }, square, thread: 'gold',
    attachment: att, fetchImpl: fakeFetch(pngBuffer(100, 100, '#123456')) });
  const r1 = await sub('A1');
  assert.deepEqual(r1.reward, { bucks: 200, xp: 50 });
  assert.equal(users.u1.swampBucks, 200); assert.equal(users.u1.xp, 50);
  // admin removes, same member re-adds same square: no second pay, no clawback
  delete q.patches.A1;
  const r2 = await sub('A1');
  assert.equal(r2.ok, true); assert.equal(r2.reward, null);
  assert.equal(users.u1.swampBucks, 200); assert.equal(users.u1.xp, 50);
  // different square pays again
  const r3 = await sub('A2');
  assert.deepEqual(r3.reward, { bucks: 200, xp: 50 });
  assert.equal(users.u1.swampBucks, 400);
});
