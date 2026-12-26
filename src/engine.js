// The only rules of Hushwater. Pure: act(state, seat, action) returns { state } or { error }.
// The browser and the host both use this file. Never write a rule anywhere else.
import { CARDS, STARTERS, MARKET, CONDITIONS } from './cards.js';

export const RADIUS = 5, MAX_AIR = 7, HAND = 5, MAX_QUIET = 3, CATCH = 2;
export const NAMES = ['Lantern', 'Kelp', 'Coral', 'Slate'];
export const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
export const key = (q, r) => `${q},${r}`;
export const parse = k => k.split(',').map(Number);
export const ring = k => { const [q, r] = parse(k); return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); };
export const step = (k, d) => { const [q, r] = parse(k); return key(q + DIRS[d][0], r + DIRS[d][1]); };
export const dist = (a, b) => { const [q, r] = parse(a), [s, t] = parse(b); return Math.max(Math.abs(q - s), Math.abs(r - t), Math.abs(q + r - s - t)); };
export const HOME = '0,0';

// Room shapes: which of the six sides have doorways, before turning.
const SHAPES = [[0, 3], [0, 2], [0, 1, 3], [0, 2, 4], [0, 2, 3], [0, 1, 3, 4], [0, 1, 2, 4], [0, 1, 2, 3, 4]];
// Room contents and how many of each are in the stack (90 rooms besides the Landing).
const ROOMS = { plain: 26, pearls: 20, chest: 14, spring: 8, chimes: 9, moss: 7, peddler: 6 };

