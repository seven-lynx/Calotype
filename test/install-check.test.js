// The clean-install proof is a sequence of npm and CLI calls against a temp tree, so the
// suite drives it with an injected runner instead of spawning a package manager. The
// stage rule has its own fixture: only `releaseFiles` ships, never a hidden guidance
// tree or local state.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { cleanInstall, main, stageTree } from '../scripts/install-check.mjs';

function tempTree() {
  const dir = mkdtempSync(path.join(tmpdir(), 'calotype-install-test-'));
  return dir;
}

function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function fixtureRoot(version = '1.2.3') {
  const root = tempTree();
  write(root, 'package.json', JSON.stringify({ name: 'calotype', version, bin: { calotype: 'src/cli.js' } }));
  write(root, 'LICENSE', 'MIT');
  write(root, 'src/cli.js', '// cli');
  write(root, 'docs/guide.md', '# guide');
  write(root, 'docs/plan.md', '# local plan');
  write(root, '.github/skills/next/SKILL.md', 'guidance');
  write(root, '.clinerules/00-core.md', 'rules');
  write(root, 'node_modules/pkg/index.js', 'module');
  write(root, 'runs/2026/events.jsonl', '{}\n');
  write(root, 'dist/calotype-v1.2.3.zip', 'zip');
  return root;
}

function fakeRunner({ version = '1.2.3', leaveOnUninstall = false, failPack = false } = {}) {
  const calls = [];
  const seen = {};
  let packagesRoot = '';
  const run = (command, args, options = {}) => {
    calls.push({ command, args, cwd: options.cwd });
    const [first, second] = args;
    if (first === 'npm-cli.js') {
      if (second === 'pack') {
        if (failPack) return { status: 1, stdout: '', stderr: 'npm ERR! pack refused' };
        seen.version = JSON.parse(readFileSync(path.join(options.cwd, 'package.json'), 'utf8')).version;
        seen.plan = existsSync(path.join(options.cwd, 'docs', 'plan.md'));
        const at = args.indexOf('--pack-destination');
        const dest = args[at + 1];
        writeFileSync(path.join(dest, `calotype-${version}.tgz`), 'tarball');
        return { status: 0, stdout: `calotype-${version}.tgz\n`, stderr: '' };
      }
      if (second === 'install') {
        const at = args.indexOf('--prefix');
        const prefix = args[at + 1];
        packagesRoot = path.join(prefix, 'lib', 'node_modules');
        write(packagesRoot, 'calotype/package.json', JSON.stringify({ version }));
        write(packagesRoot, 'calotype/src/cli.js', '// installed cli');
        write(prefix, 'bin/calotype', '#!/bin/sh\n');
        return { status: 0, stdout: '', stderr: '' };
      }
      if (second === 'root') return { status: 0, stdout: `${packagesRoot}\n`, stderr: '' };
      if (second === 'uninstall') {
        if (!leaveOnUninstall) {
          const at = args.indexOf('--prefix');
          const prefix = args[at + 1];
          rmSync(path.join(prefix, 'lib'), { recursive: true, force: true });
          rmSync(path.join(prefix, 'bin'), { recursive: true, force: true });
        }
        return { status: 0, stdout: '', stderr: '' };
      }
      return { status: 1, stdout: '', stderr: `unexpected npm ${second}` };
    }
    if (first.endsWith('cli.js')) {
      if (second === '--version') return { status: 0, stdout: `${version}\n`, stderr: '' };
      if (second === 'init') {
        write(options.cwd, 'calotype.json', '{}\n');
        return { status: 0, stdout: 'wrote calotype.json\n', stderr: '' };
      }
      if (second === 'doctor' || second === 'plan') return { status: 0, stdout: `ok ${second}\n`, stderr: '' };
      return { status: 1, stdout: '', stderr: `unexpected verb ${second}` };
    }
    return { status: 1, stdout: '', stderr: `unexpected command ${first}` };
  };
  return { run, calls, seen };
}

