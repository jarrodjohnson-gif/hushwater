import { newGame, act, viewFor, passage, ring, price, parse, step, HOME, RADIUS, MAX_AIR, WATER_START, waterIn } from './src/engine.js';
import { botAct } from './src/bot.js';
import { CARDS, cardLines } from './src/cards.js';
import { COLORS, hex, room, thief, listener, gem, scene } from './art.js';

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };
const wide = () => innerWidth >= 900;

let game = null;     // full state, only for races against bots on this device
let v = null;        // what this seat may see; everything on screen comes from it
let ws = null, table = null, timer = 0, turned = 0, whole = null, warn = '';

// ---- where actions go
function send(action) {
  warn = '';
  if (ws) return ws.send(JSON.stringify({ t: 'act', action }));
  const r = act(game, 0, action);
  if (r.error) { warn = r.error; return draw(); }
  game = r.state; show();
}
function show() {
  v = viewFor(game, 0); store.set('hushwater-race', game.over ? null : game); draw(); clearTimeout(timer);
  if (!game.over && game.turn !== 0) timer = setTimeout(() => {
    const seat = game.turn, r = act(game, seat, botAct(viewFor(game, seat)));
    game = r.state ?? act(game, seat, { type: 'end' }).state; show();
  }, v.players[0].status === 'in' ? 330 : 110);
}
function begin(state) { game = state; whole = wide(); $('menu').hidden = true; $('game').hidden = false; if ($('end').open) $('end').close(); $('pawns').innerHTML = ''; show(); }

// ---- drawing
const S = 100, at = k => { const [q, r] = parse(k); return [S * Math.sqrt(3) * (q + r / 2), S * 1.5 * r]; };
const tr = k => { const [x, y] = at(k); return `translate(${x.toFixed(1)} ${y.toFixed(1)})`; };
const mine = () => v.turn === v.me && !v.over && v.players[v.me].status === 'in';

function draw() {
  const p = v.players[v.me], my = mine();
  $('thieves').innerHTML = v.players.map(t => `<div class="thief${t.seat === v.turn && !v.over ? ' on' : ''}${t.status !== 'in' ? ' gone' : ''}" style="--c:${COLORS[t.seat]}"><b>${esc(t.name)}</b>${t.status === 'escaped' ? 'Got out' : t.status === 'lost' ? 'Lost below' : `<span>Air ${t.air}/${MAX_AIR}</span><span>Noise ${t.noise}</span><span>Pearls ${t.pearls}</span>${t.relic ? `<span>Relic ${t.relic.value}</span>` : ''}`}</div>`).join('');
  drawRuin(p, my);
  $('tide').textContent = v.out ? 'Water rises every round' : v.round < WATER_START ? `Round ${v.round}. Water rises in ${waterIn(v)}` : `Round ${v.round}. Water rises ${waterIn(v) === 1 ? 'after this round' : 'in ' + waterIn(v)}`;
  $('zoom').textContent = whole ? 'Follow me' : 'Whole ruin';
  $('news').textContent = warn || news();
  const here = v.rooms[p.at], b = [];
  if (my && v.pending) b.push('<button class="go" data-spin>Turn room</button><button class="go hot" data-keep>Keep it</button>');
  else if (my) {
    if (v.relics[p.at] && !p.relic) b.push('<button class="go hot" data-do="take">Take relic</button>');
    if (here.kind === 'chest' && !here.used) b.push(`<button class="go hot" data-do="open"${p.steps ? '' : ' disabled'}>Open chest</button>`);
    if (p.at === HOME && p.relic) b.push('<button class="go hot" data-do="leave">Get out</button>');
    if (p.hand.length > 1) b.push('<button class="go" data-all>Play all</button>');
    b.push('<button class="go shopbtn" data-shop>Market</button><button class="go" data-do="end">End turn</button>');
  }
  $('bar').innerHTML = `<span class="steps">${my ? `${p.steps} step${p.steps === 1 ? '' : 's'}` : v.over ? 'Race over' : `${esc(v.players[v.turn].name)}'s turn`}</span>${b.join('')}`;
  $('hand').innerHTML = p.hand.map((id, i) => card(id, `data-play="${i}"`, my && !v.pending)).join('');
  $('row').innerHTML = v.row.map((id, i) => { const c = price(v, p, id); return card(id, `data-buy="${i}"`, my && !v.pending && p.pearls >= c, c); }).join('');
  if (v.over && !$('end').open) finish();
}
const tint = c => c.pearl || c.id === 'racket' ? '#8a4a74' : c.shove || c.rivals || c.toss ? '#8f3b2a' : c.air ? '#a0622a' : c.hush ? '#2f6b4f' : c.step ? '#22616e' : '#4d4a7a';
const card = (id, attr, on, cost) => { const c = CARDS[id]; return `<button class="card" style="--k:${tint(c)}" ${attr}${on ? '' : ' disabled'}><span class="top">${esc(c.name)}</span><ul>${cardLines(id).map(l => `<li>${l}</li>`).join('')}</ul>${cost ? `<span class="cost"><span>${cost} pearl${cost > 1 ? 's' : ''}</span>${c.glory ? `<span>${c.glory} pt${c.glory > 1 ? 's' : ''}</span>` : ''}</span>` : ''}</button>`; };

