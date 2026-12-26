import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, act, viewFor, passage, HOME, RADIUS, ring, step } from '../src/engine.js';
import { botAct } from '../src/bot.js';
import { CARDS, MARKET, cardLines } from '../src/cards.js';
const two = seed => newGame({ seed, players: [{ name: 'A' }, { name: 'B' }] });
const hand = (s, seat, ...ids) => { s.players[seat].hand = ids; return s; };

test('40 market cards, unique ids, every one readable', () => {
  assert.equal(MARKET.length, 40); assert.equal(new Set(MARKET.map(c => c.id)).size, 40);
  for (const c of MARKET) assert.ok(cardLines(c.id).length, c.id);
});
test('same seed, same race; act never changes its input', () => {
  assert.deepEqual(two(5), two(5));
  const s = two(5), before = JSON.stringify(s); act(s, 0, { type: 'play', i: 0 }); assert.equal(JSON.stringify(s), before);
});
test('bad actions are refused', () => {
  const s = two(1);
  for (const a of [null, {}, { type: 'constructor' }, { type: 'play', i: 99 }, { type: 'move', dir: 9 }, { type: 'move', dir: 'x' }, { type: 'buy', i: -1 }, { type: 'take' }, { type: 'leave' }, { type: 'turn', option: 0 }]) assert.ok(act(s, 0, a).error, JSON.stringify(a));
  assert.ok(act(s, 1, { type: 'end' }).error);
});
test('a view hides hands, decks and the seed', () => {
  const v = viewFor(two(3), 0);
  assert.equal(v.rng, undefined); assert.equal(v.stack, undefined); assert.equal(v.deck, undefined);
  assert.deepEqual(v.players[1].hand, []); assert.equal(v.players[1].deck, undefined); assert.equal(v.players[0].hand.length, 5);
});
test('opening a room costs 2 steps and 1 noise, and it connects', () => {
  let s = hand(two(4), 0, 'longstride'); s = act(s, 0, { type: 'play', i: 0 }).state; s = act(s, 0, { type: 'move', dir: 0 }).state;
  if (s.pending) { assert.ok(act(s, 0, { type: 'end' }).error); s = act(s, 0, { type: 'turn', option: 0 }).state; }
  const p = s.players[0]; assert.equal(p.steps, 1); assert.ok(p.noise >= 1 || s.rooms[p.at].kind === 'moss'); assert.equal(p.at, step(HOME, 0));
  assert.equal(passage(s, p.at, 3, 0).wall, false);
});
test('hush removes noise, then banks up to 3 quiet', () => {
  const s = hand(two(4), 0, 'stillwater', 'panic'); s.players[0].noise = 2;
  let t = act(s, 0, { type: 'play', i: 0 }).state; assert.equal(t.players[0].noise, 0); assert.equal(t.players[0].quiet, 2);
  t = act(t, 0, { type: 'play', i: 0 }).state; assert.equal(t.players[0].noise, 0); assert.equal(t.players[0].quiet, 0);
});
test('Do It Again doubles the next card only', () => {
  let s = hand(two(4), 0, 'twice', 'longstride', 'wade'); s = act(s, 0, { type: 'play', i: 0 }).state; const base = s.players[0].hand;
  s = act(s, 0, { type: 'play', i: base.indexOf('longstride') }).state; assert.equal(s.players[0].steps, 6);
  s = act(s, 0, { type: 'play', i: s.players[0].hand.indexOf('wade') }).state; assert.equal(s.players[0].steps, 7);
});
test('drowning drops the relic where you were', () => {
  const s = two(4), p = s.players[0]; s.water = 0; p.air = 2; p.relic = { value: 12 };
  const t = act(s, 0, { type: 'end' }).state; assert.equal(t.players[0].status, 'lost'); assert.equal(t.relics[HOME].value, 12);
});
test('leaving needs a relic and ends your race', () => {
  const s = two(4); assert.ok(act(s, 0, { type: 'leave' }).error); s.players[0].relic = { value: 12 };
  const t = act(s, 0, { type: 'leave' }).state; assert.equal(t.players[0].status, 'escaped'); assert.equal(t.turn, 1);
});
test('60 bot races finish, with cards accounted for and nothing negative', () => {
  for (let g = 0; g < 60; g++) {
    let s = newGame({ seed: g * 31 + 7, players: Array.from({ length: 2 + g % 3 }, (_, i) => ({ name: 'B' + i })) }), n = 0;
    while (!s.over) {
      assert.ok(++n < 3000); const r = act(s, s.turn, botAct(viewFor(s, s.turn))); assert.ok(!r.error, r.error); s = r.state;
      for (const p of s.players) { assert.ok(p.pearls >= 0 && p.noise >= 0 && p.steps >= 0 && p.air >= 0 && p.air <= 7); for (const id of p.hand) assert.ok(CARDS[id]); }
      for (const k of Object.keys(s.rooms)) assert.ok(ring(k) <= RADIUS);
    }
    assert.ok(s.players.every(p => p.score));
  }
});
