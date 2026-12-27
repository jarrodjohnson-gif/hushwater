import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createHost } from '../server/host.js';
import { newGame, viewFor } from '../src/engine.js';
import { botAct } from '../src/bot.js';

const nap = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what = f) => { for (let i = 0; i < 1000 && !f(); i++) await nap(10); assert.ok(f(), `never happened: ${what}`); };

/** Open a host for one test, and close it whatever happens. */
async function open(t, options) {
  const h = createHost({ botMs: 1, burst: 1e6, ...options }); await new Promise(r => h.server.listen(0, '127.0.0.1', r));
  t.after(() => h.close());
  const port = h.server.address().port;
  /** A connected person. `auto` plays their turns for them. */
  async function person(hello, auto = false) {
    const me = { ws: new WebSocket(`ws://127.0.0.1:${port}/ws`), got: [], errs: [], closed: null, auto };
    me.send = m => me.ws.send(typeof m === 'string' ? m : JSON.stringify(m));
    me.ws.on('close', code => { me.closed = code; }); me.ws.on('error', () => {});
    me.ws.on('message', raw => {
      const d = JSON.parse(raw); me.got.push(String(raw));
      if (d.t === 'lobby') me.lobby = d;
      if (d.t === 'err') { me.err = d; me.errs.push(d.msg); }
      if (d.t === 'view') { me.v = d.view; me.left = d.left; if (me.auto && !me.v.over && me.v.turn === me.v.me) me.send({ t: 'act', action: botAct(me.v) }); }
    });
    await once(me.ws, 'open');
    if (hello) { me.send(hello.save || hello.t === 'rejoin' ? hello : { save: '1357', ...hello }); await until(() => me.lobby || me.err, 'an answer to ' + hello.t); }
    return me;
  }
  const back = who => person({ t: 'rejoin', code: who.lobby.code, token: who.lobby.token });
  const table = who => h.tables.get(who.lobby.code);
  async function pair() { const a = await person({ t: 'host', name: 'Ann' }); return [a, await person({ t: 'join', code: a.lobby.code, name: 'Bo' })]; }
  async function racing() { const [a, b] = await pair(); a.send({ t: 'start' }); await until(() => a.v && b.v, 'the race starts'); return [a, b]; }
  return { h, port, person, back, table, pair, racing };
}

test('three people join by code, one drops and returns, and the race finishes', async t => {
  const { person, back } = await open(t, { awayMs: 1 });
  const a = await person({ t: 'host', name: 'Ann' }, true), code = a.lobby.code;
  const b = await person({ t: 'join', code: code.toLowerCase(), name: 'Bo' }, true), c = await person({ t: 'join', code, name: 'Cy' });
  assert.equal((await person({ t: 'join', code: 'AAAA', name: 'X' })).err.msg, 'There is no table with that code.');
  b.send({ t: 'start' }); await until(() => b.err);
  assert.equal(b.err.msg, 'Only the host can start.');
  a.send({ t: 'start' }); await until(() => c.v?.turn === 2); c.ws.terminate();
  const c2 = await back(c); c2.auto = true; await until(() => c2.v);
  if (c2.v.turn === 2 && !c2.v.over) c2.send({ t: 'act', action: botAct(c2.v) });
  await until(() => a.v.over && b.v.over && c2.v.over, 'the race ends');
  assert.equal(a.v.winner, c2.v.winner); assert.deepEqual(a.errs, []);
});

