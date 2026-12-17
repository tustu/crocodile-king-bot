'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const crypto = require('crypto');
const rp = require('../src/rolepicker');
const panelPost = require('../src/panelpost');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx(extra = {}) {
  const data = { users: {} };
  return { store: { data, user: (id) => (data.users[id] = data.users[id] || { userId: id }), save() {} },
    config: { throneChannelId: 'throne-chan' }, isAdmin: true, isMod: true, ...extra };
}
function fakeRole(name, id) {
  return { id: id || `r-${name}`, name, position: 1, editable: true, managed: false,
    colour: null, setColor: async function (c) { this.colour = c; return this; } };
}
function fakeGuild(existing = []) {
  const roles = [...existing];
  const created = [];
  const sent = [];
  const channel = { id: 'throne-chan',
    send: async (p) => { const m = { id: `m${sent.length + 1}`, channelId: 'throne-chan', payload: p,
      pin: async () => {}, edit: async (np) => { m.payload = np; m.edits = (m.edits || 0) + 1; return m; } };
      sent.push(m); return m; },
    messages: { fetch: async (id) => sent.find(m => m.id === id) || (() => { throw Object.assign(new Error('Unknown Message'), { code: 10008 }); })() } };
  return { roles: { cache: { find: (fn) => roles.find(fn) || null },
      create: async (opts) => { const r = fakeRole(opts.name); r.colour = opts.color; roles.push(r); created.push(opts); return r; } },
    channels: { fetch: async (id) => (id === 'throne-chan' ? channel : null), cache: new Map([['throne-chan', channel]]) },
    members: { me: { roles: { highest: { position: 50 } } } },
    _roles: roles, _created: created, _sent: sent, _channel: channel };
}
function fakeInteraction(guild, extra = {}) {
  const replies = [];
  const memberRoles = new Set();
  return { guild, user: { id: 'u1', username: 'Test' },
    member: { roles: { cache: { has: (id) => memberRoles.has(id) },
      add: async (role) => { memberRoles.add(role.id); },
      remove: async (role) => { memberRoles.delete(role.id); } } },
    options: { getSubcommand: () => 'roles' },
    reply: async (p) => { replies.push(p); return p; },
    _replies: replies, _memberRoles: memberRoles, ...extra };
}

