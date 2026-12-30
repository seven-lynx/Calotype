// The key rule both verbs read: the color, the tolerance, and a frame whose keyed pixels are
// transparent. `matte` writes that frame beside the original; `assets` crops it first, so the alpha is
// resampled with the color. These tests pin the distance rule - the greatest channel difference, so a
// near key is decided by a number a person can check - the frame's shape, and the two refusals.

import assert from 'node:assert/strict';
import test from 'node:test';

import { keyFrame, keyOf, toleranceOf } from '../src/key.js';
import { pngRead } from '../src/png.js';
import { pngOf } from './png-fixture.js';

const KEY = [255, 0, 255];

function refuses(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.name, 'PlanError');
    assert.match(error.message, pattern);
    return true;
  });
}

function frameOf(rows, width, height, colorType = 2) {
  const read = pngRead(pngOf({ width, height, rows, colorType }));
  assert.equal(read.ok, true);
  return read;
}

test('keyOf reads #RRGGBB in either case and names the verb that asked for it', () => {
  assert.deepEqual(keyOf('#ff00ff'), { hex: '#FF00FF', red: 255, green: 0, blue: 255 });
  refuses(() => keyOf(''), /matte needs --key '#RRGGBB'/);
  refuses(() => keyOf('', 'assets'), /assets needs --key '#RRGGBB'/);
  refuses(() => keyOf('magenta'), /is not a #RRGGBB color/);
  refuses(() => keyOf('#FF00'), /is not a #RRGGBB color/);
});

test('toleranceOf is 0 when absent and a whole number from 0 to 255', () => {
  assert.equal(toleranceOf(''), 0);
  assert.equal(toleranceOf('5'), 5);
  assert.equal(toleranceOf('255'), 255);
  refuses(() => toleranceOf('abc'), /is not a whole number from 0 to 255/);
  refuses(() => toleranceOf('-1'), /is not a whole number from 0 to 255/);
  refuses(() => toleranceOf('256'), /is not a whole number from 0 to 255/);
  refuses(() => toleranceOf('1.5'), /is not a whole number from 0 to 255/);
});

test('keyFrame zeroes the alpha of every pixel within the tolerance and keeps the color', () => {
  const source = frameOf([[KEY, [250, 2, 250]], [[200, 0, 200], [255, 255, 255]]], 2, 2);

  const keyed = keyFrame(source, keyOf('#FF00FF'), 5);

  assert.equal(keyed.ok, true);
  assert.deepEqual([keyed.width, keyed.height], [2, 2]);
  assert.deepEqual([...keyed.alpha], [0, 0, 255, 255]);
  assert.deepEqual([...keyed.pixels.subarray(0, 3)], KEY, 'the keyed pixel keeps its color under alpha 0');
  assert.equal(keyed.keyed, 2);
  assert.equal(keyed.leftOver, 2);
});

test('the tolerance is the greatest channel difference: four is opaque where five is keyed', () => {
  const source = frameOf([[[250, 2, 250], [240, 0, 240]]], 2, 1, 2);

  assert.equal(keyFrame(source, keyOf('#FF00FF'), 4).keyed, 0, 'the nearer pixel is five away, not four');
  assert.equal(keyFrame(source, keyOf('#FF00FF'), 5).keyed, 1);
});

test('a source alpha outside the key is kept, and the frame it came from is not edited', () => {
  const source = frameOf([[[...KEY, 255], [10, 20, 30, 128]]], 2, 1, 6);
  const before = [...source.alpha];

  const keyed = keyFrame(source, keyOf('#FF00FF'), 0);

  assert.deepEqual([...keyed.alpha], [0, 128]);
  assert.deepEqual([...source.alpha], before, 'the read frame is left as it was');
});
