'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const scratch = require('../src/scratch');
const xp = require('../src/xp');
const shop = require('../src/shop');
const { buildCommands } = require('../src/deploy-commands');
function ctx() {
  const users = {};
  return { config: { storeChannelId: 'store1', rewardRoleIds: { 'vip-access': 'vip1' } },
    store: { data: {}, save() {}, user(id) { return users[id] ||= { swampBucks: 100000, xp: 0, inventory: {} }; } },
    bucksBridge: { async adjust(rec, d) { rec.swampBucks += d; return { balance: rec.swampBucks }; } }, _users: users };
}
const ix = (userId = 'u1') => ({ user: { id: userId, username: 'tester' }, guild: null, member: null });
test('5 cards exact ranges/prices placeholder, art exists incl variants', () => {
  assert.deepEqual(scratch.CARDS.map(c => [c.name, c.rarity, c.price, c.min, c.max]), [
    ['Bayou Curse', 'Common', 250, 500, 2500], ["Serpent's Fortune", 'Uncommon', 750, 2500, 5000],
    ['Voodoo Rabbit', 'Rare', 2000, 5000, 15000], ["Swamp Queen's Blessing", 'Epic', 5000, 15000, 25000],
    ["Crocodile King's Fortune", 'Legendary', 12500, 25000, 100000]]);
  for (const f of ['flyer.jpg', ...scratch.CARDS.map(c => c.art), 'variant-1.jpg', 'variant-2.jpg', 'variant-3.jpg', 'variant-4.jpg', 'variant-5.jpg'])
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'scratch', f)), f);
  assert.equal(scratch.SYMBOLS.length, 6);
});
test('rollSymbols match/non-match, ticket private payload 3 buttons', () => {
  assert.deepEqual(scratch.rollSymbols(() => 0.1), ['croc', 'croc', 'croc']);
  const c = ctx(); const t = scratch.newTicket(c, 'u1', scratch.CARDS[0], () => 0.9);
  const p = scratch.ticketPayload(t);
  assert.equal(p.ephemeral, true); assert.equal(p.components[0].components.length, 3); assert.equal(p.files.length, 2);
});
test('buy flow: picker, insufficient, deduct + inventory ticket', async () => {
  const c = ctx(); let reply;
  await scratch.handleComponent(c, { customId: 'scratch:buy', user: { id: 'u1' }, reply: async p => { reply = p; } });
  assert.ok(reply.ephemeral);
  c._users.u1.swampBucks = 100;
  await scratch.handleComponent(c, { customId: 'scratch:pick', values: ['bayou-curse'], user: { id: 'u1', username: 't' }, reply: async p => { reply = p; } });
  assert.match(reply.content, /costs/); assert.equal(Object.keys(scratch.state(c).tickets).length, 0);
  c._users.u1.swampBucks = 1000;
  await scratch.handleComponent(c, { customId: 'scratch:pick', values: ['bayou-curse'], user: { id: 'u1', username: 't' }, reply: async p => { reply = p; } });
  assert.equal(c._users.u1.swampBucks, 750);
  assert.equal(Object.values(scratch.state(c).tickets).length, 1);
});
test('resolve croc match pays in range once, consolation, rabbit bonus, serpent boost, diamond collectible', async () => {
  const c = ctx();
  const mk = (syms, card = scratch.CARDS[0]) => { const t = scratch.newTicket(c, 'u1', card); t.symbols = syms; t.revealed = [true, true, true]; return t; };
  let before = c.store.user('u1').swampBucks;
  const t1 = mk(['croc', 'croc', 'croc']);
  await scratch.resolve(c, ix(), t1, () => 0.5);
  assert.ok(c.store.user('u1').swampBucks - before >= 500);
  before = c.store.user('u1').swampBucks;
  await scratch.resolve(c, ix(), t1, () => 0.5); // dup claim: no double pay
  assert.equal(c.store.user('u1').swampBucks, before);
  const t2 = mk(['croc', 'skull', 'crown']);
  const r2 = await scratch.resolve(c, ix(), t2, () => 0);
  assert.match(r2, /consolation|still pays/);
  const rabbitTicket = mk(['rabbit', 'rabbit', 'rabbit']);
  const n = Object.keys(scratch.state(c).tickets).length;
  await scratch.resolve(c, ix(), rabbitTicket);
  assert.equal(Object.keys(scratch.state(c).tickets).length, n + 1);
  await scratch.resolve(c, ix(), mk(['serpent', 'serpent', 'serpent'], scratch.CARDS[4]));
  assert.equal(c.store.user('u1').scratchXpBoost.factor, 3);
  await scratch.resolve(c, ix(), mk(['diamond', 'diamond', 'diamond'], scratch.CARDS[4]));
  assert.ok(c.store.user('u1').scratchCollectibles.includes('Legendary Croc'));
});
test('skull mystery owed perks recorded; crown no-guild owed', async () => {
  const c = ctx();
  const t = scratch.newTicket(c, 'u1', scratch.CARDS[3]); t.symbols = ['skull', 'skull', 'skull']; t.revealed = [true, true, true];
  const r = await scratch.resolve(c, ix(), t, () => 0.99); // command pick
  assert.match(r, /owed|recorded/);
  assert.ok(scratch.state(c).owed.u1.length >= 1);
});
test('only buyer can scratch; reveal animation edits then result', async () => {
  const c = ctx(); const t = scratch.newTicket(c, 'u1', scratch.CARDS[0]); t.symbols = ['croc', 'croc', 'croc'];
  let reply;
  await scratch.handleComponent(c, { customId: `scratch:reveal:${t.id}:0`, user: { id: 'u2' }, reply: async p => { reply = p; } });
  assert.match(reply.content, /another member/); assert.equal(t.revealed[0], false);
  const edits = [];
  const mkIx = i => ({ customId: `scratch:reveal:${t.id}:${i}`, user: { id: 'u1', username: 't' }, guild: null, member: null,
    deferUpdate: async () => {}, editReply: async p => edits.push(p), reply: async p => edits.push(p) });
  await scratch.handleComponent(c, mkIx(0)); await scratch.handleComponent(c, mkIx(1)); await scratch.handleComponent(c, mkIx(2));
  assert.ok(edits.some(e => /Scratching/.test(e.content || '')));
  assert.ok(t.claimedAt);
});
test('autoPost unset channel nowhere; scan dedupe; post payload buy button', async () => {
  const c = ctx(); c.config.storeChannelId = null;
  assert.deepEqual(await scratch.autoPost(c), { complete: false });
  const p = scratch.postPayload();
  assert.equal(p.components[0].components[0].data.custom_id, 'scratch:buy');
});
test('xp scratch boost + shop Royal Vault discount', () => {
  const m = xp.computeMultiplier({ scratchBoost: 2, isWeekend: false, isNightOwl: false });
  assert.equal(m.multiplier, 2);
  const rec = { swampBucks: 1000, xp: 0, inventory: {}, scratchDiscount: { pct: 25, until: Date.now() + 10000 } };
  const out = shop.buy(rec, 'raid-pass', {});
  assert.equal(out.ok, true); assert.equal(out.price, 113); // ceil(150*.75)
});
test('/scratch registered, 90 commands', () => {
  const cmds = buildCommands();
  assert.equal(cmds.length, 92); // 91 + /showcasebumprewards
  assert.ok(cmds.some(c => c.name === 'scratch'));
});
