// The clean-install proof is a sequence of npm and CLI calls against a temp tree, so the
// suite drives it with an injected runner instead of spawning a package manager. The
// stage rule has its own fixture: only `releaseFiles` ships, never a hidden directory
// or local state.
//
// A downloader has the archive and nothing else, so the sequence runs in the directory
// unpacking that archive writes: the stage is archived, the archive is read back, and the
// install happens under the unpacked copy. The test carries the archive's own two claims -
// the four local docs a README reader is sent to travel in it, and the install takes no
// dev dependency - because a proof of the checkout has never been a proof of the download.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  ARCHIVE_DOCS,
  archiveTree,
  checkPack,
  cleanInstall,
  main,
  packFindings,
  packList,
  stageTree,
} from '../scripts/install-check.mjs';
import { assetName, buildAssets, readZip } from '../scripts/release-assets.mjs';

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
  write(root, 'THIRD_PARTY_NOTICES.md', '# notices');
  write(root, 'src/cli.js', '// cli');
  write(root, 'docs/guide.md', '# guide');
  for (const doc of ['cli', 'install', 'troubleshooting']) write(root, `docs/${doc}.md`, `# ${doc}`);
  write(root, 'docs/plan.md', '# local plan');
  write(root, '.hidden/skills/next/SKILL.md', 'guidance');
  write(root, '.private/00-core.md', 'rules');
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
    assert.deepEqual(files, [
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'docs/cli.md',
      'docs/guide.md',
      'docs/install.md',
      'docs/troubleshooting.md',
      'package.json',
      'src/cli.js',
    ]);
    for (const rel of files) assert.equal(existsSync(path.join(stage, ...rel.split('/'))), true, rel);
    assert.equal(existsSync(path.join(stage, 'docs', 'plan.md')), false);
    assert.equal(existsSync(path.join(stage, '.hidden')), false);
    assert.equal(existsSync(path.join(stage, '.private')), false);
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
    assert.match(text, /ok {3}stage {5}8 shipped files/);
    assert.match(text, /ok {3}archive {3}8 files - the tree a download unpacks/);
    assert.match(text, /ok {3}pack {6}calotype-1\.2\.3\.tgz/);
    assert.match(text, /ok {3}version {3}1\.2\.3/);
    assert.match(text, /ok {3}uninstall bin and package directory removed/);
    const verbs = fake.calls.filter((call) => call.args[0] !== 'npm-cli.js' && call.args[0].endsWith('cli.js')).map((call) => call.args[1]);
    assert.deepEqual(verbs, ['--version', 'init', 'doctor', 'plan']);
    const npmOps = fake.calls.filter((call) => call.args[0] === 'npm-cli.js').map((call) => call.args[1]);
    assert.deepEqual(npmOps, ['pack', 'install', 'root', 'uninstall']);
    assert.equal(actionOf(fake.calls, 'install', '--offline'), true);
    assert.equal(actionOf(fake.calls, 'install', '--omit=dev'), true, 'the install takes no dev dependency');
    const packed = fake.calls.find((call) => call.args[1] === 'pack');
    assert.match(packed.cwd, /unpacked$/, 'pack runs in the directory the archive unpacks to');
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

test('archiveTree writes the stage into the zip a download carries and reads the four docs back', () => {
  const root = fixtureRoot();
  const temp = tempTree();
  const stage = path.join(temp, 'stage');
  try {
    write(root, 'README.md', '# calotype');
    for (const doc of ['cli', 'guide', 'install', 'troubleshooting']) {
      write(root, `docs/${doc}.md`, `# ${doc}`);
    }
    archiveTree(root, temp);
    const archive = path.join(temp, assetName('1.2.3'));
    assert.equal(existsSync(archive), true, 'the archive lands in the caller\'s out directory');
    const names = readZip(readFileSync(archive)).map((entry) => entry.name);
    for (const doc of ARCHIVE_DOCS) assert.equal(names.includes(doc), true, `${doc} is not in the archive`);
    assert.equal(names.includes('docs/plan.md'), false, 'the local plan doc is in the archive');
    assert.equal(names.includes('src/cli.js'), true);
    assert.equal(existsSync(path.join(stage, 'src', 'cli.js')), true, 'the staged tree stays beside the archive');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(temp, { recursive: true, force: true });
  }
});

function packReply(parsed) {
  return { status: 0, stdout: typeof parsed === 'string' ? parsed : JSON.stringify(parsed), stderr: '' };
}

