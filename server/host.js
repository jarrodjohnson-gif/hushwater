// The online host: serves the page and runs the tables. It owns every rule decision and every shuffle.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { newGame, act, viewFor } from '../src/engine.js';
import { botAct } from '../src/bot.js';
import { paceOf } from '../src/pace.js';
import { CARDS } from '../src/cards.js';
import { cleanText, allow, remember } from './chat.js';
import { dataDir, dropSaved, hashSave, loadTables, nameKey, sameSave, writeTable } from './save.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPE = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', BOTS = ['Mags', 'Old Finch', 'Pipkin'];
export const TAKEN_OVER = 4001; // close code: this seat is now open somewhere else, so do not reconnect
const DAY = 24 * 3600000;

// Only plain files directly inside client/ and src/ are served.
function fileFor(url) {
  const path = url.split('?')[0]; if (path === '/') return 'client/index.html';
  const m = /^\/(src\/)?([\w-]+\.(?:js|css|html))$/.exec(path);
  return m && (m[1] ?? 'client/') + m[2];
}
// A browser always says which site a socket was opened from. Only our own page may open one.
function sameSite(req) {
  const from = req.headers.origin; if (from === undefined) return true; // not a browser
  try { return new URL(from).host === String(req.headers.host).toLowerCase(); } catch { return false; }
}
const text = x => typeof x === 'string' ? x : '';
const nameOf = x => [...cleanText(text(x).replace(/[\s\p{Cc}]+/gu, ' ')) ?? ''].slice(0, 14).join('') || 'Thief';
const digits = x => typeof x === 'string' && /^\d{4}$/.test(x) ? x : '';
// Actions reach the rules as a type plus whole numbers, never anything stranger.
const clean = a => ({ ...Object.fromEntries(Object.entries(a ?? {}).filter(([, n]) => Number.isSafeInteger(n) && n >= 0)), type: text(a?.type) });

/**
 * All times are in milliseconds.
 * botMs    pause between bot moves             awayMs   how long a race waits for someone who dropped
 * turnMs   longest turn while others wait      graceMs  how long a dropped person keeps a lobby seat, or the host role
 * lobbyMs / idleMs   how long an empty lobby / an empty race is kept
 * staleMs  how long a table with no messages is kept, even with people connected
 * burst / perSecond  messages one connection may send
 * saveDir  folder for table files, or empty to keep tables in memory only
 */
