'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const sports = require('../src/bayousports');
const { buildCommands } = require('../src/deploy-commands');
// Fixtures in the exact shape of the owner's ESPN samples
// (scoreboard_23_o8ma.json = NHL, scoreboard__1__22_1lxf.json = NFL).
const ev = (shortName, date, state, detail, period, clock, home, hs, away, as, extra = {}) => ({
  id: shortName, date, shortName,
  status: { period, displayClock: clock, type: { state, detail, shortDetail: detail, completed: state === 'post' } },
  competitions: [{ competitors: [
    { homeAway: 'home', score: String(hs), team: { shortDisplayName: home }, ...(extra.home || {}) },
    { homeAway: 'away', score: String(as), team: { shortDisplayName: away }, ...(extra.away || {}) }] }],
});
const NHL = { leagues: [{ slug: 'nhl' }], events: [
  ev('PHI @ CHI', '2026-12-27T20:00Z', 'post', 'Final', 3, '0:00', 'Blackhawks', 3, 'Flyers', 1),
  ev('EDM @ CBJ', '2026-12-27T23:00Z', 'post', 'Final/OT', 4, '0:00', 'Blue Jackets', 3, 'Oilers', 4),
  ev('TOR @ BOS', '2026-12-28T00:30Z', 'in', '3rd Period', 3, '8:42', 'Bruins', 2, 'Maple Leafs', 3),
  ev('MTL @ OTT', '2026-12-28T04:30Z', 'pre', 'Scheduled', 0, '0:00', 'Senators', 0, 'Canadiens', 0),
]};
const NFL = { leagues: [{ slug: 'nfl' }], events: [
  ev('TB @ ATL', '2026-12-27T18:00Z', 'post', 'Final', 4, '0:00', 'Falcons', 9, 'Buccaneers', 26),
  ev('BUF @ KC', '2026-12-27T21:25Z', 'in', '4th Quarter', 4, '6:24', 'Chiefs', 17, 'Bills', 24),
  ev('NYG @ DET', '2026-12-29T01:15Z', 'pre', 'Scheduled', 0, '0:00', 'Lions', 0, 'Giants', 0),
]};
const fetchStub = async url => ({ ok: true, json: async () => url.includes('/nhl/') ? NHL : NFL });
function ctx(channels) {
  const sent = [];
  const guild = { channels: { cache: new Map(channels.map(c => [c.id, c])),
    fetch: async () => new Map(channels.map(c => [c.id, c])) } };
  return { config: { guildId: 'g1' }, store: { data: {}, save() {} },
    client: { user: { id: 'bot1' }, guilds: { fetch: async () => guild, cache: new Map() } },
    _sent: sent };
}
function channel(id, name, sent) {
  return { id, name, type: 0,
    messages: { fetchPinned: async () => new Map(), fetch: async arg =>
      typeof arg === 'object' ? new Map(sent.map(m => [m.id, m]))
        : (sent.find(m => m.id === arg) || Promise.reject(Object.assign(new Error('unknown'), { code: 10008 }))) },
    send: async p => { const m = { id: `m${sent.length + 1}`, ...p, author: { id: 'bot1' },
      attachments: new Map((p.files || []).map((f, i) => [i, { name: f.name }])),
      pin: async () => {}, edit: async np => { Object.assign(m, np); m._edits = (m._edits || 0) + 1; } };
      sent.push(m); return m; } };
}
test('banner art exists; commands registered, 90 total', () => {
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'bayousports', 'banner.jpg')));
  const cmds = buildCommands();
  assert.equal(cmds.length, 93); // 91 + /showcasebumprewards
  for (const n of ['sports', 'nhl', 'nfl', 'games', 'standings'])
    assert.ok(cmds.find(c => c.name === n), n);
});
test('sample shape: finals, OT, live period/quarter + clock, upcoming Halifax time', () => {
  const day = '2026-12-27';
  const nhl = sports.leagueField('nhl', NHL, day).value;
  assert.match(nhl, /Flyers 1 — 3 Blackhawks · Final/);
  assert.match(nhl, /Oilers 4 — 3 Blue Jackets · Final\/OT/);
  assert.match(nhl, /🔴 Maple Leafs 3 — 2 Bruins · 3rd period · 8:42/);
  const nfl = sports.leagueField('nfl', NFL, day).value;
  assert.match(nfl, /Buccaneers 26 — 9 Falcons · Final/);
  assert.match(nfl, /🔴 Bills 24 — 17 Chiefs · 4th quarter · 6:24/);
  assert.doesNotMatch(nfl, /Giants/); // not today -> not on today's board
  const so = sports.gameLine('nhl', sports.parseEvent('nhl',
    ev('A @ B', '2026-12-27T20:00Z', 'post', 'Final/SO', 5, '0:00', 'B', 3, 'A', 2,
      { home: { shootoutScore: 2 }, away: { shootoutScore: 1 } })));
  assert.match(so, /Final\/SO \(SO 1–2\)/);
});
test('no bayou-sports channel = posts nowhere, never creates', async () => {
  const sent = [];
  const c = ctx([channel('c1', 'general-chat', sent), channel('c2', 'croc-throne', sent)]);
  const r = await sports.sweep(c, { fetchImpl: fetchStub, now: new Date('2026-12-27T17:00Z') });
  assert.equal(r.complete, false); assert.equal(sent.length, 0);
});
test('banner once pinned + ONE board edited in place, no dup, no pings', async () => {
  const sent = [];
  const ch = channel('bs1', '🏁bayou-sports', sent);
  const c = ctx([ch]);
  const now = new Date('2026-12-27T17:00Z'); // 1 PM Halifax
  let r = await sports.sweep(c, { fetchImpl: fetchStub, now });
  assert.equal(r.complete, true); assert.equal(sent.length, 2);
  assert.match(sent[0].content, /BAYOU SPORTS/);
  assert.equal(sent[1].content, sports.BOARD_MARKER);
  assert.deepEqual(sent[1].allowedMentions, { parse: [] });
  // Same data again: no new posts, no edit.
  r = await sports.sweep(c, { fetchImpl: fetchStub, now });
  assert.equal(sent.length, 2); assert.equal(sent[1]._edits || 0, 0);
  // Next Halifax day (midnight reset): same message edited, still 2 posts.
  sports._cache.clear();
  r = await sports.sweep(c, { fetchImpl: fetchStub, now: new Date('2026-12-28T05:30Z') });
  assert.equal(sent.length, 2); assert.ok(sent[1]._edits >= 1);
  assert.equal(sports.state(c).board.day, '2026-12-28');
});
test('commands private; standings graceful on feed failure', async () => {
  const mk = commandName => ({ commandName, options: { getString: () => null },
    deferReply: async p => { assert.equal(p.ephemeral, true); },
    editReply: async p => p });
  const c = ctx([]);
  const p = await sports.handleCommand(c, mk('nhl'), { fetchImpl: fetchStub, now: new Date('2026-12-27T17:00Z') });
  assert.equal(p.embeds[0].data.fields.length, 1);
  assert.match(p.embeds[0].data.fields[0].value, /Blackhawks/);
  const fail = async () => { throw new Error('down'); };
  const s = await sports.handleCommand(c, mk('standings'), { fetchImpl: fail });
  assert.match(s.embeds[0].data.description, /unavailable/);
  const g = await sports.handleCommand(c, mk('games'), { fetchImpl: fetchStub, now: new Date('2026-12-27T17:00Z') });
  assert.equal(g.embeds[0].data.fields.length, 2);
});
test('standings parse groups/entries/stats', () => {
  const data = { children: [{ name: 'Atlantic', standings: { entries: [
    { team: { shortDisplayName: 'Bruins' }, stats: [
      { name: 'wins', displayValue: '20' }, { name: 'losses', displayValue: '10' },
      { name: 'otLosses', displayValue: '3' }, { name: 'points', displayValue: '43' }] }] } }] };
  const f = sports.standingsLines(data);
  assert.equal(f[0].name, 'Atlantic');
  assert.match(f[0].value, /1\. Bruins \(20-10-3\) · 43 pts/);
});
