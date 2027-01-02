'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rewards = require('../src/rewards');
const carousel = require('../src/carousel');
const { buildCommands } = require('../src/deploy-commands');

function fakeCtx() {
  const users = {};
  return {
    tz: 'America/Halifax', isMod: true, isAdmin: true,
    config: { guildId: 'g1', countingChannelId: 'count1', rewardsChannelId: 'rewards1', rewardRoleIds: { 'voodoo-vip': 'role-vip' } },
    store: {
      data: { users },
      user(id) { if (!users[id]) users[id] = { swampBucks: 0, unlockedTitles: [] }; return users[id]; },
      save() {}, setConfig() {},
    },
    bucksBridge: { adjust: async (rec, n) => { rec.swampBucks += n; } },
    isBooster: () => false,
  };
}
function fakeMember(id) {
  const roles = new Set();
  return { id, roles: { cache: { has: (r) => roles.has(r) }, add: async (r) => roles.add(r), _set: roles } };
}

test('new catalogs: 13 kings, 8 mens dolls, 9 relics, 37 stickers, art on disk', () => {
  assert.equal(rewards.KINGS.length, 13);
  assert.equal(rewards.MENDOLLS.length, 8);
  assert.equal(rewards.RELICS.length, 9);
  assert.equal(rewards.STICKERS.length, 37);
  assert.equal(rewards.ALL_CARDS.length, 102);
  assert.equal(rewards.findCard('king', 'lucky').rarity, 'legendary');
  assert.equal(rewards.findCard('king', 'Swamp Mascot Gator').rarity, 'mythical');
  assert.equal(rewards.findCard('mendoll', 'gator-doll').rarity, 'mythical');
  assert.equal(rewards.findCard('relic', 'glow-mushroom-pendant').name, 'Glow Mushroom Pendant');
  assert.equal(rewards.findCard('sticker', 'bud').name, 'Bud');
  for (const c of rewards.ALL_CARDS) assert.ok(rewards.assetExists(c.file), c.file);
  for (const rel of Object.values(carousel.SOUNDS)) assert.ok(rewards.assetExists(rel), rel);
  // trade/gift/wishlist refs for new kinds
  assert.equal(rewards.parseItemRef('king:lucky').card.kind, 'king');
  assert.equal(rewards.parseItemRef('mendoll:gator-doll').card.kind, 'mendoll');
  assert.equal(rewards.parseItemRef('relic:gator-crest').card.kind, 'relic');
  assert.equal(rewards.parseItemRef('sticker:bud').card.kind, 'sticker');
});

test('mens commands registered with owner subs, total <= 100', () => {
  const cmds = buildCommands();
  assert.ok(cmds.length <= 100);
  const byName = Object.fromEntries(cmds.map(c => [c.name, c]));
  const subs = (n) => byName[n].options.filter(o => o.type === 1).map(o => o.name);
  assert.deepEqual(subs('menscollection'), ['showcase', 'collection', 'missing', 'inspect', 'carousel']);
  assert.deepEqual(subs('menstickers'), ['showcase', 'collection', 'missing', 'inspect', 'carousel']);
  assert.deepEqual(subs('carousel'), ['open']);
  for (const c of cmds) assert.ok((c.options || []).filter(o => o.type === 1).length <= 25, c.name);
});

test('counting announces Voodoo VIP once ever, then silent', async () => {
  const ctx = fakeCtx();
  const member = fakeMember('u1');
  const sent = []; const sentCounting = [];
  const rewardsChannel = { id: 'rewards1', name: 'rewards', messages: {}, send: async (p) => { sent.push(p.content || ''); return { id: 'r1' }; } };
  const guild = { roles: { cache: { find: () => null } },
    channels: { fetch: async (id) => (id === 'rewards1' ? rewardsChannel : null), cache: new Map([['rewards1', rewardsChannel]]) } };
  const msg = (content) => ({
    content, channelId: 'count1', guild, member,
    author: { id: 'u1', bot: false },
    reactions: [], react: async function (e) { this.reactions.push(e); },
    channel: { send: async (t) => { sentCounting.push(t); } },
  });
  await rewards.handleCountingMessage(ctx, msg('10')); // baseline + first grant
  await rewards.handleCountingMessage(ctx, msg('11'));
  // simulate role wiring reset + role lost: still no re-announce
  ctx.config.rewardRoleIds = {};
  member.roles._set.clear();
  await rewards.handleCountingMessage(ctx, msg('12'));
  await rewards.handleCountingMessage(ctx, msg('13'));
  const vipNotes = sent.filter(t => /Voodoo VIP/.test(t));
  assert.equal(vipNotes.length, 1, `announced once in rewards, got: ${JSON.stringify(sent)}`);
  assert.equal(sentCounting.length, 0, 'never posted in counting');
});