export function createHost({ botMs = 450, awayMs = 45000, turnMs = 5 * 60000, graceMs = 60000, lobbyMs = DAY, idleMs = 14 * DAY,
  staleMs = 6 * 3600000, beatMs = 20000, maxTables = 200, maxSockets = 1000, burst = 60, perSecond = 20,
  saveDir = '', saveMs = 250, lockMs = 10 * 60000, openMs = 10 * 60000 } = {}) {
  const tables = new Map();
  const notes = [];
  if (saveDir) for (const t of loadTables(saveDir, notes)) tables.set(t.code, t);
  for (const line of notes) console.log(line);

  const server = http.createServer(async (req, res) => {
    const f = fileFor(req.url);
    try {
      if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) throw 0;
      let body = await readFile(root + f);
      if (f.endsWith('.html')) body = String(body).replace('<html', '<html data-online');
      res.writeHead(200, { 'content-type': TYPE[f.split('.').pop()] + '; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }).end(body);
    } catch { res.writeHead(404).end('Not found'); }
  });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048, verifyClient: ({ req }) => sameSite(req) && wss.clients.size < maxSockets });

  const tell = (ws, m) => { if (ws?.readyState !== 1) return; if (ws.bufferedAmount > 1e6) ws.terminate(); else ws.send(JSON.stringify(m)); };
  /** A chat line as one seat sees it. The host fills in who spoke; nothing the page claims about that is used. */
  const said = (t, { by, ...l }, s) => ({ ...l, seat: t.seats.indexOf(by), you: by === s }); // seat is -1 for someone who has left
  const history = (t, s) => tell(s.ws, { t: 'chats', lines: t.chat.map(l => said(t, l, s)) });
  const lobby = t => t.seats.forEach(s => tell(s.ws, { t: 'lobby', code: t.code, token: s.token, seats: t.seats.map(x => x.name), host: s === t.host }));
  const anyone = t => t.seats.some(s => s.ws);
  const missing = t => t.seats.filter(s => !s.ws).map(s => s.name);
  const untilOf = t => (t.seen || Date.now()) + (t.game ? idleMs : lobbyMs);
  const savedMsg = t => ({ t: 'saved', code: t.code, until: untilOf(t) });
  const holdMsg = (t, s) => ({ t: 'hold', missing: missing(t), host: s === t.host, away: t.seats.filter(x => !x.ws).map(x => x.name), open: t.seats.filter(x => x.resetUntil > Date.now()).map(x => x.name) });
  /** Time left of the `ms` allowed to someone who dropped (none if they chose to leave). It only starts once somebody is there to wait for them. */
  const patience = (t, s, ms) => s.quit ? 0 : Math.max(s.goneAt, t.wokeAt) + ms - Date.now();
  const gone = (t, s) => !s.ws && patience(t, s, graceMs) <= 0;

  function keep(t, now = false) {
    if (!saveDir || !t) return;
    clearTimeout(t.saveTimer);
    const write = () => { try { writeTable(saveDir, t); } catch (e) { console.error('Could not save a table.'); } };
    if (now) write(); else t.saveTimer = setTimeout(write, saveMs);
  }
  function flush() { if (!saveDir) return; for (const t of tables.values()) keep(t, true); }

  function drop(t, msg) { // close a table for good
    clearTimeout(t.timer); clearTimeout(t.grace); clearTimeout(t.saveTimer); tables.delete(t.code);
    if (saveDir) dropSaved(saveDir, t.code);
    for (const { ws } of t.seats) if (ws) { ws.table = ws.seat = null; tell(ws, { t: 'err', gone: true, msg }); ws.close(1000); }
  }
  function guard(t, f) { // a race that breaks closes its own table, never the host
    try { f(); } catch (e) { console.error(e); drop(t, 'Something went wrong, so this table has closed.'); }
  }
  function later(t, slot, ms, f) { clearTimeout(t[slot]); t[slot] = setTimeout(() => guard(t, f), ms); }
  function note(t, msg) { for (const s of t.seats) tell(s.ws, { t: 'note', msg }); }
  function showHold(t) {
    for (const s of t.seats) if (s.ws) tell(s.ws, holdMsg(t, s));
  }
  function showSaved(t) {
    for (const s of t.seats) if (s.ws) tell(s.ws, savedMsg(t));
  }

  // Send everyone their view, then decide who moves next and how long to wait for them.
  // The turn clock runs only while someone else is waiting. Acting or reconnecting never winds it back.
  function go(t) {
    clearTimeout(t.timer);
    if (!t.game) return;
    if (t.hold) { // waiting for the group: no bot moves and no turn clock
      t.seats.forEach((x, i) => tell(x.ws, { t: 'view', view: viewFor(t.game, i), left: null }));
      showHold(t); keep(t); return;
    }
    if (t.resumed) { t.resumed = false; for (const x of t.seats) tell(x.ws, { t: 'resume' }); }
    const g = t.game, s = t.seats[g.turn], now = Date.now(), key = `${g.round}:${g.turn}`;
    if (t.key !== key) Object.assign(t, { key, used: 0, late: false }); else if (t.watched) t.used += now - t.mark;
    t.mark = now; t.watched = t.seats.some(x => x !== s && x.ws);
    let wait = s ? Infinity : 0;
    if (s && t.watched) { // someone who slept through a whole turn gets a short one until they act again
      wait = (s.idle ? Math.min(awayMs, turnMs) : turnMs) - t.used;
      if (wait <= 0) t.late = s.idle = true;
    }
    if (s && !s.ws && !s.saved) wait = Math.min(wait, patience(t, s, awayMs));
    if (s && !s.ws && s.saved) wait = Infinity; // saved and left: wait until someone plays on without them
    const bot = t.late || wait <= 0;
    t.seats.forEach((x, i) => tell(x.ws, { t: 'view', view: viewFor(g, i), left: g.over || bot || wait === Infinity ? null : wait }));
    keep(t);
    if (g.over || !anyone(t)) { if (!anyone(t) && t.game && !t.game.over) { t.hold = true; keep(t); } return; }
    if (bot) { const ms = botMs * paceOf(t.game.log, t.paced ?? 0) / 450; t.paced = t.game.log.at(-1)?.id ?? 0; later(t, 'timer', ms, () => botMove(t)); } else if (wait < Infinity) later(t, 'timer', wait + 1, () => go(t));
  }
  function botMove(t) {
    if (t.hold) return;
    const seat = t.game.turn;
    for (const pick of [() => botAct(viewFor(t.game, seat)), () => ({ type: 'end' }), () => ({ type: 'turn', option: 0 })]) {
      let r; try { r = act(t.game, seat, pick()); } catch (e) { r = { error: e }; }
      if (r.state) { t.game = r.state; return go(t); }
      console.error('A bot move failed:', r.error);
    }
    throw new Error('No bot move worked');
  }
  /** Give up the seats of people who are gone. The others move up, so their old lines are sent again in their new colours. */
  function clear(t) {
    const out = t.seats.filter(s => gone(t, s) && !s.saved); if (!out.length) return;
    t.seats = t.seats.filter(s => !out.includes(s)); t.buckets.push(...out.map(s => s.bucket)); for (const s of t.seats) history(t, s);
  }
  // Free lobby seats, and pass on the host role, once someone has been gone too long.
  function tidy(t) {
    if (!anyone(t)) return;
    const n = t.seats.length, host = t.host;
    if (!t.game) clear(t);
    if (gone(t, host) && !host.saved) t.host = t.seats.find(s => s.ws) ?? t.host;
    if (t.seats.length !== n || t.host !== host) lobby(t);
    const waits = t.seats.filter(s => !s.ws && !s.saved).map(s => patience(t, s, graceMs)).filter(ms => ms > 0);
    if (waits.length) later(t, 'grace', Math.min(...waits) + 1, () => tidy(t));
    keep(t);
  }
  function maybeResume(t) {
    if (t.hold && t.game && t.seats.every(s => s.ws)) { t.hold = false; t.heldAt = 0; t.resumed = true; }
  }
  function sit(t, ws, s) {
    if (!anyone(t)) t.wokeAt = Date.now();
    const old = s.ws; s.ws = ws; s.quit = false; s.saved = false; ws.table = t; ws.seat = s; t.seen = Date.now();
    if (old) { old.table = old.seat = null; old.close(TAKEN_OVER, 'Opened somewhere else'); }
    if (t.owner === s) t.host = s;
    lobby(t); history(t, s); tidy(t); maybeResume(t); if (t.game) go(t); else keep(t);
  }
  function leave(ws, code) {
    const t = ws.table, s = ws.seat; if (!t) return;
    ws.table = ws.seat = s.ws = null; s.goneAt = t.seen = Date.now();
    if (!s.saved) s.quit = code === 1005 || code === 1000; // the page hung up on purpose; a reload or lost signal gives other codes
    if (t.seats.every(x => x.quit && !x.saved)) return drop(t);
    if (t.game && !anyone(t) && !t.game.over) t.hold = true;
    guard(t, () => { tidy(t); if (t.game && !t.game.over) go(t); else keep(t); });
  }

  const SEATED = 'You are already at a table.', NO_RACE = 'There is no race yet.', LATE = 'Time ran out, so a bot is finishing this turn.';
  const NEED_CODE = 'Pick 4 digits to get back into your race. Don\'t use your bank or phone PIN.';
  function seatFor(t, name) { const key = nameKey(name); return t.seats.find(s => nameKey(s.name) === key); }
  function takeSeat(t, ws, s, fresh) {
    if (fresh) { s.token = randomBytes(16).toString('hex'); note(t, `${s.name} is back with a new save code`); }
    s.resetUntil = 0; s.fails = 0; s.lockUntil = 0; sit(t, ws, s);
  }
  function enter(t, ws, m, { creating } = {}) {
    const name = nameOf(m.name), code = digits(m.save), now = Date.now();
    const found = seatFor(t, name);
    if (found) {
      if (found.resetUntil > now) {
        if (!code) return NEED_CODE;
        Object.assign(found, hashSave(code)); takeSeat(t, ws, found, true); return;
      }
      if (found.lockUntil > now) return 'That seat is locked for a few minutes.';
      if (!code) return NEED_CODE;
      if (sameSave(code, found.salt, found.hash)) { takeSeat(t, ws, found, false); return; }
      if (!t.game) return `Someone here is already called ${found.name}. Pick another name.`;
      if (found.lockUntil > now) return 'That seat is locked for a few minutes.';
      found.fails = (found.fails | 0) + 1;
      if (found.fails >= 5) { found.lockUntil = now + lockMs; found.fails = 0; }
      keep(t, true); return 'That save code doesn\'t match.';
    }
    if (!creating && t.game) return 'That race has already started.';
    if (t.seats.length >= 4) return 'That table is full.';
    if (!code) return NEED_CODE;
    const hashed = hashSave(code);
    const s = { name, token: randomBytes(16).toString('hex'), ...hashed, ws: null, goneAt: 0, quit: false, idle: false, saved: false, fails: 0, lockUntil: 0, resetUntil: 0, bucket: t.buckets.pop() ?? { tokens: 5, at: Date.now() } };
    t.seats.push(s); t.host ??= s; t.owner ??= s; sit(t, ws, s);
  }

  const ON = {
    host(ws, m) {
      if (ws.table) return SEATED;
      if (tables.size >= maxTables) return 'The host is full. Try again later.';
      if (!digits(m.save)) return NEED_CODE;
      let code; do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (tables.has(code));
      tables.set(code, { code, seats: [], host: null, owner: null, game: null, seen: Date.now(), wokeAt: 0, chat: [], said: 0, buckets: [], hold: false });
      return enter(tables.get(code), ws, m, { creating: true });
    },
    join(ws, m) {
      if (ws.table) return SEATED;
      const t = tables.get(text(m.code).trim().toUpperCase());
      if (!t) return 'There is no table with that code.';
      return enter(t, ws, m);
    },
    rejoin(ws, m) {
      const t = tables.get(text(m.code)), s = t?.seats.find(s => s.token === m.token);
      if (ws.table && ws.seat !== s) return SEATED;
      if (!s) { tell(ws, { t: 'err', gone: true, msg: 'That table has closed, or your seat was given up.' }); return; }
      if (s.ws !== ws) sit(t, ws, s);
    },
    start(ws) {
      const t = ws.table; if (!t || t.host !== ws.seat) return 'Only the host can start.';
      if (t.game && !t.game.over) return 'The race is already on.';
      if (t.game) clear(t); // a rematch leaves out anyone who went home
      const players = t.seats.map(s => ({ name: s.name })); if (players.length < 2) players.push({ name: BOTS[0], bot: true });
      for (const s of t.seats) s.idle = false;
      t.game = newGame({ players, seed: randomInt(2 ** 31) }); t.key = null; t.hold = false; lobby(t); go(t);
    },
    chat(ws, m) { // works in the lobby, during a race and after it
      const t = ws.table, s = ws.seat; if (!t) return;
      if (!allow(s.bucket, Date.now())) return tell(ws, { t: 'chat', line: { id: 0, note: 'Slow down a little. That was not sent.' } }); // not an err: the page shows those in place of the lobby
      const lineText = cleanText(m.text); if (!lineText) return;
      const line = { id: ++t.said, name: s.name, text: lineText, by: s };
      remember(t.chat, line); for (const x of t.seats) tell(x.ws, { t: 'chat', line: said(t, line, x) });
      keep(t);
    },
    act(ws, m) {
      const t = ws.table, i = t?.seats.indexOf(ws.seat); if (!t?.game) return NO_RACE;
      if (t.hold) return 'The race is waiting for everyone.';
      if (t.late && t.game.turn === i) return LATE;
      const r = act(t.game, i, clean(m.action)); if (r.error) return r.error;
      t.game = r.state; ws.seat.idle = false; go(t);
    },
    all(ws) {
      const t = ws.table, i = t?.seats.indexOf(ws.seat); if (!t?.game) return NO_RACE;
      if (t.hold) return 'The race is waiting for everyone.';
      if (t.late && t.game.turn === i) return LATE;
      let g = t.game, error;
      for (let k = 0; k < 60 && (!k || g.players[i].hand.length); k++) {
        const d = g.players[i].hand.findIndex(id => CARDS[id].next), r = act(g, i, { type: 'play', i: Math.max(0, d) });
        if (r.error) { error = r.error; break; } g = r.state;
      }
      if (g === t.game) return error;
      t.game = g; ws.seat.idle = false; go(t);
    },
    save(ws, m) {
      const t = ws.table, s = ws.seat; if (!t || !s) return;
      const all = m.how === 'all';
      if (all && t.host !== s) return 'Only the host can save and stop for everyone.';
      t.seen = Date.now();
      if (all) {
        t.hold = true; t.heldAt = Date.now();
        for (const x of t.seats) x.saved = true;
        showSaved(t); keep(t, true);
        return;
      }
      s.saved = true; s.quit = false;
      if (t.host === s) t.host = t.seats.find(x => x !== s && x.ws) ?? t.host;
      tell(ws, savedMsg(t));
      note(t, `${s.name} saved and left`);
      for (const x of t.seats) if (x.ws && x !== s) tell(x.ws, { t: 'choice', name: s.name });
      ws.table = ws.seat = s.ws = null; s.goneAt = Date.now();
      ws.close(1000);
      if (t.game && !t.game.over) go(t); else { lobby(t); keep(t, true); }
    },
    wait(ws) {
      const t = ws.table; if (!t) return;
      if (t.game && !t.game.over) { t.hold = true; go(t); }
    },
    playon(ws) {
      const t = ws.table, s = ws.seat; if (!t || !s) return;
      if (t.host?.ws && t.host !== s) return 'Only the host can play on without them.';
      for (const x of t.seats) if (!x.ws) { x.saved = false; x.quit = true; x.goneAt = 0; } // a bot fills in at once, as when someone leaves for good
      t.hold = false; t.resumed = true; if (t.game && !t.game.over) go(t); else keep(t);
    },
    letback(ws, m) {
      const t = ws.table, s = ws.seat; if (!t || t.host !== s) return 'Only the host can let someone back in.';
      const who = seatFor(t, m.name); if (!who || who.ws || who === s) return 'Pick someone who is away.';
      who.resetUntil = Date.now() + openMs; who.fails = 0; who.lockUntil = 0; keep(t, true); showHold(t);
      tell(ws, { t: 'note', msg: `${who.name} can pick a new save code for 10 minutes.` });
    },
    holdask(ws) {
      const t = ws.table, s = ws.seat; if (t && s) tell(ws, holdMsg(t, s));
    },
    cancelback(ws, m) {
      const t = ws.table; if (!t || t.host !== ws.seat) return 'Only the host can cancel that.';
      const who = seatFor(t, m.name); if (who) who.resetUntil = 0; keep(t, true); showHold(t);
    },
  };

  wss.on('connection', ws => {
    ws.alive = true; ws.since = Date.now(); let allowance = burst, last = Date.now(), refused = 0;
    ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {}); ws.on('close', code => leave(ws, code));
    ws.on('message', raw => {
      if (ws.readyState !== 1) return;
      const now = Date.now(); allowance = Math.min(burst, allowance + (now - last) / 1000 * perSecond); last = now;
      if (allowance < 1) { // say so once, then hang up on anyone who keeps flooding
        if (!refused++) tell(ws, { t: 'err', msg: 'Slow down a little.' });
        if (refused > burst * 2) ws.close(1008, 'Too many messages'); return;
      }
      allowance--; if (allowance > burst / 2) refused = 0;
      try {
        const m = JSON.parse(raw); if (typeof m?.t !== 'string' || !Object.hasOwn(ON, m.t)) return;
        if (ws.table) ws.table.seen = now;
        const err = ON[m.t](ws, m); if (err) tell(ws, { t: 'err', msg: err });
      } catch (e) { if (e instanceof SyntaxError) return; console.error(e); tell(ws, { t: 'err', msg: 'That didn\'t work.' }); }
    });
  });

  const beat = setInterval(() => {
    const now = Date.now();
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); }
      if (ws.table) ws.since = now; else if (now - ws.since > 60000) ws.close(1000, 'Not at a table');
    }
    for (const t of [...tables.values()]) {
      for (const s of t.seats) if (s.resetUntil && s.resetUntil <= now) s.resetUntil = 0;
      if (now - t.seen > (anyone(t) ? staleMs : t.game ? idleMs : lobbyMs)) drop(t, 'This table sat unused, so it has closed.');
    }
  }, beatMs);
  function stop(flushNow = true) {
    clearInterval(beat);
    if (flushNow) flush();
    for (const t of tables.values()) { clearTimeout(t.timer); clearTimeout(t.grace); clearTimeout(t.saveTimer); }
    tables.clear();
  }
  server.on('close', () => stop(true));
  /** Say goodbye to everyone and stop. Resolves when the port is free. Pass `{ flush: false }` to mimic a hard stop. */
  function close({ flush = true } = {}) {
    for (const ws of wss.clients) { ws.table = ws.seat = null; ws.close(1001, 'The host is shutting down'); }
    stop(flush); wss.close();
    const force = setTimeout(() => { for (const ws of wss.clients) ws.terminate(); server.closeAllConnections(); }, 1000);
    return new Promise(done => server.close(() => { clearTimeout(force); done(); }));
  }

  /** Open one away seat so that name can pick a new save code. Used by the host window. */
  function resetSeat(code, name) {
    const t = tables.get(text(code).trim().toUpperCase()); if (!t) return 'There is no table with that code.';
    const who = seatFor(t, nameOf(name)); if (!who) return 'Nobody at that table has that name.';
    if (who.ws) return 'That player is already here.';
    who.resetUntil = Date.now() + openMs; who.fails = 0; who.lockUntil = 0; keep(t, true);
    return `${who.name} can pick a new save code for 10 minutes.`;
  }

  return { server, wss, tables, close, resetSeat, flush };
}

export function watchReset(host, input = process.stdin, output = process.stdout) {
  if (!input || input.readableEnded) return;
  const rl = createInterface({ input, output, terminal: false });
  rl.on('line', line => {
    const m = /^reset\s+([A-Za-z]{4})\s+(.+)$/.exec(line.trim());
    if (!m) return;
    output.write(host.resetSeat(m[1], m[2]) + '\n');
  });
  return rl;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8790, minutes = process.env.TURN_MINUTES; // TURN_MINUTES=0 means no limit
  const host = createHost({ ...(minutes >= 0 ? { turnMs: +minutes * 60000 || Infinity } : {}), saveDir: dataDir(root) });
  const failed = e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try PORT=${port + 1} npm start` : e); process.exit(1); };
  host.server.on('error', failed); host.wss.on('error', failed);
  host.server.listen(port, () => console.log(`Hushwater is open at http://localhost:${port}`));
  watchReset(host);
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => host.close().then(() => process.exit(0)));
}
