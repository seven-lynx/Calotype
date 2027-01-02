// The hook is the one check that runs before a commit exists, so it is tested by running it: the
// script is a file, a fixture is a staged page, and `sh` is what git would use. `git` is the only
// thing this suite shells out to - the fixture repository is built in the OS temp directory and
// nothing reads the real one.
//
// The two cases are the two defects main actually shipped: a page saved CRLF, and a byte no diff
// shows where a character belonged. Both were green in the suite that ran after the commit, which is
// why the check lives in the hook and the hook has a test.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeRoot } from './tree.js';

const HOOK = fileURLToPath(new URL('../.githooks/pre-commit', import.meta.url));

/** A throwaway repository with the hook copied in and `page` staged as `CHANGELOG.md`. */
function stagedRepo(page) {
  const root = makeRoot();
  mkdirSync(path.join(root, '.git', 'hooks'), { recursive: true });
  copyFileSync(HOOK, path.join(root, '.git', 'hooks', 'pre-commit'));
  writeFileSync(path.join(root, 'CHANGELOG.md'), page);
  git(root, 'init', '--quiet');
  // `core.autocrlf` is true on a stock Windows install, and it rewrites the fixture on the way into
  // the blob - a hook that refuses a carriage return cannot be tested against a blob that has none.
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'config', 'core.hooksPath', '.git/hooks');
  git(root, 'add', 'CHANGELOG.md');
  return root;
}

function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** The hook as git runs it: `sh` with the repository as the working directory. */
function runHook(root) {
  try {
    execFileSync('sh', [path.join('.git', 'hooks', 'pre-commit')], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, stderr: '', stdout: '' };
  } catch (error) {
    return { code: error.status ?? 1, stderr: String(error.stderr ?? ''), stdout: String(error.stdout ?? '') };
  }
}

const CLEAN = '# Changelog\n\n## [Unreleased]\n\n### Docs\n\n- one bullet\n';

test('the hook passes a staged page that is LF and plain', (t) => {
  const root = stagedRepo(CLEAN);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = runHook(root);
  assert.equal(run.code, 0, `a clean page was refused: ${run.stderr}`);
});

test('the hook refuses a staged page saved CRLF, and names the carriage return', (t) => {
  const root = stagedRepo('# Changelog\n\n## [Unreleased]\n\n### Docs\n\n- one bullet\r\n');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = runHook(root);
  assert.equal(run.code, 1, 'a CRLF page was allowed through');
  assert.match(run.stderr, /carriage return at offset 52/, `the offset was not named: ${run.stderr}`);
});

test('the hook refuses a staged page holding the byte 405ec00 shipped, and names it', (t) => {
  const page = Buffer.from('# Changelog\n\n## [Unreleased]\n\n### Docs\n\n- one \u0008ullet\n', 'latin1');
  const root = stagedRepo(page);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = runHook(root);
  assert.equal(run.code, 1, 'the 0x08 page was allowed through');
  assert.match(run.stderr, /byte 0x8 at offset 46/, `the byte was not named: ${run.stderr}`);
});
