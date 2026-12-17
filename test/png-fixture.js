// A PNG writer for the suite only. `src/png.js` reads frames, so the tests need frames to read, and a
// renderer on a card is not something a unit test may wait for: every fixture below is built in memory
// from its pixels.
//
// The bytes are a real PNG - signature, IHDR, optional PLTE, one IDAT, IEND, and a CRC32 per chunk - so a
// fixture can be opened by any reader and not only by this tree's, and a frame that is refused is
// refused for the reason its name says rather than because the fixture was malformed.
//
// `filter` takes one number for every row or an array with one per row, and the encoder applies it the
// way the spec defines it, so the reader's five branches each have a frame that only they can decode.

import { deflateSync } from 'node:zlib';

import { PNG_MAGIC } from '../src/shots.js';

/** The CRC32 table every PNG chunk carries, built once from the polynomial the spec names. */
const TABLE = new Int32Array(256);
for (let n = 0; n < 256; n += 1) {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  TABLE[n] = value;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** One chunk: length, type, data, and the CRC the type and data have together. */
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function paeth(left, up, corner) {
  const at = left + up - corner;
  const toLeft = Math.abs(at - left);
  const toUp = Math.abs(at - up);
  const toCorner = Math.abs(at - corner);
  if (toLeft <= toUp && toLeft <= toCorner) return left;
  return toUp <= toCorner ? up : corner;
}

/** One row filtered the way the spec says, from the plain bytes above it: the reader's inverse. */
function encodeRow(plain, at, stride, prior, bpp, filter) {
  const out = Buffer.alloc(stride + 1);
  out[0] = filter;
  for (let x = 0; x < stride; x += 1) {
    const left = x >= bpp ? plain[at + x - bpp] : 0;
    const up = prior >= 0 ? plain[prior + x] : 0;
    const corner = prior >= 0 && x >= bpp ? plain[prior + x - bpp] : 0;
    let predictor = 0;
    if (filter === 1) predictor = left;
    else if (filter === 2) predictor = up;
    else if (filter === 3) predictor = (left + up) >> 1;
    else if (filter === 4) predictor = paeth(left, up, corner);
    out[x + 1] = (plain[at + x] - predictor) & 0xff;
  }
  return out;
}

/**
 * One frame from its pixels: `rows` is one array per row of `[r, g, b]` triples, or of palette indices
 * when `colorType` is 3. `truncate` cuts bytes off the end, which is how the reader's "the file ends
 * first" refusal gets a file to refuse. A `bitDepth` or `interlace` the reader does not handle is
 * written as asked rather than refused here: the fixture's job is to produce the frame.
 */
export function pngOf({
  width,
  height,
  rows,
  colorType = 2,
  bitDepth = 8,
  interlace = 0,
  filter = 0,
  palette = [],
  truncate = 0,
}) {
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = width * channels;
  const plain = Buffer.alloc(stride * height);
  rows.forEach((row, y) => {
    row.forEach((pixel, x) => {
      const at = y * stride + x * channels;
      if (channels === 1) {
        plain[at] = pixel;
        return;
      }
      plain[at] = pixel[0];
      plain[at + 1] = pixel[1];
      plain[at + 2] = pixel[2];
      if (channels === 4) plain[at + 3] = pixel.length > 3 ? pixel[3] : 255;
    });
  });

  const per = Array.isArray(filter) ? filter : rows.map(() => filter);
  const raw = Buffer.concat(rows.map((_, y) => encodeRow(plain, y * stride, stride, y > 0 ? (y - 1) * stride : -1, channels, per[y])));

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[12] = interlace;

  const parts = [PNG_MAGIC, chunk('IHDR', ihdr)];
  if (palette.length > 0) parts.push(chunk('PLTE', Buffer.from(palette.flat())));
  parts.push(chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)));

  const whole = Buffer.concat(parts);
  return truncate > 0 ? whole.subarray(0, whole.length - truncate) : whole;
}

/** One color in every pixel: the frame a dead key field and a flat matte both produce. */
export function solid(width, height, color) {
  const row = Array.from({ length: width }, () => color);
  return pngOf({ width, height, rows: Array.from({ length: height }, () => row) });
}

/** Two colors split by row, which is the simplest frame that is not flat. */
export function twoColor(width, height, first, second) {
  const rows = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, () => (y < height / 2 ? first : second)),
  );
  return pngOf({ width, height, rows });
}

/** A horizontal ramp, so the frame holds as many colors as it has columns. */
export function gradient(width, height) {
  const rows = Array.from({ length: height }, () =>
    Array.from({ length: width }, (_, x) => [x & 0xff, 0, 255 - (x & 0xff)]),
  );
  return pngOf({ width, height, rows });
}

/** A palette frame that uses every entry it declares, so the count is the palette the caller handed in. */
export function paletteFrame(width, height, entries) {
  const rows = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => (x + y) % entries.length),
  );
  return pngOf({ width, height, rows, colorType: 3, palette: entries });
}

