'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const pc = require('../src/petcommands');
const petsLib = require('../src/pets');
const profileLib = require('../src/profilecard');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx(petSpecies = 'gator', petName = 'Moss') {
  const users = {};
  const store = {
    user(id) {
      if (!users[id]) users[id] = { userId: id, streak: 0, profile: null };
      return users[id];
    },
    save() { this.saved = (this.saved || 0) + 1; },
  };
  const rec = store.user('111');
  const p = profileLib.ensureProfile(rec);
  p.pet = { species: petSpecies, name: petName, xp: 40, fedAt: 0, adoptedAt: 1 };
  return { ctx: { store, ensureProfile: profileLib.ensureProfile }, store, pet: p.pet };
}
function fakeIx(sub, opts = {}) {
  const ix = {
    user: { id: '111' }, member: { presence: { status: 'online' } },
    replies: [], edits: [],
    options: {
      getSubcommand: () => sub,
      getString: (n) => opts[n] ?? null,
      getUser: (n) => opts[n] ?? null,
      getFocused: () => opts.focused ?? '',
    },
    async reply(p) { this.replies.push(p); },
    async deferReply(p) { this.deferredWith = p; },
    async editReply(p) { this.edits.push(p); },
    async respond(c) { this.choices = c; },
  };
  return ix;
}
const embedText = (p) => JSON.stringify(p.embeds.map(e => e.toJSON()));

test('/pet registered with care subcommands, 90 total', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 92); // 91 + /showcasebumprewards
  const pet = cmds.find(c => c.name === 'pet');
  assert.deepEqual(pet.options.map(o => o.name), ['list', 'view', 'watch', 'habits', 'journal', 'call', 'feed', 'wash', 'play', 'sleep', 'panel', 'visit']);
  assert.equal(pet.options.find(o => o.name === 'visit').options[0].required, true);
  assert.equal(pet.options.find(o => o.name === 'watch').options[0].autocomplete, true);
});

test('every species has dawn/day/dusk/night habits with captions and calls', () => {
  for (const sp of petsLib.PET_SPECIES) {
    for (const tod of ['dawn', 'day', 'dusk', 'night']) {
      const a = pc.activityFor(sp.id, tod);
      assert.ok(a.id && a.habit && a.caption && a.journal && a.call, `${sp.id}/${tod}`);
    }
  }
  assert.equal(pc.activityFor('gator', 'dusk').habit, 'Firefly Watcher');
  assert.equal(pc.activityFor('gator', 'dusk').caption, 'Watches fireflies from his favorite log at dusk.');
});

test('habit discovery: first unlock, repeat counts, journal capped', () => {
  const pet = { species: 'gator', name: 'Moss' };
  const act = pc.activityFor('gator', 'dusk');
  const first = pc.recordSighting(pet, act, 1000, 'happy');
  assert.equal(first.unlocked, true);
  const second = pc.recordSighting(pet, act, 2000, 'happy');
  assert.equal(second.unlocked, false);
  assert.equal(second.habit.count, 2);
  assert.equal(pc.seenWord(2), 'Seen twice');
  assert.match(pet.watch.journal[0].text, /climbed onto the log when the fireflies came out/);
  for (let i = 0; i < 80; i++) pc.recordSighting(pet, act, 3000 + i);
  assert.equal(pet.watch.journal.length, pc.JOURNAL_CAP);
  assert.equal(pet.watch.lastMood, 'happy');
});

test('watch GIF is a real looping GIF for every species', async () => {
  for (const sp of petsLib.PET_SPECIES) {
    const gif = await pc.watchGif({ species: sp.id, name: 'Test' }, pc.activityFor(sp.id, 'dusk'), 'happy');
    assert.equal(gif.subarray(0, 6).toString(), 'GIF89a', sp.id);
    assert.ok(gif.length > 5000, sp.id);
  }
  assert.ok(fs.existsSync(require('path').join(__dirname, '..', 'assets', 'pets', 'moss-watch.jpg')));
});