test('hostile messages never crash the host, break the race or move another seat', async t => {
  t.mock.method(console, 'error', () => {});
  const { h, port, person, table, racing } = await open(t);
  const [a, b] = await racing(), x = await person();
  const before = JSON.stringify(table(a).game);
  const odd = ['length', 'map', '__proto__', 'constructor', -1, 0.5, 99, 1e99, null, true, [0], {}, { toString: 1, valueOf: 1 }];
  const bad = ['', 'not json', 'null', '1', '[]', '"act"', '{"t":"constructor"}', '{"t":["act"]}', '{"t":{"toString":1,"valueOf":1}}', '{"t":"act"}', '{"t":"act","action":"end"}',
    ...odd.flatMap(v => [{ t: 'act', action: v }, { t: 'act', action: { type: v } }, { t: 'rejoin', code: v, token: v }, { t: 'join', code: v, name: v }, { t: 'rejoin', code: a.lobby.code, token: v }])];
  for (const m of bad) { b.send(m); x.send(m); a.send(m); }
  for (const type of ['play', 'move', 'buy', 'turn', 'end', 'leave', 'take', 'open']) { b.send({ t: 'act', seat: 0, action: { type, seat: 0, i: 0, dir: 0, option: 0 } }); x.send({ t: 'act', action: { type } }); }
  b.send({ t: 'all' }); x.send({ t: 'all' }); x.send({ t: 'start' });
  for (const v of odd) a.send({ t: 'act', action: { type: 'turn', option: v } });
  for (const v of ['length', 'map', null, -1, 0.5, true, [0], {}]) for (const [type, k] of [['play', 'i'], ['buy', 'i'], ['move', 'dir']]) a.send({ t: 'act', action: { type, [k]: v } });
  await nap(150);
  assert.equal(JSON.stringify(table(a).game), before); assert.equal(h.tables.size, 1);

  // A new room waiting to be turned is where a bad option could once wreck the race.
  const g = table(a).game; g.players[0].steps = 9; for (const k in g.below) { g.below[k].shape = 2; delete g.relics[k]; }
  a.send({ t: 'act', action: { type: 'move', dir: 0 } }); await until(() => table(a).game.pending);
  for (const v of odd) a.send({ t: 'act', action: { type: 'turn', option: v } });
  await nap(50); assert.ok(table(a).game.pending);

  // Oversized messages and raw rubbish only cost the sender their own connection.
  x.send('x'.repeat(5000)); await until(() => x.closed);
  const raw = net.connect(port, '127.0.0.1'); raw.on('error', () => {}); raw.resume(); raw.write('GET /%zz\0 nonsense\r\n\r\n'); await once(raw, 'close');
  for (const p of ['/nope', '/../package.json', '/%2e%2e/package.json', '/server/host.js', '/src/../package.json', '/__proto__']) assert.equal((await fetch(`http://127.0.0.1:${port}${p}`)).status, 404 , p);
  const page = await fetch(`http://127.0.0.1:${port}/?x=1`); assert.match(await page.text(), /<html data-online/);
  for (const p of ['/main.js', '/art.js', '/style.css', '/src/engine.js', '/src/bot.js', '/src/cards.js']) assert.equal((await fetch(`http://127.0.0.1:${port}${p}`)).status, 200, p);
  a.send({ t: 'act', action: { type: 'turn', option: 0 } }); await until(() => !table(a).game.pending);
});

test('someone already seated cannot open, join or take another seat', async t => {
  const { h, table, pair, person } = await open(t);
  const [a, b] = await pair(), other = await person({ t: 'host', name: 'Dee' });
  for (const m of [{ t: 'host' }, { t: 'join', code: other.lobby.code }, { t: 'rejoin', code: a.lobby.code, token: a.lobby.token }, { t: 'rejoin', code: 'ZZZZ', token: 'x' }]) b.send(m);
  await until(() => b.errs.length === 4); assert.deepEqual(new Set(b.errs), new Set(['You are already at a table.']));
  b.send({ t: 'rejoin', code: b.lobby.code, token: b.lobby.token }); await nap(30);
  assert.equal(h.tables.size, 2); assert.equal(b.closed, null); assert.equal(a.closed, null);
  assert.ok(table(a).seats.every(s => s.ws?.seat === s));
  b.ws.terminate(); await until(() => !table(a).seats[1].ws, 'the seat notices they left');
});

test('a second tab takes the seat, and the first is closed with code 4001', async t => {
  const { back, table, racing } = await open(t);
  const [a, b] = await racing(), a2 = await back(a);
  await until(() => a.closed); assert.equal(a.closed, 4001);
  await until(() => a2.v); assert.equal(a2.v.me, 0); assert.equal(a2.lobby.host, true);
  await nap(30); assert.ok(table(a).seats[0].ws, 'the old tab closing does not empty the seat');
  a2.send({ t: 'act', action: { type: 'end' } }); await until(() => b.v.turn === 1);
});

