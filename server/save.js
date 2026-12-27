// Disk saves for online tables. One JSON file per table. Tokens and save-code hashes stay in this folder only.
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const VERSION = 1;
const FILE = /^([BCDFGHJKLMNPQRSTVWXZ]{4})\.json$/;

export function dataDir(root, env = process.env) {
  return env.HUSHWATER_DATA || join(root, 'data');
}

export function hashSave(code, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(String(code), salt, 32).toString('hex') };
}

export function sameSave(code, salt, hash) {
  if (typeof code !== 'string' || typeof salt !== 'string' || typeof hash !== 'string') return false;
  const got = scryptSync(code, salt, 32), want = Buffer.from(hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

export function nameKey(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function packSeat(s) {
  return {
    name: s.name, token: s.token, salt: s.salt, hash: s.hash, goneAt: s.goneAt, quit: !!s.quit, idle: !!s.idle,
    saved: !!s.saved, fails: s.fails | 0, lockUntil: s.lockUntil | 0, resetUntil: s.resetUntil | 0,
    bucket: { tokens: s.bucket?.tokens ?? 5, at: s.bucket?.at ?? 0 },
  };
}

export function pack(t) {
  return {
    v: VERSION, code: t.code, seen: t.seen, wokeAt: t.wokeAt, said: t.said, hold: !!t.hold, heldAt: t.heldAt | 0,
    host: t.seats.indexOf(t.host), hostName: t.host?.name ?? null, owner: t.seats.indexOf(t.owner), game: t.game, key: t.key, used: t.used, late: !!t.late,
    mark: t.mark, watched: !!t.watched, paced: t.paced ?? 0,
    seats: t.seats.map(packSeat),
    chat: (t.chat ?? []).map(({ id, name, text, by }) => ({ id, name, text, seat: t.seats.indexOf(by) })),
    buckets: t.buckets ?? [],
  };
}

function okSeat(s) {
  return s && typeof s.name === 'string' && typeof s.token === 'string' && typeof s.salt === 'string' && typeof s.hash === 'string';
}

export function unpack(raw) {
  if (!raw || raw.v !== VERSION || typeof raw.code !== 'string' || !Array.isArray(raw.seats) || !raw.seats.length) throw new Error('bad save');
  if (!raw.seats.every(okSeat)) throw new Error('bad seat');
  const seats = raw.seats.map(s => ({
    name: s.name, token: s.token, salt: s.salt, hash: s.hash, ws: null, goneAt: s.goneAt | 0, quit: !!s.quit, idle: !!s.idle,
    saved: !!s.saved, fails: s.fails | 0, lockUntil: s.lockUntil | 0, resetUntil: s.resetUntil | 0,
    bucket: { tokens: +s.bucket?.tokens || 0, at: s.bucket?.at | 0 },
  }));
  const host = seats[raw.host] ?? seats.find(s => s.name === raw.hostName) ?? seats[0];
  const owner = seats[raw.owner] ?? host;
  const chat = (raw.chat ?? []).map(l => ({ id: l.id, name: l.name, text: l.text, by: seats[l.seat] ?? { name: l.name } }));
  return {
    code: raw.code, seats, host, owner, game: raw.game ?? null, seen: raw.seen | 0, wokeAt: raw.wokeAt | 0, chat, said: raw.said | 0,
    buckets: Array.isArray(raw.buckets) ? raw.buckets : [], hold: !!raw.hold || !!raw.game, heldAt: raw.heldAt | 0,
    key: raw.key ?? null, used: raw.used | 0, late: !!raw.late, mark: raw.mark | 0, watched: false, paced: raw.paced | 0,
  };
}

export function writeTable(dir, t) {
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, `${t.code}.json`), tmp = join(dir, `${t.code}.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(pack(t)));
  renameSync(tmp, dest);
}

export function dropSaved(dir, code) {
  try { unlinkSync(join(dir, `${code}.json`)); } catch { /* already gone */ }
}

/** Load every sound table. Damaged, empty or old files are skipped and named in `notes`. */
export function loadTables(dir, notes = []) {
  mkdirSync(dir, { recursive: true });
  const tables = [];
  for (const name of readdirSync(dir)) {
    const m = FILE.exec(name); if (!m) continue;
    const path = join(dir, name);
    try {
      const text = readFileSync(path, 'utf8');
      if (!text.trim()) throw new Error('empty');
      const table = unpack(JSON.parse(text));
      if (table.code !== m[1]) throw new Error('code');
      tables.push(table);
    } catch {
      notes.push(`Skipped a saved table that could not be read: ${name}`);
    }
  }
  return tables;
}
