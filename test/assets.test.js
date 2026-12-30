// `assets` folds a done edition, crops each image to a project slot and writes it under the run's
// `assets/<slot>/`, with a manifest that ties the written bytes to the render they came from. These
// tests drive the verb over a real project in the temporary tree: a two-step run whose 4x2 frame has
// four columns of known color, so the center crop is visible in the manifest's `crop` and in the file
// the verb wrote. The source image, its sidecar and the log are read back byte for byte, because an
// asset is a second file and never a rewrite of the edition's own record.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { assetsEdition } from '../src/assets.js';
import { openJournal } from '../src/journal.js';
import { imageName } from '../src/naming.js';
import {
  assetImagePath,
  assetJsonPath,
  assetsDir,
  eventsPath,
  imagePath,
  runDir,
  sidecarPath,
} from '../src/paths.js';
import { pngRead, pngSize } from '../src/png.js';
import { PNG_MAGIC, sha256, writeShot } from '../src/shots.js';
import { pngOf } from './png-fixture.js';
import { fastClock, makeRoot, remove } from './tree.js';

const STAMP = '2026-12-02T14-31-08-123Z';
const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const WHITE = [255, 255, 255];

/** Two rows of four columns: the center crop of a square keeps the green and the blue. */
const WIDE = pngOf({ width: 4, height: 2, rows: [[RED, GREEN, BLUE, WHITE], [RED, GREEN, BLUE, WHITE]] });