test('leaving the lobby frees the seat after a grace period and passes the host role on', async t => {
  const { back, table, pair, person } = await open(t, { graceMs: 150 });
  let [a, b] = await pair();
  a.ws.terminate(); await nap(40); const a2 = await back(a); await nap(200);
  assert.deepEqual(b.lobby.seats, ['Ann', 'Bo'], 'a reload keeps the seat'); assert.equal(b.lobby.host, false);
  a2.ws.terminate(); await until(() => b.lobby.host); assert.deepEqual(b.lobby.seats, ['Bo']);
  assert.equal((await back(a)).err.gone, true);
  // Everyone gone: the last seat waits, so a host can switch apps to send the code to a friend.
  b.ws.terminate(); await nap(250); assert.equal(table(b).seats.length, 1);
  const c = await person({ t: 'join', code: b.lobby.code, name: 'Cy' }); assert.equal(c.lobby.host, false);
  await until(() => c.lobby.host); c.send({ t: 'start' }); await until(() => c.v); assert.equal(c.v.players[0].name, 'Cy');
});

test('choosing to leave frees the seat at once', async t => {
  const { h, table, pair, racing } = await open(t);
  const [a, b] = await pair(); a.ws.close(); await until(() => b.lobby.host); assert.deepEqual(b.lobby.seats, ['Bo']);
  b.ws.close(); await until(() => !table(b)); assert.equal(h.tables.size, 0);
  const [c, d] = await racing(); c.ws.close(); await until(() => d.v.turn === 1, 'a bot takes over without the wait');
});

test('a rematch leaves out people who went home, and a new host can start it', async t => {
  const { table, racing } = await open(t, { graceMs: 30 });
  const [a, b] = await racing(); table(a).game.over = true; a.ws.terminate();
  await until(() => b.lobby.host); b.send({ t: 'start' });
  await until(() => b.v.me === 0); assert.deepEqual(b.v.players.map(p => p.name), ['Bo', 'Mags']); assert.equal(b.v.over, false);
});

test('acting or reconnecting does not wind the turn clock back, and a bot finishes a turn that runs out', async t => {
  const { back, table, racing } = await open(t, { turnMs: 500, awayMs: 200 });
  const start = Date.now(); let [a, b] = await racing();
  assert.ok(a.left > 300 && a.left <= 500);
  for (let i = 0; i < 4; i++) { await nap(60); a.send({ t: 'act', action: { type: 'play', i: 0 } }); b = await back(b); }
  await until(() => b.left < 350); assert.equal(table(a).game.turn, 0);
  await until(() => table(a).game.turn === 1); const took = Date.now() - start; assert.ok(took >= 450 && took < 1200, `took ${took}`);
  // Bo's turn: an ordinary limit. After that Ann, who slept through hers, gets the short one.
  await until(() => a.v.turn === 1 && a.left); assert.ok(a.left > 300);
  b.send({ t: 'act', action: { type: 'end' } }); await until(() => a.v.turn === 0); assert.ok(a.left <= 200);
  a.send({ t: 'act', action: { type: 'play', i: 0 } }); await until(() => a.left > 200, 'acting earns the long limit back');
});

test('a late person cannot meddle while the bot finishes their turn', async t => {
  const { racing } = await open(t, { turnMs: 60, botMs: 100 });
  const [a] = await racing(); await nap(90); a.send({ t: 'act', action: { type: 'end' } }); a.send({ t: 'all' });
  await until(() => a.errs.length === 2); assert.match(a.errs[0], /Time ran out/); assert.equal(a.errs[0], a.errs[1]);
});

test('nobody is hurried when nobody is waiting, and an empty table pauses', async t => {
  const { back, table, person } = await open(t, { turnMs: 30, awayMs: 30 });
  const a = await person({ t: 'host', name: 'Ann' }); a.send({ t: 'start' }); await until(() => a.v);
  await nap(120); assert.equal(table(a).game.turn, 0); assert.equal(a.left, null);
  a.ws.terminate(); await nap(120); assert.equal(table(a).game.round, 1);
  const a2 = await back(a); await until(() => a2.v); assert.equal(a2.v.turn, 0);
});