test('carousel customIds parse, payload buttons, sound mapping, pet', () => {
  assert.deepEqual(carousel.parseCarouselId('carousel:flip:kings:3:0'),
    { action: 'flip', collection: 'kings', index: 3, flipped: false });
  assert.equal(carousel.parseCarouselId('rewards:queens'), null);
  assert.equal(carousel.parseCarouselId('carousel:flip:nope:3:0'), null);
  const ctx = fakeCtx();
  const p = carousel.carouselPayload(ctx, 'u1', 'kings', 6, false); // Dillon's Dog
  assert.equal(p.card.name, "Dillon's Dog");
  const ids = p.components.flatMap(r => r.components.map(b => b.data.custom_id));
  assert.ok(ids.some(id => id.startsWith('carousel:pet:kings:6')));
  assert.ok(ids.some(id => id.startsWith('carousel:flip:kings:6')));
  assert.ok(ids.some(id => id.startsWith('carousel:sound:kings:6')));
  assert.equal(carousel.soundFor(rewards.findCard('king', 'lucky')), 'lucky-laugh');
  assert.equal(carousel.soundFor(rewards.findCard('king', 'dillons-dog')), 'dog-bark'); // actual bark, owner rule
  assert.equal(carousel.soundFor(rewards.findCard('relic', 'gator-crest')), 'gator-crest-unlock');
  assert.equal(carousel.soundFor(rewards.findCard('king', 'mystery-box')), 'mystery-box-firecracker');
  assert.equal(carousel.soundFor(rewards.findCard('queen', 'aria')), 'aria-doll');
  assert.equal(carousel.soundFor(rewards.findCard('doll', 'kb')), 'kb-doll');
  assert.equal(carousel.soundFor(rewards.findCard('mendoll', 'gator-doll')), 'gator-doll');
  assert.equal(carousel.soundFor(rewards.findCard('mendoll', 'dillons-dog-doll')), 'dog-bark');
  assert.equal(carousel.soundFor(rewards.findCard('sticker', 'queen-raven')), 'raven-doll');
  for (const f of Object.values(carousel.SOUNDS)) assert.ok(require('fs').existsSync('assets/rewards/' + f), f);
});

test('flip GIF is a real animated GIF89a', async () => {
  const gif = await carousel.flipGif(rewards.findCard('king', 'lucky'), true);
  assert.equal(gif.slice(0, 6).toString(), 'GIF89a');
  assert.ok(gif.length > 50000);
  assert.equal(gif[gif.length - 1], 0x3b);
});

test('carousel sound respects mute, pet answers for the dog', async () => {
  const ctx = fakeCtx();
  const replies = [];
  const ix = (customId) => ({
    customId, user: { id: 'u1', username: 'u1' }, member: fakeMember('u1'),
    reply: async (p) => { replies.push(p); }, followUp: async (p) => { replies.push(p); },
    update: async (p) => { replies.push(p); },
  });
  await carousel.handleCarouselComponent(ctx, ix('carousel:sound:kings:0:0'));
  assert.ok(replies[0].files.length === 1, 'wav attached when unmuted');
  await carousel.handleCarouselComponent(ctx, ix('carousel:mute:kings:0:0'));
  replies.length = 0;
  await carousel.handleCarouselComponent(ctx, ix('carousel:sound:kings:0:0'));
  assert.match(replies[0].content, /muted/);
  assert.ok(!replies[0].files);
  replies.length = 0;
  await carousel.handleCarouselComponent(ctx, ix('carousel:pet:kings:6:0'));
  assert.match(replies[0].content, /🐾/);
});
