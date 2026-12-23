// `matte` reads the fold, keys every image the log calls done and writes a second pair beside each
// sidecar. These tests drive `matteEdition` over a real project in the temporary tree: a two-step
// run whose frames hold the exact key, a near key and two other colors, so tolerance 0 and tolerance
// 5 answer different counts and both are asserted. The original PNG, sidecar and log are read back
// byte for byte, because the whole reason the output is `.rgba.png` and not the original name is
// that the hash a run recorded has to keep describing the file it hashed.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { openJournal } from '../src/journal.js';
import { matteEdition } from '../src/matte.js';
import { imageName } from '../src/naming.js';
import {
  eventsPath,
  imagePath,
  mattePath,
  rgbaPath,
  runDir,
  sidecarPath,
} from '../src/paths.js';
import { pngRead } from '../src/png.js';
import { PNG_MAGIC, sha256, writeShot } from '../src/shots.js';
import { pngOf } from './png-fixture.js';
import { fastClock, makeRoot, remove } from './tree.js';

const STAMP = '2026-12-02T14-31-08-123Z';
const KEY = [255, 0, 255];

/** Two rows of two pixels: the exact key, a near key (5 away in red and blue), a far color and white. */
const FRAME = pngOf({
  width: 2,
  height: 2,
  rows: [
    [KEY, [250, 2, 250]],
    [[200, 0, 200], [255, 255, 255]],
  ],
});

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

/** A two-step finished run whose frames are `bytes` and whose log records the digest `writeShot` returned. */
function edition(root, bytes = FRAME, stamp = STAMP) {
  const rows = [
    { step: 1, row: 'a key field', seed: 42 },
    { step: 2, row: 'a white cup', seed: 43 },
  ];
  const names = [];
  const events = [{ type: 'run.start', stamp, planned: rows.length }];
  for (const { step, row, seed } of rows) {
    const name = imageName({ step, row: { name: row }, seed });
    const shot = writeShot({
      root,
      stamp,
      name,
      bytes,
      record: { name: row, step, seed, width: 2, height: 2 },
    });
    names.push(name);
    events.push({ type: 'step.start', step, seed });
    events.push({ type: 'step.done', step, seed, ms: 100, image: `${name}.png`, sha256: shot.sha256 });
  }
  events.push({ type: 'run.end' });
  logged(root, events, stamp);
  return names;
}

test('matte keys the exact color at tolerance 0 and leaves the original, sidecar and log untouched', (t) => {
  const root = project(t);
  const [name] = edition(root);
  const image = imagePath(root, STAMP, name);
  const sidecar = sidecarPath(root, STAMP, name);
  const before = {
    image: readFileSync(image),
    sidecar: readFileSync(sidecar),
    events: readFileSync(eventsPath(root, STAMP)),
  };

  const result = matteEdition({ root, key: '#ff00ff', tolerance: '0' });

  assert.equal(result.code, 0);
  assert.equal(result.files, 2);
  assert.deepEqual(result.counts, { keyed: 2, leftOver: 6, skip: 0 });
  assert.match(result.lines.at(-1), /wrote\s+runs\/.*images\/ - 2 matte pairs, 2 keyed, 6 left over/);

  const record = JSON.parse(readFileSync(mattePath(root, STAMP, name), 'utf8'));
  assert.deepEqual(
    {
      version: record.version,
      key: record.key,
      tolerance: record.tolerance,
      step: record.step,
      stem: record.stem,
      pixelsKeyed: record.pixelsKeyed,
      pixelsLeftOver: record.pixelsLeftOver,
    },
    {
      version: 1,
      key: '#FF00FF',
      tolerance: 0,
      step: 1,
      stem: name,
      pixelsKeyed: 1,
      pixelsLeftOver: 3,
    },
  );

  const rgba = readFileSync(rgbaPath(root, STAMP, name));
  assert.equal(record.bytes, rgba.length);
  assert.equal(record.sha256, sha256(rgba));
  const read = pngRead(rgba);
  assert.equal(read.ok, true);
  assert.deepEqual([...read.alpha], [0, 255, 255, 255]);
  assert.deepEqual([...read.pixels.subarray(0, 3)], KEY, 'the keyed pixel keeps its color under alpha 0');

  assert.deepEqual(readFileSync(image), before.image, 'the original PNG is never rewritten');
  assert.deepEqual(readFileSync(sidecar), before.sidecar, 'the sidecar is never rewritten');
  assert.deepEqual(readFileSync(eventsPath(root, STAMP)), before.events, 'the log gains no event');
});

