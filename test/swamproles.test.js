'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const sr = require('../src/swamproles');
const panelPost = require('../src/panelpost');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx(extra = {}) {
  const data = { users: {} };
  return { store: { data, save() {} },
    config: { kingChannelId: 'king-chan', factionRoleIds: { 'kings-court': 'faction-kc' } },
    client: { user: { id: 'bot1' } },
    isAdmin: true, isMod: true, ...extra };
}
function fakeGuild(existing = [], opts = {}) {
  const roles = [...existing];
  const created = [], sent = [];
  let seq = 0;
  const mkMsg = (channelId, p, extra = {}) => {
    const m = { id: extra.id || `m${++seq}`, channelId, payload: p,
      author: extra.author || { id: 'bot1', bot: true },
      embeds: (p && p.embeds) || [], components: (p && p.components) || [],
      attachments: extra.attachments || [],
      pinned: !!extra.pinned, deleted: false,
      createdTimestamp: extra.createdTimestamp ?? (1000 + seq),
      pin: async () => { m.pinned = true; },
      delete: async () => { m.deleted = true; return m; },
      edit: async (np) => { m.payload = np; m.embeds = np.embeds || [];
        m.components = np.components || []; m.edits = (m.edits || 0) + 1; return m; } };
    sent.push(m); return m;
  };
  const mkChannel = (id, name, type = 0) => ({ id, name, type,
    send: async (p) => mkMsg(id, p),
    messages: {
      fetch: async (arg) => {
        if (arg && typeof arg === 'object') { // recent history page
          const live = sent.filter(m => m.channelId === id && !m.deleted
            && (!arg.before || m.createdTimestamp < (sent.find(x => x.id === arg.before)?.createdTimestamp ?? Infinity)));
          return new Map([...live].reverse().slice(0, arg.limit || 50).map(m => [m.id, m]));
        }
        const m = sent.find(x => x.id === arg && x.channelId === id && !x.deleted);
        if (!m) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
        return m;
      },
      fetchPins: async () => ({ hasMore: false,
        items: sent.filter(m => m.channelId === id && m.pinned && !m.deleted)
          .map(m => ({ pinnedTimestamp: m.createdTimestamp, message: m })) }),
    } });
  /* king-chan = CROC-THRONE (saved kingChannelId); roles-chan is the
   * separate king-coms-and-roles channel the panels belong in. */
  const throne = mkChannel('king-chan', '👑・CROC-THRONE');
  const rolesChan = mkChannel('roles-chan', opts.rolesChannelName ?? '📄king-coms-and-roles');
  const all = opts.noRolesChannel ? [throne] : [throne, rolesChan];
  return { roles: { cache: Object.assign(new Map(roles.map(x => [x.id, x])),
        { find: (fn) => roles.find(fn) || null }),
      create: async (o) => { const role = { id: `r${roles.length + 1}`, name: o.name,
          color: o.color, position: 1, editable: true, managed: false };
        roles.push(role); created.push(o); return role; } },
    channels: { fetch: async (id) => (id === undefined
        ? new Map(all.map(c => [c.id, c]))
        : all.find(c => c.id === id) || null),
      cache: new Map(all.map(c => [c.id, c])) },
    members: { me: { id: 'bot1', user: { id: 'bot1' }, roles: { highest: { position: 50 } } } },
    _roles: roles, _created: created, _sent: sent,
    _seed: (p, extra) => mkMsg('roles-chan', p, extra) };
}
function fakeInteraction(guild, extra = {}) {
  const replies = [];
  const memberRoles = new Set();
  return { guild, user: { id: 'u1', username: 'Test' }, replies, memberRoles,
    member: { roles: { cache: { has: (id) => memberRoles.has(id) },
      add: async (role) => { memberRoles.add(role.id); },
      remove: async (role) => { memberRoles.delete(role.id); } } },
    reply: async (p) => { replies.push(p); return p; }, ...extra };
}

test('/setswamproles registered admin/mod, 90 commands total', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 94); // 91 + /showcasebumprewards
  const c = cmds.find(x => x.name === 'setswamproles');
  assert.ok(c);
  assert.ok(c.default_member_permissions, 'gated by default member permissions');
});

