// Bot races, for balance.
// node scripts/sim.js [races per table size] [x: also list cards] [style per seat, e.g. rusher,looter,quiet; "mix" rotates them]
// SEATS=3 runs one table size only. FROM=5000 starts at another seed.
import { newGame, act, viewFor } from '../src/engine.js';
import { botAct, STYLES } from '../src/bot.js';
import { CARDS, MARKET } from '../src/cards.js';

/** One whole race. setup(state) may change the start; each(before, action, after) sees every action. */
export function race({ n, seed, styles = [], setup, each }) {
  let s = newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'B' + i, bot: true })), seed }), k = 0;
  setup?.(s);
  while (!s.over) {
    if (++k > 5000) throw new Error(`stuck: ${n} thieves, seed ${seed}`);
    const a = botAct(viewFor(s, s.turn), styles[s.turn]), r = act(s, s.turn, a);
    if (r.error) throw new Error(`${r.error} ${JSON.stringify(a)}: ${n} thieves, seed ${seed}`);
    each?.(s, a, r.state); s = r.state;
  }
  return s;
}
export function stats(n, N, pickStyles, from = 0) {
  const t = { rounds: 0, over12: 0, esc: 0, two: 0, first: 0, firstOut: 0, seat: Array(n).fill(0), win: 0, caught: 0, drown: 0, wet: 0, buys: 0, caveins: 0, none: 0, max: 0, had: {}, won: {}, bought: {}, style: {} };
  for (let g = from; g < from + N; g++) {
    const styles = pickStyles?.(g, n) ?? []; let last = 0, out = 0, wet = 0;
    const s = race({ n, seed: g * 7919 + n, styles, each: (_, a, s) => {
      for (const e of s.log) if (e.id > last) {
        if (e.type === 'hurt') e.why === 'water' ? (t.drown++, wet = 1) : t.caught++;
        if (e.type === 'buy' || e.type === 'grab' || e.type === 'dare') { t.buys++; t.bought[e.card] = (t.bought[e.card] ?? 0) + 1; }
        if (e.type === 'cavein') t.caveins++; if (e.type === 'relic') t.took = (t.took ?? 0) + 1; if (e.type === 'trap') t.traps = (t.traps ?? 0) + 1; if (e.type === 'sprung') t.sprung = (t.sprung ?? 0) + 1;
        if (e.type === 'escaped' && !out) out = e.round;
      }
      last = s.seq;
    } });
    t.rounds += s.round; t.max = Math.max(t.max, s.round); t.seat[s.winner]++; t.firstOut += out; t.wet += wet;
    const e = s.players.filter(p => p.status === 'escaped').length; t.esc += e; if (!e) t.none++; if (e >= 2) t.two++;
    if (s.players[s.winner].place === 1) t.first++;
    t.win += s.players[s.winner].score.total;
    for (const p of s.players) {
      const w = p.seat === s.winner ? 1 : 0;
      for (const id of new Set([...p.deck, ...p.hand, ...p.discard, ...p.stays])) { t.had[id] = (t.had[id] ?? 0) + 1; t.won[id] = (t.won[id] ?? 0) + w; }
      if (styles[p.seat]) { const x = t.style[styles[p.seat]] ??= [0, 0]; x[0]++; x[1] += w; }
    }
  }
  return t;
}
export const mix = (g, n) => { const k = ['rusher', 'looter', 'quiet']; return Array.from({ length: n }, (_, i) => k[(i + g + Math.floor(g / 3) * i) % k.length]); };

if (process.argv[1]?.endsWith('sim.js')) {
  const N = +process.argv[2] || 300, arg = process.argv[4], list = arg?.split(',');
  for (const n of process.env.SEATS ? [+process.env.SEATS] : [2, 3, 4]) {
    const t = stats(n, N, arg === 'mix' ? mix : list ? () => list : null, +process.env.FROM || 0), f = x => (x / N).toFixed(2);
    console.log(`${n} thieves: rounds ${f(t.rounds)} (max ${t.max}), first out in round ${f(t.firstOut)}, escaped ${f(t.esc)} of ${n}, two or more out ${f(t.two)}, nobody out ${f(t.none)}, first out wins ${f(t.first)}, by seat ${t.seat.map(x => (x / N).toFixed(3))}, winning score ${f(t.win)}, caught ${f(t.caught)}, drowned ${f(t.drown)}, someone drowned in ${f(t.wet)}, bought or claimed ${f(t.buys)}, relics taken ${f(t.took ?? 0)}, cave-ins ${f(t.caveins)}, rattles set ${f(t.traps ?? 0)}, sprung ${f(t.sprung ?? 0)}`);
    if (Object.keys(t.style).length) console.log('  by style: ' + Object.entries(t.style).map(([k, [a, b]]) => `${k} ${(b / a * n / 1).toFixed(2)}x fair share`).join(', '));
    if (process.argv[3] === 'x') console.log(MARKET.map(c => [c.id, t.bought[c.id] ?? 0, t.had[c.id] ? +(t.won[c.id] / t.had[c.id]).toFixed(2) : '-']).sort((a, b) => b[1] - a[1]).map(x => x.join(' ')).join(' | '));
  }
}