test('stageTree copies only the files releaseFiles ships, leaving hidden and local trees out', () => {
  const root = fixtureRoot();
  const stage = tempTree();
  try {
    const files = stageTree(root, stage);
    assert.deepEqual(files, ['LICENSE', 'docs/guide.md', 'package.json', 'src/cli.js']);
    for (const rel of files) assert.equal(existsSync(path.join(stage, ...rel.split('/'))), true, rel);
    assert.equal(existsSync(path.join(stage, 'docs', 'plan.md')), false);
    assert.equal(existsSync(path.join(stage, '.github')), false);
    assert.equal(existsSync(path.join(stage, '.clinerules')), false);
    assert.equal(existsSync(path.join(stage, 'node_modules')), false);
    assert.equal(existsSync(path.join(stage, 'runs')), false);
    assert.equal(existsSync(path.join(stage, 'dist')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(stage, { recursive: true, force: true });
  }
});

test('cleanInstall packs, installs, runs version init doctor plan offline, and uninstalls clean', () => {
  const root = fixtureRoot();
  const parent = tempTree();
  const fake = fakeRunner();
  try {
    const result = cleanInstall({ root, run: fake.run, node: 'node', npmCli: 'npm-cli.js', tmpParent: parent });
    assert.equal(result.ok, true, result.lines.join('\n'));
    assert.equal(result.code, 0);
    const text = result.lines.join('\n');
    assert.match(text, /ok {3}stage {5}4 shipped files/);
    assert.match(text, /ok {3}version {3}1\.2\.3/);
    assert.match(text, /ok {3}uninstall bin and package directory removed/);
    const verbs = fake.calls.filter((call) => call.args[0] !== 'npm-cli.js' && call.args[0].endsWith('cli.js')).map((call) => call.args[1]);
    assert.deepEqual(verbs, ['--version', 'init', 'doctor', 'plan']);
    const npmOps = fake.calls.filter((call) => call.args[0] === 'npm-cli.js').map((call) => call.args[1]);
    assert.deepEqual(npmOps, ['pack', 'install', 'root', 'uninstall']);
    assert.equal(actionOf(fake.calls, 'install', '--offline'), true);
    assert.equal(fake.seen.version, '1.2.3');
    assert.equal(fake.seen.plan, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

function actionOf(calls, op, flag) {
  const call = calls.find((entry) => entry.args[0] === 'npm-cli.js' && entry.args[1] === op);
  return call ? call.args.includes(flag) : false;
}

test('cleanInstall fails when --version disagrees with package.json and does not uninstall', () => {
  const root = fixtureRoot();
  const parent = tempTree();
  const fake = fakeRunner({ version: '9.9.9' });
  try {
    const result = cleanInstall({ root, run: fake.run, node: 'node', npmCli: 'npm-cli.js', tmpParent: parent });
    assert.equal(result.ok, false);
    assert.equal(result.code, 1);
    assert.match(result.lines.at(-1), /^FAIL --version printed "9\.9\.9", package\.json says 1\.2\.3/);
    assert.equal(fake.calls.some((call) => call.args[1] === 'uninstall'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test('cleanInstall fails when uninstall leaves the package directory behind', () => {
  const root = fixtureRoot();
  const parent = tempTree();
  const fake = fakeRunner({ leaveOnUninstall: true });
  try {
    const result = cleanInstall({ root, run: fake.run, node: 'node', npmCli: 'npm-cli.js', tmpParent: parent });
    assert.equal(result.ok, false);
    assert.match(result.lines.at(-1), /^FAIL uninstall left /);
    assert.match(result.lines.at(-1), /src|bin/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test('cleanInstall reports a pack failure and leaves no temp tree behind', () => {
  const root = fixtureRoot();
  const parent = tempTree();
  const fake = fakeRunner({ failPack: true });
  try {
    const result = cleanInstall({ root, run: fake.run, node: 'node', npmCli: 'npm-cli.js', tmpParent: parent });
    assert.equal(result.ok, false);
    assert.match(result.lines.at(-1), /^FAIL npm pack failed: npm ERR! pack refused/);
    assert.deepEqual(readdirSync(parent), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test('main refuses an unknown flag and prints usage for --help', () => {
  const out = [];
  const err = [];
  assert.equal(main(['--bogus'], { stdout: (line) => out.push(line), stderr: (line) => err.push(line) }), 2);
  assert.match(err.join('\n'), /unknown flag: --bogus/);
  assert.equal(main(['--help'], { stdout: (line) => out.push(line), stderr: (line) => err.push(line) }), 0);
  assert.match(out.join('\n'), /usage: node scripts\/install-check\.mjs/);
});