test('list/view/habits/journal/call are ephemeral with buttons', async () => {
  const { ctx } = fakeCtx('frog', 'Pond');
  for (const sub of ['list', 'view', 'habits', 'journal', 'call']) {
    const ix = fakeIx(sub, { name: 'Pond' });
    await pc.handlePetCommand(ctx, ix);
    assert.equal(ix.replies.length, 1, sub);
    assert.equal(ix.replies[0].ephemeral, true, sub);
    assert.ok(ix.replies[0].components.length >= 1, sub);
  }
  const view = fakeIx('view', { name: 'Pond' });
  await pc.handlePetCommand(ctx, view);
  assert.match(embedText(view.replies[0]), /Swamp Frog/);
  assert.match(embedText(view.replies[0]), /Last sighting/);
});

test('watch records sighting, unlocks habit, Watch Again button; repeat counts', async () => {
  const { ctx, pet } = fakeCtx('firefly', 'Blink');
  const ix = fakeIx('watch', { name: 'Blink' });
  await pc.handlePetCommand(ctx, ix);
  assert.equal(ix.deferredWith.ephemeral, true);
  assert.match(embedText(ix.edits[0]), /New habit discovered/);
  assert.equal(ix.edits[0].files[0].name, 'pet-watch.gif');
  const ids = ix.edits[0].components.flatMap(r => r.toJSON().components.map(c => c.custom_id));
  assert.ok(ids.includes('petcmd:watch:111'));
  const ix2 = fakeIx('watch', { name: 'Blink' });
  await pc.handlePetCommand(ctx, ix2);
  assert.match(embedText(ix2.edits[0]), /Seen twice/);
  assert.equal(Object.values(pet.watch.habits)[0].count, 2);
  const journal = fakeIx('journal', { name: 'Blink' });
  await pc.handlePetCommand(ctx, journal);
  assert.match(embedText(journal.replies[0]), /Blink/);
  const habits = fakeIx('habits', { name: 'Blink' });
  await pc.handlePetCommand(ctx, habits);
  assert.match(embedText(habits.replies[0]), /Seen twice · Usually/);
});

test('visit shows another member gallery; select opens watch; name mismatch refused', async () => {
  const { ctx, store } = fakeCtx('gator', 'Moss');
  const other = store.user('222');
  profileLib.ensureProfile(other).pet = { species: 'frog', name: 'Ribbit', xp: 0, fedAt: 0 };
  const ix = fakeIx('visit', { member: { id: '222' } });
  await pc.handlePetCommand(ctx, ix);
  assert.match(embedText(ix.replies[0]), /Ribbit/);
  const sel = { customId: 'petcmd:visitpick:222', user: { id: '111' }, member: null,
    async deferReply() {}, async editReply(p) { this.p = p; } };
  assert.equal(await pc.handlePetComponent(ctx, sel), true);
  assert.match(embedText(sel.p), /Ribbit/);
  const bad = fakeIx('watch', { name: 'Nope' });
  await pc.handlePetCommand(ctx, bad);
  assert.match(bad.replies[0].content, /Your pet is \*\*Moss\*\*/);
});

test('autocomplete offers own pet name; no-pet handled', async () => {
  const { ctx } = fakeCtx('gator', 'Moss');
  const ix = fakeIx('watch', { focused: 'mo' });
  await pc.handlePetAutocomplete(ctx, ix);
  assert.deepEqual(ix.choices, [{ name: 'Moss', value: 'Moss' }]);
  const empty = fakeCtx('gator', 'Moss');
  empty.ctx.store.user('111').profile.pet = null;
  const ix2 = fakeIx('list');
  await pc.handlePetCommand(empty.ctx, ix2);
  assert.match(ix2.replies[0].content, /no pet yet/);
});

