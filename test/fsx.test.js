// `writeAtomic` is the one place a file appears, and on Windows a rename is the one call that
// refuses for a reason that is nobody's mistake: a scanner, an indexer or a reader with the file open
// holds the name for a moment, `renameSync` answers `EPERM` or `EBUSY`, and the same rename a few
// milliseconds later succeeds. This suite drives the retry through the injected `rename` so the
// behaviour is decided here rather than by a warm temp folder - the full suite caught it once as a
// gate failure while `test/doctor.test.js` passed alone (2026-12-31).

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { EnvironmentError } from '../src/errors.js';
import { writeAtomic } from '../src/fsx.js';

/** A Windows refusal as node spells it: a code on an Error, and nothing else. */
function refusal(code) {
  const error = new Error(`${code}: operation not permitted, rename 'a' -> 'b'`);
  error.code = code;
  return error;
}

function tempDir() {
  return mkdtempSync(path.join(tmpdir(), 'calotype-fsx-'));
}

test('a rename the platform refuses transiently is retried, and the file appears whole', () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'profile.json');
    writeFileSync(file, 'old\n');
    const codes = ['EPERM', 'EBUSY'];
    const waited = [];
    const result = writeAtomic(file, 'new\n', {
      rename: (from, to) => {
        const code = codes.shift();
        if (code) throw refusal(code);
        writeFileSync(to, readFileSync(from));
        rmSync(from);
      },
      sleep: (ms) => waited.push(ms),
    });
    assert.equal(result, file);
    assert.equal(readFileSync(file, 'utf8'), 'new\n');
    assert.deepEqual(waited.length, 2, 'two refusals are two waits');
    assert.deepEqual(waited, [...waited].sort((a, b) => a - b), 'the waits grow, so a held name gets longer to clear');
    assert.deepEqual(
      readdirSync(dir).filter((name) => name.includes('.tmp-')),
      [],
      'a temp file is left beside the target',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a rename that keeps refusing is an environment error, not a silent success', () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'profile.json');
    let calls = 0;
    assert.throws(
      () =>
        writeAtomic(file, 'new\n', {
          rename: () => {
            calls += 1;
            throw refusal('EPERM');
          },
          sleep: () => {},
        }),
      (error) => {
        assert.ok(error instanceof EnvironmentError);
        assert.match(error.message, /cannot be written: EPERM/);
        return true;
      },
    );
    assert.ok(calls > 1, `the rename was tried ${calls} time(s): a refusal is not a final answer`);
    assert.equal(existsSync(file), false, 'a refused write leaves no half file under the name');
    assert.deepEqual(readdirSync(dir).filter((name) => name.includes('.tmp-')), [], 'the temp file is cleaned up');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a rename refused for a reason the platform does not retry is reported at once', () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'profile.json');
    let calls = 0;
    assert.throws(
      () =>
        writeAtomic(file, 'new\n', {
          rename: () => {
            calls += 1;
            throw refusal('ENOENT');
          },
          sleep: () => {},
        }),
      (error) => error instanceof EnvironmentError && /ENOENT/.test(error.message),
    );
    assert.equal(calls, 1, 'a missing directory is not a held name, so it is not retried');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


