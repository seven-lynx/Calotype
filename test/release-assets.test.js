// The release builder: a deterministic zip, plain sha256sum lines, and a `--check` that can fail.
// Every case runs in its own temp directory, so the suite needs no checkout, no git and no network.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { assetName, buildAssets, checkAssets, main, readZip, releaseFiles, zipBytes } from '../scripts/release-assets.mjs';

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'calotype-release-'));
  const write = (rel, body) => {
    const file = path.join(root, ...rel.split('/'));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, body);
  };
  write('package.json', `${JSON.stringify({ name: 'calotype', version: '9.9.9' }, null, 2)}\n`);
  write('LICENSE', 'MIT\n');
  write('THIRD_PARTY_NOTICES.md', '# Third party notices\n');
  write('README.md', '# calotype\n');
  write('src/cli.js', "export const hello = 'world';\n");
  write('docs/page.md', 'a page\n');
  write('.git/config', '[core]\n');
  write('.hidden/secret.txt', 'no\n');
  write('runs/stamp/events.jsonl', '{}\n');
  write('models/weight.bin', 'no\n');
  write('node_modules/pkg/index.js', 'no\n');
  write('docs/plan.md', 'local plan\n');
  return { root, write, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function quiet() {
  const out = [];
  const err = [];
  return { streams: { stdout: (line) => out.push(line), stderr: (line) => err.push(line) }, out, err };
}

test('releaseFiles walks the source tree and leaves local state out', () => {
  const { root, cleanup } = fixture();
  try {
    assert.deepEqual(releaseFiles(root), ['LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md', 'docs/page.md', 'package.json', 'src/cli.js']);
  } finally {
    cleanup();
  }
});

test('zipBytes is deterministic and round-trips through readZip', () => {
  const entries = [
    { name: 'b.txt', data: Buffer.from('second file\n') },
    { name: 'a/c.txt', data: Buffer.from('nested\n') },
    { name: 'a.txt', data: Buffer.from('first file\n') },
  ];
  const first = zipBytes(entries);
  const second = zipBytes([...entries].reverse());
  assert.deepEqual(first, second, 'entry order and timestamps are not fixed');
  const back = readZip(first);
  assert.deepEqual(back.map((entry) => entry.name), ['a.txt', 'a/c.txt', 'b.txt']);
  for (const entry of back) {
    assert.equal(entry.data.toString('utf8'), entries.find((item) => item.name === entry.name).data.toString('utf8'));
  }
});

test('readZip refuses a corrupted payload and bytes that are not a zip', () => {
  const zip = zipBytes([{ name: 'a.txt', data: Buffer.from([9, 7, 4, 2]) }]);
  assert.throws(() => readZip(Buffer.from('not a zip')), /not a zip/);
  const broken = Buffer.from(zip);
  broken[30 + 'a.txt'.length] ^= 0x01;
  assert.throws(() => readZip(broken), /crc|inflate|inflated/);
});

test('buildAssets writes the four assets and checkAssets passes', () => {
  const { root, cleanup } = fixture();
  try {
    const built = buildAssets({ root });
    const out = path.join(root, 'dist');
    for (const name of [assetName('9.9.9'), 'THIRD_PARTY_NOTICES.md', 'LICENSE', 'SHA256SUMS.txt']) {
      assert.ok(existsSync(path.join(out, name)), `${name} was not written`);
    }
    assert.match(readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), /^[0-9a-f]{64} {2}calotype-v9\.9\.9\.zip$/m);
    const entries = readZip(readFileSync(path.join(out, assetName('9.9.9'))));
    assert.deepEqual(entries.map((entry) => entry.name), ['LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md', 'docs/page.md', 'package.json', 'src/cli.js']);
    const checked = checkAssets({ root });
    assert.equal(checked.code, 0, checked.lines.join('\n'));
    assert.match(checked.lines.join('\n'), /ok   calotype-v9\.9\.9\.zip entries match their crc/);
    assert.equal(built.code, 0);
  } finally {
    cleanup();
  }
});

test('a second build into another directory is byte-identical', () => {
  const { root, cleanup } = fixture();
  const elsewhere = mkdtempSync(path.join(os.tmpdir(), 'calotype-release-out-'));
  try {
    buildAssets({ root, out: path.join(root, 'dist') });
    buildAssets({ root, out: elsewhere });
    for (const name of [assetName('9.9.9'), 'SHA256SUMS.txt']) {
      assert.deepEqual(
        readFileSync(path.join(root, 'dist', name)),
        readFileSync(path.join(elsewhere, name)),
        `${name} moved between two builds`,
      );
    }
  } finally {
    cleanup();
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

test('checkAssets fails on a changed, missing or extra asset', () => {
  const { root, write, cleanup } = fixture();
  try {
    const out = path.join(root, 'dist');
    buildAssets({ root });
    writeFileSync(path.join(out, 'LICENSE'), 'tampered\n');
    let checked = checkAssets({ root });
    assert.equal(checked.code, 1);
    assert.match(checked.lines.join('\n'), /mismatch LICENSE/);

    buildAssets({ root });
    rmSync(path.join(out, 'THIRD_PARTY_NOTICES.md'));
    checked = checkAssets({ root });
    assert.equal(checked.code, 1);
    assert.match(checked.lines.join('\n'), /missing THIRD_PARTY_NOTICES\.md/);

    buildAssets({ root });
    writeFileSync(path.join(out, 'stray.txt'), 'x\n');
    checked = checkAssets({ root });
    assert.equal(checked.code, 1);
    assert.match(checked.lines.join('\n'), /extra stray\.txt/);

    buildAssets({ root });
    writeFileSync(path.join(out, 'SHA256SUMS.txt'), 'not a checksum line\n');
    checked = checkAssets({ root });
    assert.equal(checked.code, 1);
    assert.match(checked.lines.join('\n'), /malformed SHA256SUMS\.txt line/);
  } finally {
    cleanup();
  }
});

const WORKFLOW = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');

test('release.yml runs on a v tag, checks the suite and the assets, and attaches them', () => {
  assert.match(WORKFLOW, /tags:\s*\['v\*'\]/);
  assert.match(WORKFLOW, /contents: write/);
  assert.match(WORKFLOW, /npm ci/);
  assert.match(WORKFLOW, /npm test/);
  assert.match(WORKFLOW, /node scripts\/release-assets\.mjs --out dist/);
  assert.match(WORKFLOW, /node scripts\/release-assets\.mjs --check --out dist/);
  assert.match(WORKFLOW, /gh release upload "\$GITHUB_REF_NAME" dist\/\* --clobber/);
});

test('main builds, checks, refuses an unknown flag and an unknown directory', () => {
  const { root, cleanup } = fixture();
  try {
    const built = quiet();
    assert.equal(main(['--out', 'dist'], built.streams, root), 0);
    assert.ok(built.out.some((line) => line.startsWith('zip    calotype-v9.9.9.zip')));
    const checked = quiet();
    assert.equal(main(['--check', '--out', 'dist'], checked.streams, root), 0);
    assert.ok(checked.out.some((line) => line.includes('match SHA256SUMS.txt')));
    const bad = quiet();
    assert.equal(main(['--wat'], bad.streams, root), 2);
    assert.match(bad.err.join('\n'), /not a flag/);
    const none = quiet();
    assert.equal(main(['--check', '--out', 'nothing'], none.streams, root), 1);
    const help = quiet();
    assert.equal(main(['--help'], help.streams, root), 0);
    assert.ok(help.out.some((line) => line.includes('--check')));
  } finally {
    cleanup();
  }
});
