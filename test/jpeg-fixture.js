// A minimal baseline JPEG, written byte by byte, so the decoder's test needs no image file and no
// encoder dependency. Constant 8x8 blocks, quantisation all ones, a Huffman table of twelve DC sizes
// and one AC symbol: the smallest stream that still walks every stage - marker parse, Huffman
// decode, dequantise, inverse DCT, chroma upsampling (in the 4:2:0 fixture), colour conversion.
//
// A constant block is the one picture whose DCT has a single coefficient, so the decoded sample is
// the value that was written and an assertion can be exact. This is a fixture, not an encoder: it
// writes squares of one colour, and nothing else.

function marker(code, body) {
  return Buffer.concat([Buffer.from([0xff, code, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
}

/** MSB-first bit writer that stuffs a zero after every 0xFF and pads the tail with ones. */
function bitWriter() {
  const out = [];
  let value = 0;
  let count = 0;
  function push(byte) {
    out.push(byte);
    if (byte === 0xff) out.push(0x00);
  }
  return {
    bits(bits, length) {
      for (let index = length - 1; index >= 0; index -= 1) {
        value = (value << 1) | ((bits >> index) & 1);
        count += 1;
        if (count === 8) {
          push(value & 0xff);
          value = 0;
          count = 0;
        }
      }
    },
    finish() {
      while (count !== 0) this.bits(1, 1);
      return Buffer.from(out);
    },
  };
}

/** The category and the bits a DC difference of `value` is written as (T.81 F.1.2.3). */
export function magnitude(value) {
  if (value === 0) return { size: 0, bits: 0 };
  const size = Math.floor(Math.log2(Math.abs(value))) + 1;
  const bits = value > 0 ? value : value + (1 << size) - 1;
  return { size, bits };
}

const DC_COUNTS = [0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const DC_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_COUNTS = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const AC_VALUES = [0x00];

function tables() {
  return Buffer.concat([
    marker(0xdb, Buffer.from([0x00, ...new Array(64).fill(1)])),
    marker(0xc4, Buffer.from([0x00, ...DC_COUNTS, ...DC_VALUES])),
    marker(0xc4, Buffer.from([0x10, ...AC_COUNTS, ...AC_VALUES])),
  ]);
}

function frame(width, height, components) {
  const body = [8, height >> 8, height & 0xff, width >> 8, width & 0xff, components.length];
  for (const [id, sampling] of components) body.push(id, sampling, 0x00);
  return marker(0xc0, Buffer.from(body));
}

/**
 * One constant block: the DC size code is the symbol's own value because the table's twelve sizes
 * are all four bits long, and the single AC symbol (end of block) is code 0. `diff` is what the
 * predictor has to move by, so a second block of the same value writes size 0.
 */
function putBlock(scan, diff) {
  const encoded = magnitude(diff);
  scan.bits(encoded.size, 4);
  if (encoded.size > 0) scan.bits(encoded.bits, encoded.size);
  scan.bits(0, 1);
}

/** Three components at 4:4:4, one block each: an 8x8 frame of one colour. */
export function jpegFixture({ y = 76, cb = 85, cr = 255 } = {}) {
  const scan = bitWriter();
  for (const value of [y, cb, cr]) putBlock(scan, 8 * (value - 128));
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    marker(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0])),
    tables(),
    frame(8, 8, [
      [1, 0x11],
      [2, 0x11],
      [3, 0x11],
    ]),
    marker(0xda, Buffer.from([3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 63, 0])),
    scan.finish(),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/**
 * Three components at 4:2:0: a 16x16 frame, four luma blocks and one block for each chroma plane,
 * so the upsample path and the block placement inside one MCU are the ones under test.
 */
export function jpeg420Fixture({ y = 76, cb = 85, cr = 255 } = {}) {
  const scan = bitWriter();
  const luma = 8 * (y - 128);
  for (let block = 0; block < 4; block += 1) putBlock(scan, block === 0 ? luma : 0);
  putBlock(scan, 8 * (cb - 128));
  putBlock(scan, 8 * (cr - 128));
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    tables(),
    frame(16, 16, [
      [1, 0x22],
      [2, 0x11],
      [3, 0x11],
    ]),
    marker(0xda, Buffer.from([3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 63, 0])),
    scan.finish(),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** One 8x8 frame of a single grey component. */
export function grayFixture(value = 128) {
  const scan = bitWriter();
  putBlock(scan, 8 * (value - 128));
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    tables(),
    frame(8, 8, [[1, 0x11]]),
    marker(0xda, Buffer.from([1, 1, 0x00, 0, 63, 0])),
    scan.finish(),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** The same bytes with a progressive frame marker, which is a decoder this tree does not have. */
export function progressiveFixture() {
  const bytes = Buffer.from(jpegFixture());
  const at = bytes.indexOf(Buffer.from([0xff, 0xc0]));
  bytes[at + 1] = 0xc2;
  return bytes;
}

/** What a YCbCr triple becomes, by the same formula the decoder uses, for the test to compare. */
export function rgbOf({ y, cb, cr }) {
  const blue = cb - 128;
  const red = cr - 128;
  return [
    Math.round(y + 1.402 * red),
    Math.round(y - 0.344136 * blue - 0.714136 * red),
    Math.round(y + 1.772 * blue),
  ].map((value) => Math.max(0, Math.min(255, value)));
}
