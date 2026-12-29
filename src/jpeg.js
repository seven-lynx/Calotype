// The JPEG reader the duck engine needs, because a hosted route answers JPEG and this tree writes
// PNG: icon and brand work takes a PNG, and the only way to make one from a JPEG without a runtime
// dependency is to decode it here.
//
// What this covers is the interchange format a service emits: baseline sequential Huffman DCT,
// 8-bit precision, one or three components, any sampling factors, restart intervals. What it does
// not cover is refused by name rather than guessed at - progressive scans, lossless and arithmetic
// coding, twelve-bit precision, and four-component CMYK/YCCK - because each is a different decoder
// and a wrong guess is a picture with the wrong colours that nothing downstream can notice.
//
// A JPEG is lossy. The PNG written from one is lossless about bytes that had already lost colour,
// so the caller records where it came from; this module decodes and says nothing about provenance.

/** The zigzag order a block's coefficients arrive in, as positions in the 8x8 natural order. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

/** An image larger than this is not a picture this reader holds in memory beside its planes. */
const MAX_PIXELS = 4096 * 4096;

/** The cosine table a separable 8-point inverse DCT reads, with the DC term already halved. */
const COS = (() => {
  const table = new Float64Array(64);
  for (let x = 0; x < 8; x += 1) {
    for (let u = 0; u < 8; u += 1) {
      table[x * 8 + u] = Math.cos(((2 * x + 1) * u * Math.PI) / 16) * (u === 0 ? Math.SQRT1_2 : 1);
    }
  }
  return table;
})();

const refuse = (reason) => ({ ok: false, reason });

/** The two dimensions in the frame header, without decoding a pixel. */
export function jpegSize(bytes) {
  const frame = parseFrame(bytes);
  if (frame.ok !== true) return frame;
  return { ok: true, width: frame.width, height: frame.height };
}

/**
 * The whole frame as RGBA bytes, row order, alpha 255. The colour conversion is the JFIF one
 * (YCbCr), unless the frame names its components RGB or carries an Adobe APP14 transform of 0.
 */
export function jpegDecode(bytes) {
  const parsed = parseFrame(bytes);
  if (parsed.ok !== true) return parsed;
  return decodeFrame(bytes, parsed);
}

/**
 * The markers before the first scan: the frame, the quantisation tables, the Huffman tables, the
 * restart interval, and the three facts a colour conversion needs. Nothing is decoded here, so a
 * refused frame costs a walk and not a megabyte of planes.
 */
function parseFrame(bytes) {
  if (!ArrayBuffer.isView(bytes)) return refuse('the JPEG is not a buffer of bytes');
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return refuse('the bytes do not start with the JPEG signature FF D8');
  const quant = new Map();
  const huffman = new Map();
  let frame = null;
  let restart = 0;
  let adobeTransform = null;
  let at = 2;
  while (at + 1 < data.length) {
    if (data[at] !== 0xff) return refuse(`byte ${at} is not a marker's FF`);
    let marker = data[at + 1];
    while (marker === 0xff) {
      at += 1;
      marker = data[at + 1];
    }
    at += 2;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break;
    if (at + 1 >= data.length) return refuse('a marker ends the file before its length');
    const length = data.readUInt16BE(at);
    if (length < 2 || at + length > data.length) return refuse(`a marker at ${at} carries length ${length}, past the end of ${data.length} bytes`);
    const body = data.subarray(at + 2, at + length);
    at += length;

    if (marker === 0xc0 || marker === 0xc1) {
      frame = readFrame(body, marker);
      if (frame.ok !== true) return frame;
      continue;
    }
    if (marker === 0xc2) return refuse('progressive JPEG (SOF2) is not decoded here');
    if (marker === 0xc3 || marker === 0xc5 || marker === 0xc6 || marker === 0xc7) return refuse(`lossless JPEG (SOF${marker - 0xc0}) is not decoded here`);
    if (marker === 0xc9 || marker === 0xca || marker === 0xcb) return refuse(`arithmetic-coded JPEG (SOF${marker - 0xc0}) is not decoded here`);
    if (marker === 0xcd || marker === 0xce || marker === 0xcf) return refuse(`a differential JPEG frame (SOF${marker - 0xc0}) is not decoded here`);
    if (marker === 0xdb) {
      const read = readQuant(body, quant);
      if (read !== null) return read;
      continue;
    }
    if (marker === 0xc4) {
      const read = readHuffman(body, huffman);
      if (read !== null) return read;
      continue;
    }
    if (marker === 0xdd) {
      if (body.length < 2) return refuse('a restart interval marker carries no interval');
      restart = body.readUInt16BE(0);
      continue;
    }
    if (marker === 0xee && body.length >= 12 && body.subarray(0, 5).toString('latin1') === 'Adobe') {
      // The transform byte says whether three components are YCbCr (1) or RGB (0).
      adobeTransform = body[11];
      continue;
    }
    if (marker === 0xda) {
      const scan = readScan(body, frame, huffman, quant);
      if (scan.ok !== true) return scan;
      return { ...frame, quant, restart, adobeTransform, scan, scanStart: at };
    }
    // APPn, COM, DNL, DHP, EXP and anything unknown: the length was read, so the walk moves on.
  }
  return refuse('the file holds no scan (SOS), so there are no pixels');
}

