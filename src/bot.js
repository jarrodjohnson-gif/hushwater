// Bots see only what a person in that seat sees (viewFor), and use the same actions.
import { CARDS } from './cards.js';
import { DIRS, HOME, RADIUS, dist, met, passage, price, ring, step, waterIn } from './engine.js';

/** Cheapest route from one room to a goal. Unopened rooms are guessed at. Returns { cost, dir }. */
export function route(s, from, goal, slip = 0) {
  const best = { [from]: 0 }, first = {}, todo = [from];
  while (todo.length) {
    todo.sort((a, b) => best[b] - best[a]);
    const k = todo.pop();
    if (k === goal) return { cost: best[k], dir: first[k] };
    for (let d = 0; d < 6; d++) {
      const n = step(k, d); if (ring(n) > RADIUS) continue;
      const here = s.rooms[k], there = s.rooms[n]; let c;
      if (here) { const w = passage(s, k, d, slip); c = w.cost + w.noise * 0.3; }
      else c = (there ? 0 : 1) + (there && !there.doors.includes((d + 3) % 6) ? 2.2 : 1.6);
      if (there?.kind === 'chimes') c += 0.8;
      if (s.listener === n) c += 1.5;
      if (best[k] + c < (best[n] ?? 1e9)) { best[n] = best[k] + c; first[n] = first[k] ?? d; if (!todo.includes(n)) todo.push(n); }
    }
  }
  return { cost: 99, dir: null };
}
function goalOf(s, p) {
  if (p.relic) return HOME;
  let best = null, bv = -1e9;
  for (const r of Object.values(s.relics)) {
    const there = route(s, p.at, r.at).cost, home = ring(r.at) * 1.5;
    const time = (s.water - ring(r.at)) * 2 + waterIn(s);       // rounds before that ring floods
    const v = r.value - (there + home) * 1.1 - Math.max(0, there / 2.5 - time) * 6;
    if (v > bv) { bv = v; best = r.at; }
  }
  return best ?? HOME;
}
const worth = (s, p, id) => {
  const c = CARDS[id], v = f => (f.step ?? 0) * 1.5 + (f.pearl ?? 0) * 1.1 + (f.hush ?? 0) * 0.7 + (f.air ?? 0) + (f.draw ?? 0) * 1.4 - (f.noise ?? 0) * 0.8
    + (f.shove ?? 0) * 0.5 + (f.rivals ?? 0) * 1.1 + (f.toss ?? 0) * 0.6 + (f.scrap ?? 0) * 0.8 + (f.next ? 1 : 0) + (f.slip ? 0.8 : 0);
  let t = v(c); for (const k of ['deep', 'hurt', 'haul', 'loud', 'trail']) if (c[k]) t += v(c[k]) * 0.5;
  return t * (c.stay ? 2 : 1) * (c.once ? 0.5 : 1);
};

export function botAct(s) {
  const p = s.players[s.me];
  if (s.pending) {
    const goal = goalOf(s, p); // turn the room so a doorway points at the goal
    const at = s.pending.at; let bi = 0, bs = 1e9;
    s.pending.options.forEach((doors, i) => { const v = Math.min(...doors.filter(d => d !== (s.pending.dir + 3) % 6).map(d => dist(step(at, d), goal)), 99) - doors.length * 0.01; if (v < bs) { bs = v; bi = i; } });
    return { type: 'turn', option: bi };
  }
  if (p.at === HOME && p.relic) return { type: 'leave' };
  if (s.relics[p.at] && !p.relic) return { type: 'take' };
  // Play everything; doublers and draws first, throws and hushes last. Skip noise that could be fatal.
  const order = p.hand.map((id, i) => ({ i, c: CARDS[id] }))
    .filter(({ c }) => !(c.noise && p.noise + c.noise > 5 && p.air <= 2))
    .filter(({ c }) => !(c.once && c.air && p.air > 4))
    .sort((a, b) => rank(a.c) - rank(b.c));
  if (order.length) return { type: 'play', i: order[0].i };
  if (s.rooms[p.at].kind === 'chest' && !s.rooms[p.at].used && p.steps > 0 && ring(p.at) < s.water) return { type: 'open' };
  const goal = p.steps > 0 ? goalOf(s, p) : p.at;
  if (p.steps > 0 && p.at !== goal) {
    // A nearby detour for pearls is fine while the water is far off.
    const w = route(s, p.at, goal, p.slip);
    if (!p.relic && s.round < 9) for (let d = 0; d < 6; d++) {
      const x = passage(s, p.at, d, p.slip), room = x && s.rooms[x.to];
      if (room && !x.wall && !room.used && (room.kind === 'chest' || room.kind === 'pearls') && p.steps > 1) return { type: 'move', dir: d };
    }
    const x = w.dir != null && passage(s, p.at, w.dir, p.slip);
    const rush = p.relic || ring(p.at) >= s.water;
    if (x && x.cost <= p.steps && (rush || p.noise + x.noise < 7)) return { type: 'move', dir: w.dir };
  }
  // Shop while there is time for a card to come back around.
  if (s.round < 12) {
    const buys = s.row.map((id, i) => ({ i, cost: price(s, p, id), v: worth(s, p, id) / price(s, p, id) + worth(s, p, id) * 0.12 }))
      .filter(b => b.cost <= p.pearls && b.v > 1).sort((a, b) => b.v - a.v);
    if (buys.length) return { type: 'buy', i: buys[0].i };
  }
  return { type: 'end' };
}
const rank = c => c.next ? 0 : c.draw ? 1 : c.loud ? 3 : c.noise ? 2 : c.toss ? 6 : c.hush ? 5 : 4;
