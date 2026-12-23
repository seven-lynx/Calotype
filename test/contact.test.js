// `contact` folds the log and draws what the log calls done into one thumbnail grid, with the step
// ordinal burned into each cell and a `contact.md` beside it naming the profile and the order. These
// tests drive `contactSheet` over a real project in the temporary tree: two 64px frames at `--size 32`
// prove the box-filter downscale, the row-major layout and the digit band, and a junk frame proves the
// codec skip leaves the edition standing.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import test from 'node:test';

import { main } from '../src/cli.js';
import { contactSheet } from '../src/contact.js';
import { openJournal } from '../src/journal.js';
import { imageName } from '../src/naming.js';
import {
  contactMdPath,
  contactPngPath,
  criticPath,
  eventsPath,
  imagePath,
  runDir,
  runJsonPath,
  sidecarPath,
} from '../src/paths.js';
import { pngRead } from '../src/png.js';
import { PNG_MAGIC, writeShot } from '../src/shots.js';
import { solid } from './png-fixture.js';
import { fastClock, makeRoot, remove, write } from './tree.js';

const STAMP = '2026-12-02T14-31-08-123Z';
const FIRST = [10, 20, 30];
const SECOND = [200, 100, 50];

function project(t) {
  const root = makeRoot();
  t.after(() => remove(root));
  return root;
}

function manifestText(stamp = STAMP) {
  return `${JSON.stringify(
    {
      version: 1,
      tool: 'test',
      stamp,
      startedAt: '2026-12-02T14:31:08.123Z',
      endedAt: null,
      template: { file: 'templates/smoke.md', sha256: 'a'.repeat(64) },
      vars: { file: 'vars/smoke.csv', sha256: 'b'.repeat(64), steps: 2 },
      profile: { name: 'klein-4b-fp8', hash: 'c'.repeat(64), license: 'apache-2.0' },
      counts: { planned: 2, done: 0, failed: 0, skipped: 0 },
    },
    null,
    2,
  )}\n`;
}

function logged(root, events, stamp = STAMP) {
  mkdirSync(runDir(root, stamp), { recursive: true });
  const journal = openJournal({ file: eventsPath(root, stamp), clock: fastClock() });
  for (const event of events) journal.append(event);
  journal.close();
  return root;
}

function refuses(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.name, 'PlanError');
    assert.match(error.message, pattern);
    return true;
  });
}

/** A two-step finished run whose frames are `frames` (one buffer, or one per step) and a real manifest. */
function edition(root, frames, stamp = STAMP) {
  const rows = [
    { step: 1, row: 'a key field', seed: 42 },
    { step: 2, row: 'a white cup', seed: 43 },
  ];
  const names = [];
  const events = [{ type: 'run.start', stamp, planned: rows.length }];
  rows.forEach(({ step, row, seed }, index) => {
    const bytes = Array.isArray(frames) ? frames[index] : frames;
    const name = imageName({ step, row: { name: row }, seed });
    const shot = writeShot({
      root,
      stamp,
      name,
      bytes,
      record: { name: row, step, seed, width: 64, height: 64 },
    });
    names.push(name);
    events.push({ type: 'step.start', step, seed });
    events.push({ type: 'step.done', step, seed, ms: 100, image: `${name}.png`, sha256: shot.sha256 });
  });
  events.push({ type: 'run.end' });
  logged(root, events, stamp);
  write(root, { [`runs/${stamp}/run.json`]: manifestText(stamp) });
  return names;
}

/** One finished step, for the single-cell layout: a 200px frame, the manifest and a one-step log. */
function oneStep(root, bytes) {
  const name = imageName({ step: 1, row: { name: 'a key field' }, seed: 42 });
  writeShot({ root, stamp: STAMP, name, bytes, record: { name: 'a key field', step: 1, seed: 42 } });
  logged(
    root,
    [
      { type: 'run.start', stamp: STAMP, planned: 1 },
      { type: 'step.start', step: 1, seed: 42 },
      { type: 'step.done', step: 1, seed: 42, ms: 100, image: `${name}.png`, sha256: 'a'.repeat(64) },
      { type: 'run.end' },
    ],
    STAMP,
  );
  write(root, { [`runs/${STAMP}/run.json`]: manifestText() });
  return name;
}

