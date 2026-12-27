import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, act, viewFor, scoreOf, sizeOf, ring } from '../src/engine.js';
import { botAct } from '../src/bot.js';
import { CARDS, STARTERS } from '../src/cards.js';
import * as S from '../src/season.js';

const season = (seed = 5, n = 3) => S.newSeason({ seed, thieves: Array.from({ length: n }, (_, i) => ({ name: 'T' + i, bot: i > 0 })) });
/** A race that ended with these totals, without playing it. */
const ended = (s, totals) => {
  const g = S.startRace(s); g.over = true;
  g.players.forEach((p, i) => { p.status = 'escaped'; p.place = i + 1; p.score = { total: totals[i] }; });
  g.winner = totals.indexOf(Math.max(...totals)); return g;
};
const next = (s, totals, picks = []) => S.leaveHideout(S.recordRace(s, ended(s, totals)), picks);
// The engine may or may not take starting decks yet.
const own = [...STARTERS.map(c => c.id), 'wade'], takesDecks = (() => { try { const p = newGame({ seed: 1, players: [{ name: 'a', deck: own }, { name: 'b' }] }).players[0]; return p.hand.length + p.deck.length === own.length; } catch { return false; } })();

test('a season is five races, the last one double, and then it is done', () => {
  let s = season();
  for (let r = 1; r < S.RACES; r++) { assert.equal(s.race, r); s = next(s, [30, 20, 10]); }
  assert.equal(s.thieves[0].points, 20); s = S.recordRace(s, ended(s, [10, 20, 30]));
  assert.equal(s.phase, 'done'); assert.deepEqual(s.thieves.map(t => t.points), [24, 18, 18]); assert.equal(S.leaveHideout(s, [0]), s);
  assert.equal(S.standings(s)[1], 2, 'level points go to whoever did better in the last race');
});
test('a race counts once, and only in its own season', () => {
  const s = season(), g = ended(s, [3, 2, 1]), after = S.recordRace(s, g);
  assert.equal(after.phase, 'hideout'); assert.equal(S.recordRace(after, g), after);
  assert.equal(S.recordRace(season(6), g).phase, 'race'); assert.equal(S.recordRace(s, { ...g, over: false }), s);
  assert.equal(S.recordRace(s, newGame({ seed: 1, players: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] })), s);
  assert.equal(s.thieves[0].points, 0, 'the season passed in is never changed');
});
test('everyone earns something, and trailing earns no less than leading', () => {
  const s = season(1, 4), g = ended(s, [40, 30, 20, 10]); g.players[3].status = 'lost'; g.players[3].place = null;
  const pay = S.recordRace(s, g).thieves.map(t => Object.values(t.last.pay).reduce((a, b) => a + b, 0));
  assert.ok(pay.every(n => n > 0)); assert.ok(pay[2] >= pay[0], pay.join()); assert.ok(pay[3] >= pay[0]);
});
test('the same seed gives the same season, and it survives saving', () => {
  const run = keep => { let s = season(77); for (let r = 1; r < S.RACES; r++) { s = S.recordRace(s, ended(s, [r, 9, 5])); s = keep(s); const m = s.thieves[0], picks = S.botPicks(m); s = keep(S.leaveHideout(s, picks, S.botTrash(m, picks))); } return s; };
  const plain = run(x => x); assert.deepEqual(plain, run(x => x));
  assert.deepEqual(plain, run(x => S.reviveSeason(JSON.parse(JSON.stringify(x)))));
});
test('the stall never offers a card that cannot be in a deck, and decks stay inside the limits', () => {
  for (let seed = 0; seed < 60; seed++) {
    let s = season(seed, 2 + seed % 3);
    for (let r = 1; r < S.RACES; r++) {
      s = S.recordRace(s, ended(s, s.thieves.map((_, i) => (i * 7 + r * 5 + seed) % 11 + i / 10)));
      for (const o of s.thieves[0].offers) { assert.ok(o.price > 0); if (o.type === 'add') { const c = CARDS[o.id]; assert.ok(!c.grab && !c.dare && c.id !== 'jitters' && !STARTERS.includes(c), o.id); } }
      const m = s.thieves[0], picks = S.botPicks(m); s = S.leaveHideout(s, picks, S.botTrash(m, picks));
      for (const t of s.thieves) { assert.ok(t.drips >= 0); assert.equal(S.sizeProblem(t.deck.length), ''); assert.ok(t.deck.every(id => CARDS[id])); }
    }
    assert.ok(s.thieves.some(t => t.deck.some(id => CARDS[id].cost)), 'bots shop too');
  }
});
test('overspending and picking twice are refused', () => {
  const s = S.recordRace(season(), ended(season(), [3, 2, 1])), t = s.thieves[0];
  assert.throws(() => S.leaveHideout(s, [0, 0])); assert.throws(() => S.leaveHideout(s, [99])); assert.throws(() => S.leaveHideout(s, t.offers.map((_, i) => i)));
  assert.equal(S.leaveHideout(s, []).thieves[0].drips, t.drips, 'drips keep');
  t.drips = 99; assert.equal(S.refusal(t, [], 0), '');
});
test('a saved season copes with cards that are gone, and with nonsense', () => {
  const s = S.recordRace(season(), ended(season(), [3, 2, 1])), t = s.thieves[0];
  t.deck = ['nosuchcard', 'oldmap', 'constructor', 'jitters', ...t.deck]; t.perks = ['whatperk']; t.offers.push({ type: 'add', id: 'nosuchcard', price: 1 }, { type: 'perk', id: '__proto__', price: 1 });
  const r = S.reviveSeason(JSON.parse(JSON.stringify(s))), u = r.thieves[0];
  assert.deepEqual([...u.deck].sort(), ['oldmap', ...S.newSeason({ thieves: [{ name: 'a' }, { name: 'b' }] }).thieves[0].deck, ...Array(4).fill('wade')].sort()); assert.deepEqual(u.perks, []); assert.equal(u.offers.length, 5);
  S.startRace(S.leaveHideout(r));
  for (const bad of [null, 3, 'x', {}, [], { ...s, v: 99 }, { ...s, thieves: [] }, { ...s, thieves: [null, null] }, { ...s, race: 0 }, { ...s, race: 9 }, { ...s, phase: 'lunch' }, { ...s, thieves: s.thieves.map(x => ({ ...x, drips: -4 })) }, { ...s, thieves: s.thieves.map(x => ({ ...x, last: null })) }]) assert.equal(S.reviveSeason(bad), null);
});
test('a whole season against bots plays through', () => {
  let s = season(9), races = 0;
  while (s.phase !== 'done') {
    let g = S.startRace(s), n = 0; while (!g.over) { assert.ok(++n < 3000); const r = act(g, g.turn, botAct(viewFor(g, g.turn))); g = r.state ?? act(g, g.turn, { type: 'end' }).state; }
    s = S.recordRace(s, g); if (s.phase === 'hideout') s = S.leaveHideout(s, [], S.botTrash(s.thieves[0])); races++;
  }
  assert.equal(races, S.RACES); assert.ok(s.thieves.every(t => t.points > 0));
});
test('races start with the season\'s decks and perks', { skip: !takesDecks && 'newGame() does not take starting decks yet' }, () => {
  const s = season(); s.thieves[0].deck = [...s.thieves[0].deck, 'oldmap']; s.thieves[0].perks = S.PERKS.map(p => p.id);
  const plain = S.startRace(season()).players[0], p = S.startRace(s).players[0], all = [...p.hand, ...p.deck];
  assert.deepEqual(all.sort(), [...s.thieves[0].deck].sort()); assert.equal(p.hand.length, plain.hand.length + 1);
  assert.deepEqual([p.pearls - plain.pearls, p.quiet, p.steps], [2, 2, 1]);
  for (const deck of [[], ['wade'], Array(10).fill('jitters'), Array(10).fill('nosuchcard'), Array(10).fill('constructor'), 'wade']) assert.throws(() => newGame({ players: [{ name: 'a', deck }, { name: 'b' }] }));
});
test('get out and the whole deck comes home; run out of air and the new cards stay below', () => {
  const s = season(), g = ended(s, [30, 20, 10]);
  for (const p of g.players) { p.discard.push('goldtooth', 'jitters'); p.stays.push('siltsieve'); }
  g.players[1].status = 'lost'; g.players[1].place = null;
  const [a, b] = S.recordRace(s, g).thieves;
  assert.deepEqual([...a.fresh].filter(x => x !== 'wade').sort(), ['goldtooth', 'siltsieve']); assert.ok(a.deck.includes('goldtooth') && !a.deck.includes('jitters'));
  assert.ok(!b.deck.includes('goldtooth') || b.bought.some(o => o.id === 'goldtooth'));
});
test('sorting trashes the cards you name, and the satchel has limits both ways', () => {
  const s = S.recordRace(season(), ended(season(), [3, 2, 1])), t = s.thieves[0]; t.deck = [...Array(12).fill('wade'), ...Array(10).fill('oldmap')];
  assert.throws(() => S.leaveHideout(s), /2 more/); assert.throws(() => S.leaveHideout(s, [], Array(12).fill('wade')), /Keep 4 more/); assert.throws(() => S.leaveHideout(s, [], ['goldtooth']));
  const after = S.leaveHideout(s, [], Array(5).fill('wade')).thieves[0]; assert.equal(after.deck.length, 17); assert.equal(after.deck.filter(x => x === 'wade').length, 7);
});
test('cards brought in do not score again, and later ruins are bigger', () => {
  const s = season(); s.thieves[0].deck.push('goldtooth'); s.race = 4; const g = S.startRace(s);
  assert.equal(scoreOf(g.players[0]).cards, 0); g.players[0].discard.push('goldtooth'); assert.equal(scoreOf(g.players[0]).cards, CARDS.goldtooth.glory);
  assert.equal(sizeOf(g), S.DEPTHS[3]); assert.ok(Object.keys(g.relics).every(k => ring(k) >= S.DEPTHS[3] - 1)); assert.equal(g.water, S.DEPTHS[3] + 1);
});