test('panels: clan 3, country 19, gamer 14, sports 5, console 3, colors 14, smoke 5, music 5, age 4, gender 2', () => {
  assert.deepEqual(sr.PANELS.map(p => [p.key, p.roles.length]),
    [['clan', 3], ['country', 19], ['gamer', 14], ['sports', 5], ['console', 3], ['colors', 14], ['smoke', 5], ['music', 5], ['age', 4], ['gender', 2]]);
  const country = sr.panelByKey('country').roles.map(x => x.label);
  assert.equal(country[0], '🇵🇭 Philippines ・ Isla Afterglow');
  assert.equal(country[18], '🇨🇦 Canada ・ Maple Kush');
  const gaming = sr.panelByKey('gamer').roles.map(x => x.label);
  assert.equal(gaming[0], '🎯 Call of Duty ・ Kush & Clutch');
  assert.equal(gaming[13], '🐊 GTA ・ Five Star Swamp Rat');
  assert.equal(sr.panelByKey('sports').roles[0].label, '🏈 Football ・ Fourth & Twenty');
  assert.equal(sr.panelByKey('console').roles[2].label, '🖥️ PC ・ Overclocked on Swamp Gas');
  const vibe = sr.panelByKey('colors').roles.map(x => x.label);
  assert.equal(vibe[0], '🍷 Crimson ・ Blood Moon Kush');
  assert.equal(vibe[13], '🖤 Onyx ・ Blackwater Resin');
  assert.ok(!vibe.some(x => /18–20|King ・|Queen ・/.test(x)), 'age/king/queen not with colours');
  assert.deepEqual(sr.panelByKey('age').roles.map(x => x.label),
    ['✨ 18–20 ・ Neon Fireflies', '🌙 21–30 ・ Midnight Haze Crew',
     '🍯 30–40 ・ Bayou Resin Reserve', '🌲 50–60 ・ Old Growth OGs']);
  assert.deepEqual(sr.panelByKey('gender').roles.map(x => x.label),
    ['👑 King ・ King of Cypress Kush', '👸 Queen ・ Queen of Voodoo Bloom']);
  assert.equal(sr.panelByKey('age').banner, 'age-roles.jpg');
  assert.equal(sr.panelByKey('gender').banner, 'gender-roles.jpg', 'owner gender banner');
  assert.deepEqual(sr.panelByKey('smoke').roles.map(x => x.label),
    ['🍃 Backwoods Roller', '🫧 Bogwater Bong Ripper', '🍯 Bayou Dabber',
     '🚐 Hotbox Heron', '🔥 Cypress Joint Chief']);
  assert.equal(sr.panelByKey('smoke').banner, 'smoke-roles.jpg');
  assert.deepEqual(sr.panelByKey('music').roles.map(x => x.label),
    ['🔊 Bayou Basshead', '🎙️ Cypress Cypher MC', '🎸 Sludge Riff Junkie',
     '💿 Gator Crate Digger', '🎧 Swamp After Dark DJ']);
  assert.equal(sr.panelByKey('music').banner, 'music-roles.jpg');
});

test('all banners stored exact in assets/roles', () => {
  for (const f of ['clan-roles.jpg', 'colors-roles.jpg', 'smoke-roles.jpg',
    'music-roles.jpg', 'gamer-roles.jpg', 'sports-roles.jpg', 'console-roles.jpg', 'country-roles.jpg', 'age-roles.jpg', 'gender-roles.jpg'])
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'roles', f)), f);
});

test('panel payloads valid: banner on top, buttons underneath, unique ids', () => {
  for (const panel of sr.PANELS) {
    const p = sr.panelPayload(panel);
    assert.deepEqual(panelPost.validatePayload(p), [], panel.key);
    const bannerOnDisk = panel.banner && fs.existsSync(path.join(__dirname, '..', 'assets', 'roles', panel.banner));
    if (bannerOnDisk) {
      assert.equal(p.files.length, 1, panel.key);
      assert.match(p.embeds[0].data.image.url, new RegExp(panel.banner.replace('.', '\\.')));
    } else {
      // Banner file missing: no invented art, embed header only.
      assert.equal(p.files.length, 0, panel.key);
      assert.equal(p.embeds.length, 1, panel.key);
      assert.equal(p.embeds[0].data.title, panel.title);
      assert.ok([0xd4a017, 0x2e8b57].includes(p.embeds[0].data.color), panel.key);
    }
    const ids = panelPost.collectCustomIds(p);
    assert.equal(ids.length, panel.roles.length);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(p.components.length <= 5);
  }
});

