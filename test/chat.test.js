import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createHost } from '../server/host.js';
import { createChat } from '../client/chat.js';
import { cleanText, allow, remember } from '../server/chat.js';

test('a chat line is cleaned, cut to 200 and never empty', () => {
  assert.equal(cleanText('  hi\u0007\n   there\u202e '), 'hi there'); assert.equal(cleanText('\u200b\n '), null); assert.equal(cleanText({}), null);
  assert.equal([...cleanText('🌊'.repeat(300))].length, 200); assert.equal(cleanText('👨‍👩‍👧'), '👨‍👩‍👧');
  const b = { tokens: 5, at: 0 }; assert.deepEqual([0, 0, 0, 0, 0, 0, 1000].map(t => allow(b, t)), [true, true, true, true, true, false, true]);
  const l = []; for (let i = 0; i < 60; i++) remember(l, i); assert.equal(l.length, 50); assert.equal(l[0], 10);
});
// A host on a port of its own, and people who keep every message until it is asked for.
async function open(t, options) {
  const h = createHost({ botMs: 1, ...options }); await new Promise(r => h.server.listen(0, '127.0.0.1', r)); t.after(() => h.close());
  const person = async hello => {
    const me = { got: [], ws: new WebSocket(`ws://127.0.0.1:${h.server.address().port}/ws`) }; me.ws.on('message', m => me.got.push(JSON.parse(m)));
    me.send = m => me.ws.send(JSON.stringify(m)); me.next = async k => { for (let i = 0; i < 300; i++) { const j = me.got.findIndex(m => m.t === k); if (j >= 0) return me.got.splice(j, 1)[0]; await new Promise(r => setTimeout(r, 10)); } assert.fail('no ' + k); };
    await once(me.ws, 'open'); if (hello) me.send(hello.save || hello.t === 'rejoin' ? hello : { save: '1357', ...hello }); return me;
  };
  return { h, person };
}
test('chat reaches only the table, says who spoke, and is there after coming back', async t => {
  const { person } = await open(t);
  const a = await person({ t: 'host', name: 'Ann' }), { code } = await a.next('lobby'); await a.next('chats');
  const b = await person({ t: 'join', code, name: 'Bo' }), { token } = await b.next('lobby'); await b.next('chats');
  const x = await person({ t: 'host', name: 'Dee' }); await x.next('chats'); const loose = await person(); loose.send({ t: 'chat', text: 'boo' });
  a.send({ t: 'chat', text: '<b>hello</b>', name: 'Mallory', seat: 1 }); a.send({ t: 'chat', text: ' ' });
  assert.deepEqual((await a.next('chat')).line, { id: 1, seat: 0, name: 'Ann', text: '<b>hello</b>', you: true });
  assert.deepEqual((await b.next('chat')).line, { id: 1, seat: 0, name: 'Ann', text: '<b>hello</b>', you: false });
  b.ws.terminate(); const b2 = await person({ t: 'rejoin', code, token }); assert.equal((await b2.next('chats')).lines[0].text, '<b>hello</b>');
  a.send({ t: 'start' }); await a.next('view'); b2.send({ t: 'chat', text: 'go' }); assert.equal((await a.next('chat')).line.name, 'Bo');
  for (let i = 0; i < 7; i++) a.send({ t: 'chat', text: 'x' + i }); for (;;) { const { line } = await a.next('chat'); if (line.note) { assert.equal(line.id, 0); break; } }
  assert.ok(!a.got.some(m => m.t === 'err'));
  assert.ok(![...x.got, ...loose.got].some(m => m.t === 'chat')); for (const p of [a, b2, x, loose]) p.ws.terminate();
});
test('when a seat goes, old lines keep their name and follow their speaker to the new colour', async t => {
  const { h, person } = await open(t, { graceMs: 30 });
  const a = await person({ t: 'host', name: 'Ann' }), { code } = await a.next('lobby');
  const b = await person({ t: 'join', code, name: 'Bo' }); await b.next('chats'); const c = await person({ t: 'join', code, name: 'Cy' }), { token } = await c.next('lobby'); await c.next('chats'); await a.next('chats');
  b.send({ t: 'chat', text: 'one' }); await a.next('chat'); c.send({ t: 'chat', text: 'two' }); assert.equal((await a.next('chat')).line.seat, 2);
  const seen = m => m.lines.map(l => [l.id, l.name, l.seat, l.you]);
  b.ws.close(); assert.deepEqual(seen(await a.next('chats')), [[1, 'Bo', -1, false], [2, 'Cy', 1, false]]); assert.deepEqual(seen(await c.next('chats')), [[1, 'Bo', -1, false], [2, 'Cy', 1, true]]);
  a.send({ t: 'start' }); await a.next('view'); h.tables.get(code).game.over = true; a.send({ t: 'chat', text: 'after' }); for (const text of ['one', 'two']) assert.equal((await c.next('chat')).line.text, text); assert.equal((await c.next('chat')).line.text, 'after');
  c.ws.close(); for (let i = 0; i < 300 && h.tables.get(code).seats[1].ws; i++) await new Promise(r => setTimeout(r, 10));
  a.send({ t: 'start' }); assert.deepEqual(seen(await a.next('chats')), [[1, 'Bo', -1, false], [2, 'Cy', -1, false], [3, 'Ann', 0, true]]);
  a.got.length = 0; a.send({ t: 'chat', text: 'again' }); assert.equal((await a.next('chat')).line.id, 4);
  assert.ok(!JSON.stringify([a.got, b.got]).includes(token));
});
test('coming back, or leaving and joining again, does not reset the chat limit, and moves still work', async t => {
  const { h, person } = await open(t); const a = await person({ t: 'host', name: 'Ann' }), { code } = await a.next('lobby'); let said = 0, b;
  for (let k = 0; k < 4; k++) {
    b = await person({ t: 'join', code, name: 'Bo' }); await b.next('chats'); for (let i = 0; i < 6; i++) b.send({ t: 'chat', text: 'spam' });
    b.send({ t: 'start' }); await b.next('err'); if (k < 3) { b.ws.close(); await once(b.ws, 'close'); }
  }
  said = h.tables.get(code).said; assert.ok(said >= 5 && said <= 8, String(said));
  const { token } = b.got.findLast?.(m => m.t === 'lobby') ?? await b.next('lobby'); b.ws.terminate();
  const b2 = await person({ t: 'rejoin', code, token }); await b2.next('chats'); for (let i = 0; i < 20; i++) b2.send({ t: 'chat', text: 'more' });
  a.send({ t: 'start' }); await b2.next('view'); b2.send({ t: 'all' }); b2.send({ t: 'act', action: { type: 'nonsense' } }); assert.notEqual((await b2.next('err')).msg, 'Slow down a little.');
  assert.ok(h.tables.get(code).said <= said + 3);
});
test('a name cannot hide, or turn the text after it around', async t => {
  const { person } = await open(t); const a = await person({ t: 'host', name: '\u202eAnn\u200b\u2066' }), l = await a.next('lobby'); assert.deepEqual(l.seats, ['Ann']);
  const b = await person({ t: 'join', code: l.code, name: '\u200b\u200d' }); assert.deepEqual((await b.next('lobby')).seats, ['Ann', 'Thief']);
});
test('the chat panel escapes everything, counts what is new once, and forgets a table it has left', t => {
  // Just enough of a page for the panel: lists hold their lines as text.
  const el = () => ({ html: '', kids: [], on: {}, value: '', dataset: {}, attrs: {}, scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    get innerHTML() { return this.html + this.kids.map(k => k.html).join(''); }, set innerHTML(x) { this.html = x; this.kids = []; }, get children() { return this.kids; }, get firstChild() { return this.kids[0]; }, get firstElementChild() { return this.kids[0]; },
    append(k) { this.kids.push(k); k.remove = () => { this.kids = this.kids.filter(x => x !== k); }; }, insertAdjacentHTML(_, x) { const k = el(); k.html = x; this.append(k); }, remove() {}, focus() {},
    setAttribute(k, x) { this.attrs[k] = String(x); }, addEventListener(k, f) { this.on[k] = f; }, querySelector: () => null });
  const list = el(), input = el(), panel = el(), peek = el(), badge = el(), was = globalThis.document; panel.querySelector = q => q === 'ul' ? list : input; panel.hidden = true;
  globalThis.document = { querySelectorAll: () => [badge], createElement: el, activeElement: null }; t.after(() => { globalThis.document = was; }); t.mock.timers.enable({ apis: ['setTimeout'] });
  const esc = x => String(x).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), chat = createChat({ panel, peek, esc, colors: ['red', 'blue'], send: () => true, blip() {} });
  const line = (id, text = 'hi', you = false) => ({ id, seat: 1, name: '<img src=x onerror=1>', text, you }), bad = '</li><script>1</script>';
  chat.load([]); assert.equal(badge.attrs['aria-label'], 'Chat');
  chat.load([line(1), line(2), line(3, 'me', true)]); assert.equal(badge.attrs['aria-label'], 'Chat, 2 new'); // the connection was lost before anyone had spoken
  chat.add(line(3)); chat.add(line(4, bad)); assert.equal(badge.attrs['aria-label'], 'Chat, 3 new'); assert.equal(peek.kids.length, 1);
  chat.load([line(1), line(2), line(3, 'me', true), line(4, bad)]); assert.equal(badge.attrs['aria-label'], 'Chat, 3 new');
  chat.toggle(); chat.add(line(5, bad)); chat.add({ id: 0, note: 'Slow <down>' }); assert.equal(badge.attrs['aria-label'], 'Chat'); assert.equal(list.innerHTML.split('<li').length - 1, 6);
  assert.doesNotMatch(list.innerHTML + peek.innerHTML + badge.innerHTML, /<(img|script|down)/);
  let stopped = 0; panel.on.keydown({ key: 'Enter', repeat: true, stopPropagation() {}, preventDefault() { stopped++; } }); assert.equal(stopped, 1);
  chat.toggle(); chat.add(line(6)); input.value = 'half a line'; chat.off(); assert.ok(panel.hidden && badge.hidden); assert.equal(peek.innerHTML + input.value, ''); assert.doesNotMatch(list.innerHTML, /<b|script/);
  chat.load([line(1, 'new table')]); assert.equal(badge.attrs['aria-label'], 'Chat'); assert.match(list.innerHTML, /new table/);
});