test('pets panel: setup page/field optional, payload buttons unique', () => {
  const setup = require('../src/setup');
  assert.ok(setup.PANEL_PAGES.some(p => p.id === 'pets' && p.label === 'Pets'));
  const f = setup.SETUP_FIELDS.find(x => x.key === 'petChannelId');
  assert.equal(f.page, 'pets');
  assert.equal(setup.blankHomeConfig().petChannelId, null);
  // saved setup preserved: full existing config still shows nothing missing
  const full = Object.fromEntries(setup.SETUP_FIELDS.filter(x => !x.optional).map(x => [x.key, 'x']));
  full.levelRoleIds = { '1': 'a', '5': 'a', '10': 'a', '20': 'a', '35': 'a', '50': 'a' };
  full.factionRoleIds = { 'kings-court': 'a', 'cypress-clan': 'a', 'glowshroom-circle': 'a' };
  assert.deepEqual(setup.missingFields(full), []);
  const payload = pc.panelPayload();
  const ids = payload.components.flatMap(r => r.toJSON().components.map(c => c.custom_id));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, pc.PANEL_ACTIONS.map(([id]) => `petcmd:panel:${id}`));
  const pet = buildCommands().find(c => c.name === 'pet');
  assert.ok(pet.options.some(o => o.name === 'panel'));
});

test('/pet panel: unset posts nowhere, set posts+pins once then edits in place', async () => {
  const { ctx, store } = fakeCtx('gator', 'Moss');
  store.data = {};
  const unset = fakeIx('panel');
  await pc.handlePetCommand({ ...ctx, config: {}, isAdmin: true }, unset);
  assert.match(unset.replies[0].content, /No Pets channel set/);
  const sent = [];
  const channel = {
    id: '999',
    async send(p) { const m = { id: 'm1', channelId: '999', payload: p, async pin() { this.pinned = true; },
      async edit(p2) { this.payload = p2; return this; } }; sent.push(m); return m; },
  };
  const guild = { channels: { cache: new Map(), fetch: async (id) => (id === '999' ? channel : null) },
    channelsFetch: null };
  guild.channels.fetch = async (id) => (id === '999' ? channel : null);
  // panelPost fetchPanelMessage needs channel.messages.fetch
  channel.messages = { fetch: async (id) => sent.find(m => m.id === id) || null };
  const ix = fakeIx('panel'); ix.guild = guild;
  await pc.handlePetCommand({ ...ctx, config: { petChannelId: '999' }, isAdmin: true }, ix);
  assert.match(ix.replies[0].content, /posted \+ pinned/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].pinned, true);
  const ix2 = fakeIx('panel'); ix2.guild = guild;
  await pc.handlePetCommand({ ...ctx, config: { petChannelId: '999' }, isAdmin: true }, ix2);
  assert.match(ix2.replies[0].content, /refreshed in place/);
  assert.equal(sent.length, 1, 'no duplicate panel');
  const denied = fakeIx('panel'); denied.guild = guild;
  await pc.handlePetCommand({ ...ctx, config: { petChannelId: '999' }, isAdmin: false, isMod: false }, denied);
  assert.match(denied.replies[0].content, /Admins only/);
});

test('panel buttons dispatch privately incl visit picker', async () => {
  const { ctx } = fakeCtx('frog', 'Pond');
  for (const action of ['list', 'view', 'habits', 'journal', 'call', 'visit', 'feed', 'wash', 'play', 'sleep']) {
    const ix = { customId: `petcmd:panel:${action}`, user: { id: '111' }, member: null,
      async reply(p) { this.p = p; }, async deferReply(p) { this.d = p; },
      async editReply(p) { this.p = p; } };
    assert.equal(await pc.handlePetComponent(ctx, ix), true, action);
    assert.equal((ix.d || ix.p).ephemeral, true, action);
  }
  const watch = { customId: 'petcmd:panel:watch', user: { id: '111' }, member: null,
    async deferReply(p) { this.d = p; }, async editReply(p) { this.p = p; } };
  await pc.handlePetComponent(ctx, watch);
  assert.equal(watch.d.ephemeral, true);
  assert.match(embedText(watch.p), /Pond/);
  const visit = { customId: 'petcmd:panelvisit', user: { id: '111' }, values: ['111'], member: null,
    async reply(p) { this.p = p; } };
  await pc.handlePetComponent(ctx, visit);
  assert.match(embedText(visit.p), /Pond/);
});

