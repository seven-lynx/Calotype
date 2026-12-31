// The "Open items" block in `docs/plan.md` is the page that answers "what is still owed", and every line
// in it now names a tracked path as the thing that closes it. A path is the one kind of claim a test can
// hold: it either resolves under the repo root or it does not, and the edit that moves `docs/branding/`
// turns a true line into a false one with nothing to say so.
//
// This file is that fold. It reads the block, takes every path a line names, and refuses the first that
// is missing - so a backlog line rots into a red suite instead of a quiet lie on the page a reader
// trusts. `docs/plan.md` is excluded from git, so this test runs against the local page and skips
// cleanly where a clone has none: a check that cannot run is not a check that passed.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const ROOT = new URL('../', import.meta.url);
const PLAN = new URL('docs/plan.md', ROOT);

const page = existsSync(PLAN) ? readFileSync(PLAN, 'utf8') : null;

/**
 * The lines of the block that opens on "## Open items" and ends at the next heading: the audit's list,
 * and nothing below it.
 */
function openItems() {
  const lines = page.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === '## Open items');
  assert.notEqual(start, -1, 'docs/plan.md has no "## Open items" block to fold');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * Every path a line names, in backticks, with the `:line` a citation carries stripped off. Only a tick
 * that carries a directory is a path here: `logo.svg` beside the directory that holds it resolves
 * nowhere on its own, and a version like `v0.1.0` is not a location at all. The directory is what the
 * fold can hold, and a line that names a bare filename is the line to fix, not the fold.
 */
function pathsNamed(line) {
  const ticks = line.match(/`[^`]+`/g) ?? [];
  return ticks
    .map((tick) => tick.slice(1, -1).trim())
    .map((inner) => inner.replace(/:\d+$/, ''))
    .filter((inner) => !inner.includes(' '))
    .filter((inner) => inner.includes('/'))
    .filter((inner) => !inner.startsWith('-') && !inner.startsWith('..'));
}

test('docs/plan.md is present, so the Open items block has an owner', (t) => {
  if (page === null) {
    t.skip('docs/plan.md is excluded from git and this clone has none');
    return;
  }
  assert.equal(typeof page, 'string');
});

test('every path the Open items block names resolves under the repo root', (t) => {
  if (page === null) {
    t.skip('docs/plan.md is excluded from git and this clone has none');
    return;
  }
  const missing = [];
  for (const line of openItems()) {
    for (const named of pathsNamed(line)) {
      if (!existsSync(new URL(named, ROOT))) {
        missing.push(`${named}  (in: ${line.trim().slice(0, 70)})`);
      }
    }
  }
  assert.deepEqual(missing, [], 'the Open items block names paths the tree has not got');
});

test('no Open items line still reads as an unmet gap', (t) => {
  if (page === null) {
    t.skip('docs/plan.md is excluded from git and this clone has none');
    return;
  }
  const stale = openItems().filter((line) => line.includes('opens when'));
  assert.deepEqual(stale, [], 'a line says "opens when" while the block claims every item is closed');
});

test('the count the block states is the number of items it lists', (t) => {
  if (page === null) {
    t.skip('docs/plan.md is excluded from git and this clone has none');
    return;
  }
  const lines = openItems();
  const stated = lines.join('\n').match(/all (\d+) are closed/);
  assert.ok(stated, 'the block names no count, so a line deleted to shorten it goes unnoticed');
  const items = lines.filter((line) => line.startsWith('- RR-')).length;
  assert.equal(Number(stated[1]), items, 'the stated count and the RR- lines disagree');
});

/**
 * The 2026-12-03 backlog: the paragraph that files one issue number each, from the line starting
 * "Filed 2026-12-03" to the next heading. It is several physical lines with no blank line between
 * them, wrapped in the middle of an entry, so only a heading ends it - a blank-line rule ends it
 * after the first entry and folds one of five.
 */
function filedBacklog() {
  const lines = page.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('Filed 2026-12-03'));
  assert.notEqual(start, -1, 'docs/plan.md has no 2026-12-03 backlog paragraph to fold');
  const rest = lines.slice(start);
  const end = rest.findIndex((line, index) => index > 0 && line.startsWith('#'));
  return (end === -1 ? rest : rest.slice(0, end)).join(' ');
}

test('every entry in the filed backlog names what closed it', (t) => {
  if (page === null) {
    t.skip('docs/plan.md is excluded from git and this clone has none');
    return;
  }
  const backlog = filedBacklog();
  const entries = backlog.split(/\u00b7|\.\s+(?=#\d)/).map((entry) => entry.trim()).filter(Boolean);
  assert.ok(entries.length >= 5, 'the backlog split into fewer entries than it files');
  const silent = entries.filter((entry) => !/closed|landed/.test(entry));
  assert.deepEqual(silent, [], 'a backlog entry names no status, so a reader cannot tell it is done');
});
