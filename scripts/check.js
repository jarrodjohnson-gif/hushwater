// Everything a change must pass before it goes in: npm run check
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url)); let bad = 0;
const run = (what, args) => { const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' }); if (r.status) { bad++; console.log(`FAILED  ${what}\n${r.stdout}${r.stderr}`); } else console.log(`ok      ${what}`); };
const js = d => readdirSync(new URL(`../${d}`, import.meta.url)).filter(f => f.endsWith('.js')).map(f => `${d}/${f}`);

for (const f of ['src', 'client', 'server', 'scripts', 'test'].flatMap(js)) if (!f.includes('three-')) { const r = spawnSync(process.execPath, ['--check', f], { cwd, encoding: 'utf8' }); if (r.status) { bad++; console.log(`FAILED  ${f}\n${r.stderr}`); } }
run('tests', ['--test', ...js('test').filter(f => f.endsWith('.test.js'))]);
run('30 bot races at each table size', ['scripts/sim.js', '30', '', 'mix']);
console.log(bad ? `\n${bad} check${bad === 1 ? '' : 's'} failed.` : '\nAll good.'); process.exit(bad ? 1 : 0);
