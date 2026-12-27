// Starts the game on this computer and opens a free Cloudflare tunnel, so friends can join from anywhere.
// Windows: double-click "Play Hushwater online.bat". Anywhere else: node scripts/play-online.js
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHost, watchReset } from '../server/host.js';
import { dataDir } from '../server/save.js';

const win = process.platform === 'win32', say = (...a) => console.log(...a);
if (+process.versions.node.split('.')[0] < 20) { say(`Hushwater needs Node.js 20 or newer. This is ${process.version}. Get the LTS version from https://nodejs.org`); process.exit(1); }

const places = [process.env.CLOUDFLARED, 'cloudflared', ...['ProgramFiles(x86)', 'ProgramFiles'].map(k => process.env[k] && `${process.env[k]}\\cloudflared\\cloudflared.exe`), process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\cloudflared.exe`].filter(Boolean);
const find = () => places.find(p => (!/[\\/]/.test(p) || existsSync(p)) && spawnSync(p, ['--version'], { stdio: 'ignore' }).status === 0);
let tunnel = find();
if (!tunnel && win) {
  say('The free Cloudflare tunnel is not on this computer yet. Windows will install it now and may ask you to agree.\n');
  spawnSync('winget', ['install', '--id', 'Cloudflare.cloudflared', '-e'], { stdio: 'inherit' });
  tunnel = find();
}
if (!tunnel) { say('\nCould not find cloudflared. If it was just installed, close this window and start again. Otherwise see https://developers.cloudflare.com/cloudflare-one/'); process.exit(1); }

const host = createHost({ saveDir: dataDir(fileURLToPath(new URL('..', import.meta.url))) });
watchReset(host);
host.server.on('error', e => { say(e); process.exit(1); }); host.wss.on('error', () => {});
host.server.listen(0, '127.0.0.1', () => { // port 0: any free one, so nothing can clash
  const port = host.server.address().port;
  say('The game is running. Opening the tunnel. This can take half a minute.');
  const t = spawn(tunnel, ['tunnel', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  let link = '', log = '', done = false;
  const read = d => {
    log = (log + d).slice(-4000);
    const m = !link && log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/); if (!m) return;
    link = m[0];
    say(`\n  ============================================================\n   Send your friend this link:\n\n   ${link}\n\n   Open it yourself too, tap "Open a table", and share the code.\n   Keep this window open while you play. Close it to stop.\n  ============================================================\n\nIf the page does not load at first, wait 20 seconds and refresh.`);
    if (win && !process.env.NO_OPEN) setTimeout(() => spawn('explorer.exe', [link], { stdio: 'ignore' }).on('error', () => {}), 8000);
  };
  t.stdout.on('data', read); t.stderr.on('data', read);
  const stop = code => { if (done) return; done = true; t.kill(); host.close().then(() => process.exit(code)); };
  t.on('error', e => { say('The tunnel could not start:', e.message); stop(1); });
  t.on('exit', c => { if (done) return; say(link ? '\nThe tunnel closed, so the link no longer works. Start again for a new one.' : `\nThe tunnel stopped before it gave a link:\n${log}`); stop(c || 1); });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => stop(0));
});