test('command posts+pins 12 panels in king-coms-and-roles only (not CROC-THRONE), re-run clears all + posts 1 fresh each', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const ix = fakeInteraction(guild);
  await sr.handleSetSwampRolesCommand(ctx, ix);
  assert.equal(guild._sent.length, 12, 'clan/country/gamer/sports/console/colors/smoke/music/age/gender + womens + mens');
  assert.ok(guild._sent.every(m => m.pinned && m.channelId === 'roles-chan'));
  assert.equal(ctx.store.data.swampRoles.channelId, 'roles-chan');
  assert.deepEqual(Object.keys(ctx.store.data.swampRoles.panels).sort(),
    ['age', 'clan', 'colors', 'console', 'country', 'gamer', 'gender', 'music', 'smoke', 'sports']);
  assert.equal(ctx.store.data.rolePicker.kingPanelChannelId, 'roles-chan');
  assert.equal(ctx.store.data.mensRolePicker.kingPanelChannelId, 'roles-chan');
  assert.match(ix.replies[0].content, /posted \+ pinned/);
  assert.match(ix.replies[0].content, /Women’s Roles/);
  assert.match(ix.replies[0].content, /Men’s Roles/);
  const firstIds = guild._sent.map(m => m.id);
  const ix2 = fakeInteraction(guild);
  await sr.handleSetSwampRolesCommand(ctx, ix2);
  assert.equal(guild._sent.length, 24, 're-run posts a fresh set');
  assert.ok(guild._sent.slice(0, 12).every(m => m.deleted), 'every old panel cleared first');
  const fresh = guild._sent.slice(12);
  assert.ok(fresh.every(m => !m.deleted && m.pinned && m.channelId === 'roles-chan' && !firstIds.includes(m.id)));
  assert.equal(fresh.filter(m => sr.classifyPanelMessage(m)).length, 12, 'exactly 1 post per banner');
  assert.match(ix2.replies[0].content, /Cleared 12 old role panels first/);
});

test('womens/mens king panels: exact banners, throne buttons, throne state untouched', async () => {
  const rp = require('../src/rolepicker');
  const ctx = fakeCtx();
  // Saved throne panels + a Pick for Us result already exist.
  ctx.store.data.rolePicker = { panelMessageId: 'throne-w', panelChannelId: 'throne-chan',
    lastPick: { at: 1, by: 'u9', colours: [{ id: 'gator-bow', emoji: '🎀', name: 'Gator with a Bow', colourName: 'Gator Green', hex: '#79C267' }] } };
  ctx.store.data.mensRolePicker = { panelMessageId: 'throne-m', panelChannelId: 'throne-chan', lastPick: null };
  const guild = fakeGuild();
  await sr.handleSetSwampRolesCommand(ctx, fakeInteraction(guild));
  const [womens, mens] = guild._sent.slice(10);
  assert.match(womens.payload.embeds[0].data.image.url, /role-picker-banner\.jpg/);
  assert.match(mens.payload.embeds[0].data.image.url, /mens-role-picker-banner\.jpg/);
  assert.deepEqual(panelPost.collectCustomIds(womens.payload),
    ['rolepicker:toggle:gator-bow', 'rolepicker:toggle:bayou-belle',
     'rolepicker:toggle:cypress-covenant', 'rolepicker:toggle:moonshine-missy', 'rolepicker:pick']);
  assert.deepEqual(panelPost.collectCustomIds(mens.payload),
    ['rolepicker:mens:toggle:goldjaw', 'rolepicker:mens:toggle:mud-motor',
     'rolepicker:mens:toggle:bayou-cardsharp', 'rolepicker:mens:toggle:backwoods-shiner', 'rolepicker:mens:pick']);
  assert.deepEqual(panelPost.validatePayload(womens.payload), []);
  assert.deepEqual(panelPost.validatePayload(mens.payload), []);
  // Shared state: saved colours show; throne slot never overwritten.
  assert.match(womens.payload.embeds[1].data.description, /Gator Green/);
  assert.equal(ctx.store.data.rolePicker.panelMessageId, 'throne-w');
  assert.equal(ctx.store.data.rolePicker.panelChannelId, 'throne-chan');
  assert.equal(ctx.store.data.mensRolePicker.panelMessageId, 'throne-m');
  assert.ok(ctx.store.data.rolePicker.kingPanelMessageId);
  // Buttons toggle the same roles via the existing rolepicker handler.
  const ix = fakeInteraction(guild, { customId: 'rolepicker:toggle:gator-bow' });
  await rp.handleRolePickerComponent(ctx, ix);
  assert.equal(guild._created.at(-1).name, '🎀 Gator with a Bow');
  assert.equal(ix.memberRoles.size, 1);
  const ix2 = fakeInteraction(guild, { customId: 'rolepicker:mens:toggle:goldjaw' });
  await rp.handleRolePickerComponent(ctx, ix2);
  assert.equal(guild._created.at(-1).name, '🐊 Goldjaw');
});

