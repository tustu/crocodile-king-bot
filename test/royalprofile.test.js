'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const pc = require('../src/profilecard');

function rec(over = {}) {
  return Object.assign({ userId: 'u1', xp: 3600, swampBucks: 600, streak: 3, rep: 6, faction: 'kings-court', frames: [], backgrounds: [] }, over);
}

test('royal: clan themes for all three clans + none', () => {
  for (const f of ['kings-court', 'cypress-clan', 'glowshroom-circle', null]) {
    const t = pc.themeFor(rec({ faction: f }), pc.blankProfile());
    assert.ok(t.name && t.accent && t.moon && t.gold);
  }
  assert.equal(pc.themeFor(rec({ faction: 'cypress-clan' }), pc.blankProfile()).name, 'Cypress Clan');
});

test('royal: ALL options are buttons, paginated, owner pages gated', () => {
  const actions = pc.PROFILE_BUTTONS.map(b => b.action);
  for (const a of ['achievements', 'collection', 'pets', 'guestbook', 'gift', 'rep', 'stats', 'clan', 'inventory', 'like',
    'customize', 'background', 'frame', 'showcase', 'bio', 'title', 'pet-equip', 'shop', 'signature', 'animated',
    'bond', 'seasonal', 'holographic', 'privacy', 'mood', 'layout', 'color', 'save']) {
    assert.ok(actions.includes(a), `button ${a}`);
    assert.deepEqual(pc.parseCustomId(pc.btnId(a, 'u1')), { kind: 'btn', action: a, ownerId: 'u1' });
  }
  const ownerP1 = pc.buildProfileButtons('u1', true, 1, pc.blankProfile());
  const ownerP3 = pc.buildProfileButtons('u1', true, 3, pc.blankProfile());
  const guest = pc.buildProfileButtons('u1', false, 3, pc.blankProfile());
  assert.ok(ownerP1.length <= 5 && ownerP3.length <= 5);
  const guestIds = guest.flatMap(r => r.components.map(c => c.data.custom_id));
  assert.ok(!guestIds.some(id => id.includes('customize') || id.includes('save')), 'guest sees no owner buttons');
  assert.ok(ownerP3.flatMap(r => r.components.map(c => c.data.custom_id)).some(id => id.includes('save')));
});

test('royal: background shop charges Bucks, seasonal gated, clan free', () => {
  const r = rec(); const p = pc.ensureProfile(r);
  let out = pc.buyProfileBg(r, p, 'blood-moon');
  assert.equal(out.ok, true); assert.equal(out.charged, 500); assert.equal(r.swampBucks, 100);
  out = pc.buyProfileBg(r, p, 'golden-throne');
  assert.equal(out.ok, false, 'cannot afford');
  out = pc.buyProfileBg(r, p, 'clan');
  assert.equal(out.ok, true); assert.equal(p.cardBg, null);
  const june = new Date(2026, 5, 15);
  assert.equal(pc.buyProfileBg(r, p, 'christmas', june).ok, false, 'out of season');
  assert.equal(pc.buyProfileBg(r, p, 'christmas', new Date(2026, 11, 15)).ok, true, 'in season');
});

test('royal: level frames unlock by level', () => {
  const p = pc.blankProfile();
  assert.equal(pc.equipLevelFrame(p, 'gold', 6).ok, false);
  assert.equal(pc.equipLevelFrame(p, 'silver', 6).ok, true);
  assert.equal(p.levelFrame, 'silver');
});

test('royal: likes toggle, visitors count, featured shelf max 3', () => {
  const p = pc.blankProfile();
  assert.equal(pc.toggleLike(p, 'u1', 'u1').ok, false, 'no self-like');
  assert.equal(pc.toggleLike(p, 'u2', 'u1').count, 1);
  assert.equal(pc.toggleLike(p, 'u2', 'u1').count, 0);
  pc.recordVisit(p, 'u1', 'u1'); assert.equal(p.visitors, 0);
  pc.recordVisit(p, 'u2', 'u1'); assert.equal(p.visitors, 1);
  pc.setFeatured(p, 1, 'KB'); pc.setFeatured(p, 2, 'Voodoll'); pc.setFeatured(p, 3, 'Lucky');
  assert.deepEqual(p.featured, ['KB', 'Voodoll', 'Lucky']);
  assert.equal(pc.setFeatured(p, 4, 'X').ok, false);
});

test('royal: bond needs mutual accept', () => {
  const p = pc.blankProfile();
  assert.equal(pc.proposeBond(p, 'married', 'u2', 'Partner').ok, true);
  assert.equal(pc.acceptBond(p, 'u2', 'Partner').ok, false, 'proposer cannot accept own');
  const r = pc.acceptBond(p, 'u1', 'Owner');
  assert.equal(r.ok, true);
  assert.match(pc.bondLabel(p), /Married to Partner/);
});

test('royal: holographic at level 20+ or booster; presence activity', () => {
  assert.equal(pc.isHolographic(rec({ xp: 0 }), {}), false);
  assert.equal(pc.isHolographic(rec({ xp: 0 }), { isBooster: true }), true);
  assert.equal(pc.isHolographic(rec({ xp: 999999 }), {}), true);
  assert.equal(pc.presenceActivity({ presence: { activities: [{ type: 2, name: 'Swamp Tunes' }] } }), 'Listening to Swamp Tunes');
  assert.equal(pc.presenceActivity(null), '');
});

test('royal: public reply has no empty showcase/guestbook fields', async () => {
  const r = rec(); const p = pc.ensureProfile(r); p.animated = false;
  const view = await pc.buildProfileReply({ user: { id: 'u1', username: 'Tester' }, rec: r, viewerId: 'u2', isBooster: false });
  const fields = view.embeds[0].data.fields || [];
  assert.equal(fields.length, 0, 'no empty fields');
  assert.equal(view.files[0].name, 'profile.png');
  assert.ok(view.components.length >= 2, 'buttons present');
});

test('royal: animated card is a GIF', async () => {
  const r = rec({ faction: 'glowshroom-circle' }); pc.ensureProfile(r).animated = true;
  const att = await pc.renderProfileCard({ user: { id: 'u1', username: 'Tester' }, rec: r, viewerId: 'u1', isBooster: true });
  assert.equal(att.name, 'profile.gif');
  assert.equal(att.attachment.subarray(0, 6).toString(), 'GIF89a');
});
