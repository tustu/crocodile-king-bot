'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const rem = require('../src/reminders');

function fakeStore(data = {}) { return { data, saves: 0, save() { this.saves++; } }; }
function member(id, username, sent, displayName) {
  return { id, displayName: displayName || username, user: { id, username, globalName: null },
    send: async (p) => { sent.push({ id, p }); } };
}
function guild(members) {
  const cache = new Map(members.map(m => [m.id, m]));
  return { members: { cache, fetch: async (id) => id ? cache.get(id) : cache } };
}

test('timezone: due 7:30 AM Eastern winter and summer, not before', () => {
  assert.equal(rem.isDue(new Date('2026-12-18T12:29:00Z')), false); // 7:29 EST
  assert.equal(rem.isDue(new Date('2026-12-18T12:30:00Z')), true);  // 7:30 EST
  assert.equal(rem.isDue(new Date('2026-07-18T11:29:00Z')), false); // 7:29 EDT
  assert.equal(rem.isDue(new Date('2026-07-18T11:30:00Z')), true);  // 7:30 EDT
  assert.equal(rem.easternParts(new Date('2026-12-18T04:30:00Z')).date, '2026-12-17');
});

test('today catch-up + recipients only: Lucky and Dillon, nobody else', async () => {
  const store = fakeStore({ config: { keep: 1 }, users: { x: { xp: 5 } } }); const sent = [];
  const g = guild([member('1', 'Lucky', sent), member('2', 'someone', sent, 'Dillon'), member('3', 'irish_tanker', sent), member('4', 'redapting', sent)]);
  // 2026-12-17 evening Eastern: catch-up sends today once
  const done = await rem.reminderSweep({ store, guild: g, now: new Date('2026-12-18T00:16:00Z') });
  assert.deepEqual(done.sort(), ['dillon', 'lucky']);
  assert.deepEqual(sent.map(s => s.id).sort(), ['1', '2']);
  assert.equal(store.data.reminders.recipients.lucky.userId, '1');
  assert.equal(store.data.reminders.recipients.dillon.userId, '2');
  const p = sent[0].p;
  assert.equal(p.embeds[0].data.color, 0xd4a017);
  assert.match(p.embeds[0].data.description, /daily faction stuff/);
  assert.match(p.embeds[0].data.description, /who needs verified/);
  assert.match(p.embeds[0].data.description, /Bump the server daily/);
  assert.match(p.embeds[0].data.description, /@irish_tanker @redapting/);
  assert.equal(p.files[0].name, 'swamp-reminder.png');
  assert.ok(fs.existsSync(rem.IMAGE));
  assert.deepEqual(store.data.config, { keep: 1 });
  assert.deepEqual(store.data.users, { x: { xp: 5 } });
});

test('dedupe: restart/import same day no repeat, next day sends again', async () => {
  const store = fakeStore(); const sent = [];
  const g = guild([member('1', 'lucky', sent), member('2', 'dillon', sent)]);
  await rem.reminderSweep({ store, guild: g, now: new Date('2026-12-18T00:16:00Z') }); // Dec 17 ET
  const restarted = fakeStore(JSON.parse(JSON.stringify(store.data)));
  assert.deepEqual(await rem.reminderSweep({ store: restarted, guild: g, now: new Date('2026-12-18T03:00:00Z') }), []);
  assert.equal(sent.length, 2);
  await rem.reminderSweep({ store: restarted, guild: g, now: new Date('2026-12-18T12:30:00Z') }); // Dec 18 7:30am ET
  assert.equal(sent.length, 4);
  assert.deepEqual(await rem.reminderSweep({ store: restarted, guild: g, now: new Date('2026-12-18T12:31:00Z') }), []);
  assert.equal(sent.length, 4);
});

test('before 7:30am: nothing sent, nothing stamped', async () => {
  const store = fakeStore(); const sent = [];
  const g = guild([member('1', 'lucky', sent), member('2', 'dillon', sent)]);
  assert.deepEqual(await rem.reminderSweep({ store, guild: g, now: new Date('2026-12-18T12:00:00Z') }), []);
  assert.equal(sent.length, 0);
  assert.equal(store.data.reminders, undefined);
});

test('DM failure: stamped, logged, no retry, other recipient still gets theirs', async () => {
  const store = fakeStore(); const sent = []; const logs = [];
  const bad = member('1', 'lucky', sent); bad.send = async () => { throw new Error('Cannot send messages to this user'); };
  const g = guild([bad, member('2', 'dillon', sent)]);
  await rem.reminderSweep({ store, guild: g, now: new Date('2026-12-18T12:30:00Z'), log: { warn: (...a) => logs.push(a.join(' ')) } });
  assert.equal(sent.length, 1);
  assert.equal(store.data.reminders.sent['2026-12-18:lucky'].status, 'failed');
  assert.equal(logs.length, 1);
  assert.deepEqual(await rem.reminderSweep({ store, guild: g, now: new Date('2026-12-18T13:00:00Z') }), []);
});

test('unresolved recipient: no stamp, sends later same day once found', async () => {
  const store = fakeStore(); const sent = [];
  await rem.reminderSweep({ store, guild: guild([member('2', 'dillon', sent)]), now: new Date('2026-12-18T12:30:00Z') });
  assert.equal(store.data.reminders.sent['2026-12-18:lucky'], undefined);
  await rem.reminderSweep({ store, guild: guild([member('1', 'Lucky', sent), member('2', 'dillon', sent)]), now: new Date('2026-12-18T15:00:00Z') });
  assert.deepEqual(sent.map(s => s.id).sort(), ['1', '2']);
});