function drawRuin(p, my) {
  let o = '';
  for (let q = -RADIUS; q <= RADIUS; q++) for (let r = -RADIUS; r <= RADIUS; r++) {
    const k = `${q},${r}`; if (ring(k) > RADIUS || v.rooms[k]) continue;
    o += `<polygon transform="${tr(k)}" points="${hex(94)}" fill="${ring(k) >= v.water ? '#1689a0' : '#0f434b'}" stroke="#1b6670" stroke-width="3"/>`;
  }
  for (const [k, r] of Object.entries(v.rooms)) o += `<g transform="${tr(k)}">${room(r, ring(k) >= v.water)}</g>`;
  if (v.pending) { const opts = v.pending.options; turned %= opts.length; o += `<g transform="${tr(v.pending.at)}"${my ? ' class="can" data-spin' : ''}>${room({ ...v.pending, doors: opts[my ? turned : 0] })}<polygon class="spot" points="${hex(92)}" fill="none" stroke="#ff7fc4" stroke-width="10"/></g>`; }
  for (const r of Object.values(v.relics)) o += `<g transform="${tr(r.at)}">${v.rooms[r.at] ? '' : '<circle r="52" fill="#ff7fc4" opacity=".18"/>'}${gem(r.value)}</g>`;
  if (my && !v.pending) for (let d = 0; d < 6; d++) {
    const w = passage(v, p.at, d, p.slip); if (!w || w.cost > p.steps) continue;
    const why = `${w.fresh ? 'Open a new room' : 'Move'}${w.wall ? ' through the wall' : ''}, ${w.cost} step${w.cost > 1 ? 's' : ''}${w.noise ? `, ${w.noise} noise` : ''}`;
    o += `<g class="can" data-dir="${d}" transform="${tr(w.to)}" role="button" tabindex="0" aria-label="${why}"><polygon points="${hex(94)}" fill="#0000"/><polygon class="spot" points="${hex(86)}" fill="none" stroke="${w.wall ? '#ffb199' : '#fff'}" stroke-width="8"${w.wall ? ' stroke-dasharray="18 14"' : ''}/><g transform="translate(0 -64)"><rect x="-22" y="-19" width="44" height="36" rx="9" fill="#08262c"/><text text-anchor="middle" y="10" font-family="Rakkas,serif" font-size="32" fill="#fff">${w.cost}</text></g></g>`;
  }
  $('rooms').innerHTML = o;
  // Pawns stay in the page so they glide between rooms.
  const place = (id, k, dx, dy, art, sig) => { let g = $(id); if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.id = id; $('pawns').append(g); } const [x, y] = at(k); g.style.transform = `translate(${x + dx}px,${y + dy}px)`; if (g.dataset.sig !== sig) { g.dataset.sig = sig; g.innerHTML = art; } };
  for (const t of v.players) {
    if (t.status !== 'in') { $('pawn' + t.seat)?.remove(); continue; }
    const mates = v.players.filter(x => x.status === 'in' && x.at === t.at), i = mates.indexOf(t), n = mates.length;
    place('pawn' + t.seat, t.at, n > 1 ? (i - (n - 1) / 2) * 38 : 0, 22, thief(COLORS[t.seat], t.relic), 'r' + !!t.relic);
  }
  if (v.listener) place('listener', v.listener, 0, -18, listener(), 'l');
  const box = $('ruin').getBoundingClientRect(), ratio = box.width / Math.max(1, box.height);
  let cx = 0, cy = 0, h = S * 17.4, w = S * 19.6;
  if (!whole) { const f = v.players[v.me].status === 'in' ? v.players[v.me].at : v.players.find(x => x.status === 'in')?.at ?? HOME;[cx, cy] = at(v.pending && my ? p.at : f); w = S * 7.4; h = S * 6.4; }
  if (w / h < ratio) w = h * ratio; else h = w / ratio;
  $('board').setAttribute('viewBox', `${cx - w / 2} ${cy - h / 2} ${w} ${h}`);
}
const KIND = { plain: 'an empty room', pearls: 'loose pearls', chest: 'a chest', spring: 'a spring of clean air', chimes: 'a room full of chimes', moss: 'a mossy room', peddler: 'a peddler: cards cost 2 less here', vault: 'a relic vault' };
function news() {
  if (v.pending && mine()) return `You found ${KIND[v.pending.kind]}. Which way should it face?`;
  const e = v.log.at(-1); if (!e) return '';
  const you = e.seat === v.me, who = e.seat == null ? '' : you ? 'You' : v.players[e.seat].name;
  switch (e.type) {
    case 'start': return 'Play your cards, then step into the dark.';
    case 'play': return `${who} played ${CARDS[e.card].name}`;
    case 'buy': return `${who} bought ${CARDS[e.card].name}`;
    case 'move': return `${who} ${e.wall ? 'squeezed through a wall' : 'moved'}`;
    case 'found': return `${who} found ${KIND[e.kind]}`;
    case 'pearls': case 'chest': return `${who} picked up ${e.n} pearls`;
    case 'chimes': return `${who} rattled the chimes: 2 noise`;
    case 'spring': return `${who} took a breath: +1 air`;
    case 'relic': return `${who} took a relic worth ${e.value}! The Listener speeds up.`;
    case 'hurt': return e.why === 'water' ? `${who} swallowed water: ${e.n} air lost` : `The Listener caught ${you ? 'you' : who}: ${e.n} air lost`;
    case 'lost': return `${who} ran out of air`;
    case 'escaped': return `${who} got out! The ruin is collapsing.`;
    case 'hunt': return `The Listener is hunting ${you ? 'you' : who}`;
    case 'wake': return 'Something in the dark has woken up. It hears noise.';
    case 'water': return 'The water rises';
    default: return '';
  }
}
function finish() {
  const list = [...v.players].sort((a, b) => b.score.total - a.score.total || (a.place ?? 9) - (b.place ?? 9)), w = v.players[v.winner];
  $('end').innerHTML = `<h2>${w.seat === v.me ? 'You won' : `${esc(w.name)} won`}</h2><table><tr><th>Thief</th><th>Relic</th><th>Pearls</th><th>Cards</th><th>Race</th><th>Total</th></tr>${list.map(t => `<tr><td>${esc(t.name)}</td><td>${t.score.relic}</td><td>${t.score.pearls}</td><td>${t.score.cards}</td><td>${t.score.race}</td><td><b>${t.score.total}</b></td></tr>`).join('')}</table><div class="row">${ws ? (table?.host ? '<button class="go" data-again>Race again</button>' : '<span>Waiting for the host to start another race.</span>') : '<button class="go" data-again>Race again</button>'} <button class="go" data-menu>Menu</button></div>`;
  $('end').showModal();
}

