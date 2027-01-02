'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLE_NAME, MEMBER_ID, ensureNamedRole } = require('../src/namedrole');

function harness(existingRole, memberHas) {
  const roles = new Map();
  if (existingRole) roles.set(existingRole.id, existingRole);
  const memberRoles = new Set(memberHas && existingRole ? [existingRole.id, 'keep-me'] : ['keep-me']);
  const created = [];
  const member = {
    id: MEMBER_ID,
    roles: {
      cache: { has: id => memberRoles.has(id) },
      add: async role => { memberRoles.add(role.id); },
    },
  };
  const guild = {
    id: 'g1',
    roles: {
      cache: { find: fn => [...roles.values()].find(fn) || null },
      fetch: async () => ({ find: fn => [...roles.values()].find(fn) || null }),
      create: async opts => {
        const role = { id: 'role-new', name: opts.name };
        roles.set(role.id, role); created.push(opts);
        return role;
      },
    },
    members: { cache: new Map([[MEMBER_ID, member]]), fetch: async () => member },
  };
  const ctx = {
    config: { guildId: 'g1' },
    client: { guilds: { cache: { get: id => (id === 'g1' ? guild : null), first: () => guild } } },
  };
  return { ctx, created, memberRoles };
}

test('creates exact role and gives it, keeping existing roles', async () => {
  const h = harness(null, false);
  const r = await ensureNamedRole(h.ctx);
  assert.equal(ROLE_NAME, '🐊Swamp Department of Ass Affairs');
  assert.equal(MEMBER_ID, '638277564455976960');
  assert.deepEqual(h.created.map(c => c.name), ['🐊Swamp Department of Ass Affairs']);
  assert.ok(h.memberRoles.has('role-new'));
  assert.ok(h.memberRoles.has('keep-me'), 'existing roles kept');
  assert.equal(r.created, true); assert.equal(r.added, true);
});

test('idempotent: existing role + already held = no create, no re-add', async () => {
  const h = harness({ id: 'role-x', name: ROLE_NAME }, true);
  const r = await ensureNamedRole(h.ctx);
  assert.equal(h.created.length, 0);
  assert.equal(r.created, false); assert.equal(r.added, false);
  assert.ok(h.memberRoles.has('role-x') && h.memberRoles.has('keep-me'));
});

test('existing role not held: gives it without creating a duplicate', async () => {
  const h = harness({ id: 'role-x', name: ROLE_NAME }, false);
  const r = await ensureNamedRole(h.ctx);
  assert.equal(h.created.length, 0);
  assert.equal(r.added, true);
  assert.ok(h.memberRoles.has('role-x'));
});
