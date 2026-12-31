// A withdraw note is read once, by somebody having a bad day, and what they follow is `SECURITY.md`.
// The assets on a release page are not written by hand: `.github/workflows/release.yml` attaches them
// on every `v*` tag with `gh release upload <tag> dist/* --clobber`. So a step that says "delete the
// assets" is half a step - the next push of that tag puts them back - and nothing in `npm test` has
// ever read the page against the workflow.
//
// This file is that join: the upload flag the workflow runs has to be a flag the page names, the page
// has to say how a withdrawn tag stops re-attaching, and the count a reader plans against has to be
// the steps below it. The private route the page sends a reporter to is held too, because a page that
// names no reachable route is a page that collects nothing.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ROOT = new URL('../', import.meta.url);
const page = readFileSync(new URL('SECURITY.md', ROOT), 'utf8');
const workflow = readFileSync(new URL('.github/workflows/release.yml', ROOT), 'utf8');

/** The lines of the withdraw section, so a word below is one the withdrawer reads. */
function withdrawSection() {
  const at = page.indexOf('## Withdrawing a release');
  assert.notEqual(at, -1, 'SECURITY.md has no `## Withdrawing a release` section');
  return page.slice(at);
}

test('the private reporting route is a live URL on this repository', () => {
  assert.match(page, /https:\/\/github\.com\/seven-lynx\/calotype\/security\/advisories\/new/, 'SECURITY.md names no private reporting route');
  assert.match(withdrawSection(), /advisory/, 'the withdraw steps never send a security cause to the private route');
});

test('the step that deletes assets names the flag the release workflow uploads with', () => {
  const flag = /gh release upload [^\n]*?(\S*--clobber\S*)/.exec(workflow);
  assert.ok(flag, 'release.yml uploads its assets with no flag the page can name');
  assert.match(page, new RegExp(flag[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `SECURITY.md does not name ${flag[1]}, which is what release.yml uploads with`);
  assert.match(withdrawSection(), /pushed again|pushes that tag again|re-publish/i, 'the withdraw steps never say what puts a deleted asset back');
});

test('the count a reader plans against is the number of steps below it', () => {
  const steps = [...withdrawSection().matchAll(/^\d+\. /gm)].map((match) => match[0]);
  assert.ok(steps.length >= 5, `the withdraw section has ${steps.length} steps`);
  const words = { 5: 'five', 6: 'six', 7: 'seven', 8: 'eight' };
  assert.match(withdrawSection(), new RegExp(`\\b${words[steps.length]}\\b`), `the withdraw section says a count that is not its ${steps.length} steps`);
});

test('the page says where the replacement build comes from', () => {
  const section = withdrawSection();
  assert.match(section, /calotype --version/, 'the withdraw steps never say how a person reads a version');
  assert.match(section, /CHANGELOG\.md/, 'the withdraw steps never record the withdrawal in the changelog');
});