/** The lit (white) pixel count inside one rectangle of a frame, so a burned ordinal is a measurable fact. */
function litIn(frame, x0, y0, x1, y1) {
  let lit = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const at = (y * frame.width + x) * 3;
      if (frame.pixels[at] === 255 && frame.pixels[at + 1] === 255 && frame.pixels[at + 2] === 255) lit += 1;
    }
  }
  return lit;
}

/** The white pixels of one cell's caption band, as a string, so two ordinals can be told apart. */
function bandOf(frame, x, y, size, band) {
  let pattern = '';
  for (let py = y + size - band; py < y + size; py += 1) {
    for (let px = x; px < x + size; px += 1) {
      const at = (py * frame.width + px) * 3;
      pattern += frame.pixels[at] === 255 ? '#' : '.';
    }
  }
  return pattern;
}

test('contact draws the done images into one sheet with the step number burned in, and records the profile and order', (t) => {
  const root = project(t);
  const names = edition(root, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  const before = {
    image: readFileSync(imagePath(root, STAMP, names[0])),
    sidecar: readFileSync(sidecarPath(root, STAMP, names[0])),
    events: readFileSync(eventsPath(root, STAMP)),
    manifest: readFileSync(runJsonPath(root, STAMP)),
  };

  const result = contactSheet({ root, run: STAMP, size: '32' });

  assert.equal(result.code, 0);
  assert.equal(result.files, 2);
  assert.deepEqual(result.counts, { thumbnails: 2, skip: 0 });
  assert.match(result.lines.at(-2), /^sheet\s+runs\/.*\/contact\.png\s+2 thumbnails, 2 columns, 32 px$/);
  assert.match(result.lines.at(-1), /^wrote\s+runs\/.*\/contact\.md$/);

  // Two columns of one row at 32px with an 8px gutter: 2*32 + 3*8 = 88 wide, 32 + 2*8 = 48 high.
  const frame = pngRead(readFileSync(contactPngPath(root, STAMP)));
  assert.equal(frame.ok, true);
  assert.deepEqual([frame.width, frame.height], [88, 48]);
  const at = (x, y) => [...frame.pixels.subarray((y * frame.width + x) * 3, (y * frame.width + x) * 3 + 3)];
  assert.deepEqual(at(0, 0), [32, 32, 32], 'the gutter is the sheet ground');
  assert.deepEqual(at(8, 8), FIRST, 'the first cell is the first frame, scaled down');
  assert.deepEqual(at(8 + 32 + 8, 8), SECOND, 'the second cell is the second frame, row-major');

  // The ordinal band: 13px for four 1x digits at 32px, white digits on black, and 0001 differs from 0002.
  const band = 13;
  assert.ok(litIn(frame, 8, 8 + 32 - band, 8 + 32, 8 + 32) > 0, 'the first cell has a burned ordinal');
  assert.ok(litIn(frame, 48, 8 + 32 - band, 48 + 32, 8 + 32) > 0, 'the second cell has a burned ordinal');
  assert.notEqual(
    bandOf(frame, 8, 8, 32, band),
    bandOf(frame, 48, 8, 32, band),
    'the two cells burn different step numbers',
  );

  const page = readFileSync(contactMdPath(root, STAMP), 'utf8');
  assert.match(page, /^# runs\/.*\/contact\.md$/m);
  assert.match(page, /contact sheet of the steps the log calls done: 2 thumbnails, 2 columns at 32 px/);
  assert.match(page, /!\[contact sheet\]\(contact\.png\)/);
  assert.match(page, /- profile: klein-4b-fp8 \(c{64}\)/);
  assert.match(page, /- template: templates\/smoke\.md/);
  assert.match(page, /- vars: vars\/smoke\.csv/);
  assert.match(page, /- size: 32/);
  assert.match(page, /- columns: 2/);
  assert.match(page, new RegExp(`\\| 0001 \\| ${names[0]}\\.png \\| a key field \\| drawn \\|`));
  assert.match(page, new RegExp(`\\| 0002 \\| ${names[1]}\\.png \\| a white cup \\| drawn \\|`));

  assert.deepEqual(readFileSync(imagePath(root, STAMP, names[0])), before.image, 'the original PNG is never rewritten');
  assert.deepEqual(readFileSync(sidecarPath(root, STAMP, names[0])), before.sidecar, 'the sidecar is never rewritten');
  assert.deepEqual(readFileSync(eventsPath(root, STAMP)), before.events, 'the log gains no event');
  assert.deepEqual(readFileSync(runJsonPath(root, STAMP)), before.manifest, 'run.json is never rewritten');

  const png = readFileSync(contactPngPath(root, STAMP));
  const again = contactSheet({ root, run: STAMP, size: '32' });
  assert.equal(again.code, 0);
  assert.ok(readFileSync(contactPngPath(root, STAMP)).equals(png), 'a second pass writes the same PNG bytes');
  assert.equal(readFileSync(contactMdPath(root, STAMP), 'utf8'), page, 'a second pass writes the same page');
});

test('contact names every template and vars pair the manifest recorded', (t) => {
  const root = project(t);
  const names = edition(root, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  const manifest = JSON.parse(readFileSync(runJsonPath(root, STAMP), 'utf8'));
  manifest.editions = [
    { template: manifest.template, vars: manifest.vars },
    {
      template: { file: 'templates/lockup.md', sha256: 'd'.repeat(64) },
      vars: { file: 'vars/other.csv', sha256: 'e'.repeat(64), steps: 2 },
    },
  ];
  write(root, { [`runs/${STAMP}/run.json`]: `${JSON.stringify(manifest, null, 2)}\n` });
  assert.equal(contactSheet({ root, run: STAMP, size: '32' }).code, 0);
  const page = readFileSync(contactMdPath(root, STAMP), 'utf8');
  assert.match(page, /- template: templates\/smoke\.md, templates\/lockup\.md/);
  assert.match(page, /- vars: vars\/smoke\.csv, vars\/other\.csv/);
  assert.equal(names.length, 2);
});

test('contact.md names the cross grid a manifest recorded', (t) => {
  const root = project(t);
  edition(root, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  const manifest = JSON.parse(readFileSync(runJsonPath(root, STAMP), 'utf8'));
  manifest.vars.cross = { file: 'vars/looks.csv', sha256: 'f'.repeat(64) };
  write(root, { [`runs/${STAMP}/run.json`]: `${JSON.stringify(manifest, null, 2)}\n` });

  assert.equal(contactSheet({ root, run: STAMP, size: '32' }).code, 0);
  const page = readFileSync(contactMdPath(root, STAMP), 'utf8');
  assert.match(page, /- vars: vars\/smoke\.csv/);
  assert.match(page, /- cross: vars\/looks\.csv/);
});

test('contact uses the default 160px edge and one column for one done step', (t) => {
  const root = project(t);
  oneStep(root, solid(200, 200, FIRST));

  const result = contactSheet({ root });
  assert.equal(result.code, 0);
  assert.deepEqual(result.counts, { thumbnails: 1, skip: 0 });
  const frame = pngRead(readFileSync(contactPngPath(root, STAMP)));
  assert.deepEqual([frame.width, frame.height], [160 + 2 * 8, 160 + 2 * 8]);
  const page = readFileSync(contactMdPath(root, STAMP), 'utf8');
  assert.match(page, /1 thumbnail, 1 column at 160 px/);
});

test('contact is a codec skip, not a crash, when one frame cannot be read', (t) => {
  const root = project(t);
  const junk = Buffer.concat([PNG_MAGIC, Buffer.from('not a png body', 'utf8')]);
  const names = edition(root, [junk, solid(64, 64, SECOND)]);

  const mixed = contactSheet({ root, run: STAMP, size: '32' });
  assert.equal(mixed.code, 0);
  assert.deepEqual(mixed.counts, { thumbnails: 1, skip: 1 });
  assert.ok(mixed.lines.some((line) => /^skip\s+.*could not be read: /.test(line)));
  assert.ok(existsSync(contactPngPath(root, STAMP)));
  const page = readFileSync(contactMdPath(root, STAMP), 'utf8');
  assert.match(page, new RegExp(`\\| 0001 \\| ${names[0]}\\.png \\| a key field \\| skip \\|`));
  assert.match(page, new RegExp(`\\| 0002 \\| ${names[1]}\\.png \\| a white cup \\| drawn \\|`));
  assert.match(page, /1 thumbnail, 1 column at 32 px, 1 skip/);

  const all = project(t);
  edition(all, junk);
  const none = contactSheet({ root: all, run: STAMP, size: '32' });
  assert.equal(none.code, 0);
  assert.deepEqual(none.counts, { thumbnails: 0, skip: 2 });
  assert.equal(none.files, 0);
  assert.ok(none.lines.some((line) => /every done image could not be read, so there is no sheet/.test(line)));
  assert.equal(existsSync(contactPngPath(all, STAMP)), false);
  assert.equal(existsSync(contactMdPath(all, STAMP)), false);
});

test('contact refuses a size outside 32..512 or not a whole number', (t) => {
  const root = project(t);
  edition(root, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);

  refuses(() => contactSheet({ root, size: 'abc' }), /is not a whole number from 32 to 512/);
  refuses(() => contactSheet({ root, size: '31' }), /is not a whole number from 32 to 512/);
  refuses(() => contactSheet({ root, size: '513' }), /is not a whole number from 32 to 512/);
  refuses(() => contactSheet({ root, size: '-1' }), /is not a whole number from 32 to 512/);
  refuses(() => contactSheet({ root, size: '32.5' }), /is not a whole number from 32 to 512/);
});

test('contact refuses no run, an unknown stamp, a run with nothing done and a done image or manifest that is gone', (t) => {
  const empty = project(t);
  refuses(() => contactSheet({ root: empty }), /no runs in runs\/ - a run writes one under its stamp, and there is nothing to contact yet/);
  refuses(() => contactSheet({ root: empty, run: 'nope' }), /no run "nope"/);

  const idle = project(t);
  logged(idle, [{ type: 'run.start', stamp: STAMP, planned: 1 }]);
  write(idle, { [`runs/${STAMP}/run.json`]: manifestText() });
  refuses(() => contactSheet({ root: idle }), /is done, and there is nothing to contact yet/);

  const noManifest = project(t);
  const names = edition(noManifest, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  unlinkSync(runJsonPath(noManifest, STAMP));
  refuses(() => contactSheet({ root: noManifest }), /run\.json is missing - contact records the profile/);

  const badManifest = project(t);
  edition(badManifest, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  write(badManifest, { [`runs/${STAMP}/run.json`]: 'not json' });
  refuses(() => contactSheet({ root: badManifest }), /is not JSON/);

  const nameless = project(t);
  edition(nameless, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  write(nameless, { [`runs/${STAMP}/run.json`]: JSON.stringify({ version: 1, template: {}, vars: {} }) });
  refuses(() => contactSheet({ root: nameless }), /names no profile/);

  const hole = project(t);
  edition(hole, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  unlinkSync(imagePath(hole, STAMP, names[0]));
  refuses(() => contactSheet({ root: hole }), /is missing, and the log calls step 0001 done - contact draws the edition the record describes, or none of it/);
});

function capture() {
  const out = [];
  const err = [];
  return {
    streams: { out: (line = '') => out.push(line), err: (line = '') => err.push(line) },
    out,
    err,
  };
}

test('main contact draws the run it is given, names itself in help, and refuses a bad size or another verb flag', async (t) => {
  const root = project(t);
  edition(root, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);

  const ok = capture();
  assert.equal(await main(['contact', '--run', STAMP, '--size', '32'], ok.streams, root), 0);
  assert.ok(ok.out.some((line) => /^sheet\s+runs\/.*\/contact\.png\s+2 thumbnails, 2 columns, 32 px$/.test(line)));
  assert.ok(ok.out.some((line) => /^wrote\s+runs\/.*\/contact\.md$/.test(line)));
  assert.deepEqual(ok.err, []);
  assert.ok(existsSync(contactPngPath(root, STAMP)));
  assert.ok(existsSync(contactMdPath(root, STAMP)));

  const help = capture();
  assert.equal(await main(['help'], help.streams, root), 0);
  const text = help.out.join('\n');
  assert.match(text, /calotype contact \[--run STAMP\]/);
  assert.match(text, /--size N/);

  const bad = capture();
  assert.equal(await main(['contact', '--size', '16'], bad.streams, root), 3);
  assert.ok(bad.err.some((line) => /--size "16" is not a whole number from 32 to 512/.test(line)));

  const foreign = capture();
  assert.equal(await main(['contact', '--live'], foreign.streams, root), 3);
  assert.ok(foreign.err.some((line) => /--live is a flag of doctor, not of contact/.test(line)));
});

test('contact links an existing critic page once and contact.md names the review', (t) => {
  const root = project(t);
  edition(root, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);
  const review = `# runs/${STAMP}/ at qwen3-vl:8b - 2 images\n\n## 0001 a key field\n\n> a key field on oak\n\nReviewed\n`;
  write(root, { [`runs/${STAMP}/critic.md`]: review });

  contactSheet({ root, size: '32' });

  const page = readFileSync(contactMdPath(root, STAMP), 'utf8');
  assert.match(page, /See also \[critic\.md\]\(critic\.md\) - the vision model's reading of these images\./);
  const critic = readFileSync(criticPath(root, STAMP), 'utf8');
  assert.ok(
    critic.startsWith(`# runs/${STAMP}/ at qwen3-vl:8b - 2 images\n\n![contact sheet](contact.png)\n\n## 0001 a key field\n`),
    'the sheet link is not under the critic heading',
  );
  assert.equal(critic.split('![contact sheet](contact.png)').length - 1, 1);

  contactSheet({ root, size: '32' });
  assert.equal(readFileSync(criticPath(root, STAMP), 'utf8'), critic, 'a second pass leaves one link line');
  assert.equal(readFileSync(contactMdPath(root, STAMP), 'utf8'), page);
});

test('a .jpg step the PNG codec cannot read is a skip and names the .jpg file', (t) => {
  const root = project(t);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const name = imageName({ step: 1, row: { name: 'a key field' }, seed: 42 });
  writeShot({ root, stamp: STAMP, name, bytes: jpeg, record: { name: 'a key field', step: 1, seed: 42 } });
  logged(root, [
    { type: 'run.start', stamp: STAMP, planned: 1 },
    { type: 'step.start', step: 1, seed: 42 },
    { type: 'step.done', step: 1, seed: 42, ms: 100, image: `${name}.jpg`, sha256: 'a'.repeat(64) },
    { type: 'run.end' },
  ]);
  write(root, { [`runs/${STAMP}/run.json`]: manifestText() });

  const result = contactSheet({ root, size: '32' });

  assert.equal(result.code, 0);
  assert.ok(result.lines.some((line) => line.includes(`${name}.jpg`) && /could not be read/.test(line)));
  assert.equal(existsSync(contactPngPath(root, STAMP)), false);
});

test('contact.md carries no critic link when no review exists yet', (t) => {
  const root = project(t);
  edition(root, [solid(64, 64, FIRST), solid(64, 64, SECOND)]);

  contactSheet({ root, size: '32' });

  assert.doesNotMatch(readFileSync(contactMdPath(root, STAMP), 'utf8'), /critic\.md/);
  assert.equal(existsSync(criticPath(root, STAMP)), false);
});
