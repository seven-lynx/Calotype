// `--limit` and `--skip` are read once for both verbs that select a part of an edition, so these
// tests pin the parser itself: the default, the prefix, the warning past the end, the refusals, and
// the context clause each verb passes for its own message.

import assert from 'node:assert/strict';
import test from 'node:test';

import { PlanError } from '../src/errors.js';
import { limitOf, skipOf } from '../src/selection.js';

test('limitOf reads blank as the whole edition, a prefix as itself, and warns past the end', () => {
  const lines = [];
  assert.equal(limitOf('', 5, lines), 5);
  assert.equal(limitOf('  ', 5, lines), 5);
  assert.equal(limitOf('3', 5, lines), 3);
  assert.deepEqual(lines, []);
  assert.equal(limitOf('9', 5, lines), 5);
  assert.match(lines[0], /--limit 9 is more steps than the edition holds \(5\) - rendering all of it/);
});

test('limitOf refuses zero, a word and a fraction with a plan error naming the flag', () => {
  for (const raw of ['0', 'two', '2.5']) {
    assert.throws(() => limitOf(raw, 5, []), (error) => error instanceof PlanError && /--limit/.test(error.message));
  }
});

test('skipOf reads a blank as none and a comma list as sorted, unique ordinals', () => {
  assert.deepEqual(skipOf('', 5), []);
  assert.deepEqual(skipOf('4,2,2', 5), [2, 4]);
});

test('skipOf refuses a bad entry, an ordinal past the edition and the context clause it is given', () => {
  for (const raw of ['0', 'abc', '2.5']) {
    assert.throws(() => skipOf(raw, 5), (error) => error instanceof PlanError && /--skip/.test(error.message));
  }
  assert.throws(
    () => skipOf('9', 5),
    (error) => error instanceof PlanError && /--skip 9 names step 9, and 5 steps is the whole edition - a skip is a decision/.test(error.message),
  );
  assert.throws(
    () => skipOf('9', 5, { why: 'a review has to name one of them' }),
    (error) => error instanceof PlanError && /a review has to name one of them$/.test(error.message),
  );
});
