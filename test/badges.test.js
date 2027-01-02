// The count the README publishes is a claim about this show, and the image beside it is that claim
// drawn. `scripts/badges.mjs` renders whatever `docs/platforms.json` says and `--check` compares the
// bytes, so a number that has drifted from the plan is still a green check: nothing in it knows what
// a segment is.
//
// This file is the join, and a join needs two sides that cannot agree by accident. The count is
// folded from `.rundown/segments` - one step per page carrying a `Verify:`, open until the record says
// done - and the committed image is read back out of its own bytes: an entry that says `77/77` while
// the show holds 78 renders a wrong image, and rendering that image from the entry would compare it to
// itself. So the arms here are, narrowest first: the fold's own rule, the committed image against the
// fold, and the committed image against the entry's render. The last one reads two tracked files, so it
// runs in a clean clone; the second skips there by name, because `.rundown/` is excluded from git.
//
// A check that cannot run is not a check that passed, so every skip names the path it wanted.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { badgesOf, countOf, STATES, textOf } from '../scripts/badges.mjs';

const ROOT = new URL('../', import.meta.url);
const SHOW = new URL('segments/', new URL('.rundown/', ROOT));
const EVENTS = new URL('events.jsonl', new URL('.rundown/', ROOT));
const SCRIPTS = new URL('scripts/', ROOT);
const PLATFORMS = new URL('docs/platforms.json', ROOT);
const BADGES = new URL('docs/badges/', ROOT);
const PROGRESS = new URL('progress.svg', BADGES);

const entry = JSON.parse(readFileSync(PLATFORMS, 'utf8'));

/**
 * The ids the record says are done, read from the appended log: one event a line, and a step's
 * history is every event it has. A `retire` or a later `skip` is not a done, and a torn line is
 * skipped rather than repaired - the log is not this file's to fix.
 */
function doneIds() {
  const done = new Set();
  for (const line of lfOnly(readFileSync(EVENTS, 'utf8')).split('\n')) {
    if (line.trim() === '') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event?.kind === 'done' && typeof event.id === 'string') done.add(event.id);
  }
  return (id) => done.has(id);
}

/**
 * The show as the fold reads it: one entry per segment directory, holding one page per file that
 * carries a `Verify:` line, with the id the page declares. A page with no `Verify:` is prose.
 */
function pages() {
  const held = {};
  for (const segment of segments()) {
    const dir = new URL(`${segment}/`, SHOW);
    const files = readdirSync(dir).filter((name) => name.endsWith('.md')).sort();
    held[segment] = files.map((name) => {
      const text = lfOnly(readFileSync(new URL(name, dir), 'utf8'));
      const id = /^id:[ \t]*(\S+)$/m.exec(text)?.[1] ?? `${segment}/${name.replace(/\.md$/, '')}`;
      return { id, verify: /^Verify:[ \t]*(\S.*)$/m.test(text) };
    });
  }
  return held;
}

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
  if (!existsSync(SHOW) || !existsSync(EVENTS)) {
    t.skip(`.rundown/ is excluded from git and this clone has no show to fold: ${SHOW.pathname}`);
    return;
  }
  const held = segments();
  assert.ok(held.length > 0, `.rundown/segments holds no segment: ${SHOW.pathname}`);
  assert.equal(entry.progress.total, held.length, `docs/platforms.json says ${entry.progress.total} segments, the show holds ${held.length}: run node scripts/badges.mjs`);
  const folded = countOf(pages(), doneIds());
  assert.equal(entry.progress.closed, folded.closed, `docs/platforms.json says ${entry.progress.closed} closed, the record closes ${folded.closed} of ${folded.total}: run node scripts/badges.mjs`);
});

/*
 * The join that cannot agree with itself: the committed image is read as bytes, and its text is held
 * to the fold. Rendering `entry` here would be the defect this file was written to catch - a wrong
 * count renders a wrong image, and the two agree every time.
 */
test('the committed count image says what the show folds, not what the entry claims', (t) => {
  if (!existsSync(SHOW) || !existsSync(EVENTS)) {
    t.skip(`.rundown/ is excluded from git and this clone has no show to fold: ${SHOW.pathname}`);
    return;
  }
  const folded = countOf(pages(), doneIds());
  const want = `${folded.closed}/${folded.total}`;
  const image = textOf(lfOnly(readFileSync(PROGRESS, 'utf8')));
  assert.equal(image.aria, `progress: ${want}`, `docs/badges/progress.svg announces ${JSON.stringify(image.aria)} and the show folds ${want}: run node scripts/badges.mjs`);
  assert.equal(image.title, `progress: ${want}`, `docs/badges/progress.svg titles itself ${JSON.stringify(image.title)} and the show folds ${want}`);
  assert.deepEqual(image.halves, ['progress', want], `docs/badges/progress.svg draws ${JSON.stringify(image.halves)} and the show folds ${want}`);
});

/*
 * The arm a clean clone keeps, and it reads tracked files only: the entry, and the committed image.
 * A clone with no `.rundown/` skips the fold above and runs this, so a badge that says one count while
 * the entry says another is red where the show is absent - which is the only place a stale badge can
 * land on a reader who never had the show.
 */
test('the committed count image says the count the entry declares, in a clone with no show', () => {
  const committed = textOf(lfOnly(readFileSync(PROGRESS, 'utf8')));
  const want = `${entry.progress.closed}/${entry.progress.total}`;
  const where = `docs/platforms.json says ${want}, docs/badges/progress.svg announces ${JSON.stringify(committed.aria)}: run node scripts/badges.mjs`;
  assert.equal(committed.aria, `progress: ${want}`, where);
  assert.equal(committed.title, `progress: ${want}`, where);
  assert.deepEqual(committed.halves, ['progress', want], where);
});

/*
 * The fold is the second reading, so its rule is proved on trees this repository does not hold: a
 * segment with one open step is open, a segment with no step page is closed, and a page without a
 * `Verify:` is not a step. Without this a broken fold could pass by counting everything closed.
 */
test('the fold counts a segment closed only when it holds a step and every step in it is done', () => {
  // a: two steps, both done, so closed. b: one step, not done, so open. c: no step page at all, so
  // open - a directory nobody has written is not a slice that finished. d: one page with no
  // `Verify:`, so prose, and a segment of prose alone holds no step and is open.
  const trees = {
    closed: [{ id: 'closed/1', verify: true }, { id: 'closed/2', verify: true }],
    open: [{ id: 'open/1', verify: true }],
    empty: [],
    prose: [{ id: 'prose/1', verify: false }],
  };
  const done = new Set(['closed/1', 'closed/2', 'prose/1']);
  assert.deepEqual(countOf(trees, (id) => done.has(id)), { closed: 1, total: 4 });
  assert.deepEqual(countOf(trees, () => true), { closed: 2, total: 4 });
  assert.deepEqual(countOf({ ...trees, empty: [{ id: 'empty/1', verify: true }] }, (id) => done.has(id) || id === 'empty/1'), { closed: 2, total: 4 });
  assert.throws(() => countOf({}, () => true), TypeError);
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
