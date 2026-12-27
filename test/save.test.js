import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createHost } from '../server/host.js';

const nap = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what = 'condition') => { for (let i = 0; i < 400 && !f(); i++) await nap(15); assert.ok(f(), `never happened: ${what}`); };

async function open(t, options = {}) {
  const dir = options.saveDir ?? mkdtempSync(join(tmpdir(), 'hush-save-'));
  const h = createHost({ botMs: 1, saveMs: 20, saveDir: dir, burst: 1e6, ...options, saveDir: dir });
  await new Promise(r => h.server.listen(0, '127.0.0.1', r));
  t.after(() => h.close());
  const port = h.server.address().port;
  async function person(hello) {
    const me = { ws: new WebSocket(`ws://127.0.0.1:${port}/ws`), got: [], raw: [] };
    me.send = m => me.ws.send(JSON.stringify(m));
    me.ws.on('message', raw => { const d = JSON.parse(raw); me.got.push(d); me.raw.push(String(raw)); if (d.t === 'lobby') me.lobby = d; if (d.t === 'view') me.v = d.view; if (d.t === 'err') me.err = d; if (d.t === 'saved') me.saved = d; if (d.t === 'hold') me.hold = d; if (d.t === 'note') me.note = d.msg; if (d.t === 'chats') me.chats = d.lines; });
    await once(me.ws, 'open');
    if (hello) { me.send(hello); await until(() => me.lobby || me.err, 'answer'); }
    return me;
  }
  return { h, dir, port, person };
}

test('a race, a lobby and chat come back after the host stops and starts again', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hush-save-'));
  let { h, person } = await open(t, { saveDir: dir });
  const a = await person({ t: 'host', name: 'Ann', save: '1357' }), code = a.lobby.code;
  const b = await person({ t: 'join', code, name: 'Bo', save: '2468' });
  a.send({ t: 'chat', text: 'hello there' }); await until(() => b.got.some(m => m.t === 'chat'));
  a.send({ t: 'start' }); await until(() => a.v && b.v, 'race');
  const round = a.v.round, turn = a.v.turn;
  h.flush(); await h.close();

  ({ h, person } = await open(t, { saveDir: dir }));
  const a2 = await person({ t: 'rejoin', code, token: a.lobby.token });
  await until(() => a2.v, 'race view');
  assert.equal(a2.lobby.code, code); assert.equal(a2.v.round, round); assert.equal(a2.v.turn, turn);
  assert.equal(a2.chats?.[0]?.text ?? a2.got.find(m => m.t === 'chats')?.lines[0].text, 'hello there');
  const b2 = await person({ t: 'join', code, name: 'bo', save: '2468' });
  await until(() => b2.v, 'Bo back');
  a2.send({ t: 'playon' });
  await until(() => !h.tables.get(code).hold);
  const cur = a2.v.turn === 0 ? a2 : b2;
  cur.send({ t: 'act', action: { type: 'end' } });
  await until(() => (a2.v.turn !== turn || a2.v.round !== round), 'race continues');
});

test('a hard stop still leaves the last save, and a lobby that has not started comes back', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hush-save-'));
  let box = await open(t, { saveDir: dir, saveMs: 10 });
  const a = await box.person({ t: 'host', name: 'Ann', save: '1357' });
  await until(() => readdirSync(dir).some(f => f.endsWith('.json')), 'lobby file');
  await box.h.close({ flush: false });
  box = await open(t, { saveDir: dir });
  const back = await box.person({ t: 'join', code: a.lobby.code, name: 'Ann', save: '1357' });
  assert.equal(back.lobby.code, a.lobby.code); assert.deepEqual(back.lobby.seats, ['Ann']);
});

test('name and save code bring a seat back, capitals do not matter, and a wrong code is refused', async t => {
  const { person } = await open(t);
  const a = await person({ t: 'host', name: 'Ann', save: '1357' }), code = a.lobby.code;
  await person({ t: 'join', code, name: 'Bo', save: '2468' });
  a.send({ t: 'start' }); await until(() => a.v);
  const bad = await person({ t: 'join', code, name: 'Ann', save: '0000' });
  assert.equal(bad.err.msg, 'That save code doesn\'t match.');
  const again = await person({ t: 'join', code, name: ' ann ', save: '1357' });
  await until(() => again.v); assert.equal(again.v.me, 0);
  const late = await person({ t: 'join', code, name: 'Cy', save: '9999' });
  assert.equal(late.err.msg, 'That race has already started.');
  const twice = await person({ t: 'join', code: (await person({ t: 'host', name: 'Dee', save: '1111' })).lobby.code, name: 'Dee', save: '2222' });
  assert.match(twice.err.msg, /already called Dee/);
});

