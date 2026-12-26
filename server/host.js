// The online host: serves the page and runs the tables. It owns every rule decision and every shuffle.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { newGame, act, viewFor } from '../src/engine.js';
import { botAct } from '../src/bot.js';
import { CARDS } from '../src/cards.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const FILES = { '/': 'client/index.html', '/style.css': 'client/style.css', '/main.js': 'client/main.js', '/art.js': 'client/art.js', '/src/engine.js': 'src/engine.js', '/src/bot.js': 'src/bot.js', '/src/cards.js': 'src/cards.js' };
const TYPE = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', BOTS = ['Mags', 'Old Finch', 'Pipkin'];

export function createHost({ botMs = 450, awayMs = 45000, idleMs = 60 * 60000, maxTables = 200 } = {}) {
  const tables = new Map();
  const server = http.createServer(async (req, res) => {
    const f = FILES[req.url.split('?')[0]];
    if (!f) { res.writeHead(404).end('Not found'); return; }
    let body = await readFile(root + f);
    if (f.endsWith('.html')) body = String(body).replace('<html ', '<html data-online ');
    res.writeHead(200, { 'content-type': TYPE[f.split('.').pop()] + '; charset=utf-8', 'cache-control': 'no-cache' }).end(body);
  });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });
  const tell = (ws, m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
  const lobby = t => t.seats.forEach((s, i) => tell(s.ws, { t: 'lobby', code: t.code, token: s.token, seats: t.seats.map(x => x.name), host: i === 0 }));
  const views = t => t.seats.forEach((s, i) => tell(s.ws, { t: 'view', view: viewFor(t.game, i) }));

  function go(t) { // send everyone their view, then let a bot, or a bot standing in for someone away, move
    views(t); clearTimeout(t.timer);
    if (t.game.over) return;
    const seat = t.game.turn, s = t.seats[seat];
    const wait = !s || s.away ? botMs : s.ws ? 0 : awayMs;
    if (wait) t.timer = setTimeout(() => {
      if (s && !s.ws) s.away = true;
      const r = act(t.game, seat, botAct(viewFor(t.game, seat)));
      t.game = r.state ?? act(t.game, seat, { type: 'end' }).state; go(t);
    }, wait);
  }
  function sit(t, ws, s) { s.ws?.close(); s.ws = ws; s.away = false; ws.table = t; ws.seat = s; }

  const ON = {
    host(ws, m) {
      if (tables.size >= maxTables) return 'The host is full. Try again later.';
      let code; do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (tables.has(code));
      const t = { code, seats: [], game: null, timer: 0, seen: Date.now() }; tables.set(code, t);
      return ON.join(ws, { ...m, code });
    },
    join(ws, m) {
      if (ws.table) return 'You are already at a table.';
      const t = tables.get(String(m.code ?? '').toUpperCase());
      if (!t) return 'There is no table with that code.';
      if (t.game) return 'That race has already started.';
      if (t.seats.length >= 4) return 'That table is full.';
      const s = { name: String(m.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Thief', token: randomBytes(16).toString('hex') };
      t.seats.push(s); sit(t, ws, s); lobby(t);
    },
    rejoin(ws, m) {
      const t = tables.get(String(m.code ?? '')), s = t?.seats.find(s => s.token === m.token);
      if (!s) { tell(ws, { t: 'err', gone: true, msg: 'That table has closed.' }); return; }
      sit(t, ws, s); lobby(t); if (t.game) go(t);
    },
    start(ws) {
      const t = ws.table; if (!t || t.seats[0] !== ws.seat) return 'Only the host can start.';
      if (t.game && !t.game.over) return 'The race is already on.';
      const players = t.seats.map(s => ({ name: s.name })); if (players.length < 2) players.push({ name: BOTS[0], bot: true });
      t.game = newGame({ players, seed: randomInt(2 ** 31) }); go(t);
    },
    act(ws, m) {
      const t = ws.table; if (!t?.game) return 'There is no race yet.';
      const r = act(t.game, t.seats.indexOf(ws.seat), m.action); if (r.error) return r.error;
      t.game = r.state; go(t);
    },
    all(ws) {
      const t = ws.table, i = t?.seats.indexOf(ws.seat); if (!t?.game) return 'There is no race yet.';
      for (let k = 0; k < 60 && t.game.turn === i && !t.game.over && t.game.players[i].hand.length; k++) {
        const h = t.game.players[i].hand, d = h.findIndex(id => CARDS[id].next), r = act(t.game, i, { type: 'play', i: Math.max(0, d) });
        if (r.error) return r.error; t.game = r.state;
      }
      go(t);
    },
  };
  wss.on('connection', ws => {
    ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {});
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || !Object.hasOwn(ON, m.t)) return;
      if (ws.table) ws.table.seen = Date.now();
      try { const err = ON[m.t](ws, m); if (typeof err === 'string') tell(ws, { t: 'err', msg: err }); }
      catch (e) { console.error(e); tell(ws, { t: 'err', msg: 'That didn\'t work.' }); }
    });
    ws.on('close', () => { const t = ws.table, s = ws.seat; if (!s || s.ws !== ws) return; s.ws = null; if (t.game && !t.game.over) go(t); });
  });
  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } }
    for (const [c, t] of tables) if (t.seats.every(s => !s.ws) && Date.now() - t.seen > idleMs) { clearTimeout(t.timer); tables.delete(c); }
  }, 20000);
  server.on('close', () => { clearInterval(beat); for (const t of tables.values()) clearTimeout(t.timer); });
  return { server, wss, tables };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8790;
  createHost().server.listen(port, () => console.log(`Hushwater is open at http://localhost:${port}`));
}
