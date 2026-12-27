'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rem = require('../src/reminders');
function fakeStore(data = {}) { return { data, saves: 0, save() { this.saves++; },
  user(id) { this.data.users = this.data.users || {}; return this.data.users[id] = this.data.users[id] || { userId: id }; } }; }

test('reminder DMs STOPPED: sweep sends nothing ever, any time', async () => {
  const sent = [];
  const member = (id, username) => ({ id, user: { id, username }, send: async (p) => sent.push(p) });
  const cache = new Map([['1', member('1', 'lucky')], ['2', member('2', 'dillon')]]);
  const guild = { members: { cache, fetch: async () => cache } };
  for (const now of [new Date('2026-12-28T12:30:00Z'), new Date('2027-01-01T00:00:00Z'), new Date()])
    assert.deepEqual(await rem.reminderSweep({ store: fakeStore(), guild, now,
      fetchUser: async (id) => cache.get(id) }), []);
  assert.equal(sent.length, 0);
});
test('index no longer schedules reminder sweep', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.doesNotMatch(src, /swampReminderSweep/);
  assert.match(src, /Reminder DMs to Lucky\/Dillon STOPPED/);
});
test('✅ Done claim on already-sent DM still pays once, only that recipient', async () => {
  const store = fakeStore({ reminders: { recipients: { lucky: { userId: '1' }, dillon: { userId: '2' } }, sent: {}, claims: {} } });
  const paid = [];
  const deps = { store,
    bucksBridge: { adjust: async (rec, amt) => paid.push(['bucks', rec.userId, amt]) },
    awardXp: async (id, xp) => paid.push(['xp', id, xp]) };
  const ix = (userId) => ({ customId: 'reminder:claim:2026-12-27:lucky', user: { id: userId },
    replies: [], async reply(p) { this.replies.push(p.content); } });
  const wrong = ix('2'); await rem.handleReminderClaim(deps, wrong);
  assert.match(wrong.replies[0], /other reminder recipient/); assert.equal(paid.length, 0);
  const ok = ix('1'); await rem.handleReminderClaim(deps, ok);
  assert.match(ok.replies[0], /\+1,000 Swamp Bucks \+ 100 XP/);
  assert.deepEqual(paid, [['bucks', '1', 1000], ['xp', '1', 100]]);
  const again = ix('1'); await rem.handleReminderClaim(deps, again);
  assert.match(again.replies[0], /Already claimed/); assert.equal(paid.length, 2);
});