// ---- random numbers kept inside the state, so a game can be replayed from its seed
function rnd(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (s, n) => Math.floor(rnd(s) * n);
function shuffle(s, a) { for (let i = a.length - 1; i > 0; i--) { const j = int(s, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export function newGame({ players, seed = 1 }) {
  if (players.length < 2 || players.length > 4) throw new Error('Hushwater needs 2 to 4 thieves');
  const s = {
    rng: seed | 0, round: 1, turn: 0, over: false, water: RADIUS + 1, alert: 1, out: 0,
    rooms: { [HOME]: { doors: [0, 1, 2, 3, 4, 5], kind: 'landing' } },
    relics: {}, listener: null, pending: null, log: [], seq: 0,
    stack: [], deck: [], row: [], players: [],
  };
  for (const [kind, k] of Object.entries(ROOMS)) for (let i = 0; i < k; i++) s.stack.push({ kind, shape: int(s, SHAPES.length) });
  shuffle(s, s.stack);
  for (const c of MARKET) for (let i = 0; i < c.copies; i++) s.deck.push(c.id);
  shuffle(s, s.deck);
  s.row = s.deck.splice(0, 5);
  // Relics: one more than there are thieves, spread around the ruin so no two sit close.
  const depths = [3, 4, 4, 5, 5].slice(0, players.length + 1);
  const spin = rnd(s) * 6;
  depths.forEach((d, i) => {
    const want = ((spin + (i * 6) / depths.length) % 6) * d;
    let k = step0(d); const path = ringPath(d); k = path[Math.floor(want) % path.length];
    s.relics[k] = { value: d * 3 + (i % 2) * 2, at: k };
  });
  s.players = players.map((p, seat) => {
    const deck = []; for (const c of STARTERS) for (let i = 0; i < c.copies; i++) deck.push(c.id);
    shuffle(s, deck);
    return {
      seat, name: p.name, bot: !!p.bot, at: HOME, air: MAX_AIR, noise: 0, quiet: 0, pearls: players.length > 2 && seat === 0 ? 2 : seat, relic: null, status: 'in',
      deck, hand: deck.splice(0, HAND), discard: [], played: [], stays: [], steps: 0, moved: 0, slip: 0, swim: 0, next: 0, springs: [], score: null, place: null,
    };
  });
  say(s, 'start', {});
  return s;
}
const step0 = d => key(d, 0);
function ringPath(d) { let k = key(d, 0), out = []; for (const dir of [2, 3, 4, 5, 0, 1]) for (let i = 0; i < d; i++) { out.push(k); k = step(k, dir); } return out; }

function say(s, type, data) { s.log.push({ id: ++s.seq, round: s.round, type, ...data }); if (s.log.length > 60) s.log.shift(); }
const inRuin = s => s.players.filter(p => p.status === 'in');

function addNoise(s, p, n) {
  if (n <= 0) return;
  const soaked = Math.min(p.quiet, n);
  p.quiet -= soaked; p.noise += n - soaked;
}
function hush(p, n) { const gone = Math.min(p.noise, n); p.noise -= gone; p.quiet = Math.min(MAX_QUIET, p.quiet + n - gone); }
function hurt(s, p, n, why) {
  p.air -= n; say(s, 'hurt', { seat: p.seat, n, why });
  if (p.air > 0) return;
  p.air = 0; p.status = 'lost';
  if (p.relic) { s.relics[p.at] = { ...p.relic, at: p.at }; p.relic = null; }
  say(s, 'lost', { seat: p.seat });
}
function draw(s, p, n) {
  while (n-- > 0) {
    if (!p.deck.length) { p.deck = shuffle(s, p.discard); p.discard = []; }
    if (!p.deck.length) return;
    p.hand.push(p.deck.pop());
  }
}

export function met(s, p, cond) {
  if (cond === 'deep') return ring(p.at) >= 3;
  if (cond === 'hurt') return p.air <= 3;
  if (cond === 'haul') return !!p.relic;
  if (cond === 'loud') return p.noise >= 4;
  return !p.relic && s.players.some(o => o !== p && (o.relic || o.status === 'escaped'));
}
function apply(s, p, f) {
  if (f.step) p.steps += f.step;
  if (f.pearl) p.pearls += f.pearl;
  if (f.noise) addNoise(s, p, f.noise);
  if (f.hush) hush(p, f.hush);
  if (f.air) p.air = Math.min(MAX_AIR, p.air + f.air);
  if (f.slip) p.slip = 1;
  if (f.swim) p.swim = 1;
  if (f.next) p.next++;
  if (f.draw) draw(s, p, f.draw);
  if (f.rivals) for (const o of inRuin(s)) if (o !== p) addNoise(s, o, f.rivals);
  if (f.toss) {
    const o = inRuin(s).filter(o => o !== p).sort((a, b) => b.noise - a.noise)[0];
    if (o) { const n = Math.min(p.noise, f.toss); p.noise -= n; addNoise(s, o, n); }
  }
  if (f.scrap) for (let i = 0; i < f.scrap; i++) for (const pile of [p.hand, p.discard]) {
    const j = pile.indexOf('wade'); if (j >= 0) { pile.splice(j, 1); break; }
  }
  if (f.shove && s.listener) for (let i = 0; i < f.shove; i++) {
    const best = open(s, s.listener).sort((a, b) => dist(b, p.at) - dist(a, p.at))[0];
    if (best && dist(best, p.at) > dist(s.listener, p.at)) s.listener = best;
  }
  for (const c of CONDITIONS) if (f[c] && f[c + 'On']) apply(s, p, f[c]);
}
function useCard(s, p, id) {
  const f = { ...CARDS[id] };
  // Conditions are checked once, before the card does anything.
  for (const c of CONDITIONS) if (f[c]) f[c + 'On'] = met(s, p, c);
  apply(s, p, f);
}

// ---- moving
/** Cost of going from a to its neighbour through side d. walls=true when you must squeeze through. */
export function passage(s, a, d, slip) {
  const b = step(a, d);
  if (ring(b) > RADIUS) return null;
  const here = s.rooms[a], there = s.rooms[b];
  const door = here.doors.includes(d) && (!there || there.doors.includes((d + 3) % 6));
  const wall = !door && !slip;
  return { to: b, wall, cost: (wall ? 2 : 1) + (there ? 0 : 1), noise: (wall ? 2 : 0) + (there ? 0 : 1), fresh: !there };
}
// The Listener only uses rooms that are already open, and slides through walls.
const open = (s, k) => DIRS.map((_, d) => step(k, d)).filter(n => s.rooms[n]);

function arrive(s, p, k) {
  p.at = k;
  const room = s.rooms[k];
  if (room.kind === 'pearls' && !room.used) { room.used = true; p.pearls += room.n; say(s, 'pearls', { seat: p.seat, n: room.n }); }
  if (room.kind === 'chimes') { addNoise(s, p, 2); say(s, 'chimes', { seat: p.seat }); }
  if (room.kind === 'moss') hush(p, 1);
  if (room.kind === 'spring' && !p.springs.includes(k) && p.air < MAX_AIR) { p.springs.push(k); p.air++; say(s, 'spring', { seat: p.seat }); }
}
export function turnsThatFit(s, k, from) {
  const need = (from + 3) % 6, seen = new Set(), out = [];
  for (let r = 0; r < 6; r++) {
    const doors = SHAPES[s.pending.shape].map(x => (x + r) % 6).sort();
    if (!doors.includes(need) || seen.has(doors.join())) continue;
    seen.add(doors.join()); out.push(doors);
  }
  return out;
}

const ACTIONS = {
  play(s, p, { i }) {
    const id = p.hand[i]; if (!id) return 'You don\'t have that card';
    const c = CARDS[id];
    p.hand.splice(i, 1);
    const times = p.next > 0 ? 2 : 1; if (p.next > 0) p.next--;
    say(s, 'play', { seat: p.seat, card: id });
    for (let t = 0; t < times; t++) useCard(s, p, id);
    if (c.stay) p.stays.push(id); else if (!c.once) p.played.push(id);
  },
  move(s, p, { dir }) {
    if (!(dir >= 0 && dir < 6)) return 'That isn\'t a direction';
    const w = passage(s, p.at, dir, p.slip);
    if (!w) return 'The ruin ends there';
    if (p.steps < w.cost) return `That takes ${w.cost} step${w.cost > 1 ? 's' : ''}, and you have ${p.steps}`;
    p.steps -= w.cost; p.moved++;
    addNoise(s, p, w.noise + (p.moved > 4 ? 1 : 0));
    if (w.fresh) {
      const t = s.relics[w.to] ? { kind: 'vault', shape: 5 } : s.stack.pop();
      s.pending = { at: w.to, dir, kind: t.kind, shape: t.shape };
      s.pending.options = turnsThatFit(s, w.to, dir);
      if (t.kind === 'pearls') s.pending.n = ring(w.to) >= 3 ? 3 : 2;
      if (s.pending.options.length === 1) return ACTIONS.turn(s, p, { option: 0 });
    } else { arrive(s, p, w.to); say(s, 'move', { seat: p.seat, wall: w.wall }); }
  },
  turn(s, p, { option }) {
    const t = s.pending; if (!t) return 'There is no room to turn';
    const doors = t.options[option]; if (!doors) return 'It doesn\'t fit that way';
    s.pending = null;
    s.rooms[t.at] = { doors, kind: t.kind, ...(t.n ? { n: t.n } : {}) };
    say(s, 'found', { seat: p.seat, kind: t.kind });
    arrive(s, p, t.at);
  },
  open(s, p) {
    const room = s.rooms[p.at];
    if (room.kind !== 'chest' || room.used) return 'There is no chest to open here';
    if (p.steps < 1) return 'Opening a chest takes a step';
    p.steps--; room.used = true; addNoise(s, p, 1);
    const n = 2 + int(s, 3) + (ring(p.at) >= 3 ? 1 : 0); p.pearls += n;
    say(s, 'chest', { seat: p.seat, n });
  },
  take(s, p) {
    const r = s.relics[p.at];
    if (!r) return 'There is no relic here';
    if (p.relic) return 'You can only carry one relic';
    delete s.relics[p.at]; p.relic = { value: r.value }; addNoise(s, p, 3);
    s.alert = Math.min(4, s.alert + 1);
    say(s, 'relic', { seat: p.seat, value: r.value });
  },
  buy(s, p, { i }) {
    const id = s.row[i]; if (!id) return 'That card is gone';
    const cost = price(s, p, id);
    if (p.pearls < cost) return `You need ${cost} pearls`;
    p.pearls -= cost; p.discard.push(id);
    s.row.splice(i, 1); if (s.deck.length) s.row.splice(i, 0, s.deck.pop());
    say(s, 'buy', { seat: p.seat, card: id });
  },
  leave(s, p) {
    if (p.at !== HOME) return 'You can only leave from the Landing';
    if (!p.relic) return 'You need a relic before you leave';
    p.status = 'escaped'; p.place = ++s.out;
    say(s, 'escaped', { seat: p.seat, place: p.place });
    return ACTIONS.end(s, p);
  },
  end(s, p) {
    // Drowning is checked where you finish your turn.
    if (p.status === 'in' && ring(p.at) >= s.water && !p.swim) hurt(s, p, 2, 'water');
    p.discard.push(...p.hand, ...p.played); p.hand = []; p.played = [];
    p.steps = p.moved = p.slip = p.swim = p.next = 0;
    draw(s, p, HAND);
    advance(s);
  },
};
export const price = (s, p, id) => Math.max(1, CARDS[id].cost - (s.rooms[p.at].kind === 'peddler' ? 2 : 0));

function wake(s) { // the Listener starts in, and returns to, the open room farthest from everyone
  const ps = inRuin(s); let best = HOME, bd = -1;
  for (const k of Object.keys(s.rooms)) {
    if (k === HOME) continue;
    const d = ps.length ? Math.min(...ps.map(p => dist(k, p.at))) : 0;
    if (d > bd) { bd = d; best = k; }
  }
  s.listener = best;
}
function listen(s) {
  if (!s.listener) { if (s.round >= WAKES) { wake(s); say(s, 'wake', {}); } return; }
  const prey = inRuin(s).filter(p => p.noise > 0).sort((a, b) => b.noise - a.noise || dist(a.at, s.listener) - dist(b.at, s.listener))[0];
  if (!prey) return;
  s.hunt = prey.seat;
  for (let i = 0; i < s.alert && s.listener !== prey.at; i++) s.listener = toward(s, s.listener, prey.at);
  say(s, 'hunt', { seat: prey.seat });
  if (s.listener === prey.at) {
    prey.noise = 0; hurt(s, prey, CATCH, 'listener'); wake(s);
  }
}
function toward(s, from, to) { // breadth-first through open rooms
  const back = { [to]: to }, q = [to];
  while (q.length) { const k = q.shift(); if (k === from) return back[k]; for (const n of open(s, k)) if (!(n in back)) { back[n] = k; q.push(n); } }
  return from;
}
function advance(s) {
  if (!inRuin(s).length) return finish(s);
  do {
    s.turn++;
    if (s.turn === s.players.length) {
      s.turn = 0;
      listen(s);
      s.round++;
      if (s.water > 0 && (s.out > 0 || (s.round >= WATER_START && (s.round - WATER_START) % WATER_EVERY === 0))) { s.water--; say(s, 'water', { ring: s.water }); }
      if (!inRuin(s).length) return finish(s);
    }
  } while (s.players[s.turn].status !== 'in');
  const p = s.players[s.turn];
  for (const id of p.stays) useCard(s, p, id);
}
export const WATER_START = 12, WATER_EVERY = 2, WAKES = 2;
/** Rounds until the water next rises. */
export const waterIn = s => s.out > 0 ? 1 : s.round < WATER_START ? WATER_START - s.round : WATER_EVERY - ((s.round - WATER_START) % WATER_EVERY);

export function scoreOf(p, players) {
  const all = [...p.deck, ...p.hand, ...p.discard, ...p.played, ...p.stays];
  const out = p.status === 'escaped';
  const b = {
    relic: out && p.relic ? p.relic.value : 0,
    pearls: out ? p.pearls : Math.floor(p.pearls / 2),
    cards: all.reduce((t, id) => t + CARDS[id].glory, 0),
    race: out ? [8, 5, 2, 0][p.place - 1] : 0,
  };
  return { ...b, total: b.relic + b.pearls + b.cards + b.race };
}
function finish(s) {
  s.over = true;
  for (const p of s.players) p.score = scoreOf(p);
  const order = [...s.players].sort((a, b) => b.score.total - a.score.total || (a.place ?? 9) - (b.place ?? 9));
  s.winner = order[0].seat; say(s, 'over', { seat: s.winner });
}

export function act(state, seat, action) {
  if (state.over) return { error: 'This race is over' };
  if (state.turn !== seat) return { error: 'It isn\'t your turn' };
  if (!action || !Object.hasOwn(ACTIONS, action.type)) return { error: 'Unknown action' };
  if (state.pending && action.type !== 'turn') return { error: 'Turn the new room first' };
  const s = structuredClone(state);
  const error = ACTIONS[action.type](s, s.players[seat], action);
  return error ? { error } : { state: s };
}

/** What one seat may see. Other hands, deck order, unopened rooms and the seed stay hidden. */
export function viewFor(s, seat) {
  const { rng, stack, deck, ...pub } = structuredClone(s);
  pub.me = seat; pub.roomsLeft = stack.length;
  pub.players = pub.players.map(p => {
    const { deck: d, hand, ...rest } = p;
    const mine = p.seat === seat;
    return { ...rest, hand: mine ? hand : [], handSize: hand.length, deckSize: d.length, deckList: mine ? [...d].sort() : [] };
  });
  return pub;
}