// ---- taps
async function playAll() { // draws can add cards, so keep going until the hand is empty
  if (ws) return ws.send(JSON.stringify({ t: 'all' }));
  while (game && mine() && game.players[0].hand.length) { const r = act(game, 0, { type: 'play', i: first(game.players[0].hand) }); if (r.error) break; game = r.state; }
  show();
}
const first = h => { const i = h.findIndex(id => CARDS[id].next); return i >= 0 ? i : 0; };
document.addEventListener('click', e => {
  const t = e.target.closest('[data-bots],[data-help],[data-do],[data-play],[data-buy],[data-dir],[data-spin],[data-keep],[data-all],[data-shop],[data-again],[data-menu],[data-start]'); if (!t) return;
  const d = t.dataset;
  if (d.bots) race(+d.bots);
  else if ('help' in d) $('help').showModal();
  else if ('again' in d) ws ? ws.send('{"t":"start"}') : race(v.players.length - 1);
  else if ('menu' in d) { ws?.close(); store.set('hushwater-seat', null); location.reload(); }
  else if ('start' in d) ws.send('{"t":"start"}');
  else if ('shop' in d) $('shop').classList.add('open');
  else if (!v || !mine()) return;
  else if (d.do) send({ type: d.do });
  else if (d.play) send({ type: 'play', i: +d.play });
  else if (d.buy) { $('shop').classList.remove('open'); send({ type: 'buy', i: +d.buy }); }
  else if (d.dir) { turned = 0; send({ type: 'move', dir: +d.dir }); }
  else if ('spin' in d) { turned++; draw(); }
  else if ('keep' in d) send({ type: 'turn', option: turned });
  else if ('all' in d) playAll();
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.dir) { e.preventDefault(); turned = 0; send({ type: 'move', dir: +e.target.dataset.dir }); } });
$('shut').onclick = () => $('shop').classList.remove('open');
$('zoom').onclick = () => { whole = !whole; draw(); };
new ResizeObserver(() => v && !$('game').hidden && draw()).observe($('ruin'));
const race = n => begin(newGame({ seed: crypto.getRandomValues(new Int32Array(1))[0], players: [{ name: 'You' }, ...['Mags', 'Old Finch', 'Pipkin'].slice(0, n).map(name => ({ name, bot: true }))] }));