function readFrame(body, marker) {
  if (body.length < 6) return refuse('the frame header is shorter than its own fields');
  const precision = body[0];
  if (precision !== 8) return refuse(`${precision}-bit samples are not decoded here, and only 8-bit is defined for this reader`);
  const height = body.readUInt16BE(1);
  const width = body.readUInt16BE(3);
  if (width < 1 || height < 1) return refuse(`the frame is ${width}x${height}, and a side of zero is not an image`);
  if (width * height > MAX_PIXELS) return refuse(`the frame is ${width}x${height}, larger than ${MAX_PIXELS} pixels`);
  const count = body[5];
  if (count !== 1 && count !== 3) return refuse(`${count} components is not a picture this reader decodes (one grey or three colour)`);
  if (body.length < 6 + count * 3) return refuse('the frame header ends before its component table');
  const components = [];
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 3;
    const id = body[at];
    const sampling = body[at + 1];
    const h = sampling >> 4;
    const v = sampling & 15;
    if (h < 1 || h > 4 || v < 1 || v > 4) return refuse(`component ${id} samples ${h}x${v}, and a JPEG factor is 1 to 4`);
    components.push({ index, id, h, v, quant: body[at + 2] });
  }
  const hmax = Math.max(...components.map((component) => component.h));
  const vmax = Math.max(...components.map((component) => component.v));
  if (count === 1 && (hmax !== 1 || vmax !== 1)) {
    return refuse(`a grey frame declares sampling ${hmax}x${vmax}, which nothing emits`);
  }
  return { ok: true, marker, width, height, components, hmax, vmax };
}

function readQuant(body, quant) {
  let at = 0;
  while (at < body.length) {
    const spec = body[at];
    at += 1;
    const precision = spec >> 4;
    const id = spec & 15;
    if (precision !== 0 && precision !== 1) return refuse(`a quantisation table declares precision ${precision}, and only 8- or 16-bit is defined`);
    const size = precision === 0 ? 64 : 128;
    if (at + size > body.length) return refuse('a quantisation table ends before its 64 values');
    const table = new Uint16Array(64);
    for (let k = 0; k < 64; k += 1) table[k] = precision === 0 ? body[at + k] : body.readUInt16BE(at + k * 2);
    quant.set(id, table);
    at += size;
  }
  return null;
}

function readHuffman(body, huffman) {
  let at = 0;
  while (at < body.length) {
    const spec = body[at];
    at += 1;
    const tableClass = spec >> 4;
    const id = spec & 15;
    if (tableClass > 1) return refuse(`a Huffman table declares class ${tableClass}, and only DC (0) and AC (1) are defined`);
    if (at + 16 > body.length) return refuse('a Huffman table ends before its 16 counts');
    const counts = Array.from(body.subarray(at, at + 16));
    at += 16;
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total === 0 || total > 256) return refuse(`a Huffman table holds ${total} symbols, and a table is 1 to 256`);
    if (at + total > body.length) return refuse('a Huffman table ends before its symbols');
    const values = Array.from(body.subarray(at, at + total));
    at += total;
    huffman.set(`${tableClass}:${id}`, buildHuffman(counts, values));
  }
  return null;
}

/** The canonical code table ITU T.81 F.2.2.3 builds, as the three arrays a decode walks. */
function buildHuffman(counts, values) {
  const maxcode = new Int32Array(17).fill(-1);
  const mincode = new Int32Array(17);
  const valptr = new Int32Array(17);
  let code = 0;
  let index = 0;
  for (let length = 1; length <= 16; length += 1) {
    const count = counts[length - 1];
    mincode[length] = code;
    if (count > 0) maxcode[length] = code + count - 1;
    valptr[length] = index;
    code += count;
    index += count;
    code <<= 1;
  }
  return { values, mincode, maxcode, valptr };
}

