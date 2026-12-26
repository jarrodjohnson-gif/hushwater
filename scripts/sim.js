// Bot races, for balance. node scripts/sim.js [games per table size]
import { newGame, act, viewFor } from '../src/engine.js';
import { botAct } from '../src/bot.js';
import { CARDS } from '../src/cards.js';
const N = +process.argv[2] || 300;
for (const n of [2, 3, 4]) {
  const t = { rounds: 0, esc: 0, first: 0, seat: Array(n).fill(0), score: [], win: 0, caught: 0, drown: 0, buys: 0, none: 0, relicWin: {}, maxR: 0 }, had = {}, won = {};
  for (let g = 0; g < N; g++) {
    let s = newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'B' + i, bot: true })), seed: g * 7919 + n }), last = 0, k = 0;
    while (!s.over) {
      if (++k > 5000) throw new Error('stuck, seed ' + g);
      const a = botAct(viewFor(s, s.turn)), r = act(s, s.turn, a);
      if (r.error) throw new Error(`${r.error} ${JSON.stringify(a)} game ${g}`);
      s = r.state;
      for (const e of s.log) if (e.id > last) { if (e.type === 'hurt') e.why === 'water' ? t.drown++ : t.caught++; if (e.type === 'buy') t.buys++; }
      last = s.seq;
    }
    t.rounds += s.round; t.maxR = Math.max(t.maxR, s.round); t.seat[s.winner]++;
    const e = s.players.filter(p => p.status === 'escaped').length; t.esc += e; if (!e) t.none++;
    if (s.players[s.winner].place === 1) t.first++;
    t.win += s.players[s.winner].score.total;
    for (const p of s.players) for (const id of new Set([...p.deck, ...p.hand, ...p.discard, ...p.stays])) { had[id] = (had[id] ?? 0) + 1; if (p.seat === s.winner) won[id] = (won[id] ?? 0) + 1; }
  }
  const f = x => (x / N).toFixed(2);
  console.log(`${n} thieves: rounds ${f(t.rounds)} (max ${t.maxR}), escaped ${f(t.esc)} of ${n}, nobody out ${f(t.none)}, first out wins ${f(t.first)}, by seat ${t.seat.map(f)}, winning score ${f(t.win)}, caught ${f(t.caught)}, drowned ${f(t.drown)}, bought ${f(t.buys)}`);
  if (process.argv[3]) console.log(Object.keys(had).filter(i => CARDS[i].cost).map(i => [i, had[i], +(won[i] / had[i]).toFixed(2)]).sort((a, b) => b[2] - a[2]).map(x => x.join(' ')).join(' | '));
}
