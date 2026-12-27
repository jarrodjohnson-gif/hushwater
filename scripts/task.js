// A separate worktree for each job, so two agents never trip over each other.
//   npm run task -- <name>        make ../HushWater-work/<name> on branch task/<name>, from the newest main
//   npm run task                  list the jobs in progress
//   npm run task -- done <name>   remove a finished job's folder and branch
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const ok = (...a) => { try { git(...a); return true; } catch { return false; } };
const stop = m => { console.error(m); process.exit(1); };
const main = dirname(resolve(git('rev-parse', '--git-common-dir'))), work = join(main, '..', 'HushWater-work');
const [first, second] = process.argv.slice(2), done = first === 'done', name = done ? second : first;

if (!first) { console.log(git('worktree', 'list')); process.exit(); }
if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(name ?? '')) stop('Use a short name such as 12-louder-chimes: small letters, numbers and dashes.');
const dir = join(work, name), branch = `task/${name}`;

if (done) {
  if (!existsSync(dir)) stop(`There is no job called ${name}.`);
  if (!ok('-C', main, 'worktree', 'remove', dir)) stop('That folder has changes that are not committed. Commit them or throw them away first.'); // git refuses to lose work
  console.log(ok('-C', main, 'branch', '-d', branch) ? `Removed ${name}.` : `Removed the folder. Branch ${branch} is kept because it is not merged here.`);
} else {
  if (existsSync(dir)) stop(`${dir} already exists.`);
  const from = ok('remote', 'get-url', 'upstream') ? 'upstream' : 'origin'; // a fork follows the real repository
  git('fetch', from, 'main'); git('worktree', 'add', '-b', branch, dir, 'FETCH_HEAD');
  execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
  console.log(`\nReady: ${dir}\nBranch: ${branch}\nWhen it is done: npm run check, commit, then git push -u origin ${branch}`);
}