test('a bot stands in for someone who dropped, while the others play on', async t => {
  const { table, racing } = await open(t, { awayMs: 60 });
  const [a, b] = await racing(); a.ws.terminate(); await until(() => b.v.turn === 1, 'the bot ends the turn');
  b.send({ t: 'act', action: { type: 'end' } }); await until(() => table(b).game.round >= 2 && b.v.turn === 1);
});

test('a race that breaks closes its own table and nothing else', async t => {
  t.mock.method(console, 'error', () => {});
  const { h, table, racing, person } = await open(t, { awayMs: 20 });
  const [a, b] = await racing(), other = await person({ t: 'host', name: 'Dee' });
  table(a).game.players[0].hand = null; a.ws.terminate(); // no view can be drawn
  await until(() => b.err?.gone); assert.equal(h.tables.size, 1); assert.ok(table(other));
  const [c, d] = await racing(); Object.assign(table(c).game.players[0], { played: null, at: null }); c.ws.terminate(); // no bot move works
  await until(() => d.err?.gone); assert.equal(h.tables.size, 1);
});

test('flooding is refused, then cut off', async t => {
  const { person, table } = await open(t, { burst: 10, perSecond: 1 });
  const a = await person({ t: 'host', name: 'Ann' }); for (let i = 0; i < 200; i++) a.send({ t: 'start' });
  await until(() => a.closed); assert.equal(a.closed, 1008); assert.equal(a.errs.filter(e => /Slow down/.test(e)).length, 1);
  assert.ok(table(a));
});

test('unused tables are cleared away', async t => {
  const { h, person, racing, table } = await open(t, { beatMs: 20, lobbyMs: 100, idleMs: 400, staleMs: 1e6 });
  const [a, b] = await racing(), c = await person({ t: 'host', name: 'Cy' }), d = await person({ t: 'host', name: 'Dee' });
  a.ws.terminate(); b.ws.terminate(); c.ws.terminate();
  await until(() => !table(c)); assert.ok(table(a)); await until(() => !table(a)); assert.ok(table(d), 'someone is still there'); assert.equal(h.tables.size, 1);
});

test('only our own page may open a socket from a browser', async t => {
  const { port } = await open(t);
  const tryFrom = (origin, host) => new Promise(ok => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { ...(origin && { origin }), ...(host && { host }) } });
    ws.on('open', () => { ws.close(); ok(true); }); ws.on('error', () => ok(false));
  });
  assert.equal(await tryFrom(`http://127.0.0.1:${port}`), true);
  assert.equal(await tryFrom('https://some-words.trycloudflare.com', 'some-words.trycloudflare.com'), true, 'through a tunnel');
  assert.equal(await tryFrom('https://elsewhere.example'), false);
  assert.equal(await tryFrom('null'), false);
  assert.equal(await tryFrom(), true, 'not a browser');
});

test('hidden things and other people\'s tokens never leave the host', async t => {
  const { racing } = await open(t);
  const [a, b] = await racing(); a.send({ t: 'all' }); a.send({ t: 'act', action: { type: 'end' } }); await until(() => b.v.turn === 1);
  assert.notEqual(a.lobby.token, b.lobby.token);
  assert.ok(!a.got.join().includes(b.lobby.token)); assert.ok(!b.got.join().includes(a.lobby.token));
  assert.deepEqual(Object.keys(a.lobby).sort(), ['code', 'host', 'seats', 't', 'token']);
  // Change everything a seat should not know. If its view stays the same, nothing leaked.
  const s = newGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 5 }), was = JSON.stringify(viewFor(s, 0));
  s.rng ^= 12345; for (const k in s.below) s.below[k].shape = (s.below[k].shape + 1) % 8; s.deck.reverse(); s.players[0].deck.reverse();
  for (const p of s.players.slice(1)) { const all = [...p.deck, ...p.hand].reverse(); p.hand = all.splice(0, p.hand.length); p.deck = all; }
  assert.equal(JSON.stringify(viewFor(s, 0)), was);
});

test('closing the host says goodbye and frees the port', async t => {
  const { h, racing, port } = await open(t); const [a, b] = await racing();
  await h.close(); await until(() => a.closed && b.closed); assert.equal(a.closed, 1001);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
});
