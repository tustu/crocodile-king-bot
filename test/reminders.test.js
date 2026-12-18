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

test('recipient matching: normalized tokens/decorations, not embedded words', () => {
  for (const v of ['lucky', 'Lucky123', '123lucky', 'xXluckyXx', 'xxLucky', 'Lucky_xX', '🐊 Lucky 🐊', "Lucky's", 'LuckyDog']) {
    assert.equal(rem.valueMatches(v, 'lucky'), true, v);
  }
  for (const v of ['unlucky', 'luckyy', 'theluckyone', 'luck', 'dillon']) {
    assert.equal(rem.valueMatches(v, 'lucky'), false, v);
  }
  assert.equal(rem.valueMatches("Dillon's Dog", 'dillon'), true);
  assert.equal(rem.valueMatches('xXdillonXx', 'dillon'), true);
});

test('resolution: search + cache + fetch merged, exactly one candidate only', async () => {
  const sent = []; const searches = [];
  const lucky = member('10', 'xXluckyXx', sent);
  const dillon = member('20', 'someone', sent, "Dillon's");
  const cache = new Map([[dillon.id, dillon]]);
  const fetched = new Map([[lucky.id, lucky], [dillon.id, dillon], ['30', member('30', 'unlucky', sent)]]);
  const g = { members: {
    cache,
    search: async (opts) => { searches.push(opts); return new Map(opts.query === 'lucky' ? [[lucky.id, lucky]] : []); },
    fetch: async () => fetched,
  } };
  const store = fakeStore();
  const recipients = await rem.resolveRecipients(store, g);
  assert.deepEqual(searches, [{ query: 'lucky', limit: 10 }, { query: 'dillon', limit: 10 }]);
  assert.equal(recipients.lucky.userId, '10');
  assert.equal(recipients.dillon.userId, '20');
});

test('resolution: ambiguous candidates resolve nobody for that name', async () => {
  const sent = [];
  const members = [member('1', 'lucky123', sent), member('2', 'xXluckyXx', sent), member('3', 'dillon', sent)];
  const store = fakeStore();
  const recipients = await rem.resolveRecipients(store, guild(members));
  assert.equal(recipients.lucky, undefined);
  assert.equal(recipients.dillon.userId, '3');
  assert.deepEqual(await rem.reminderSweep({ store, guild: guild(members), now: new Date('2026-12-18T12:30:00Z') }), ['dillon']);
  assert.deepEqual(sent.map(s => s.id), ['3']);
});

test('resolution: search-only candidate is captured when fetch/cache miss it', async () => {
  const sent = [];
  const lucky = member('10', 'lucky.777', sent);
  const dillon = member('20', 'dillon', sent);
  const g = { members: {
    cache: new Map([[dillon.id, dillon]]),
    search: async ({ query }) => new Map(query === 'lucky' ? [[lucky.id, lucky]] : []),
    fetch: async () => new Map([[dillon.id, dillon]]),
  } };
  const recipients = await rem.resolveRecipients(fakeStore(), g);
  assert.equal(recipients.lucky.userId, '10');
  assert.equal(recipients.dillon.userId, '20');
});

test('claim button in DM payload, dated per recipient', () => {
  const p = rem.reminderPayload('lucky', '2026-12-19');
  const btn = p.components[0].components[0].data;
  assert.equal(btn.custom_id, 'reminder:claim:2026-12-19:lucky');
  assert.match(btn.label, /Done/);
  assert.match(p.embeds[0].data.description, /1,000 Swamp Bucks \+ 100 XP/);
  assert.deepEqual(rem.parseClaimCustomId('reminder:claim:2026-12-19:dillon'), { date: '2026-12-19', name: 'dillon' });
  assert.equal(rem.parseClaimCustomId('reminder:claim:2026-12-19:someone'), null);
});

test('claim: recipient only, once per date, 1000 SB idempotent key + 100 XP, stamp before grant', async () => {
  const store = fakeStore({ reminders: { recipients: { lucky: { userId: '1' }, dillon: { userId: '2' } },
    sent: { '2026-12-18:lucky': { status: 'skipped-owner' }, '2026-12-18:dillon': { status: 'skipped-owner' } } },
    users: { 1: { userId: '1', swampBucks: 50, xp: 0 } } });
  store.user = (id) => store.data.users[id] || (store.data.users[id] = { userId: id, swampBucks: 0, xp: 0 });
  const adjusts = []; const xps = []; const order = [];
  const deps = { store,
    bucksBridge: { adjust: async (rec, amt, reason, key) => { order.push(store.data.reminders.claims['2026-12-19:lucky'].status); adjusts.push([rec.userId, amt, reason, key]); rec.swampBucks += amt; } },
    awardXp: async (id, xp) => { xps.push([id, xp]); store.data.users[id].xp += xp; } };
  const ix = (uid, cid) => ({ user: { id: uid }, customId: cid, replies: [], reply: async function (r) { this.replies.push(r); } });
  // Dillon cannot claim Lucky's button
  let i = ix('2', 'reminder:claim:2026-12-19:lucky');
  assert.equal(await rem.handleReminderClaim(deps, i), true);
  assert.equal(adjusts.length, 0); assert.match(i.replies[0].content, /other reminder recipient/);
  assert.equal(i.replies[0].ephemeral, true);
  // Lucky claims
  i = ix('1', 'reminder:claim:2026-12-19:lucky');
  await rem.handleReminderClaim(deps, i);
  assert.deepEqual(adjusts, [['1', 1000, 'reminder follow-through', 'reminder-claim:2026-12-19:lucky']]);
  assert.deepEqual(xps, [['1', 100]]);
  assert.deepEqual(order, ['claimed']); // stamp saved before grant
  assert.equal(store.data.users['1'].swampBucks, 1050);
  assert.equal(store.data.reminders.claims['2026-12-19:lucky'].status, 'paid');
  assert.match(i.replies[0].content, /\+1,000 Swamp Bucks \+ 100 XP/);
  // Second tap same date: no double
  i = ix('1', 'reminder:claim:2026-12-19:lucky');
  await rem.handleReminderClaim(deps, i);
  assert.equal(adjusts.length, 1); assert.match(i.replies[0].content, /Already claimed/);
  // Next date pays again; skipped 2026-12-18 sent stamps untouched
  i = ix('1', 'reminder:claim:2026-12-20:lucky');
  await rem.handleReminderClaim(deps, i);
  assert.equal(adjusts.length, 2);
  assert.equal(store.data.reminders.sent['2026-12-18:lucky'].status, 'skipped-owner');
  // Non-reminder id not handled
  assert.equal(await rem.handleReminderClaim(deps, ix('1', 'bm:browse')), false);
});