function project(t) {
  const root = makeRoot();
  t.after(() => remove(root));
  return root;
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

/** A two-step finished run whose images are `bytes`, logged with the digest `writeShot` returned. */
function edition(root, bytes = WIDE, stamp = STAMP) {
  const rows = [
    { step: 1, row: 'a key field', seed: 42 },
    { step: 2, row: 'a white cup', seed: 43 },
  ];
  const names = [];
  const events = [{ type: 'run.start', stamp, planned: rows.length }];
  for (const { step, row, seed } of rows) {
    const name = imageName({ step, row: { name: row }, seed });
    const shot = writeShot({ root, stamp, name, bytes, record: { name: row, step, seed, width: 4, height: 2 } });
    names.push(name);
    events.push({ type: 'step.start', step, seed });
    events.push({ type: 'step.done', step, seed, ms: 100, image: `${name}.png`, sha256: shot.sha256 });
  }
  events.push({ type: 'run.end' });
  logged(root, events, stamp);
  return names;
}

test('assets writes each done image at the slot size under assets/ and a manifest tying both hashes', (t) => {
  const root = project(t);
  const names = edition(root);
  const image = imagePath(root, STAMP, names[0]);
  const sidecar = sidecarPath(root, STAMP, names[0]);
  const before = {
    image: readFileSync(image),
    sidecar: readFileSync(sidecar),
    events: readFileSync(eventsPath(root, STAMP)),
  };

  const result = assetsEdition({ root, slot: 'banner' });

  assert.equal(result.code, 0);
  assert.equal(result.files, 2);
  assert.deepEqual(result.counts, { written: 2, skip: 0 });
  assert.match(result.lines.at(-1), /wrote\s+runs[/\\].*assets[/\\]banner[/\\] - 2 images at 1024x576/);

  const manifest = JSON.parse(readFileSync(assetJsonPath(root, STAMP, 'banner'), 'utf8'));
  assert.equal(manifest.version, 1);
  assert.deepEqual(manifest.slot, {
    name: 'banner',
    width: 1024,
    height: 576,
    note: 'Videodyne network banner, 16:9',
  });
  assert.equal(manifest.images.length, 2);

  const first = manifest.images[0];
  assert.equal(first.step, 1);
  assert.equal(first.source, `images/${names[0]}.png`);
  assert.equal(first.file, `assets/banner/${names[0]}.png`);
  assert.equal(first.sourceSha256, sha256(before.image));
  assert.deepEqual([first.width, first.height], [1024, 576]);
  assert.equal(first.scaled, 'up');
  assert.deepEqual(first.crop, { x: 0, y: 0, width: 4, height: 2 });

  const written = readFileSync(assetImagePath(root, STAMP, 'banner', names[0]));
  assert.deepEqual(pngSize(written), { ok: true, width: 1024, height: 576 });
  assert.equal(first.sha256, sha256(written));
  assert.equal(first.bytes, written.length);

  assert.deepEqual(readFileSync(image), before.image, 'the source image is never rewritten');
  assert.deepEqual(readFileSync(sidecar), before.sidecar, 'the sidecar is never rewritten');
  assert.deepEqual(readFileSync(eventsPath(root, STAMP)), before.events, 'the log gains no event');
});

test('a square slot crops a wide source at the center and says so', (t) => {
  const root = project(t);
  const names = edition(root);

  const result = assetsEdition({ root, slot: 'emblem' });

  assert.equal(result.code, 0);
  const manifest = JSON.parse(readFileSync(assetJsonPath(root, STAMP, 'emblem'), 'utf8'));
  assert.deepEqual(manifest.images[0].crop, { x: 1, y: 0, width: 2, height: 2 });
  assert.equal(manifest.images[0].scaled, 'up');
  assert.deepEqual(pngSize(readFileSync(assetImagePath(root, STAMP, 'emblem', names[0]))), {
    ok: true,
    width: 1024,
    height: 1024,
  });
});

test('a second assets rewrites the same files instead of piling a second set beside them', (t) => {
  const root = project(t);
  edition(root);

  assetsEdition({ root, slot: 'tray-32' });
  const second = assetsEdition({ root, slot: 'tray-32' });

  assert.equal(second.code, 0);
  assert.equal(second.files, 2);
  const manifest = JSON.parse(readFileSync(assetJsonPath(root, STAMP, 'tray-32'), 'utf8'));
  assert.equal(manifest.images.length, 2, 'one entry per step, not one per run of the verb');
});

test('assets refuses an unknown slot, no run, a run with nothing done and a missing done image', (t) => {
  const empty = project(t);
  refuses(() => assetsEdition({ root: empty, slot: 'badge' }), /"badge" is not a slot/);
  refuses(() => assetsEdition({ root: empty }), /no runs in runs[/\\]/);
  refuses(() => assetsEdition({ root: empty, run: 'nope' }), /no run "nope"/);

  const idle = project(t);
  logged(idle, [{ type: 'run.start', stamp: STAMP, planned: 1 }]);
  refuses(() => assetsEdition({ root: idle }), /is done, and there is nothing to write yet/);

  const hole = project(t);
  const name = imageName({ step: 1, row: { name: 'a key field' }, seed: 42 });
  logged(hole, [
    { type: 'run.start', stamp: STAMP, planned: 1 },
    { type: 'step.start', step: 1, seed: 42 },
    { type: 'step.done', step: 1, seed: 42, ms: 100, image: `${name}.png`, sha256: 'a'.repeat(64) },
    { type: 'run.end' },
  ]);
  refuses(() => assetsEdition({ root: hole }), /is missing, and the log calls step 0001 done/);
});

test('a JPEG the PNG codec cannot read is a skip line, and the verb still exits 0', (t) => {
  const root = project(t);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const name = imageName({ step: 1, row: { name: 'a key field' }, seed: 42 });
  writeShot({ root, stamp: STAMP, name, bytes: jpeg, record: { name: 'a key field', step: 1, seed: 42 } });
  logged(root, [
    { type: 'run.start', stamp: STAMP, planned: 1 },
    { type: 'step.start', step: 1, seed: 42 },
    { type: 'step.done', step: 1, seed: 42, ms: 100, image: `${name}.jpg`, sha256: sha256(jpeg) },
    { type: 'run.end' },
  ]);

  const result = assetsEdition({ root });

  assert.equal(result.code, 0);
  assert.equal(result.files, 0);
  assert.deepEqual(result.counts, { written: 0, skip: 1 });
  assert.ok(result.lines.some((line) => line.includes(`${name}.jpg`) && /could not be read/.test(line)));
  assert.equal(existsSync(assetImagePath(root, STAMP, 'emblem', name)), false);
  const manifest = JSON.parse(readFileSync(assetJsonPath(root, STAMP, 'emblem'), 'utf8'));
  assert.deepEqual(manifest.images, []);
});

test('an unreadable frame is not written and its bytes are not claimed in the manifest', (t) => {
  const root = project(t);
  const junk = Buffer.concat([PNG_MAGIC, Buffer.from('not a png body', 'utf8')]);
  edition(root, junk);

  const result = assetsEdition({ root });

  assert.equal(result.code, 0);
  assert.equal(result.files, 0);
  assert.equal(result.counts.skip, 2);
  assert.equal(existsSync(assetsDir(root, STAMP, 'emblem')), true, 'the manifest still lands');
});

test('--key writes the slot with the keyed pixels transparent and records the color and the count', (t) => {
  const root = project(t);
  const key = [255, 0, 255];
  const frame = pngOf({
    width: 4,
    height: 2,
    rows: [[key, key, GREEN, BLUE], [key, key, GREEN, BLUE]],
  });
  const names = edition(root, frame);

  const result = assetsEdition({ root, slot: 'tray-32', key: '#ff00ff' });

  assert.equal(result.code, 0);
  const manifest = JSON.parse(readFileSync(assetJsonPath(root, STAMP, 'tray-32'), 'utf8'));
  assert.equal(manifest.key, '#FF00FF');
  assert.equal(manifest.tolerance, 0);
  assert.equal(manifest.images[0].keyed, 4, 'the four background pixels of the source frame');
  assert.match(result.lines[0], /32x32 from 4x2 \(up\), 4 keyed/);

  const read = pngRead(readFileSync(assetImagePath(root, STAMP, 'tray-32', names[0])));
  assert.equal(read.ok, true);
  assert.equal(read.alpha[0], 0, 'the top-left pixel is the keyed background');
  assert.equal(read.alpha[31], 255, 'the top-right pixel is the subject');
});

test('a tolerance with no key is refused, and a malformed key or tolerance is a plan error', (t) => {
  const root = project(t);
  edition(root);

  refuses(() => assetsEdition({ root, tolerance: '5' }), /has no --key to apply --tolerance to/);
  refuses(() => assetsEdition({ root, key: 'magenta' }), /is not a #RRGGBB color/);
  refuses(() => assetsEdition({ root, key: '#FF00FF', tolerance: 'abc' }), /is not a whole number from 0 to 255/);
});

test('--into writes the slot straight into a project folder, with the bare name in the manifest', (t) => {
  const root = project(t);
  const names = edition(root);

  const result = assetsEdition({ root, slot: 'card', into: 'editions/card' });

  assert.equal(result.code, 0);
  assert.equal(result.files, 2);
  const dir = path.join(root, 'editions', 'card');
  assert.deepEqual(pngSize(readFileSync(path.join(dir, `${names[0]}.png`))), {
    ok: true,
    width: 1200,
    height: 630,
  });
  const manifest = JSON.parse(readFileSync(path.join(dir, 'assets.json'), 'utf8'));
  assert.equal(manifest.into, 'editions/card');
  assert.equal(manifest.slot.name, 'card');
  assert.equal(manifest.images[0].file, `${names[0]}.png`);
  assert.equal(existsSync(assetsDir(root, STAMP, 'card')), false, 'nothing lands under the run');
});

test('--into refuses a folder that holds anything, a file, and a target inside runs/', (t) => {
  const root = project(t);
  edition(root);
  const full = path.join(root, 'editions', 'full');
  mkdirSync(full, { recursive: true });
  writeFileSync(path.join(full, 'old.png'), 'x');
  refuses(() => assetsEdition({ root, slot: 'card', into: 'editions/full' }), /already holds 1 file/);

  writeFileSync(path.join(root, 'editions', 'card.png'), 'x');
  refuses(() => assetsEdition({ root, slot: 'card', into: 'editions/card.png' }), /is a file, and assets writes into a directory/);

  refuses(
    () => assetsEdition({ root, slot: 'card', into: `runs/${STAMP}/out` }),
    /resolves inside runs\//,
  );
});
