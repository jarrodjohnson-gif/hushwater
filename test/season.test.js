import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, act, viewFor } from '../src/engine.js';
import { botAct } from '../src/bot.js';
import { CARDS, STARTERS } from '../src/cards.js';
import * as S from '../src/season.js';

const starters = STARTERS.reduce((n, c) => n + c.copies, 0);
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
  const run = keep => { let s = season(77); for (let r = 1; r < S.RACES; r++) { s = S.recordRace(s, ended(s, [r, 9, 5])); s = keep(s); s = keep(S.leaveHideout(s, S.botPicks(s.thieves[0]))); } return s; };
  const plain = run(x => x); assert.deepEqual(plain, run(x => x));
  assert.deepEqual(plain, run(x => S.reviveSeason(JSON.parse(JSON.stringify(x)))));
});
test('the stall never offers a card that cannot be in a deck, and decks stay inside the limits', () => {
  for (let seed = 0; seed < 60; seed++) {
    let s = season(seed, 2 + seed % 3);
    for (let r = 1; r < S.RACES; r++) {
      s = S.recordRace(s, ended(s, s.thieves.map((_, i) => (i * 7 + r * 5 + seed) % 11 + i / 10)));
      for (const o of s.thieves[0].offers) { assert.ok(o.price > 0); if (o.type === 'add') { const c = CARDS[o.id]; assert.ok(!c.grab && !c.dare && c.id !== 'jitters' && !STARTERS.includes(c), o.id); } }
      s = S.leaveHideout(s, S.botPicks(s.thieves[0]));
      for (const t of s.thieves) {
        assert.ok(t.drips >= 0 && S.changesLeft(t) >= 0 && t.drops.length <= S.MAX_DROPS);
        assert.equal(S.deckOf(t).length, starters + t.adds.length - t.drops.length); assert.ok(S.deckOf(t).every(id => CARDS[id]));
      }
    }
    assert.ok(s.thieves.some(t => t.adds.length), 'bots shop too');
  }
});
test('overspending and picking twice are refused', () => {
  const s = S.recordRace(season(), ended(season(), [3, 2, 1])), t = s.thieves[0];
  assert.throws(() => S.leaveHideout(s, [0, 0])); assert.throws(() => S.leaveHideout(s, [99])); assert.throws(() => S.leaveHideout(s, t.offers.map((_, i) => i)));
  assert.equal(S.leaveHideout(s, []).thieves[0].drips, t.drips, 'drips keep');
  t.drips = 99; t.adds = Array(S.MAX_CHANGES).fill('oldmap'); assert.ok(S.refusal(t, [], t.offers.findIndex(o => o.type === 'add'))); assert.equal(S.refusal(t, [], t.offers.findIndex(o => o.type === 'perk')), '');
});
test('a saved season copes with cards that are gone, and with nonsense', () => {
  const s = S.recordRace(season(), ended(season(), [3, 2, 1])), t = s.thieves[0];
  t.adds = ['nosuchcard', 'oldmap', 'constructor']; t.drops = ['alsogone', 'wade']; t.perks = ['whatperk']; t.offers.push({ type: 'add', id: 'nosuchcard', price: 1 }, { type: 'perk', id: '__proto__', price: 1 });
  const r = S.reviveSeason(JSON.parse(JSON.stringify(s))), u = r.thieves[0];
  assert.deepEqual([u.adds, u.drops, u.perks], [['oldmap'], ['wade'], []]); assert.equal(S.changesLeft(u), S.MAX_CHANGES - 2, 'the lost change is given back'); assert.equal(u.offers.length, 6);
  S.startRace(S.leaveHideout(r));
  for (const bad of [null, 3, 'x', {}, [], { ...s, v: 99 }, { ...s, thieves: [] }, { ...s, thieves: [null, null] }, { ...s, race: 0 }, { ...s, race: 9 }, { ...s, phase: 'lunch' }, { ...s, thieves: s.thieves.map(x => ({ ...x, drips: -4 })) }, { ...s, thieves: s.thieves.map(x => ({ ...x, last: null })) }]) assert.equal(S.reviveSeason(bad), null);
});
test('a whole season against bots plays through', () => {
  let s = season(9), races = 0;
  while (s.phase !== 'done') {
    let g = S.startRace(s), n = 0; while (!g.over) { assert.ok(++n < 3000); const r = act(g, g.turn, botAct(viewFor(g, g.turn))); g = r.state ?? act(g, g.turn, { type: 'end' }).state; }
    s = S.leaveHideout(S.recordRace(s, g), []); races++;
  }
  assert.equal(races, S.RACES); assert.ok(s.thieves.every(t => t.points > 0));
});
test('races start with the season\'s decks and perks', { skip: !takesDecks && 'newGame() does not take starting decks yet' }, () => {
  const s = season(); s.thieves[0].adds = ['oldmap']; s.thieves[0].drops = ['wade']; s.thieves[0].perks = S.PERKS.map(p => p.id);
  const plain = S.startRace(season()).players[0], p = S.startRace(s).players[0], all = [...p.hand, ...p.deck];
  assert.deepEqual(all.sort(), S.deckOf(s.thieves[0]).sort()); assert.equal(p.hand.length, plain.hand.length + 1);
  assert.deepEqual([p.pearls - plain.pearls, p.quiet, p.steps], [2, 2, 1]);
  for (const deck of [[], ['wade'], Array(10).fill('jitters'), Array(10).fill('nosuchcard'), Array(10).fill('constructor'), 'wade']) assert.throws(() => newGame({ players: [{ name: 'a', deck }, { name: 'b' }] }));
});