test('care: stats defaults/decay/caps, feed stamps fedAt, journal+mood', () => {
  const pet = { species: 'gator', name: 'Moss', fedAt: 0 };
  const c0 = pc.careStats(pet, 1000000);
  assert.deepEqual([c0.hunger, c0.cleanliness, c0.happiness, c0.energy], [40, 70, 70, 80]);
  const decayed = pc.careStats(pet, 1000000 + 10 * 3600000);
  assert.ok(decayed.hunger > 40 && decayed.energy < 80, 'decay over time');
  pc.applyCare(pet, 'feed', 2000000);
  assert.equal(pet.fedAt, 2000000, 'same free fedAt stamp as /profile pet feed');
  assert.equal(pet.watch.lastMood, 'eating');
  assert.match(pet.watch.journal.at(-1).text, /filled the bowl/);
  for (let i = 0; i < 10; i++) pc.applyCare(pet, 'wash', 2000000 + i);
  assert.equal(pet.watch.care.cleanliness, 100, 'capped');
  for (let i = 0; i < 10; i++) pc.applyCare(pet, 'play', 2000000 + i);
  assert.ok(pet.watch.care.energy >= 0 && pet.watch.care.happiness <= 100);
  pc.applyCare(pet, 'sleep', 3000000);
  assert.equal(pet.watch.lastMood, 'sleeping');
  assert.equal(pc.applyCare(pet, 'nope'), null);
  assert.match(pc.careLine(pet, 3000000), /Hunger/);
});

test('care GIFs are real looping GIFs for every species + care', async () => {
  for (const sp of petsLib.PET_SPECIES) {
    for (const id of pc.CARE_IDS) {
      const gif = await pc.careGif({ species: sp.id, name: 'Test' }, id);
      assert.equal(gif.subarray(0, 6).toString(), 'GIF89a', `${sp.id}/${id}`);
      assert.ok(gif.length > 5000, `${sp.id}/${id}`);
      assert.ok(pc.CARE[id].captions[sp.id], `${sp.id}/${id} caption`);
    }
  }
});

test('care subs + buttons: ephemeral GIF, stats shown, owner-only care', async () => {
  const { ctx, pet } = fakeCtx('frog', 'Pond');
  for (const sub of pc.CARE_IDS) {
    const ix = fakeIx(sub, { name: 'Pond' });
    await pc.handlePetCommand(ctx, ix);
    assert.equal(ix.deferredWith.ephemeral, true, sub);
    assert.equal(ix.edits[0].files[0].name, `pet-${sub}.gif`, sub);
    assert.match(embedText(ix.edits[0]), /Hunger/, sub);
    const ids = ix.edits[0].components.flatMap(r => r.toJSON().components.map(c => c.custom_id));
    for (const id of pc.CARE_IDS) assert.ok(ids.includes(`petcmd:care:111:${id}`), `${sub} button ${id}`);
  }
  assert.ok(pet.fedAt > 0);
  assert.equal(pet.watch.journal.filter(e => e.habit.startsWith('care-')).length, 4);
  // card/list replies carry care buttons too
  for (const sub of ['list', 'view']) {
    const ix = fakeIx(sub, { name: 'Pond' });
    await pc.handlePetCommand(ctx, ix);
    const ids = ix.replies[0].components.flatMap(r => r.toJSON().components.map(c => c.custom_id));
    assert.ok(ids.includes('petcmd:care:111:feed'), sub);
  }
  // own care button works, someone else's pet refused
  const own = { customId: 'petcmd:care:111:feed', user: { id: '111' }, member: null,
    async deferReply(p) { this.d = p; }, async editReply(p) { this.p = p; } };
  assert.equal(await pc.handlePetComponent(ctx, own), true);
  assert.match(embedText(own.p), /food bowl/);
  const other = { customId: 'petcmd:care:222:feed', user: { id: '111' }, member: null,
    async reply(p) { this.p = p; } };
  assert.equal(await pc.handlePetComponent(ctx, other), true);
  assert.match(other.p.content, /Only the owner/);
  // panel carries the four care buttons
  const panelIds = pc.panelPayload().components.flatMap(r => r.toJSON().components.map(c => c.custom_id));
  for (const id of pc.CARE_IDS) assert.ok(panelIds.includes(`petcmd:panel:${id}`), id);
  assert.equal(new Set(panelIds).size, panelIds.length);
});