test('packList reads npm pack --dry-run --json in both object and array shapes', () => {
  const asked = [];
  const run = (command, args, options = {}) => {
    asked.push({ command, args, cwd: options.cwd });
    return packReply({ calotype: { files: [{ path: 'package.json' }, { path: 'src/cli.js' }] } });
  };
  const files = packList({ root: 'root-dir', run, node: 'node', npmCli: 'npm-cli.js' });
  assert.deepEqual(files, ['package.json', 'src/cli.js']);
  assert.deepEqual(asked[0].args, ['npm-cli.js', 'pack', '--dry-run', '--json']);
  assert.equal(asked[0].cwd, 'root-dir');
  const arrayForm = packList({
    root: 'root-dir',
    run: () => packReply([{ files: ['package.json', 'src/cli.js'] }]),
    node: 'node',
    npmCli: 'npm-cli.js',
  });
  assert.deepEqual(arrayForm, ['package.json', 'src/cli.js']);
});

test('packList refuses a failed, non-JSON or empty npm pack answer', () => {
  const options = { root: 'root-dir', node: 'node', npmCli: 'npm-cli.js' };
  assert.throws(
    () => packList({ ...options, run: () => ({ status: 1, stdout: '', stderr: 'npm ERR! offline' }) }),
    /npm pack --dry-run failed: npm ERR! offline/,
  );
  assert.throws(
    () => packList({ ...options, run: () => ({ status: 0, stdout: 'npm notice not json', stderr: '' }) }),
    /printed no JSON/,
  );
  assert.throws(
    () => packList({ ...options, run: () => packReply({ calotype: { files: [] } }) }),
    /listed no files/,
  );
});

test('packFindings accepts the runtime allowlist and names every missing or leaking path', () => {
  const allowed = ['package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'src/cli.js', 'graphs/flux2.json'];
  assert.deepEqual(packFindings(allowed), []);
  assert.deepEqual(
    packFindings([
      'package.json',
      'src/cli.js',
      '.hidden/skills/next/SKILL.md',
      'docs/guide.md',
      'test/install-check.test.js',
      'scripts/install-check.mjs',
    ]),
    [
      'missing graphs/flux2.json',
      'outside the allowlist: .hidden/skills/next/SKILL.md',
      'outside the allowlist: docs/guide.md',
      'outside the allowlist: test/install-check.test.js',
      'outside the allowlist: scripts/install-check.mjs',
    ],
  );
});

test('checkPack fails when the packlist leaks local state and passes the allowlist', () => {
  const options = { root: 'root-dir', node: 'node', npmCli: 'npm-cli.js' };
  const allowed = checkPack({
    ...options,
    run: () => packReply({ calotype: { files: ['package.json', 'src/cli.js', 'graphs/flux2.json'] } }),
  });
  assert.deepEqual(allowed, ['package.json', 'src/cli.js', 'graphs/flux2.json']);
  assert.throws(
    () =>
      checkPack({
        ...options,
        run: () =>
          packReply({
            calotype: {
              files: [
                'package.json',
                'src/cli.js',
                'graphs/flux2.json',
                '.private/00-core.md',
                'runs/2026/events.jsonl',
              ],
            },
          }),
      }),
    /npm pack would ship 2 finding\(s\): outside the allowlist: \.private\/00-core\.md; outside the allowlist: runs\/2026\/events\.jsonl/,
  );
});

test('package.json allowlists only the runtime files for npm pack', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(pkg.files, ['src', 'graphs', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']);
});

test('main --check-pack reports the packlist and returns 1 on a leak', () => {
  const okOut = [];
  const code = main(['--check-pack'], { stdout: (line) => okOut.push(line), stderr: () => {} }, 'root-dir', {
    run: () => packReply({ calotype: { files: ['package.json', 'src/cli.js', 'graphs/flux2.json'] } }),
    node: 'node',
    npmCli: 'npm-cli.js',
  });
  assert.equal(code, 0);
  assert.match(okOut.join('\n'), /^ok {3}packlist {2}3 files - runtime only$/);
  const errLines = [];
  const bad = main(['--check-pack'], { stdout: () => {}, stderr: (line) => errLines.push(line) }, 'root-dir', {
    run: () => packReply({ calotype: { files: ['package.json', 'src/cli.js', 'graphs/flux2.json', 'docs/guide.md'] } }),
    node: 'node',
    npmCli: 'npm-cli.js',
  });
  assert.equal(bad, 1);
  assert.match(errLines.join('\n'), /^FAIL npm pack would ship 1 finding\(s\): outside the allowlist: docs\/guide\.md$/);
});

test('main refuses an unknown flag and prints usage for --help', () => {
  const out = [];
  const err = [];
  assert.equal(main(['--bogus'], { stdout: (line) => out.push(line), stderr: (line) => err.push(line) }), 2);
  assert.match(err.join('\n'), /unknown flag: --bogus/);
  assert.equal(main(['--help'], { stdout: (line) => out.push(line), stderr: (line) => err.push(line) }), 0);
  assert.match(out.join('\n'), /usage: node scripts\/install-check\.mjs/);
});
