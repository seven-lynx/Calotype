// `coverFrame` is the one crop an asset gets: the source's center, at the target's aspect, then
// resampled to the target's exact pixels. These tests hold four colors in a 4x2 frame so the crop's
// left and right edge are visible in the output, and a 2x2 frame so an enlarge is cheap to assert
// pixel by pixel. Nothing here opens a file: the input is what `pngRead` answers, the output has
// its shape.

import assert from 'node:assert/strict';
import test from 'node:test';

import { coverFrame } from '../src/frame.js';
import { pngRead } from '../src/png.js';
import { pngOf } from './png-fixture.js';

const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const WHITE = [255, 255, 255];

function refuses(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.name, 'PlanError');
    assert.match(error.message, pattern);
    return true;
  });
}

function frameOf(rows, width, height) {
  const read = pngRead(pngOf({ width, height, rows }));
  assert.equal(read.ok, true);
  return read;
}

function pixelAt(frame, x, y) {
  const at = (y * frame.width + x) * 3;
  return [...frame.pixels.subarray(at, at + 3)];
}

test('a frame already at the target size comes back byte for byte', () => {
  const source = frameOf([[RED, GREEN], [BLUE, WHITE]], 2, 2);

  const cropped = coverFrame(source, { width: 2, height: 2 });

  assert.equal(cropped.ok, true);
  assert.equal(cropped.scaled, 'same');
  assert.deepEqual([cropped.width, cropped.height], [2, 2]);
  assert.deepEqual(cropped.crop, { x: 0, y: 0, width: 2, height: 2 });
  assert.deepEqual(cropped.pixels, source.pixels);
});

test('a wide frame cropped to a square keeps the middle columns and loses the edges', () => {
  const source = frameOf([[RED, GREEN, BLUE, WHITE]], 4, 1);

  const cropped = coverFrame(source, { width: 2, height: 1 });

  assert.equal(cropped.ok, true);
  assert.equal(cropped.scaled, 'same');
  assert.deepEqual(cropped.crop, { x: 1, y: 0, width: 2, height: 1 });
  assert.deepEqual(pixelAt(cropped, 0, 0), GREEN);
  assert.deepEqual(pixelAt(cropped, 1, 0), BLUE);
});

test('a tall frame cropped to a square keeps the middle rows', () => {
  const source = frameOf([[RED], [GREEN], [BLUE], [WHITE]], 1, 4);

  const cropped = coverFrame(source, { width: 1, height: 1 });

  assert.deepEqual(cropped.crop, { x: 0, y: 1, width: 1, height: 1 });
  assert.deepEqual(pixelAt(cropped, 0, 0), GREEN);
});

test('an enlarge answers the exact target size with the corner colors held', () => {
  const source = frameOf([[RED, GREEN], [BLUE, WHITE]], 2, 2);

  const cropped = coverFrame(source, { width: 4, height: 4 });

  assert.equal(cropped.scaled, 'up');
  assert.deepEqual([cropped.width, cropped.height], [4, 4]);
  assert.deepEqual(pixelAt(cropped, 0, 0), RED);
  assert.deepEqual(pixelAt(cropped, 3, 0), GREEN);
  assert.deepEqual(pixelAt(cropped, 0, 3), BLUE);
  assert.deepEqual(pixelAt(cropped, 3, 3), WHITE);
});

test('a shrink averages the block each target pixel covers', () => {
  // Four columns of two rows: two red then two blue, so a 2x1 target is one red mean and one blue.
  const source = frameOf([[RED, RED, BLUE, BLUE], [RED, RED, BLUE, BLUE]], 4, 2);

  const cropped = coverFrame(source, { width: 2, height: 1 });

  assert.equal(cropped.scaled, 'down');
  assert.deepEqual(pixelAt(cropped, 0, 0), RED);
  assert.deepEqual(pixelAt(cropped, 1, 0), BLUE);
});

test('alpha is carried through the crop as a mean, never dropped', () => {
  const source = pngRead(
    pngOf({
      width: 2, height: 2, colorType: 6,
      rows: [[[...RED, 0], [...RED, 255]], [[...RED, 0], [...RED, 255]]],
    }),
  );
  assert.equal(source.ok, true);

  const same = coverFrame(source, { width: 2, height: 1 });
  assert.deepEqual([...same.alpha], [0, 255], 'the crop takes the top row, and its alpha with it');

  const half = coverFrame(source, { width: 1, height: 1 });
  assert.deepEqual([...half.alpha], [128]);
});

test('a frame the codec refused is that refusal, not a throw', () => {
  const refused = { ok: false, reason: 'not a PNG' };

  const cropped = coverFrame(refused, { width: 2, height: 2 });

  assert.deepEqual(cropped, { ok: false, reason: 'not a PNG' });
});

test('a target that is not two whole positive sides is a plan error naming the number', () => {
  const source = frameOf([[RED]], 1, 1);

  refuses(() => coverFrame(source, { width: 0, height: 1 }), /width 0 is not a whole number of pixels/);
  refuses(() => coverFrame(source, { width: 2.5, height: 1 }), /width 2.5 is not a whole number of pixels/);
  refuses(() => coverFrame(source, { width: 2 }), /height undefined is not a whole number of pixels/);
  refuses(() => coverFrame(source, {}), /width undefined is not a whole number of pixels/);
});