/** The scan header, and the tables each component decodes with, keyed by the frame's component. */
function readScan(body, frame, huffman, quant) {
  if (frame === null) return refuse('the scan arrives before any frame header, so there is nothing to fill');
  if (body.length < 1) return refuse('the scan header is empty');
  const count = body[0];
  if (count < 1 || count > frame.components.length) {
    return refuse(`the scan names ${count} components, and the frame carries ${frame.components.length}`);
  }
  if (body.length < 1 + count * 2 + 3) return refuse('the scan header ends before its component selectors');
  const byId = new Map(frame.components.map((component) => [component.id, component]));
  let at = 1;
  for (let index = 0; index < count; index += 1) {
    const id = body[at];
    const tables = body[at + 1];
    at += 2;
    const component = byId.get(id);
    if (component === undefined) return refuse(`the scan names component ${id}, and the frame does not carry it`);
    const dc = huffman.get(`0:${tables >> 4}`);
    const ac = huffman.get(`1:${tables & 15}`);
    if (dc === undefined || ac === undefined) return refuse(`component ${id} names a Huffman table the file does not define`);
    const table = quant.get(component.quant);
    if (table === undefined) return refuse(`component ${id} names quantisation table ${component.quant}, and the file does not define it`);
    component.dc = dc;
    component.ac = ac;
    component.table = table;
  }
  const spectral = body[at];
  const end = body[at + 1];
  const successive = body[at + 2];
  if (spectral !== 0 || end !== 63 || successive !== 0) {
    return refuse('a scan with spectral selection or successive approximation is progressive, and is not decoded here');
  }
  return { ok: true };
}

/**
 * The entropy-coded bytes, de-stuffed and split at restart markers. A marker other than RSTn ends
 * the scan; every 0xFF 0x00 pair is one data byte 0xFF, and RSTn is a segment boundary because each
 * one resets the DC predictors.
 */
function splitScan(data, start) {
  const segments = [];
  let current = [];
  let at = start;
  while (at < data.length) {
    const byte = data[at];
    if (byte !== 0xff) {
      current.push(byte);
      at += 1;
      continue;
    }
    const next = at + 1 < data.length ? data[at + 1] : 0;
    if (next === 0x00) {
      current.push(0xff);
      at += 2;
      continue;
    }
    if (next >= 0xd0 && next <= 0xd7) {
      segments.push(Buffer.from(current));
      current = [];
      at += 2;
      continue;
    }
    break;
  }
  segments.push(Buffer.from(current));
  return segments;
}

/** One bit reader per restart segment: past the last byte it answers zero padding, never a throw. */
function makeReader(segments) {
  let segment = 0;
  let at = 0;
  let buffer = 0;
  let bits = 0;
  let overrun = false;

  function nextByte() {
    if (segment >= segments.length) {
      overrun = true;
      return 0;
    }
    const current = segments[segment];
    if (at >= current.length) {
      segment += 1;
      at = 0;
      return nextByte();
    }
    const byte = current[at];
    at += 1;
    return byte;
  }

  return {
    bit() {
      if (bits === 0) {
        buffer = nextByte();
        bits = 8;
      }
      bits -= 1;
      return (buffer >> bits) & 1;
    },
    receive(count) {
      let value = 0;
      for (let index = 0; index < count; index += 1) value = (value << 1) | this.bit();
      return value;
    },
    /** The bit's value sign-extended, the way T.81 F.2.2.1 defines a coefficient's magnitude. */
    extend(count) {
      const value = this.receive(count);
      return value < 1 << (count - 1) ? value - (1 << count) + 1 : value;
    },
    restart() {
      buffer = 0;
      bits = 0;
      segment += 1;
      at = 0;
    },
    get overrun() {
      return overrun;
    },
  };
}

function decodeSymbol(reader, table) {
  let code = reader.bit();
  for (let length = 1; length <= 16; length += 1) {
    if (code <= table.maxcode[length]) {
      const index = table.valptr[length] + code - table.mincode[length];
      if (index < 0 || index >= table.values.length) return -1;
      return table.values[index];
    }
    code = (code << 1) | reader.bit();
  }
  return -1;
}

