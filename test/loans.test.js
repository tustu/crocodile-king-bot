'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const loans = require('../src/loans');
const { buildCommands } = require('../src/deploy-commands');

function fakeClient(handler) {
  const calls = [];
  const client = loans.createLoans({
    base: 'https://swampology.com', secret: 'test-secret',
    fetchImpl: async (url, init) => {
      calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
      const r = handler(url, init);
      return { ok: r.status < 300, status: r.status, json: async () => r.body };
    },
  });
  return { client, calls };
}

test('commands registered: /loans, /loan subcommands, /clan loan', () => {
  const cmds = buildCommands();
  assert.ok(cmds.find(c => c.name === 'loans'));
  const loan = cmds.find(c => c.name === 'loan');
  assert.deepEqual(loan.options.map(o => o.name),
    ['apply', 'status', 'repay', 'offer', 'accept', 'decline', 'cancel']);
  const plans = loan.options[0].options[0].choices.map(c => c.value);
  assert.deepEqual(plans, ['counting', 'bump', 'quest', 'store', 'mystery-box', 'clan']);
  assert.ok(cmds.find(c => c.name === 'clan').options.find(o => o.name === 'loan'));
});

test('GET uses discordId + secret header; POST carries retry-safe keys', async () => {
  const { client, calls } = fakeClient(() => ({ status: 200, body: { ok: true, bucks: 10 } }));
  await client.getLoans('123');
  assert.match(calls[0].url, /\/api\/swamp-bucks\/loans\?discordId=123$/);
  assert.equal(calls[0].init.headers['x-swamp-bucks-secret'], 'test-secret');
  await client.postAction('123', 'repay', { amount: 5 }, 'key-1');
  assert.equal(calls[1].body.transactionKey, 'key-1');
  assert.equal(calls[1].body.idempotencyKey, 'key-1');
  assert.equal(calls[1].body.action, 'repay');
});

test('activity repayment amounts and duplicate block', async () => {
  const { client, calls } = fakeClient(() => ({ status: 200, body: { ok: true } }));
  const store = { data: {}, save() {} };
  assert.equal((await loans.activityRepay({ store }, 'u1', 'count', 'm1', client)).amount, 1);
  assert.equal((await loans.activityRepay({ store }, 'u1', 'bump', 'm2', client)).amount, 10);
  assert.equal((await loans.activityRepay({ store }, 'u1', 'quest', '2026-12-30', client)).amount, 25);
  const dup = await loans.activityRepay({ store }, 'u1', 'count', 'm1', client);
  assert.equal(dup.duplicate, true);
  assert.equal(calls.length, 3); // duplicate never reached the website
  assert.equal(calls[0].body.action, 'activity-repay');
});

test('purpose restriction: mystery funds cannot buy store goods', async () => {
  const body = { bucks: 1000, loans: [{ planId: 'mystery-box', purpose: 'mystery-box', status: 'active', restrictedAmount: 900 }] };
  const { client } = fakeClient(() => ({ status: 200, body }));
  assert.equal((await loans.purposeCheck('u1', 'store', 500, 1000, client)).ok, false);
  assert.equal((await loans.purposeCheck('u1', 'mystery-box', 500, 1000, client)).ok, true);
  assert.equal((await loans.purposeCheck('u1', 'store', 100, 1000, client)).ok, true); // unrestricted covers it
});

test('purpose check fails open when bank unreachable', async () => {
  const { client } = fakeClient(() => ({ status: 500, body: { error: 'x' } }));
  assert.equal((await loans.purposeCheck('u1', 'store', 500, 1000, client)).ok, true);
});

test('formatState renders plans, loans, offers defensively', () => {
  const text = loans.formatState({
    bucks: 2500,
    plans: [{ id: 'counting', name: 'Counting Loan', amount: 500, interestRate: 0, termDays: 7, eligible: true }],
    loans: [{ planName: 'Store Loan', balance: 300, status: 'active', id: 'L1' }],
    offers: [{ fromDiscordId: '9', amount: 100, id: 'O1' }],
  }, '🏦 **Your loans**');
  assert.match(text, /Counting Loan/);
  assert.match(text, /owes \*\*300 SB\*\*/);
  assert.match(text, /O1/);
});

test('activity repayment refreshes the Discord balance mirror', async () => {
  const { client } = fakeClient(() => ({ status: 200, body: { ok: true } }));
  let synced = 0;
  const ctx = {
    store: { data: {}, save() {}, user: id => ({ userId: id }) },
    bucksBridge: { syncRecord: async () => { synced++; } },
  };
  const r = await loans.activityRepay(ctx, 'u9', 'bump', 'm9', client);
  assert.equal(r.ok, true);
  assert.equal(synced, 1);
});