test('no king-coms-and-roles channel or non-admin posts nowhere, never CROC-THRONE', async () => {
  const guild = fakeGuild([], { noRolesChannel: true });
  const ix = fakeInteraction(guild);
  // kingChannelId (CROC-THRONE) IS set - still no fallback to it.
  await sr.handleSetSwampRolesCommand(fakeCtx(), ix);
  assert.equal(guild._sent.length, 0);
  assert.match(ix.replies[0].content, /king-coms-and-roles/);
  assert.match(ix.replies[0].content, /post nowhere/);
  assert.match(ix.replies[0].content, /Nothing was posted in CROC-THRONE/);
  const ix2 = fakeInteraction(guild);
  await sr.handleSetSwampRolesCommand(fakeCtx({ isAdmin: false, isMod: false }), ix2);
  assert.equal(guild._sent.length, 0);
  assert.match(ix2.replies[0].content, /Admins only/);
});

test('button toggles role on self, creates with colour, ephemeral', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const ix = fakeInteraction(guild, { customId: 'swamproles:toggle:country:18' });
  await sr.handleSwampRolesComponent(ctx, ix);
  assert.equal(guild._created.length, 1);
  assert.equal(guild._created[0].name, '🇨🇦 Canada ・ Maple Kush');
  assert.equal(ix.memberRoles.size, 1);
  assert.equal(ix.replies[0].ephemeral, true);
  await sr.handleSwampRolesComponent(ctx, ix);
  assert.equal(ix.memberRoles.size, 0, 'second tap takes it off');
  assert.equal(guild._created.length, 1, 'adopted, not recreated');
  // Colour role gets its own colour.
  const ix2 = fakeInteraction(guild, { customId: 'swamproles:toggle:colors:0' });
  await sr.handleSwampRolesComponent(ctx, ix2);
  assert.equal(guild._created[1].name, '🍷 Crimson ・ Blood Moon Kush');
  assert.equal(guild._created[1].color, 0xdc143c);
});

test('smoke/music buttons toggle exact roles on self', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const ix = fakeInteraction(guild, { customId: 'swamproles:toggle:smoke:0' });
  await sr.handleSwampRolesComponent(ctx, ix);
  assert.equal(guild._created[0].name, '🍃 Backwoods Roller');
  assert.equal(ix.memberRoles.size, 1);
  await sr.handleSwampRolesComponent(ctx, ix);
  assert.equal(ix.memberRoles.size, 0);
  const ix2 = fakeInteraction(guild, { customId: 'swamproles:toggle:music:4' });
  await sr.handleSwampRolesComponent(ctx, ix2);
  assert.equal(guild._created[1].name, '🎧 Swamp After Dark DJ');
  assert.equal(ix2.memberRoles.size, 1);
  assert.equal(ix2.replies[0].ephemeral, true);
});

test('age/gender buttons toggle exact roles on self, separate from colours', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const ix = fakeInteraction(guild, { customId: 'swamproles:toggle:age:1' });
  await sr.handleSwampRolesComponent(ctx, ix);
  assert.equal(guild._created[0].name, '🌙 21–30 ・ Midnight Haze Crew');
  assert.equal(ix.memberRoles.size, 1);
  await sr.handleSwampRolesComponent(ctx, ix);
  assert.equal(ix.memberRoles.size, 0);
  const ix2 = fakeInteraction(guild, { customId: 'swamproles:toggle:gender:1' });
  await sr.handleSwampRolesComponent(ctx, ix2);
  assert.equal(guild._created[1].name, '👸 Queen ・ Queen of Voodoo Bloom');
  assert.equal(ix2.memberRoles.size, 1);
  assert.equal(ix2.replies[0].ephemeral, true);
});

