'use strict';
const { describe, test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { postSwampArtChallenge, isChallengePost, payload,
  ANNOUNCE_KEY, TITLE, BODY, TEXT } = require('../src/swampartchallenge');

const EXPECTED_TEXT = [
  '🎨 Swamp Art Challenge • First Light of 2027',
  '',
  'The fireworks woke something up in the bayou. At sunrise, you find a party crown floating beside the dock and one wet footprint on the boards. What left it? 🐊',
  '',
  'Draw it, paint it, photograph it, or make an edit. Drop your piece in #swamp-art and give it a name. Rough sketches count. I wanna see who gives us a genuine swamp nightmare and who draws a hungover frog looking for his crown. 👑',
].join('\n');

function fakeMsg(id, authorId, title, pinned = false) {
  return { id, author: { id: authorId }, embeds: title ? [{ title }] : [],
    content: '', pinned, pinCalls: 0,
    async pin() { this.pinCalls++; this.pinned = true; } };
}
function fakeCtx({ existing = [], pinnedMsgs = [], sendError = null } = {}) {
  const sent = [];
  const channel = { id: 'art1',
    messages: {
      fetchPinned: async () => new Map(pinnedMsgs.map(m => [m.id, m])),
      fetch: async () => new Map(existing.map(m => [m.id, m])),
    },
    async send(p) {
      sent.push(p);
      // Stamp must already be in the books before the send happens.
      sent.stampedBeforeSend = !!(ctx.store.data.announces || {})[ANNOUNCE_KEY];
      if (sendError) throw sendError;
      const msg = fakeMsg('new1', 'bot1', TITLE);
      existing.push(msg);
      return msg;
    } };
  const guild = { id: 'g1', channels: {
    fetch: async () => channel, cache: new Map([['art1', channel]]) } };
  const ctx = {
    client: { user: { id: 'bot1' }, guilds: {
      cache: Object.assign(new Map([['g1', guild]]), { first: () => guild }),
      fetch: async () => guild } },
    config: { guildId: 'g1', artChannelId: 'art1' },
    store: { data: {}, saved: 0, save() { this.saved++; } },
  };
  return { ctx, sent, channel, existing };
}

describe('swamp art challenge (sequential: shared in-flight guard)', { concurrency: false }, () => {
test('exact owner text and image asset', () => {
  assert.equal(TEXT, EXPECTED_TEXT);
  assert.equal(TITLE, '🎨 Swamp Art Challenge • First Light of 2027');
  assert.ok(BODY.startsWith('The fireworks woke something up in the bayou.'));
  const p = payload();
  assert.equal(p.embeds[0].data.title, TITLE);
  assert.equal(p.embeds[0].data.description, BODY);
  assert.equal(p.embeds[0].data.image.url, 'attachment://first-light-2027.jpg');
  assert.equal(p.files[0].name, 'first-light-2027.jpg');
  const assetPath = path.join(__dirname, '..', 'assets', 'swampart', 'first-light-2027.jpg');
  assert.ok(fs.existsSync(assetPath));
  assert.ok(fs.statSync(assetPath).size > 100000);
});

test('posts once in Swamp Art, pinned, stamped before send, never reposts', async () => {
  const { ctx, sent, existing } = fakeCtx();
  const r1 = await postSwampArtChallenge(ctx);
  assert.equal(r1.posted, true);
  assert.equal(r1.pinned, true);
  assert.equal(sent.length, 1);
  assert.equal(sent.stampedBeforeSend, true);
  assert.equal(sent[0].embeds[0].data.title, TITLE);
  assert.equal(sent[0].embeds[0].data.description, BODY);
  assert.equal(existing[0].pinCalls, 1);
  assert.equal(ctx.store.data.announces[ANNOUNCE_KEY].channelId, 'art1');
  assert.equal(ctx.store.data.announces[ANNOUNCE_KEY].messageId, 'new1');
  // Boot + post-import + redeploy runs: stamp blocks every repost.
  for (let i = 0; i < 3; i++) {
    const r = await postSwampArtChallenge(ctx);
    assert.equal(r.posted, false);
    assert.equal(r.already, true);
  }
  assert.equal(sent.length, 1);
});

test('own existing post found by title scan: stamps + pins it, no second post', async () => {
  const mine = fakeMsg('old1', 'bot1', TITLE, false);
  const { ctx, sent } = fakeCtx({ existing: [mine] });
  const r = await postSwampArtChallenge(ctx);
  assert.equal(r.posted, false);
  assert.equal(r.already, true);
  assert.equal(r.messageId, 'old1');
  assert.equal(sent.length, 0);
  assert.equal(mine.pinCalls, 1);
  assert.equal(ctx.store.data.announces[ANNOUNCE_KEY].messageId, 'old1');
  assert.equal(ctx.store.data.announces[ANNOUNCE_KEY].existing, true);
});

test('pinned own post found, already pinned: no send, no re-pin', async () => {
  const mine = fakeMsg('pin1', 'bot1', TITLE, true);
  const { ctx, sent } = fakeCtx({ existing: [], pinnedMsgs: [mine] });
  const r = await postSwampArtChallenge(ctx);
  assert.equal(r.already, true);
  assert.equal(sent.length, 0);
  assert.equal(mine.pinCalls, 0);
});

test('same title by another author does not block the one post', async () => {
  const theirs = fakeMsg('x1', 'user1', TITLE);
  const other = fakeMsg('x2', 'bot1', '🎨 Swamp Art');
  const { ctx, sent } = fakeCtx({ existing: [theirs, other] });
  assert.equal(isChallengePost(theirs, 'bot1'), false);
  assert.equal(isChallengePost(other, 'bot1'), false);
  const r = await postSwampArtChallenge(ctx);
  assert.equal(r.posted, true);
  assert.equal(sent.length, 1);
});

test('unset art channel: posts nowhere, unstamped; wiring it later posts once', async () => {
  const { ctx, sent } = fakeCtx();
  ctx.config.artChannelId = null;
  const r1 = await postSwampArtChallenge(ctx);
  assert.equal(r1.posted, false);
  assert.equal(sent.length, 0);
  assert.ok(!(ctx.store.data.announces || {})[ANNOUNCE_KEY]);
  ctx.config.artChannelId = 'art1';
  const r2 = await postSwampArtChallenge(ctx);
  assert.equal(r2.posted, true);
  assert.equal(sent.length, 1);
});

test('unresolvable channel: unstamped, retry can still post', async () => {
  const { ctx, sent } = fakeCtx();
  const guild = ctx.client.guilds.cache.get('g1');
  guild.channels.fetch = async () => { throw Object.assign(new Error('Unknown Channel'), { code: 10003 }); };
  guild.channels.cache = new Map();
  const r1 = await postSwampArtChallenge(ctx);
  assert.equal(r1.posted, false);
  assert.equal(sent.length, 0);
  assert.ok(!(ctx.store.data.announces || {})[ANNOUNCE_KEY]);
});

test('send failure keeps the stamp: never reposts', async () => {
  const { ctx, sent } = fakeCtx({ sendError: new Error('Missing Permissions') });
  const r1 = await postSwampArtChallenge(ctx);
  assert.equal(r1.posted, false);
  assert.equal(sent.length, 1);
  assert.ok(ctx.store.data.announces[ANNOUNCE_KEY]);
  const r2 = await postSwampArtChallenge(ctx);
  assert.equal(r2.posted, false);
  assert.equal(r2.already, true);
  assert.equal(sent.length, 1);
});
});