test('matte tolerance is the largest channel difference: a near key is transparent at 5 and opaque at 4', (t) => {
  const root = project(t);
  edition(root);
  const name = imageName({ step: 1, row: { name: 'a key field' }, seed: 42 });

  const pass = matteEdition({ root, key: '#FF00FF', tolerance: '5' });
  assert.equal(pass.code, 0);
  assert.deepEqual(pass.counts, { keyed: 4, leftOver: 4, skip: 0 });
  const record = JSON.parse(readFileSync(mattePath(root, STAMP, name), 'utf8'));
  assert.equal(record.tolerance, 5);
  assert.equal(record.pixelsKeyed, 2);
  const read = pngRead(readFileSync(rgbaPath(root, STAMP, name)));
  assert.deepEqual([...read.alpha], [0, 0, 255, 255]);

  const narrow = matteEdition({ root, key: '#FF00FF', tolerance: '4' });
  assert.deepEqual(narrow.counts, { keyed: 2, leftOver: 6, skip: 0 });
});

test('matte keeps a source alpha outside the key and overrides a keyed pixel to transparent', (t) => {
  const root = project(t);
  const frame = pngOf({
    width: 2,
    height: 1,
    colorType: 6,
    rows: [[[...KEY, 255], [10, 20, 30, 128]]],
  });
  const [name] = edition(root, frame);

  matteEdition({ root, key: '#FF00FF', tolerance: '0' });

  const read = pngRead(readFileSync(rgbaPath(root, STAMP, name)));
  assert.equal(read.ok, true);
  assert.deepEqual([...read.alpha], [0, 128], 'the keyed pixel is 0 and the other keeps 128');
});

test('matte is a codec skip, not a crash, when one frame cannot be read', (t) => {
  const root = project(t);
  const junk = Buffer.concat([PNG_MAGIC, Buffer.from('not a png body', 'utf8')]);
  const names = edition(root, junk);

  const result = matteEdition({ root, key: '#FF00FF', tolerance: '0' });

  assert.equal(result.code, 0);
  assert.equal(result.files, 0);
  assert.deepEqual(result.counts, { keyed: 0, leftOver: 0, skip: 2 });
  assert.ok(result.lines.some((line) => /^skip\s+.*could not be read: /.test(line)));
  assert.equal(existsSync(rgbaPath(root, STAMP, names[0])), false);
  assert.equal(existsSync(mattePath(root, STAMP, names[0])), false);
});

test('a .jpg step the PNG codec cannot read is a skip, not a refusal', (t) => {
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

  const result = matteEdition({ root, key: '#FF00FF' });

  assert.equal(result.code, 0);
  assert.deepEqual(result.counts, { keyed: 0, leftOver: 0, skip: 1 });
  assert.ok(result.lines.some((line) => line.includes(`${name}.jpg`) && /could not be read/.test(line)));
});

test('matte refuses a missing or malformed key and a tolerance outside 0..255', (t) => {
  const root = project(t);
  edition(root);

  refuses(() => matteEdition({ root }), /needs --key '#RRGGBB'/);
  refuses(() => matteEdition({ root, key: 'magenta' }), /is not a #RRGGBB color/);
  refuses(() => matteEdition({ root, key: '#FF00' }), /is not a #RRGGBB color/);
  refuses(() => matteEdition({ root, key: '#FF00FF', tolerance: 'abc' }), /is not a whole number from 0 to 255/);
  refuses(() => matteEdition({ root, key: '#FF00FF', tolerance: '-1' }), /is not a whole number from 0 to 255/);
  refuses(() => matteEdition({ root, key: '#FF00FF', tolerance: '256' }), /is not a whole number from 0 to 255/);
  refuses(() => matteEdition({ root, key: '#FF00FF', tolerance: '1.5' }), /is not a whole number from 0 to 255/);
});

test('matte refuses no run, an unknown stamp, a run with nothing done and a missing done image', (t) => {
  const empty = project(t);
  refuses(() => matteEdition({ root: empty, key: '#FF00FF' }), /no runs in runs\//);
  refuses(() => matteEdition({ root: empty, key: '#FF00FF', run: 'nope' }), /no run "nope"/);

  const idle = project(t);
  logged(idle, [{ type: 'run.start', stamp: STAMP, planned: 1 }]);
  refuses(() => matteEdition({ root: idle, key: '#FF00FF' }), /is done, and there is nothing to matte yet/);

  const hole = project(t);
  logged(hole, [
    { type: 'run.start', stamp: STAMP, planned: 1 },
    { type: 'step.start', step: 1, seed: 42 },
    { type: 'step.done', step: 1, seed: 42, ms: 100, image: `${imageName({ step: 1, row: { name: 'a key field' }, seed: 42 })}.png`, sha256: 'a'.repeat(64) },
    { type: 'run.end' },
  ]);
  refuses(() => matteEdition({ root: hole, key: '#FF00FF' }), /is missing, and the log calls step 0001 done/);
});
