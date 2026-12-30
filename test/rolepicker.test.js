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
test('/throne roles subcommand added, nothing removed, still 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 94); // 91 + /showcasebumprewards
  const c = cmds.find(x => x.name === 'throne');
  assert.deepEqual(c.options.map(o => o.name), ['panel', 'seat', 'portrait', 'guestbook', 'roles', 'mensroles']);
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

/* ---- men's picker (additive, women's untouched) ---- */
test('mens badges exact, left-to-right, colours + descriptions', () => {
  assert.deepEqual(rp.MENS_ROLES.map(rp.fullName),
    ['🐊 Goldjaw', '⚙️ Mud Motor', '♠️ Bayou Cardsharp', '🥃 Backwoods Shiner']);
  assert.deepEqual(rp.MENS_ROLES.map(r => [r.colours[0].name, r.colours[0].hex]), [
    ['Old Gold', '#D4A638'], ['Engine Teal', '#368D85'],
    ['Deep Violet', '#9264C8'], ['Burnt Copper', '#C77942']]);
  assert.match(rp.MENS_ROLES[0].desc, /scarred gator.*gold fang.*heavy chain/);
  assert.match(rp.MENS_ROLES[1].desc, /beat-up outboard/);
  assert.match(rp.MENS_ROLES[2].desc, /gambler’s hat.*winning hand/);
  assert.match(rp.MENS_ROLES[3].desc, /hammered copper still/);
});
test('mens banner exact owner bytes; panel banner above, names in order, valid', () => {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(rp.MENS_BANNER)).digest('hex');
  assert.equal(hash, '14c7d15cf9935739384d55b0ad1e6225d5f6bb8666fe82ac8486698c5ba2cbad');
  const p = rp.panelPayload(fakeCtx(), 'mens');
  assert.deepEqual(panelPost.validatePayload(p), []);
  assert.equal(p.files[0].name, 'mens-role-picker-banner.jpg');
  assert.equal(p.embeds[0].data.image.url, 'attachment://mens-role-picker-banner.jpg');
  assert.match(p.embeds[1].data.description,
    /🐊 Goldjaw · ⚙️ Mud Motor · ♠️ Bayou Cardsharp · 🥃 Backwoods Shiner/);
  const ids = p.components.flatMap(r => r.components).map(b => b.data.custom_id);
  assert.deepEqual(ids, ['rolepicker:mens:toggle:goldjaw', 'rolepicker:mens:toggle:mud-motor',
    'rolepicker:mens:toggle:bayou-cardsharp', 'rolepicker:mens:toggle:backwoods-shiner',
    'rolepicker:mens:pick']);
  // women's payload unchanged
  const w = rp.panelPayload(fakeCtx());
  assert.equal(w.files[0].name, 'role-picker-banner.jpg');
  assert.ok(w.components.flatMap(r => r.components).every(b => !b.data.custom_id.includes('mens')));
});
test('mens: admin posts+pins throne only, re-run edits, separate state from womens', async () => {
  const ctx = fakeCtx(); const guild = fakeGuild();
  await rp.handleRolePickerCommand(ctx, fakeInteraction(guild), 'mens');
  assert.equal(guild._sent.length, 1);
  await rp.handleRolePickerCommand(ctx, fakeInteraction(guild), 'mens');
  assert.equal(guild._sent.length, 1); assert.equal(guild._sent[0].edits, 1);
  await rp.handleRolePickerCommand(ctx, fakeInteraction(guild)); // women's separate post
  assert.equal(guild._sent.length, 2);
  const noChan = fakeCtx({ config: {} });
  const ix = fakeInteraction(fakeGuild());
  await rp.handleRolePickerCommand(noChan, ix, 'mens');
  assert.match(ix._replies[0].content, /Set the Croc Throne channel/);
});
test('mens toggle adopts/creates with badge colour, toggles off, hierarchy ephemeral', async () => {
  const ctx = fakeCtx(); const guild = fakeGuild();
  const ix = fakeInteraction(guild, { customId: 'rolepicker:mens:toggle:goldjaw' });
  await rp.handleRolePickerComponent(ctx, ix);
  assert.equal(guild._created[0].name, '🐊 Goldjaw');
  assert.equal(guild._created[0].color, 0xD4A638);
  assert.match(ix._replies[0].content, /Goldjaw.*yours/);
  const ix2 = fakeInteraction(guild, { customId: 'rolepicker:mens:toggle:goldjaw' });
  ix2._memberRoles.add(guild._roles[0].id);
  await rp.handleRolePickerComponent(ctx, ix2);
  assert.match(ix2._replies[0].content, /taken off/);
  const high = fakeGuild([Object.assign(fakeRole('⚙️ Mud Motor'), { position: 99 })]);
  const ix3 = fakeInteraction(high, { customId: 'rolepicker:mens:toggle:mud-motor' });
  await rp.handleRolePickerComponent(ctx, ix3);
  assert.match(ix3._replies[0].content, /above it/); assert.equal(ix3._replies[0].ephemeral, true);
});
test('mens Pick for Us admin-only, applies badge colours to only the 4 mens roles', async () => {
  const ctx = fakeCtx(); const other = fakeRole('Unrelated');
  const guild = fakeGuild([other]);
  const ix = fakeInteraction(guild, { customId: 'rolepicker:mens:pick' });
  await rp.handleRolePickerComponent(ctx, ix);
  assert.match(ix._replies[0].content, /#D4A638/); assert.match(ix._replies[0].content, /#C77942/);
  assert.equal(other.colour, null);
  assert.deepEqual(guild._roles.slice(1).map(r => r.colour), [0xD4A638, 0x368D85, 0x9264C8, 0xC77942]);
  const denied = fakeInteraction(fakeGuild(), { customId: 'rolepicker:mens:pick' });
  await rp.handleRolePickerComponent(fakeCtx({ isAdmin: false }), denied);
  assert.match(denied._replies[0].content, /crown only/);
});