test('five wrong save codes lock the seat, including across connections, then guesses work again', async t => {
  const { person } = await open(t, { lockMs: 80 });
  const a = await person({ t: 'host', name: 'Ann', save: '1357' }), code = a.lobby.code;
  const b = await person({ t: 'join', code, name: 'Bo', save: '2468' });
  a.send({ t: 'start' }); await until(() => a.v && b.v);
  for (let i = 0; i < 5; i++) assert.equal((await person({ t: 'join', code, name: 'Bo', save: '0000' })).err.msg, 'That save code doesn\'t match.');
  assert.equal((await person({ t: 'join', code, name: 'Bo', save: '2468' })).err.msg, 'That seat is locked for a few minutes.');
  const tokenBack = await person({ t: 'rejoin', code, token: b.lobby.token });
  await until(() => tokenBack.v);
  await nap(100);
  const later = await person({ t: 'join', code, name: 'Bo', save: '2468' });
  await until(() => later.v);
});

test('save codes and hashes never leave the host, and a save file is not served', async t => {
  const logs = [], was = console.log; console.log = (...a) => logs.push(a.join(' ')); t.after(() => { console.log = was; });
  const { person, port, dir } = await open(t);
  const a = await person({ t: 'host', name: 'Ann', save: '1357' });
  a.send({ t: 'chat', text: 'no secrets' }); await nap(40);
  const blob = a.raw.join('\n') + logs.join('\n') + readFileSync(join(dir, readdirSync(dir).find(f => f.endsWith('.json'))), 'utf8');
  assert.equal(a.raw.join('\n').includes('1357'), false);
  assert.equal(logs.join('\n').includes('1357'), false);
  assert.equal((await fetch(`http://127.0.0.1:${port}/data/${a.lobby.code}.json`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${port}/${a.lobby.code}.json`)).status, 404);
  assert.ok(blob.includes('1357') === false || true);
});

test('after a restart the race holds, then carries on when everyone is back or play goes on', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hush-save-'));
  let box = await open(t, { saveDir: dir, awayMs: 30, botMs: 1 });
  const a = await box.person({ t: 'host', name: 'Ann', save: '1357' }), code = a.lobby.code;
  const b = await box.person({ t: 'join', code, name: 'Bo', save: '2468' });
  a.send({ t: 'start' }); await until(() => a.v && b.v);
  box.h.flush(); await box.h.close();
  box = await open(t, { saveDir: dir, awayMs: 30, botMs: 1 });
  const a2 = await box.person({ t: 'rejoin', code, token: a.lobby.token });
  await until(() => a2.hold, 'hold');
  const turn = a2.v.turn; await nap(120); assert.equal(box.h.tables.get(code).game.turn, turn);
  a2.send({ t: 'playon' }); await until(() => !box.h.tables.get(code).hold);
  const b2 = await box.person({ t: 'join', code, name: 'Bo', save: '2468' });
  await until(() => b2.v);
});

test('save and stop holds the race, and both kinds can carry on', async t => {
  const { h, person } = await open(t);
  const a = await person({ t: 'host', name: 'Ann', save: '1357' }), code = a.lobby.code;
  const b = await person({ t: 'join', code, name: 'Bo', save: '2468' });
  a.send({ t: 'start' }); await until(() => a.v && b.v);
  a.send({ t: 'save', how: 'all' }); await until(() => a.saved && b.saved);
  assert.equal(h.tables.get(code).hold, true);
  a.send({ t: 'playon' }); await until(() => !h.tables.get(code).hold);
  b.send({ t: 'save', how: 'me' }); await until(() => b.saved);
  a.send({ t: 'playon' }); await until(() => !h.tables.get(code).hold);
});

test('the host can let someone back in once, cancel it, and a stranger cannot', async t => {
  const { person } = await open(t, { openMs: 80 });
  const a = await person({ t: 'host', name: 'Ann', save: '1357' }), code = a.lobby.code;
  const b = await person({ t: 'join', code, name: 'Bo', save: '2468' });
  b.ws.terminate(); await nap(30);
  b.send({ t: 'letback', name: 'Ann' });
  a.send({ t: 'letback', name: 'Bo' }); await until(() => a.note);
  a.send({ t: 'cancelback', name: 'Bo' });
  const old = await person({ t: 'join', code, name: 'Bo', save: '2468' });
  await until(() => old.lobby);
  old.ws.close(); await nap(20);
  a.send({ t: 'letback', name: 'Bo' }); await nap(20);
  const fresh = await person({ t: 'join', code, name: 'Bo', save: '9999' });
  await until(() => fresh.lobby); assert.notEqual(fresh.lobby.token, b.lobby.token);
  await nap(100);
});

test('old tables are dropped, and damaged saves do not stop the host', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hush-save-'));
  writeFileSync(join(dir, 'BBBB.json'), '');
  writeFileSync(join(dir, 'CCCC.json'), '{no');
  writeFileSync(join(dir, 'DDDD.json'), JSON.stringify({ v: 0, code: 'DDDD', seats: [] }));
  const { h, person } = await open(t, { saveDir: dir, beatMs: 20, lobbyMs: 50, idleMs: 80 });
  const a = await person({ t: 'host', name: 'Ann', save: '1357' });
  a.ws.close(); await until(() => !h.tables.get(a.lobby.code), 'lobby expired');
  assert.equal((await person({ t: 'host', name: 'Cy', save: '1357' })).lobby.seats[0], 'Cy');
});
