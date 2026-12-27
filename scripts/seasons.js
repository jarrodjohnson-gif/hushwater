// Whole seasons of bots, for balance. node scripts/seasons.js [thieves] [seasons] [odd one out: noshop | notrash]
import { act, viewFor } from '../src/engine.js';
import { botAct, STYLES } from '../src/bot.js';
import * as S from '../src/season.js';
const [n = 3, N = 200, odd] = process.argv.slice(2).map((x, i) => i < 2 ? +x : x), names = Object.keys(STYLES);
const t = { rounds: Array(S.RACES).fill(0), out: Array(S.RACES).fill(0), size: Array(S.RACES).fill(0), lead: 0, seat: Array(n).fill(0), max: 0, min: 99 };
for (let g = 0; g < N; g++) {
  let s = S.newSeason({ seed: 7001 * g + n, thieves: Array.from({ length: n }, (_, i) => ({ name: 'T' + i, bot: i > 0 })) }), first;
  for (let r = 0; r < S.RACES; r++) {
    let q = S.startRace(s);
    s.thieves.forEach(x => { t.size[r] += x.deck.length / n; });
    while (!q.over) { const a = botAct(viewFor(q, q.turn), names[(q.turn + g) % names.length]), x = act(q, q.turn, a); if (x.error) throw new Error(x.error); q = x.state; }
    q.season = `${s.seed}:${s.race}`; t.rounds[r] += q.round; t.max = Math.max(t.max, q.round); t.min = Math.min(t.min, q.round); t.out[r] += q.players.filter(p => p.status === 'escaped').length;
    s = S.recordRace(s, q); if (!r) first = s.thieves.findIndex(x => x.last.place === 0);
    if (s.phase === 'hideout') { const m = s.thieves[0], picks = odd === 'noshop' ? [] : S.botPicks(m); let trash = S.botTrash(m, picks);
      if (odd === 'notrash') trash = m.deck.slice(0, Math.max(0, m.deck.length + picks.filter(i => m.offers[i].type === 'add').length - S.MAX_DECK)); s = S.leaveHideout(s, picks, trash); }
  }
  const w = S.standings(s)[0]; t.seat[w]++; if (w === first) t.lead++;
}
const f = a => a.map(x => (x / N).toFixed(1)).join(' ');
console.log(`${n} thieves, ${N} seasons${odd ? ', seat 1 ' + odd : ''}: rounds ${f(t.rounds)} (${t.min} to ${t.max}), out ${f(t.out)}, deck size ${f(t.size)}, race 1 winner takes the season ${(t.lead / N).toFixed(2)}, season wins by seat ${t.seat.map(x => (x / N).toFixed(2))}`);