test('clan button uses saved faction wiring, never creates a duplicate', async () => {
  const ctx = fakeCtx();
  const wired = { id: 'faction-kc', name: "King's Court", position: 1, editable: true, managed: false };
  const guild = fakeGuild([wired]);
  const ix = fakeInteraction(guild, { customId: 'swamproles:toggle:clan:0' });
  await sr.handleSwampRolesComponent(ctx, ix);
  assert.equal(guild._created.length, 0);
  assert.ok(ix.memberRoles.has('faction-kc'));
});

test('channel name variants resolve, throne/other names never do', async () => {
  for (const name of ['king-coms-and-roles', '📄king-coms-and-roles',
      'King Coms and Roles', "king's coms and roles", '👑・king-coms-and-roles']) {
    const guild = fakeGuild([], { rolesChannelName: name });
    const ch = await sr.resolveSwampRolesChannel(guild);
    assert.equal(ch && ch.id, 'roles-chan', name);
  }
  for (const name of ['👑・CROC-THRONE', 'king-commands', 'roles', 'coms-and-roles']) {
    const guild = fakeGuild([], { rolesChannelName: name });
    assert.equal(await sr.resolveSwampRolesChannel(guild), null, name);
  }
  assert.equal(sr.normalizeChannelName('📄・King-Coms-and-Roles'), 'king coms and roles');
});

test('clear-all: every old panel deleted incl legacy, 1 fresh each, others untouched', async () => {
  const rp = require('../src/rolepicker');
  const ctx = fakeCtx(); // no saved panel state at all (deploy/import loss)
  const guild = fakeGuild();
  // Smoke + Vibe + Women's each posted twice (owner screenshots).
  const smoke1 = guild._seed(sr.panelPayload(sr.panelByKey('smoke')), { pinned: true, createdTimestamp: 10 });
  const smoke2 = guild._seed(sr.panelPayload(sr.panelByKey('smoke')), { createdTimestamp: 20 });
  const legacyPayload = (key, title, banner) => ({ embeds: [{ title, image: { url: `attachment://${banner}` } }],
    components: [{ components: [{ customId: `swamproles:toggle:${key}:0` }] }] });
  const vibe1 = guild._seed(legacyPayload('vibe', '🎨 Vibe Roles', 'vibe-roles.jpg'), { pinned: true, createdTimestamp: 11 });
  const vibe2 = guild._seed(legacyPayload('vibe', '🎨 Vibe Roles', 'vibe-roles.jpg'), { pinned: true, createdTimestamp: 21 });
  const oldGaming = guild._seed(legacyPayload('gaming', '🎮 Gaming Roles', 'gaming-roles.jpg'), { pinned: true, createdTimestamp: 13 });
  const women1 = guild._seed(rp.panelPayload(ctx, rp.PICKERS.womens), { pinned: true, createdTimestamp: 12 });
  const women2 = guild._seed(rp.panelPayload(ctx, rp.PICKERS.womens), { createdTimestamp: 22 });
  // Never deleted: a user message and another bot's message that look
  // like panels, and a non-panel message from the King himself.
  const userMsg = guild._seed(sr.panelPayload(sr.panelByKey('smoke')),
    { author: { id: 'u9', bot: false }, createdTimestamp: 30 });
  const otherBot = guild._seed(legacyPayload('vibe', '🎨 Vibe Roles', 'vibe-roles.jpg'),
    { author: { id: 'other-bot', bot: true }, createdTimestamp: 31 });
  const kingChat = guild._seed({ content: 'Bump done, royalty!', embeds: [], components: [] },
    { createdTimestamp: 32 });
  const ix = fakeInteraction(guild);
  await sr.handleSetSwampRolesCommand(ctx, ix);
  // ALL old panels cleared - keepers, duplicates, legacy gaming/vibe.
  for (const old of [smoke1, smoke2, vibe1, vibe2, oldGaming, women1, women2])
    assert.equal(old.deleted, true, 'every old role panel cleared');
  for (const safe of [userMsg, otherBot, kingChat]) assert.equal(safe.deleted, false);
  // 10 seeded + 12 fresh = 22, 7 cleared, exactly 1 live panel each.
  assert.equal(guild._sent.length, 22);
  const live = guild._sent.filter(m => !m.deleted && m.author.id === 'bot1' && sr.classifyPanelMessage(m));
  assert.equal(live.length, 12, 'exactly one panel per category');
  assert.ok(live.every(m => m.pinned));
  assert.notEqual(ctx.store.data.swampRoles.panels.smoke.messageId, smoke1.id);
  assert.notEqual(ctx.store.data.rolePicker.kingPanelMessageId, women1.id);
  assert.match(ix.replies[0].content, /Cleared 7 old role panels first/);
  // Re-run: clears the 12 again, posts 12 fresh, still one of each.
  await sr.handleSetSwampRolesCommand(ctx, fakeInteraction(guild));
  assert.equal(guild._sent.length, 34);
  assert.equal(guild._sent.filter(m => m.deleted).length, 19);
  assert.equal(guild._sent.filter(m => !m.deleted && m.author.id === 'bot1'
    && sr.classifyPanelMessage(m)).length, 12);
});

