// `src/png.js` reads the frames a renderer writes and writes the alpha frame a matte returns, so these
// tests are the frames both halves have to survive: one that is flat, one that is not, the round trip
// through the writer, and the ones they refuse. The five filters decode the same picture, because a
// branch no fixture reaches is a branch nobody has seen work, and every refusal is asserted as a
// sentence rather than as "it did not work".

import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32 as nodeCrc32, deflateSync } from 'node:zlib';

import { PNG_MAGIC, pngColors, pngRead, pngScale, pngSize, pngText, pngTexts, pngWrite } from '../src/png.js';
import { gradient, paletteFrame, pngOf, solid, twoColor } from './png-fixture.js';

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

/** One iTXt chunk inserted after IHDR, for the branches a writer test cannot produce (compression, bad method). */
function itxtFixture(frame, keyword, text, { flag = 1, method = 0 } = {}) {
  const data = Buffer.concat([
    Buffer.from(keyword, 'latin1'),
    Buffer.from([0, flag, method, 0, 0]),
    flag === 1 ? deflateSync(Buffer.from(text, 'utf8')) : Buffer.from(text, 'utf8'),
  ]);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write('iTXt', 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(nodeCrc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([frame.subarray(0, 33), head, data, crc, frame.subarray(33)]);
}

test('a solid 64x64 frame holds one color, and the size IHDR states', () => {
  const frame = solid(64, 64, BLACK);

  assert.deepEqual(pngSize(frame), { ok: true, width: 64, height: 64 });
  assert.deepEqual(pngColors(frame), { ok: true, colors: 1 });
  const read = pngRead(frame);
  assert.equal(read.ok, true);
  assert.equal(read.colors, 1);
  assert.equal(read.pixels.length, 64 * 64 * 3, 'the pixels are RGB triples, whatever the encoding was');
});

test('a two-color frame reads two colors, and its pixels are the ones it was built from', () => {
  const frame = twoColor(4, 2, BLACK, WHITE);

  assert.equal(pngColors(frame).colors, 2);
  const read = pngRead(frame);
  assert.deepEqual([...read.pixels.subarray(0, 3)], BLACK, 'the first row is the first color');
  assert.deepEqual([...read.pixels.subarray(12, 15)], WHITE, 'the second row is the second color');
});

test('a gradient holds as many colors as it has columns, which is more than two', () => {
  const colors = pngColors(gradient(8, 2)).colors;
  assert.ok(colors > 2, `a ramp is not a flat frame (read ${colors} colors)`);
  assert.equal(colors, 8);
});

test('an 8-bit palette frame reads the four entries it declares and uses', () => {
  const entries = [
    [16, 32, 48],
    [64, 80, 96],
    [112, 128, 144],
    [160, 176, 192],
  ];
  const frame = paletteFrame(8, 2, entries);

  assert.equal(pngColors(frame).colors, 4);
  const read = pngRead(frame);
  assert.deepEqual([...read.pixels.subarray(0, 3)], entries[0], 'a pixel is its entry, expanded');
  assert.deepEqual([...read.pixels.subarray(3, 6)], entries[1]);
});

test('each of the five row filters decodes to the same picture', () => {
  const rows = [
    Array.from({ length: 6 }, (_, x) => [x * 20, 255 - x, 128]),
    Array.from({ length: 6 }, () => WHITE),
    Array.from({ length: 6 }, (_, x) => [x, x, x]),
  ];
  const plain = pngRead(pngOf({ width: 6, height: 3, rows, filter: 0 }));
  assert.equal(plain.ok, true);

  for (const filter of [1, 2, 3, 4]) {
    const read = pngRead(pngOf({ width: 6, height: 3, rows, filter }));
    assert.equal(read.ok, true, `filter ${filter} was refused: ${read.reason}`);
    assert.deepEqual(read.pixels, plain.pixels, `filter ${filter} did not decode to the unfiltered picture`);
  }

  // A renderer picks a filter per row, so a frame that mixed them is the frame this reader meets.
  const mixed = pngRead(pngOf({ width: 6, height: 3, rows, filter: [0, 4, 1] }));
  assert.equal(mixed.ok, true, `a mixed frame was refused: ${mixed.reason}`);
  assert.deepEqual(mixed.pixels, plain.pixels);
});

test('a signature that is not a PNG is refused, and the reason says so', () => {
  const page = Buffer.from('<!doctype html><title>sign in</title>', 'utf8');

  const read = pngRead(page);
  assert.equal(read.ok, false);
  assert.match(read.reason, /not the PNG signature/);
  // The other two entry points answer with the same refusal rather than a second vocabulary.
  assert.equal(pngSize(page).reason, read.reason);
  assert.equal(pngColors(page).reason, read.reason);
});

test('a bit depth this reader does not read is refused rather than guessed at', () => {
  const frame = pngOf({ width: 2, height: 1, rows: [[BLACK, WHITE]], bitDepth: 16 });

  const read = pngRead(frame);
  assert.equal(read.ok, false);
  assert.match(read.reason, /16 bits per channel and only 8 is read/);
});

test('an interlaced frame is refused, because Adam7 is a layout this reader has not got', () => {
  const frame = pngOf({ width: 2, height: 1, rows: [[BLACK, WHITE]], interlace: 1 });

  assert.match(pngRead(frame).reason, /interlaced/);
});

test('a file that ends inside its IDAT is refused, and no byte is read past the end', () => {
  const whole = twoColor(4, 2, BLACK, WHITE);
  const short = whole.subarray(0, whole.length - 20);

  const read = pngRead(short);
  assert.equal(read.ok, false);
  assert.match(read.reason, /the file ends first/);
});

test('a pixel stream shorter than the size IHDR states is refused', () => {
  // Two rows of pixels under a header that promises three: a renderer killed mid-write leaves this.
  const frame = pngOf({ width: 4, height: 3, rows: [
    [BLACK, BLACK, BLACK, BLACK],
    [WHITE, WHITE, WHITE, WHITE],
  ] });

  const read = pngRead(frame);
  assert.equal(read.ok, false);
  assert.match(read.reason, /bytes of pixels inflated, and 4x3 needs \d+/);
});

test('a palette frame with no PLTE has no colors to name, and says that instead of guessing', () => {
  const frame = pngOf({ width: 2, height: 1, rows: [[0, 1]], colorType: 3 });

  assert.match(pngRead(frame).reason, /no PLTE/);
});

test('a truecolor frame with an alpha channel reads its color, and the alpha is not one', () => {
  // What a Windows encoder writes: 8 bits of red, green, blue and alpha, in that order.
  const frame = pngOf({
    width: 2,
    height: 1,
    rows: [[[255, 200, 40, 255], [255, 200, 40, 0]]],
    colorType: 6,
  });

  const read = pngRead(frame);
  assert.equal(read.ok, true, `an alpha frame was refused: ${read.reason}`);
  assert.deepEqual([...read.pixels.subarray(0, 3)], [255, 200, 40]);
  assert.deepEqual([...read.alpha], [255, 0], 'the two opacities are kept beside the one color');
  assert.equal(read.colors, 1, 'two opacities of one color are one color');
});

test('a filter byte above four is refused with the row it starts', () => {
  const frame = pngOf({ width: 2, height: 1, rows: [[BLACK, WHITE]], filter: 7 });

  assert.match(pngRead(frame).reason, /row 0 starts with filter 7/);
});

test('pngSize answers from IHDR, so a frame whose pixels are unreadable still names its size', () => {
  const whole = solid(4, 2, BLACK);
  // The signature and IHDR are 33 bytes; everything after is the IDAT this case cuts away.
  assert.deepEqual(pngSize(whole.subarray(0, 33)), { ok: true, width: 4, height: 2 });
  assert.match(pngRead(whole.subarray(0, 33)).reason, /ends before IEND/);
});

test('pngScale shrinks a frame by box means and keeps the colors that survive', () => {
  // Four columns of two colors over two rows: shrunk to 2x2, each target pixel is one column pair.
  const frame = pngOf({
    width: 4,
    height: 2,
    rows: [
      [BLACK, BLACK, WHITE, WHITE],
      [BLACK, BLACK, WHITE, WHITE],
    ],
  });

  const shrunk = pngScale(frame, 2);
  assert.equal(shrunk.ok, true, `a fair shrink was refused: ${shrunk.reason}`);
  assert.deepEqual({ w: shrunk.width, h: shrunk.height }, { w: 2, h: 2 });
  assert.equal(shrunk.colors, 2);
  assert.deepEqual([...shrunk.pixels.subarray(0, 3)], [0, 0, 0]);
  assert.deepEqual([...shrunk.pixels.subarray(3, 6)], [255, 255, 255]);
});

test('pngScale averages a block instead of sampling one pixel out of it', () => {
  // One white pixel in three black: a shrink to 1x1 must answer the block's mean, not either pole.
  const frame = pngOf({ width: 2, height: 2, rows: [[BLACK, WHITE], [BLACK, BLACK]] });
  const shrunk = pngScale(frame, 1);
  assert.equal(shrunk.ok, true);
  assert.equal(shrunk.colors, 1);
  const grey = shrunk.pixels[0];
  assert.equal(grey, shrunk.pixels[1], 'the mean must stay neutral');
  assert.equal(grey, shrunk.pixels[2]);
  assert.ok(grey >= 63 && grey <= 64, `the block answered ${grey}, not the mean of 63.75`);
});

test('pngScale refuses to enlarge, refuses a zero side, and answers refusals as values', () => {
  const frame = solid(8, 8, BLACK);

  const up = pngScale(frame, 16);
  assert.equal(up.ok, false);
  assert.match(up.reason, /16 is larger than the frame's 8x8/);

  const zero = pngScale(frame, 0);
  assert.equal(zero.ok, false);
  assert.match(zero.reason, /the target is 0/);

  const junk = pngScale(Buffer.from('no png here'), 2);
  assert.equal(junk.ok, false);
  assert.match(junk.reason, /not the PNG signature/);
});

test('pngWrite emits a truecolor-with-alpha frame that pngRead opens with the same color and alpha', () => {
  const pixels = Buffer.from([
    255, 0, 0, 255,
    0, 255, 0, 0,
    0, 0, 255, 128,
    255, 255, 255, 255,
  ]);
  const frame = pngWrite({ width: 2, height: 2, pixels });

  assert.equal(frame.ok, true, `a fair frame was refused: ${frame.reason}`);
  assert.deepEqual(pngSize(frame.bytes), { ok: true, width: 2, height: 2 });
  const read = pngRead(frame.bytes);
  assert.equal(read.ok, true, `the written frame was refused: ${read.reason}`);
  assert.deepEqual([...read.pixels.subarray(0, 3)], [255, 0, 0], 'the first pixel keeps its color');
  assert.deepEqual([...read.pixels.subarray(9, 12)], [255, 255, 255], 'the fourth pixel keeps its color');
  assert.deepEqual([...read.alpha], [255, 0, 128, 255], 'alpha survives the round trip');
  assert.equal(read.colors, 4);
});

test('pngWrite refuses a pixel buffer that is not width x height x 4, and a zero side', () => {
  const short = pngWrite({ width: 2, height: 2, pixels: Buffer.alloc(12) });
  assert.equal(short.ok, false);
  assert.match(short.reason, /12 RGBA bytes were given, and 2x2 needs 16/);

  const empty = pngWrite({ width: 0, height: 2, pixels: Buffer.alloc(0) });
  assert.equal(empty.ok, false);
  assert.match(empty.reason, /both sides are whole numbers at least 1/);

  const text = pngWrite({ width: 1, height: 1, pixels: 'rgba' });
  assert.equal(text.ok, false);
  assert.match(text.reason, /not bytes this writer walks/);
});

test('pngText inserts a tEXt chunk after IHDR that pngTexts reads back beside the same pixels', () => {
  const frame = twoColor(4, 2, BLACK, WHITE);
  const written = pngText(frame, { calotype: '{"version":1,"seed":42}' });

  assert.equal(written.ok, true, `a fair frame was refused: ${written.reason}`);
  assert.notDeepEqual(written.bytes, frame);
  // Signature is 8 bytes and IHDR ends 25 bytes later, so the new chunk's type starts at byte 37.
  assert.equal(written.bytes.subarray(37, 41).toString('latin1'), 'tEXt', 'the chunk follows IHDR');
  assert.deepEqual(pngTexts(written.bytes), {
    ok: true,
    texts: [{ keyword: 'calotype', text: '{"version":1,"seed":42}' }],
  });
  assert.deepEqual(pngRead(written.bytes).pixels, pngRead(frame).pixels, 'the pixels did not move');

  const accented = pngText(frame, { calotype: 'caf\u00e9' });
  assert.equal(accented.ok, true, `Latin-1 text was refused: ${accented.reason}`);
  assert.equal(pngTexts(accented.bytes).texts[0].text, 'caf\u00e9');
});

test('pngText replaces a keyword it already carries and leaves the other chunks alone', () => {
  const once = pngText(twoColor(4, 2, BLACK, WHITE), { calotype: 'one', Software: 'calotype' });
  assert.equal(once.ok, true, `a fair frame was refused: ${once.reason}`);
  const twice = pngText(once.bytes, { calotype: 'two' });
  assert.equal(twice.ok, true, `a second write was refused: ${twice.reason}`);

  assert.deepEqual(pngTexts(twice.bytes).texts, [
    { keyword: 'calotype', text: 'two' },
    { keyword: 'Software', text: 'calotype' },
  ]);
});

test('non-Latin-1 text is written as UTF-8 iTXt and reads back unchanged', () => {
  const frame = twoColor(4, 2, BLACK, WHITE);
  const prompt = 'caf\u00e9 \u2014 \u96ea\u666f \ud83d\udcf7';
  const written = pngText(frame, { calotype: prompt });

  assert.equal(written.ok, true, `UTF-8 text was refused: ${written.reason}`);
  assert.equal(written.bytes.subarray(37, 41).toString('latin1'), 'iTXt', 'the wide payload follows IHDR as iTXt');
  assert.deepEqual(pngTexts(written.bytes).texts, [{ keyword: 'calotype', text: prompt }]);
  assert.deepEqual(pngRead(written.bytes).pixels, pngRead(frame).pixels, 'the pixels did not move');
});

test('an iTXt entry carries a language tag and translated keyword, and a rewrite replaces the other chunk type', () => {
  const frame = twoColor(4, 2, BLACK, WHITE);
  const tagged = pngText(frame, { Title: { text: '\u96ea', language: 'ja', translated: 'Snow' } });
  assert.equal(tagged.ok, true, `a tagged entry was refused: ${tagged.reason}`);
  assert.equal(tagged.bytes.subarray(37, 41).toString('latin1'), 'iTXt');
  assert.deepEqual(pngTexts(tagged.bytes).texts, [
    { keyword: 'Title', text: '\u96ea', language: 'ja', translated: 'Snow' },
  ]);

  const replaced = pngText(tagged.bytes, { Title: 'Snow' });
  assert.equal(replaced.ok, true, `the rewrite was refused: ${replaced.reason}`);
  assert.equal(replaced.bytes.subarray(37, 41).toString('latin1'), 'tEXt', 'a Latin-1 rewrite is tEXt');
  assert.deepEqual(pngTexts(replaced.bytes).texts, [{ keyword: 'Title', text: 'Snow' }]);
});

test('an iTXt chunk with the zlib flag reads its text back, and a bad method is refused', () => {
  const compressed = itxtFixture(solid(2, 2, BLACK), 'calotype', 'caf\u00e9 \u2014 compressed');
  assert.deepEqual(pngTexts(compressed).texts, [{ keyword: 'calotype', text: 'caf\u00e9 \u2014 compressed' }]);

  const bad = itxtFixture(solid(2, 2, BLACK), 'calotype', 'x', { method: 1 });
  assert.equal(pngTexts(bad).ok, false);
  assert.match(pngTexts(bad).reason, /compression method 1/);
});

test('pngText and pngTexts refuse malformed keywords, text and bytes as values', () => {
  const frame = solid(2, 2, BLACK);
  for (const keyword of ['', ' leading', 'trailing ', 'two  spaces', 'x'.repeat(80), 'caf\u0101']) {
    const bad = pngText(frame, { [keyword]: 'x' });
    assert.equal(bad.ok, false, `keyword ${JSON.stringify(keyword)} was accepted`);
    assert.match(bad.reason, /keyword/);
  }
  const nul = pngText(frame, { calotype: 'a\0b' });
  assert.equal(nul.ok, false);
  assert.match(nul.reason, /UTF-8 without a null/);
  assert.equal(pngText(frame, { calotype: 1 }).ok, false);
  assert.equal(pngText(frame, { calotype: { text: 'x', language: 'not a tag' } }).ok, false);
  assert.equal(pngText(frame, {}).ok, false);
  assert.equal(pngText(frame, null).ok, false);

  const notPng = Buffer.from('not a png at all');
  assert.match(pngText(notPng, { calotype: 'x' }).reason, /not the PNG signature/);
  assert.match(pngTexts(notPng).reason, /not the PNG signature/);
  const cut = Buffer.concat([PNG_MAGIC, Buffer.from('x')]);
  assert.match(pngText(cut, { calotype: 'x' }).reason, /ends inside a chunk header/);
});


