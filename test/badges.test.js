// The count the README publishes is a claim about this show, and the image beside it is that claim
// drawn. `scripts/badges.mjs` renders whatever `docs/platforms.json` says and `--check` compares the
// bytes, so a number that has drifted from the plan is still a green check: nothing in it knows what
// a segment is.
//
// This file is the join. It folds `.rundown/segments` and holds the entry to it, holds the entry's
// state words to the seven the renderer draws, and holds the committed image to the bytes the entry
// renders - so a closed segment that forgets the entry is a red suite rather than a stale image, and
// a copy of the renderer cannot pass here by agreeing with itself.
//
// `.rundown/` is excluded from git, so the one fold that reads it skips in a clone that has none and
// runs on the machine that keeps the show: the other six tests read tracked paths only, and they run
// everywhere. A check that cannot run is not a check that passed.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { badgesOf, STATES } from '../scripts/badges.mjs';

const ROOT = new URL('../', import.meta.url);
const SHOW = new URL('segments/', new URL('.rundown/', ROOT));
const SCRIPTS = new URL('scripts/', ROOT);
const PLATFORMS = new URL('docs/platforms.json', ROOT);
const BADGES = new URL('docs/badges/', ROOT);

const entry = JSON.parse(readFileSync(PLATFORMS, 'utf8'));

/**
 * The image's bytes as the renderer writes them. The comparison below is a byte check, and the one
 * difference a checkout is allowed to introduce is its line ending: `.gitattributes` pins the badges
 * to LF, and a clone that predates that line or overrides it still reads as current here, because an
 * image that differed in any other byte is still a red suite.
 */
function lfOnly(text) {
  return text.replace(/\r\n/g, '\n');
}

/**
 * The segments the show holds: every directory under `.rundown/segments`, and nothing about a step
 * inside one - the progress bar counts slices, which is what a segment page is a slice of.
 */
function segments() {
  return readdirSync(SHOW, { withFileTypes: true })
    .filter((dirent) => dirent.isDirectory())
    .map((dirent) => dirent.name)
    .sort();
}

test('the progress entry counts every segment the show holds', (t) => {
  if (!existsSync(SHOW)) {
    t.skip('.rundown/segments is excluded from git and this clone has none');
    return;
  }
  const held = segments();
  assert.ok(held.length > 0, `.rundown/segments holds no segment: ${SHOW.pathname}`);
  assert.equal(entry.progress.total, held.length, `docs/platforms.json says ${entry.progress.total} segments, the show holds ${held.length}: run node scripts/badges.mjs`);
  assert.equal(entry.progress.closed, held.length, `docs/platforms.json says ${entry.progress.closed} closed, the show holds ${held.length} segments with every step done`);
});

test('the progress entry is a whole count with nothing closed more than the total', () => {
  const { closed, total } = entry.progress;
  for (const [field, value] of [['closed', closed], ['total', total]]) {
    assert.equal(Number.isInteger(value) && value >= 0, true, `progress.${field} is not a whole count: ${JSON.stringify(value)}`);
  }
  assert.ok(closed <= total, `progress.closed (${closed}) is more than progress.total (${total})`);
});

test('every platform names a state the renderer draws', () => {
  assert.ok(entry.platforms.length > 0, 'docs/platforms.json lists no platform');
  for (const platform of entry.platforms) {
    const badge = { id: platform.id, file: `docs/badges/${platform.id}.svg` };
    const draws = badgesOf({ progress: entry.progress, platforms: [{ ...platform, state: STATES[0] }] })
      .some((image) => image.id === badge.id && image.text.includes(`>${STATES[0]}</text>`));
    const refused = (() => {
      try {
        badgesOf({ progress: entry.progress, platforms: [platform] });
        return false;
      } catch (error) {
        return error instanceof TypeError;
      }
    })();
    assert.equal(draws, true, `platform ${JSON.stringify(platform.id)} renders no image`);
    assert.equal(refused, false, `platform ${JSON.stringify(platform.id)} names state ${JSON.stringify(platform.state)}, which is not one of the seven`);
  }
});

test('.gitattributes pins docs/badges to LF, so a Windows checkout is not CRLF', () => {
  const attributes = readFileSync(new URL('../.gitattributes', import.meta.url), 'utf8');
  assert.match(attributes, /^docs\/badges\/\*\.svg\s+text\s+eol=lf\s*$/m, '.gitattributes must carry: docs/badges/*.svg text eol=lf');
});

test('every committed image is the bytes its entry renders, and no orphan claims a platform', () => {
  const rendered = badgesOf(entry);
  assert.ok(rendered.length > 0, 'docs/platforms.json renders no image');
  for (const image of rendered) {
    const file = new URL(image.file, ROOT);
    assert.equal(existsSync(file), true, `${image.file} is missing: run node scripts/badges.mjs`);
    assert.equal(lfOnly(readFileSync(file, 'utf8')), image.text, `${image.file} does not match its entry: run node scripts/badges.mjs`);
  }
  const known = new Set(rendered.map((image) => image.file.replace(/^docs\/badges\//, '')));
  const committed = readdirSync(BADGES).filter((name) => name.endsWith('.svg'));
  for (const name of committed) {
    assert.equal(known.has(name), true, `docs/badges/${name} has no entry behind it, so it claims a platform that no longer exists`);
  }
});

test('a CRLF checkout reads as current, and a changed byte still does not', () => {
  const image = badgesOf(entry)[0];
  assert.equal(lfOnly(image.text.replace(/\n/g, '\r\n')), image.text, 'a CRLF checkout of a current image must compare as current');
  assert.notEqual(lfOnly(image.text.replace('</svg>', ' </svg>')), image.text, 'a single changed byte must still fail the byte check');
});

test('the renderer cites its own tree and no page this repository has not got', () => {
  const text = readFileSync(new URL('scripts/badges.mjs', ROOT), 'utf8');
  assert.equal(/SPEC\.md/.test(text), false, 'scripts/badges.mjs still cites SPEC.md, a page this repository has not got');
});

test('every script in scripts/ has a platform behind it, and the module image is the first badge in the README', () => {
  const scripts = readdirSync(SCRIPTS).filter((name) => name.endsWith('.mjs')).sort();
  assert.deepEqual(scripts, ['badges.mjs', 'demo.mjs', 'install-check.mjs', 'release-assets.mjs', 'screenshots.mjs']);
  const named = entry.platforms.map((platform) => platform.id);
  assert.equal(named.includes('scripts'), true, 'docs/platforms.json has no `scripts` platform, so the module carries no image');
  assert.equal(named.includes('cli'), true, 'docs/platforms.json has no `cli` platform');
  const line = readFileSync(new URL('README.md', ROOT), 'utf8')
    .split(/\r?\n/)
    .find((row) => row.includes('docs/badges/'));
  assert.ok(line, 'README.md prints no badge line');
  const order = [...line.matchAll(/docs\/badges\/([a-z0-9][a-z0-9._-]*)\.svg/g)].map((match) => match[1]);
  assert.ok(order.length >= 2, 'README.md prints fewer than two badges on its badge line');
  assert.equal(order[0], 'scripts', `README.md leads with ${JSON.stringify(order[0])}, and the module image is what belongs under the header`);
});
