// The decoder's contract is two answers: the pixels of a frame this tree can read, or a sentence
// naming why it cannot. The fixtures are constants, so the assertions are the values that were
// written rather than a tolerance around a photograph; the 4:2:0 fixture is the one that proves the
// chroma upsample and the block placement inside an MCU.

import assert from 'node:assert/strict';
import test from 'node:test';

import { jpegDecode, jpegSize } from '../src/jpeg.js';
import { grayFixture, jpeg420Fixture, jpegFixture, progressiveFixture, rgbOf } from './jpeg-fixture.js';

function pixelAt(pixels, width, x, y) {
  const at = (y * width + x) * 4;
  return [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]];
}

test('jpegSize reads the frame without decoding a pixel', () => {
  assert.deepEqual(jpegSize(jpegFixture()), { ok: true, width: 8, height: 8 });
  assert.deepEqual(jpegSize(jpeg420Fixture()), { ok: true, width: 16, height: 16 });
});

test('a 4:4:4 frame decodes to the colour its three components name', () => {
  const values = { y: 76, cb: 85, cr: 255 };
  const decoded = jpegDecode(jpegFixture(values));
  assert.equal(decoded.ok, true, decoded.reason);
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 8);
  assert.equal(decoded.pixels.length, 8 * 8 * 4);
  const expected = rgbOf(values);
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const [red, green, blue, alpha] = pixelAt(decoded.pixels, 8, x, y);
      assert.ok(Math.abs(red - expected[0]) <= 1, `red ${red} against ${expected[0]} at ${x},${y}`);
      assert.ok(Math.abs(green - expected[1]) <= 1, `green ${green} against ${expected[1]}`);
      assert.ok(Math.abs(blue - expected[2]) <= 1, `blue ${blue} against ${expected[2]}`);
      assert.equal(alpha, 255);
    }
  }
});

test('a 4:2:0 frame upsamples one chroma block across four luma blocks', () => {
  const values = { y: 120, cb: 100, cr: 170 };
  const decoded = jpegDecode(jpeg420Fixture(values));
  assert.equal(decoded.ok, true, decoded.reason);
  assert.equal(decoded.subsampling, '2x2');
  const expected = rgbOf(values);
  for (const [x, y] of [[0, 0], [15, 0], [0, 15], [15, 15], [7, 9]]) {
    const [red, green, blue] = pixelAt(decoded.pixels, 16, x, y);
    assert.ok(Math.abs(red - expected[0]) <= 1 && Math.abs(green - expected[1]) <= 1 && Math.abs(blue - expected[2]) <= 1, `${x},${y}`);
  }
});

test('a one-component frame is grey, and every channel is the same sample', () => {
  const decoded = jpegDecode(grayFixture(200));
  assert.equal(decoded.ok, true, decoded.reason);
  assert.equal(decoded.components, 1);
  for (const [red, green, blue] of [pixelAt(decoded.pixels, 8, 0, 0), pixelAt(decoded.pixels, 8, 7, 7)]) {
    assert.deepEqual([red, green, blue], [200, 200, 200]);
  }
});

test('a progressive frame is refused by name, not guessed at', () => {
  const refused = jpegDecode(progressiveFixture());
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /progressive/);
});

test('bytes that are not a JPEG are refused with the signature they lack', () => {
  assert.match(jpegDecode(Buffer.from('not an image')).reason, /JPEG signature/);
  assert.match(jpegDecode(Buffer.alloc(0)).reason, /JPEG signature/);
  assert.equal(jpegDecode('not a buffer').ok, false);
});

test('a scan that ends before the frame is filled is refused', () => {
  const bytes = jpegFixture();
  const refused = jpegDecode(bytes.subarray(0, bytes.length - 3));
  assert.equal(refused.ok, false);
  assert.ok(/entropy data|does not decode|scan|pixels/.test(refused.reason), refused.reason);
  const cut = jpegDecode(bytes.subarray(0, bytes.length - 12));
  assert.equal(cut.ok, false);
  assert.match(cut.reason, /past the end|entropy data/);
});