test('owner rows exact, left-to-right order', () => {
  assert.deepEqual(rp.PICKER_ROLES.map(rp.fullName),
    ['🎀 Gator with a Bow', '🪷 Bayou Belle', '🕯️ Cypress Covenant', '🥃 Moonshine Missy']);
  assert.deepEqual(rp.PICKER_ROLES.map(r => r.colours.map(c => c.hex)), [
    ['#FF85BC', '#79C267', '#FFB7D5'], ['#EBA4AD', '#EABBE8', '#FFBA92'],
    ['#B45AC9', '#F3A45D', '#AE82AE'], ['#E9AE50', '#FFAB83', '#DA904A']]);
});
test('banner asset on disk, exact owner bytes', () => {
  assert.ok(fs.existsSync(rp.BANNER));
  const hash = crypto.createHash('sha256').update(fs.readFileSync(rp.BANNER)).digest('hex');
  assert.equal(hash, '9d57d27fe633ca9beeaca421524ad67fb106cacdf153142e28b5343e5e0ad4c7');
});
test('panel: banner above, names in order, 4 role buttons + Pick for Us, valid payload', () => {
  const p = rp.panelPayload(fakeCtx());
  assert.deepEqual(panelPost.validatePayload(p), []);
  assert.equal(p.files[0].name, 'role-picker-banner.jpg');
  assert.equal(p.embeds[0].data.image.url, 'attachment://role-picker-banner.jpg');
  assert.match(p.embeds[1].data.description,
    /🎀 Gator with a Bow · 🪷 Bayou Belle · 🕯️ Cypress Covenant · 🥃 Moonshine Missy/);
  const ids = p.components.flatMap(r => r.components).map(b => b.data.custom_id);
  assert.deepEqual(ids, ['rolepicker:toggle:gator-bow', 'rolepicker:toggle:bayou-belle',
    'rolepicker:toggle:cypress-covenant', 'rolepicker:toggle:moonshine-missy', 'rolepicker:pick']);
  assert.equal(new Set(ids).size, ids.length);
});
test('/throne roles subcommand added, nothing removed, still 78 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 78);
  const c = cmds.find(x => x.name === 'throne');
  assert.deepEqual(c.options.map(o => o.name), ['panel', 'seat', 'portrait', 'guestbook', 'roles']);
});
test('admin posts + pins in throne channel only; re-run edits in place', async () => {
  const ctx = fakeCtx(); const guild = fakeGuild();
  const ix = fakeInteraction(guild);
  await rp.handleRolePickerCommand(ctx, ix);
  assert.equal(guild._sent.length, 1);
  assert.match(ix._replies[0].content, /posted \+ pinned/);
  assert.equal(ctx.store.data.rolePicker.panelMessageId, 'm1');
  const ix2 = fakeInteraction(guild);
  await rp.handleRolePickerCommand(ctx, ix2);
  assert.equal(guild._sent.length, 1); // no duplicate
  assert.equal(guild._sent[0].edits, 1);
  assert.match(ix2._replies[0].content, /refreshed in place/);
});
test('non-admin cannot post; unset channel posts nowhere', async () => {
  const guild = fakeGuild();
  const ix = fakeInteraction(guild);
  await rp.handleRolePickerCommand(fakeCtx({ isAdmin: false, isMod: false }), ix);
  assert.match(ix._replies[0].content, /Admins only/);
  assert.equal(guild._sent.length, 0);
  const ctx = fakeCtx(); ctx.config.throneChannelId = null;
  const ix2 = fakeInteraction(guild);
  await rp.handleRolePickerCommand(ctx, ix2);
  assert.equal(guild._sent.length, 0);
});
test('role button toggles own role, creates missing role with owner pick colour', async () => {
  const ctx = fakeCtx(); const guild = fakeGuild();
  const ix = fakeInteraction(guild, { customId: 'rolepicker:toggle:gator-bow' });
  await rp.handleRolePickerComponent(ctx, ix);
  assert.equal(guild._created.length, 1);
  assert.equal(guild._created[0].name, '🎀 Gator with a Bow');
  assert.equal(guild._created[0].color, 0xFF85BC);
  assert.equal(ix._memberRoles.size, 1);
  assert.match(ix._replies[0].content, /is yours/);
  assert.equal(ix._replies[0].ephemeral, true);
  await rp.handleRolePickerComponent(ctx, ix);
  assert.equal(ix._memberRoles.size, 0);
  assert.match(ix._replies[1].content, /taken off/);
  assert.equal(guild._created.length, 1); // adopted, not recreated
});
test('adopts existing role by exact name (emoji or plain), never duplicates', async () => {
  const existing = fakeRole('Bayou Belle', 'r-belle');
  const guild = fakeGuild([existing]);
  const ix = fakeInteraction(guild, { customId: 'rolepicker:toggle:bayou-belle' });
  await rp.handleRolePickerComponent(fakeCtx(), ix);
  assert.equal(guild._created.length, 0);
  assert.ok(ix._memberRoles.has('r-belle'));
});
test('Pick for Us: admin only, one hex from EACH row applied to that role only', async () => {
  const other = fakeRole('Some Other Role', 'r-other');
  const guild = fakeGuild([other]);
  const rolls = [0, 0.5, 0.99, 0.34]; // row picks: 1st, 2nd, 3rd, 2nd
  const ctx = fakeCtx({ random: () => rolls.shift() });
  const ix = fakeInteraction(guild, { customId: 'rolepicker:pick' });
  await rp.handleRolePickerComponent(ctx, ix);
  const byName = Object.fromEntries(guild._roles.map(r => [r.name, r]));
  assert.equal(byName['🎀 Gator with a Bow'].colour, 0xFF85BC);
  assert.equal(byName['🪷 Bayou Belle'].colour, 0xEABBE8);
  assert.equal(byName['🕯️ Cypress Covenant'].colour, 0xAE82AE);
  assert.equal(byName['🥃 Moonshine Missy'].colour, 0xFFAB83);
  assert.equal(other.colour, null); // untouched - only the four roles
  assert.match(ix._replies[0].content, /#FF85BC/);
  assert.match(ix._replies[0].content, /#EABBE8/);
  assert.match(ix._replies[0].content, /#AE82AE/);
  assert.match(ix._replies[0].content, /#FFAB83/);
  assert.equal(ix._replies[0].ephemeral, true);
  assert.equal(ctx.store.data.rolePicker.lastPick.colours.length, 4);
});
test('Pick for Us refused for non-admin, no colours changed', async () => {
  const guild = fakeGuild();
  const ix = fakeInteraction(guild, { customId: 'rolepicker:pick' });
  await rp.handleRolePickerComponent(fakeCtx({ isAdmin: false, isMod: true }), ix);
  assert.match(ix._replies[0].content, /crown only/);
  assert.equal(guild._created.length, 0);
});
test('hierarchy problem surfaced ephemeral, no crash, others still roll', async () => {
  const blocked = fakeRole('🎀 Gator with a Bow', 'r-blocked');
  blocked.position = 99; blocked.editable = false;
  const guild = fakeGuild([blocked]);
  const ix = fakeInteraction(guild, { customId: 'rolepicker:pick' });
  await rp.handleRolePickerComponent(fakeCtx({ random: () => 0 }), ix);
  assert.match(ix._replies[0].content, /Could not change/);
  assert.match(ix._replies[0].content, /above it in Server Settings/);
  assert.equal(blocked.colour, null);
  assert.match(ix._replies[0].content, /#EBA4AD/); // Bayou Belle still rolled
  const ix2 = fakeInteraction(guild, { customId: 'rolepicker:toggle:gator-bow' });
  await rp.handleRolePickerComponent(fakeCtx(), ix2);
  assert.match(ix2._replies[0].content, /above it in Server Settings/);
  assert.equal(ix2._memberRoles.size, 0);
});