/** One 8x8 block: DC predictor, then the run/size AC pairs, dequantised into natural order. */
function decodeBlock(reader, component, predictor) {
  const block = new Float64Array(64);
  const dcSize = decodeSymbol(reader, component.dc);
  if (dcSize < 0 || dcSize > 16) return null;
  let dc = predictor.value;
  if (dcSize > 0) {
    const difference = reader.extend(dcSize);
    dc += difference;
  }
  predictor.value = dc;
  block[0] = dc * component.table[0];
  let k = 1;
  while (k < 64) {
    const symbol = decodeSymbol(reader, component.ac);
    if (symbol < 0) return null;
    const size = symbol & 15;
    const run = symbol >> 4;
    if (size === 0) {
      if (run !== 15) break;
      k += 16;
      continue;
    }
    k += run;
    if (k > 63) return null;
    block[ZIGZAG[k]] = reader.extend(size) * component.table[k];
    k += 1;
  }
  return block;
}

/** The inverse DCT of one block, clamped to 0..255 and offset by 128, in natural order. */
function inverseDct(block, out, offset, stride) {
  const middle = new Float64Array(64);
  for (let v = 0; v < 8; v += 1) {
    for (let x = 0; x < 8; x += 1) {
      let sum = 0;
      for (let u = 0; u < 8; u += 1) sum += block[v * 8 + u] * COS[x * 8 + u];
      middle[v * 8 + x] = sum;
    }
  }
  for (let x = 0; x < 8; x += 1) {
    for (let y = 0; y < 8; y += 1) {
      let sum = 0;
      for (let v = 0; v < 8; v += 1) sum += middle[v * 8 + x] * COS[y * 8 + v];
      const value = Math.round(sum / 4) + 128;
      out[offset + y * stride + x] = value < 0 ? 0 : value > 255 ? 255 : value;
    }
  }
}

function decodeFrame(data, frame) {
  const { width, height, components, hmax, vmax } = frame;
  const segments = splitScan(data, frame.scanStart);
  const reader = makeReader(segments);
  const mcuColumns = Math.ceil(width / (8 * hmax));
  const mcuRows = Math.ceil(height / (8 * vmax));
  for (const component of components) {
    component.stride = mcuColumns * component.h * 8;
    component.plane = Buffer.alloc(component.stride * mcuRows * component.v * 8, 128);
    component.predictor = { value: 0 };
  }
  const interval = frame.restart;
  let sinceRestart = 0;
  const block = new Float64Array(64);
  for (let row = 0; row < mcuRows; row += 1) {
    for (let column = 0; column < mcuColumns; column += 1) {
      if (interval > 0 && sinceRestart === interval) {
        for (const component of components) component.predictor.value = 0;
        reader.restart();
        sinceRestart = 0;
      }
      for (const component of components) {
        for (let v = 0; v < component.v; v += 1) {
          for (let h = 0; h < component.h; h += 1) {
            const decoded = decodeBlock(reader, component, component.predictor);
            if (decoded === null) {
              return refuse(`the entropy data does not decode at MCU ${row * mcuColumns + column}`);
            }
            block.set(decoded);
            const x = (column * component.h + h) * 8;
            const y = (row * component.v + v) * 8;
            inverseDct(block, component.plane, y * component.stride + x, component.stride);
          }
        }
      }
      sinceRestart += 1;
    }
  }
  if (reader.overrun) {
    // Zero padding is legitimate in the last byte of a scan; a whole segment past the end is not.
    return refuse('the entropy data ends before the frame is filled');
  }

  const rgba = Buffer.alloc(width * height * 4);
  const gray = components.length === 1;
  const ids = components.map((component) => component.id);
  const rgbById = !gray && ids.length === 3 && ids.join(',') === '82,71,66';
  const rgb = rgbById || (frame.adobeTransform === 0 && !gray);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const samples = components.map((component) => {
        const sx = Math.floor((x * component.h) / hmax);
        const sy = Math.floor((y * component.v) / vmax);
        return component.plane[sy * component.stride + sx];
      });
      let red;
      let green;
      let blue;
      if (gray) {
        red = samples[0];
        green = samples[0];
        blue = samples[0];
      } else if (rgb) {
        [red, green, blue] = samples;
      } else {
        const [luma, cb, cr] = samples;
        const blueDifference = cb - 128;
        const redDifference = cr - 128;
        red = luma + 1.402 * redDifference;
        green = luma - 0.344136 * blueDifference - 0.714136 * redDifference;
        blue = luma + 1.772 * blueDifference;
      }
      const at = (y * width + x) * 4;
      rgba[at] = clamp8(red);
      rgba[at + 1] = clamp8(green);
      rgba[at + 2] = clamp8(blue);
      rgba[at + 3] = 255;
    }
  }
  return { ok: true, width, height, pixels: rgba, components: components.length, subsampling: `${hmax}x${vmax}` };
}

function clamp8(value) {
  const rounded = Math.round(value);
  return rounded < 0 ? 0 : rounded > 255 ? 255 : rounded;
}