test('classify: buttons decisive, title+banner fallback, mixed/unknown never', () => {
  const guild = fakeGuild();
  const smoke = guild._seed(sr.panelPayload(sr.panelByKey('smoke')));
  assert.equal(sr.classifyPanelMessage(smoke), 'smoke');
  const titleBanner = { embeds: [{ title: '💨 Smoke Roles', image: { url: 'https://cdn/smoke-roles.jpg' } }],
    components: [], attachments: [] };
  assert.equal(sr.classifyPanelMessage(titleBanner), 'smoke');
  const titleOnly = { embeds: [{ title: '💨 Smoke Roles' }], components: [], attachments: [] };
  assert.equal(sr.classifyPanelMessage(titleOnly), null);
  const mixed = guild._seed({ embeds: [], components: [
    { components: [{ customId: 'swamproles:toggle:smoke:0' }, { customId: 'swamproles:toggle:colors:0' }] }] });
  assert.equal(sr.classifyPanelMessage(mixed), null);
  const unknown = guild._seed({ embeds: [], components: [
    { components: [{ customId: 'quest:claim' }] }] });
  assert.equal(sr.classifyPanelMessage(unknown), null);
  assert.equal(sr.classifyPanelMessage({ content: 'hi', embeds: [], components: [] }), null);
});

test('stale panels saved in CROC-THRONE repost fresh in king-coms-and-roles', async () => {
  const ctx = fakeCtx();
  ctx.store.data.swampRoles = { panels: { clan: { messageId: 'old1', channelId: 'king-chan' } } };
  ctx.store.data.rolePicker = { kingPanelMessageId: 'old2', kingPanelChannelId: 'king-chan', lastPick: null };
  const guild = fakeGuild();
  await sr.handleSetSwampRolesCommand(ctx, fakeInteraction(guild));
  assert.equal(guild._sent.length, 12);
  assert.ok(guild._sent.every(m => m.channelId === 'roles-chan'));
  assert.equal(ctx.store.data.swampRoles.panels.clan.channelId, 'roles-chan');
  assert.equal(ctx.store.data.swampRoles.channelId, 'roles-chan');
  assert.equal(ctx.store.data.rolePicker.kingPanelChannelId, 'roles-chan');
});

test('every role has matching emoji in button + role name', () => {
  const rp = require('../src/rolepicker');
  for (const panel of sr.PANELS) {
    const payload = sr.panelPayload(panel);
    const labels = payload.components.flatMap(r => r.components.map(c => c.data.label));
    assert.deepEqual(labels, panel.roles.map(x => x.label), panel.key);
    for (const label of labels) assert.match(label, /^[\p{Extended_Pictographic}\p{Regional_Indicator}⚙♠]/u, label);
  }
  for (const key of ['womens', 'mens']) for (const def of rp.PICKERS[key].roles)
    assert.match(`${def.emoji} ${def.name}`, /^[\p{Extended_Pictographic}\p{Regional_Indicator}⚙♠]/u);
});

test('old panel that will not delete blocks its category - never two', async () => {
  const ctx = fakeCtx();
  const guild = fakeGuild();
  const stuck = guild._seed(sr.panelPayload(sr.panelByKey('smoke')), { pinned: true });
  stuck.delete = async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); };
  const ix = fakeInteraction(guild);
  await sr.handleSetSwampRolesCommand(ctx, ix);
  assert.equal(stuck.deleted, false);
  const live = guild._sent.filter(m => !m.deleted && sr.classifyPanelMessage(m));
  assert.equal(live.length, 12, 'stuck smoke + 11 fresh, no second smoke');
  assert.equal(live.filter(m => sr.classifyPanelMessage(m) === 'smoke').length, 1);
  assert.match(ix.replies[0].content, /could not be deleted/);
});