// ---- online tables (only when the page comes from server/host.js)
function connect(hello) {
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`); ws = sock;
  sock.onopen = () => sock.send(JSON.stringify(hello));
  sock.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.t === 'err') { if (d.gone) { store.set('hushwater-seat', null); ws = null; sock.close(); lobbyNote(d.msg); } else if (v) { warn = d.msg; draw(); } else lobbyNote(d.msg); }
    if (d.t === 'lobby') { table = d; store.set('hushwater-seat', { code: d.code, token: d.token }); lobby(); }
    if (d.t === 'view') { const fresh = !v || $('game').hidden || (v.over && !d.view.over); v = d.view; warn = ''; if (fresh) { whole = wide(); $('menu').hidden = true; $('game').hidden = false; if ($('end').open) $('end').close(); $('pawns').innerHTML = ''; } draw(); }
  };
  sock.onclose = () => { if (ws !== sock) return; const s = store.get('hushwater-seat'); if (s) { warn = 'Connection lost. Trying again.'; if (v) draw(); setTimeout(() => ws === sock && connect({ t: 'rejoin', ...s }), 1500); } };
}
const lobbyNote = t => { $('lobby').hidden = false; $('lobby').textContent = t; };
function lobby() {
  $('lobby').hidden = false; $('online').hidden = true;
  $('lobby').innerHTML = `<span>Table code</span><strong>${esc(table.code)}</strong><span>${table.seats.map(esc).join(', ')}</span>${table.host ? (table.seats.length < 2 ? '<span>If nobody joins, you will race a bot.</span>' : '') + '<button class="go hot" data-start>Start the race</button>' : '<span>Waiting for the host to start.</span>'}`;
}
$('scene').innerHTML = scene();
const saved = store.get('hushwater-race');
if (saved?.players && saved.v !== 0) { $('resume').hidden = false; $('resume').onclick = () => begin(saved); }
if (document.documentElement.hasAttribute('data-online')) {
  $('online').hidden = false; $('nick').value = store.get('hushwater-name') ?? '';
  const name = () => { const n = $('nick').value.trim() || 'Thief'; store.set('hushwater-name', n); return n; };
  $('host').onclick = () => connect({ t: 'host', name: name() });
  $('online').onsubmit = e => { e.preventDefault(); connect({ t: 'join', code: $('code').value.toUpperCase(), name: name() }); };
  const seat = store.get('hushwater-seat'); if (seat) connect({ t: 'rejoin', ...seat });
}
