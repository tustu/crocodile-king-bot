'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const throne = require('../src/throne');
const setup = require('../src/setup');
const { buildCommands } = require('../src/deploy-commands');
function fakeCtx() {
  const data = { users: {} };
  return { store: { data, user: (id) => (data.users[id] = data.users[id] || { userId: id, swampBucks: 5000 }), save() {} },
    config: {}, isAdmin: true, isMod: true };
}
test('setup panel has Croc Throne channel pick', () => {
  assert.ok(setup.SETUP_FIELDS.some(f => f.key === 'throneChannelId'));
  assert.ok(setup.PANEL_PAGES.some(p => p.id === 'throne'));
  assert.ok(setup.buildPanel(setup.mergeHomeConfig({}, {}), 'throne').components.length <= 5);
});
test('panel: scene art + all 10 actions as buttons + styles/shop/mythrone', () => {
  const p = throne.panelPayload(fakeCtx());
  const ids = p.components.flatMap(r => r.components).map(b => b.data.custom_id);
  for (const [id] of throne.ACTIONS) assert.ok(ids.includes(`throne:${id}`), id);
  for (const id of ['styles', 'shop', 'mythrone', 'animated']) assert.ok(ids.includes(`throne:${id}`), id);
  assert.ok(p.components.length <= 5);
  assert.match(p.embeds[0].data.title, /CROC THRONE/);
});
test('10 singular icons + scene + banners on disk', () => {
  for (const [, , key] of throne.ACTIONS) assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'throne', 'icons', `${key}.jpg`)), key);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'throne', 'throne-scene.jpg')));
  for (const b of ['take-a-seat', 'decorate', 'order-a-drink', 'now-vibing', 'leave-your-mark', 'royal-portrait', 'send-a-gift'])
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'throne', 'banners', `${b}.jpg`)), b);
});
test('6 unlockable styles + decorations priced', () => {
  assert.equal(throne.STYLES.length, 7); // royal free + 6 unlockable
  for (const n of ['Blood Diamond', 'Psychedelic Paradise', 'Voodoo Royalty', 'Cannabis Kingpin', 'Bayou Billionaire', 'Swamp After Dark'])
    assert.ok(throne.STYLES.some(s => s.name === n && s.price > 0), n);
  assert.ok(throne.DECORATIONS.length >= 6 && throne.DECORATIONS.every(d => d.price > 0));
});
test('posts silent when throne channel unset', async () => {
  const ctx = fakeCtx(); let sent = 0;
  const guild = { channels: { cache: new Map([['x', { send: async () => { sent++; } }]]) } };
  assert.equal(await throne.postThrone(ctx, guild, { content: 'hi' }), null);
  assert.equal(sent, 0);
});
test('buy style + decoration charges Bucks, saved per member', async () => {
  const ctx = fakeCtx();
  const mk = (customId, values) => ({ customId, values, user: { id: 'u1', username: 'Test' },
    isStringSelectMenu: () => true, isUserSelectMenu: () => false, isModalSubmit: () => false,
    reply: async (p) => p });
  await throne.handleThroneComponent(ctx, mk('throne:sel:style', ['voodoo']));
  const rec = ctx.store.data.users.u1;
  assert.equal(rec.throne.style, 'voodoo');
  assert.equal(rec.swampBucks, 4000);
  await throne.handleThroneComponent(ctx, mk('throne:sel:decorate', ['glow-mushrooms']));
  assert.ok(rec.throne.decorations.includes('glow-mushrooms'));
  assert.equal(rec.swampBucks, 3750);
});
test('seat card renders animated GIF + still PNG', async () => {
  const t = throne.ensureThrone({}); t.smoke = true; t.company = ['KB', 'Aria'];
  const gif = await throne.renderThroneCard({ throne: t, username: 'Test' });
  assert.ok(gif.name.endsWith('.gif') && gif.attachment.length > 1000);
  const png = await throne.renderThroneCard({ throne: t, username: 'Test', still: true, portrait: true });
  assert.ok(png.name.endsWith('.png') && png.attachment.length > 1000);
});
test('/throne command registered, 90 total', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 94); // 91 + /showcasebumprewards
  const c = cmds.find(x => x.name === 'throne');
  assert.deepEqual(c.options.map(o => o.name), ['panel', 'seat', 'portrait', 'guestbook', 'roles', 'mensroles']);
});
