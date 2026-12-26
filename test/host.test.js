import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createHost } from '../server/host.js';
import { botAct } from '../src/bot.js';

test('three people join by code, one drops and returns, and the race finishes', async () => {
  const h = createHost({ botMs: 1, awayMs: 1 }); await new Promise(r => h.server.listen(0, r));
  const url = `ws://localhost:${h.server.address().port}/ws`, errs = [];
  const person = (hello, auto = true) => new Promise(ok => {
    const me = { ws: new WebSocket(url), seen: 0 };
    me.ws.on('open', () => me.ws.send(JSON.stringify(hello)));
    me.ws.on('message', m => { const d = JSON.parse(m);
      if (d.t === 'lobby') { me.lobby = d; ok(me); } if (d.t === 'err') { me.err = d; errs.push(d.msg); ok(me); }
      if (d.t === 'view') { me.v = d.view; me.seen++; for (const p of d.view.players) if (p.seat !== d.view.me) assert.equal(p.hand.length, 0);
        if (auto && !d.view.over && d.view.turn === d.view.me) me.ws.send(JSON.stringify({ t: 'act', action: botAct(d.view) })); } });
  });
  const a = await person({ t: 'host', name: 'Ann' }), code = a.lobby.code;
  const b = await person({ t: 'join', code: code.toLowerCase(), name: 'Bo' }), c = await person({ t: 'join', code, name: 'Cy' }, false);
  assert.equal((await person({ t: 'join', code: 'AAAA', name: 'X' })).err.msg, 'There is no table with that code.'); errs.length = 0;
  b.ws.send('{"t":"start"}'); b.ws.send('not json'); b.ws.send('{"t":"constructor"}');
  a.ws.send('{"t":"start"}');
  const until = async f => { for (let i = 0; i < 3000 && !f(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(f()); };
  await until(() => c.v?.turn === 2); c.ws.close();
  const back = await person({ t: 'rejoin', code, token: c.lobby.token });
  await until(() => a.v.over && b.v.over && back.v.over);
  assert.equal(a.v.winner, back.v.winner); assert.deepEqual(errs, ['Only the host can start.']);
  for (const w of h.wss.clients) w.terminate(); await new Promise(r => h.server.close(r));
});
