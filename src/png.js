// A PNG reader and writer of this tree's own, on `node:zlib` and nothing else: the eight-byte
// signature, the chunk walk, IHDR, the concatenated IDAT, `inflateSync`, then the five row filters.
// The writer is the narrow half: RGBA bytes in, one truecolor-with-alpha frame out, filter 0 and a
// CRC32 per chunk, because a matte has alpha to put back and no reason to invent an encoder. Plus
// the text pass: one chunk editor that puts a render's own facts after IHDR, before the hash a run
// records, and reads them back, so a copied picture carries its seed, profile and prompt. A payload
// that fits Latin-1 is a tEXt chunk; anything wider is UTF-8 in an iTXt chunk, with the language tag
// and translated keyword fields the spec defines and an optional zlib payload on read.
//
// The tree's only contact with the format was the eight bytes `shots.js` compares at the door, and the
// questions a rendered frame has to answer are three: how large it is, how many distinct colors it
// holds, and whether it varies at all. A red key field and a flat matte both pass a hash check, which is
// what #20 found by eye.
//
// Every refusal is a value - `{ ok: false, reason }` - and never a throw, because a verb that cannot
// read one image prints a `skip` and goes on to the next: a frame this module does not understand is a
// sentence on the screen and not a stack trace in the middle of an edition.
//
// What it reads is the subset a renderer writes: truecolor (2), palette (3) or truecolor with an alpha
// channel (6), at 8 bits per channel and not interlaced. The color is what a person sees and alpha is
// kept beside it in its own buffer, because a matte needs both; a CRC32 is never checked on read,
// because nothing here decides anything by one and a fixture would then have to satisfy a check no
// verb reads. The writer computes the CRC32 a real PNG carries.

import { deflateSync, inflateSync } from 'node:zlib';

/** The first eight bytes of every PNG, spelled here because this module owns the format. */
export const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The signature, spelled once: `shots.js` compares these same eight bytes before it writes a file. */
const SIGNATURE = PNG_MAGIC;

/** IHDR is exactly 13 bytes: two dimensions and five one-byte fields. */
const IHDR_BYTES = 13;

/** The largest frame this reader inflates, so a header cannot ask for a gigabyte of pixels. */
const MAX_PIXELS = 4096 * 4096;

/** The bytes per pixel of a frame, which is also the offset a filter reaches back by. */
function channelsOf(color) {
  if (color === 3) return 1;
  return color === 6 ? 4 : 3;
}

/** Every refusal has this shape, so a caller prints the reason and moves to the next image. */
const refuse = (reason) => ({ ok: false, reason });

/** The CRC32 table every PNG chunk carries, built once from the polynomial the spec names. */
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n += 1) {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  CRC_TABLE[n] = value;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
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

/** The PNG predictor, written out because the spec's own `p` is a number and not a picture. */
function paeth(left, up, corner) {
  const at = left + up - corner;
  const toLeft = Math.abs(at - left);
  const toUp = Math.abs(at - up);
  const toCorner = Math.abs(at - corner);
  if (toLeft <= toUp && toLeft <= toCorner) return left;
  return toUp <= toCorner ? up : corner;
}

/**
 * One chunk at `offset`: its type, its data, and where the next one starts. The length is read before
 * the data is sliced, so a length that runs past the end of the file is a refusal and not a `RangeError`
 * thrown from `subarray` in the middle of an edition.
 */
function chunkAt(bytes, offset) {
  if (offset + 8 > bytes.length) return refuse(`the file ends inside a chunk header at byte ${offset}`);
  const length = bytes.readUInt32BE(offset);
  const type = bytes.subarray(offset + 4, offset + 8).toString('latin1');
  const start = offset + 8;
  const end = start + length;
  if (end + 4 > bytes.length) {
    return refuse(`the ${type} chunk at byte ${offset} is ${length} bytes and the file ends first`);
  }
  return { ok: true, chunk: { type, data: bytes.subarray(start, end) }, next: end + 4 };
}

/** Every chunk up to and including IEND. A file that stops first never became a PNG. */
function chunksOf(bytes) {
  const found = [];
  let offset = SIGNATURE.length;
  while (offset < bytes.length) {
    const read = chunkAt(bytes, offset);
    if (read.ok !== true) return read;
    found.push(read.chunk);
    offset = read.next;
    if (read.chunk.type === 'IEND') return { ok: true, chunks: found };
  }
  return refuse('the file ends before IEND');
}

/**
 * The facts IHDR states, and the frames this reader will not open: a zero side, a frame larger than
 * `MAX_PIXELS`, a bit depth that is neither 8 nor 16, a colour type that is neither truecolor nor
 * palette, and an interlaced frame. Each is a frame no renderer this tool talks to writes, so the reader
 * says so instead of guessing at bytes it has no layout for.
 */
function headerOf(bytes) {
  if (!Buffer.isBuffer(bytes)) return refuse('the bytes are not a buffer this reader walks');
  if (bytes.length < SIGNATURE.length) {
    return refuse(`the file is ${bytes.length} bytes and a PNG starts with ${SIGNATURE.length}`);
  }
  if (!bytes.subarray(0, SIGNATURE.length).equals(SIGNATURE)) {
    return refuse('the first eight bytes are not the PNG signature');
  }
  const first = chunkAt(bytes, SIGNATURE.length);
  if (first.ok !== true) return first;
  const { type, data } = first.chunk;
  if (type !== 'IHDR') return refuse(`the first chunk is ${type} and a PNG starts with IHDR`);
  if (data.length !== IHDR_BYTES) return refuse(`IHDR is ${data.length} bytes and it is ${IHDR_BYTES}`);
  const width = data.readUInt32BE(0);
  const height = data.readUInt32BE(4);
  const depth = data[8];
  const color = data[9];
  const interlace = data[12];
  if (width === 0 || height === 0) return refuse(`the frame is ${width}x${height}, and a side of zero is not a frame`);
  if (width * height > MAX_PIXELS) return refuse(`the frame is ${width}x${height}, larger than this reader opens`);
  if (depth !== 8) return refuse(`the frame is ${depth} bits per channel and only 8 is read`);
  if (color !== 2 && color !== 3 && color !== 6) {
    return refuse(`color type ${color} is not truecolor (2), palette (3) or truecolor with alpha (6)`);
  }
  if (interlace !== 0) return refuse('the frame is interlaced, and Adam7 is not read');
  return { ok: true, width, height, depth, color };
}

/**
 * The unfiltered bytes of the image, row by row. Each row names its own filter, so a renderer that
 * mixed them is read the same as one that used None throughout; a filter byte above 4 is a refusal
 * rather than a row read with the wrong arithmetic.
 */
function unfilter(raw, stride, height, bpp) {
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    const filter = raw[start];
    const row = start + 1;
    const at = y * stride;
    const prior = y > 0 ? at - stride : -1;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= bpp ? out[at + x - bpp] : 0;
      const up = prior >= 0 ? out[prior + x] : 0;
      const corner = prior >= 0 && x >= bpp ? out[prior + x - bpp] : 0;
      const encoded = raw[row + x];
      let value;
      if (filter === 0) value = encoded;
      else if (filter === 1) value = encoded + left;
      else if (filter === 2) value = encoded + up;
      else if (filter === 3) value = encoded + ((left + up) >> 1);
      else if (filter === 4) value = encoded + paeth(left, up, corner);
      else return refuse(`row ${y} starts with filter ${filter}, and only 0 to 4 are defined`);
      out[at + x] = value & 0xff;
    }
  }
  return { ok: true, bytes: out };
}

/**
 * The size IHDR states. A truncated file answers this much, which is what a sidecar comparison needs
 * from a frame whose pixels are not readable at all.
 */
export function pngSize(bytes) {
  const head = headerOf(bytes);
  if (head.ok !== true) return head;
  return { ok: true, width: head.width, height: head.height };
}

/**
 * The whole frame: the two dimensions, the number of distinct colors it holds, and one RGB triple per
 * pixel in row order, whatever the colour type was. Palette entries are expanded through PLTE, so a
 * caller never has to know which encoding the renderer chose.
 */
export function pngRead(bytes) {
  const head = headerOf(bytes);
  if (head.ok !== true) return head;
  const walk = chunksOf(bytes);
  if (walk.ok !== true) return walk;

  const parts = walk.chunks.filter((chunk) => chunk.type === 'IDAT');
  if (parts.length === 0) return refuse('the file holds no IDAT, so there are no pixels to read');
  const plte = walk.chunks.find((chunk) => chunk.type === 'PLTE');
  if (head.color === 3 && plte === undefined) return refuse('a palette frame with no PLTE has no colors to name');

  const packed = Buffer.concat(parts.map((part) => part.data));
  let raw;
  try {
    raw = inflateSync(packed);
  } catch (error) {
    return refuse(`the IDAT does not inflate: ${error.message}`);
  }

  const channels = channelsOf(head.color);
  const stride = head.width * channels;
  const needed = head.height * (stride + 1);
  if (raw.length !== needed) {
    return refuse(`${raw.length} bytes of pixels inflated, and ${head.width}x${head.height} needs ${needed}`);
  }
  const flat = unfilter(raw, stride, head.height, channels);
  if (flat.ok !== true) return flat;

  const palette = plte === undefined ? Buffer.alloc(0) : plte.data;
  const pixels = Buffer.alloc(head.width * head.height * 3);
  const alpha = Buffer.alloc(head.width * head.height, 255);
  const seen = new Set();
  for (let index = 0; index < head.width * head.height; index += 1) {
    const at = index * channels;
    let red;
    let green;
    let blue;
    if (head.color === 3) {
      const entry = flat.bytes[at] * 3;
      if (entry + 2 >= palette.length) {
        return refuse(`pixel ${index} names palette entry ${flat.bytes[at]}, and PLTE holds ${palette.length / 3}`);
      }
      red = palette[entry];
      green = palette[entry + 1];
      blue = palette[entry + 2];
    } else {
      // An alpha channel (color 6) is kept beside the color: a matte reads both, and a color alone
      // is what a hash check cannot see had been keyed.
      red = flat.bytes[at];
      green = flat.bytes[at + 1];
      blue = flat.bytes[at + 2];
      if (channels === 4) alpha[index] = flat.bytes[at + 3];
    }
    pixels[index * 3] = red;
    pixels[index * 3 + 1] = green;
    pixels[index * 3 + 2] = blue;
    seen.add((red << 16) | (green << 8) | blue);
  }
  return { ok: true, width: head.width, height: head.height, colors: seen.size, pixels, alpha };
}

/** How many distinct colors one frame holds, which is the whole of what a flat-frame check needs. */
export function pngColors(bytes) {
  const read = pngRead(bytes);
  if (read.ok !== true) return read;
  return { ok: true, colors: read.colors };
}

/**
 * The frame shrunk to `size` by box filtering: each target pixel is the mean of the source block it
 * covers, which is what a favicon renderer does and what a person's eye does at arm's length. Only
 * downscaling is answered - an enlarge is an interpolation this reader has no business inventing - and
 * the shape is `pngRead`'s, so every frame-level check reads the original or a shrunken one without
 * knowing which. `size` is clamped to the smaller side by the caller, never here: a refusal that
 * says `larger than the frame` is truer than a silent clamp.
 */
export function pngScale(bytes, size) {
  const read = pngRead(bytes);
  if (read.ok !== true) return read;
  if (!Number.isInteger(size) || size < 1) return refuse(`the target is ${JSON.stringify(size)}, and a side is a whole number at least 1`);
  const { width, height, pixels } = read;
  if (size > Math.min(width, height)) {
    return refuse(`${size} is larger than the frame's ${width}x${height}, and this reads pixels, not invents them`);
  }
  const out = Buffer.alloc(size * size * 3);
  const outAlpha = Buffer.alloc(size * size);
  const seen = new Set();
  for (let ty = 0; ty < size; ty += 1) {
    const yFrom = Math.floor((ty * height) / size);
    const yTo = Math.floor(((ty + 1) * height) / size);
    for (let tx = 0; tx < size; tx += 1) {
      const xFrom = Math.floor((tx * width) / size);
      const xTo = Math.floor(((tx + 1) * width) / size);
      let red = 0;
      let green = 0;
      let blue = 0;
      let opacity = 0;
      let count = 0;
      for (let y = yFrom; y < yTo; y += 1) {
        for (let x = xFrom; x < xTo; x += 1) {
          const pixel = y * width + x;
          const at = pixel * 3;
          red += pixels[at];
          green += pixels[at + 1];
          blue += pixels[at + 2];
          opacity += read.alpha[pixel];
          count += 1;
        }
      }
      const at = (ty * size + tx) * 3;
      out[at] = Math.round(red / count);
      out[at + 1] = Math.round(green / count);
      out[at + 2] = Math.round(blue / count);
      outAlpha[ty * size + tx] = Math.round(opacity / count);
      seen.add((out[at] << 16) | (out[at + 1] << 8) | out[at + 2]);
    }
  }
  return { ok: true, width: size, height: size, colors: seen.size, pixels: out, alpha: outAlpha };
}

/**
 * A tEXt keyword is 1 to 79 printable Latin-1 bytes, with no leading, trailing or doubled space; its
 * text is Latin-1 without a null, because the null is the separator inside the chunk.
 */
function keywordOk(keyword) {
  if (typeof keyword !== 'string' || keyword.length < 1 || keyword.length > 79) return false;
  if (keyword.startsWith(' ') || keyword.endsWith(' ') || keyword.includes('  ')) return false;
  for (let i = 0; i < keyword.length; i += 1) {
    const code = keyword.charCodeAt(i);
    if (!((code >= 32 && code <= 126) || (code >= 161 && code <= 255))) return false;
  }
  return true;
}

function latin1Ok(text) {
  if (typeof text !== 'string') return false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0 || code > 255) return false;
  }
  return true;
}

/**
 * Whether a string is UTF-8 text an iTXt chunk can carry: no null (the field separator inside the
 * chunk) and no unpaired surrogate (which UTF-8 cannot encode).
 */
function utf8Ok(text) {
  if (typeof text !== 'string' || text.includes('\0')) return false;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/** An iTXt language tag is a printable-ASCII tag (BCP 47); empty is the usual case. */
function languageOk(tag) {
  return typeof tag === 'string' && /^[\x21-\x7e]*$/.test(tag);
}

/** One tEXt chunk: keyword, the null separator, and the Latin-1 text. */
function textChunk(keyword, text) {
  const data = Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(text, 'latin1')]);
  return chunk('tEXt', data);
}

/**
 * One iTXt chunk: keyword, null, compression flag (0) and method (0), the language tag, null, the
 * translated keyword, null, and the UTF-8 text. Uncompressed is what the PNG recommendation asks for
 * XMP and what every mainstream reader accepts; the flag and method bytes are still written because
 * the layout has no defaults.
 */
function itxtChunk(keyword, text, { language = '', translated = '' } = {}) {
  const separator = Buffer.from([0]);
  const data = Buffer.concat([
    Buffer.from(keyword, 'latin1'),
    separator,
    Buffer.from([0, 0]),
    Buffer.from(language, 'latin1'),
    separator,
    Buffer.from(translated, 'utf8'),
    separator,
    Buffer.from(text, 'utf8'),
  ]);
  return chunk('iTXt', data);
}

/**
 * One entry's value as the fields a text chunk carries: a plain string is the text with an empty
 * language and translated keyword, and an object may name `text`, `language` and `translated`.
 */
function textEntryOf(value) {
  if (typeof value === 'string') return { text: value, language: '', translated: '' };
  if (value === null || typeof value !== 'object' || Array.isArray(value) || typeof value.text !== 'string') {
    return null;
  }
  const language = value.language === undefined ? '' : value.language;
  const translated = value.translated === undefined ? '' : value.translated;
  if (!languageOk(language) || !utf8Ok(translated)) return null;
  return { text: value.text, language, translated };
}

/**
 * The PNG with one text chunk per entry inserted after IHDR, replacing any tEXt or iTXt chunk that
 * carries the same keyword. A value that fits Latin-1 is written as tEXt; a wider one, or one with a
 * language tag or translated keyword, is written as UTF-8 iTXt. The walk is validated first and the
 * chunks are rebuilt with their own CRC32, so the pixels are untouched and a frame pngRead cannot
 * open is refused as a value rather than edited.
 */
export function pngText(bytes, entries) {
  if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) {
    return refuse('pngText takes an object of keyword to text');
  }
  const keys = Object.keys(entries);
  if (keys.length === 0) return refuse('pngText needs at least one keyword and text');
  const prepared = [];
  for (const keyword of keys) {
    if (!keywordOk(keyword)) {
      return refuse(`text keyword ${JSON.stringify(keyword)} is not 1 to 79 printable Latin-1 bytes without edge or doubled spaces`);
    }
    const entry = textEntryOf(entries[keyword]);
    if (entry === null) {
      return refuse(`text for ${JSON.stringify(keyword)} is not a string, or its language tag or translated keyword is malformed`);
    }
    if (!utf8Ok(entry.text)) {
      return refuse(`text for ${JSON.stringify(keyword)} is not UTF-8 without a null byte`);
    }
    prepared.push({ keyword, ...entry });
  }
  const head = headerOf(bytes);
  if (head.ok !== true) return head;
  const walk = chunksOf(bytes);
  if (walk.ok !== true) return walk;
  const parts = [SIGNATURE];
  for (const item of walk.chunks) {
    if (item.type === 'IHDR') {
      parts.push(chunk('IHDR', item.data));
      for (const entry of prepared) {
        const plain = latin1Ok(entry.text) && entry.language === '' && entry.translated === '';
        parts.push(plain ? textChunk(entry.keyword, entry.text) : itxtChunk(entry.keyword, entry.text, entry));
      }
      continue;
    }
    if (item.type === 'tEXt' || item.type === 'iTXt') {
      const separator = item.data.indexOf(0);
      if (separator !== -1 && keys.includes(item.data.subarray(0, separator).toString('latin1'))) continue;
    }
    parts.push(chunk(item.type, item.data));
  }
  return { ok: true, bytes: Buffer.concat(parts) };
}

/** Every tEXt and iTXt chunk in the file, in order, as { keyword, text } (plus a non-empty language or translated keyword). */
export function pngTexts(bytes) {
  const head = headerOf(bytes);
  if (head.ok !== true) return head;
  const walk = chunksOf(bytes);
  if (walk.ok !== true) return walk;
  const texts = [];
  for (const item of walk.chunks) {
    if (item.type === 'tEXt') {
      const separator = item.data.indexOf(0);
      if (separator === -1) return refuse('a tEXt chunk has no keyword terminator');
      texts.push({
        keyword: item.data.subarray(0, separator).toString('latin1'),
        text: item.data.subarray(separator + 1).toString('latin1'),
      });
      continue;
    }
    if (item.type !== 'iTXt') continue;
    const data = item.data;
    const separator = data.indexOf(0);
    if (separator === -1) return refuse('an iTXt chunk has no keyword terminator');
    const keyword = data.subarray(0, separator).toString('latin1');
    let at = separator + 1;
    if (at + 2 > data.length) return refuse('an iTXt chunk ends before its compression flag');
    const flag = data[at];
    const method = data[at + 1];
    at += 2;
    if (flag !== 0 && flag !== 1) {
      return refuse(`an iTXt chunk has compression flag ${flag}, and only 0 or 1 are defined`);
    }
    if (flag === 1 && method !== 0) {
      return refuse(`an iTXt chunk uses compression method ${method}, and only 0 is defined`);
    }
    const languageEnd = data.indexOf(0, at);
    if (languageEnd === -1) return refuse('an iTXt chunk has no language tag terminator');
    const language = data.subarray(at, languageEnd).toString('latin1');
    at = languageEnd + 1;
    const translatedEnd = data.indexOf(0, at);
    if (translatedEnd === -1) return refuse('an iTXt chunk has no translated keyword terminator');
    const translated = data.subarray(at, translatedEnd).toString('utf8');
    at = translatedEnd + 1;
    let payload = data.subarray(at);
    if (flag === 1) {
      try {
        payload = inflateSync(payload);
      } catch (error) {
        return refuse(`the iTXt text does not inflate: ${error.message}`);
      }
    }
    texts.push({
      keyword,
      text: payload.toString('utf8'),
      ...(language === '' ? {} : { language }),
      ...(translated === '' ? {} : { translated }),
    });
  }
  return { ok: true, texts };
}

/**
 * One truecolor-with-alpha frame from its RGBA bytes: signature, IHDR, one filter-0 IDAT, IEND, and
 * a CRC32 per chunk. The size and length are refused as a value for the reason the reader refuses:
 * a buffer that is not `width * height * 4` bytes is not a frame, and a PNG writer that renamed one
 * would leave a file only its own reader could explain.
 */
export function pngWrite({ width, height, pixels } = {}) {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) {
    return refuse(`the frame is ${JSON.stringify(width)}x${JSON.stringify(height)}, and both sides are whole numbers at least 1`);
  }
  if (width * height > MAX_PIXELS) return refuse(`the frame is ${width}x${height}, larger than this writer encodes`);
  if (!ArrayBuffer.isView(pixels)) return refuse('the pixels are not bytes this writer walks');
  const rgba = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const needed = width * height * 4;
  if (rgba.length !== needed) {
    return refuse(`${rgba.length} RGBA bytes were given, and ${width}x${height} needs ${needed}`);
  }

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const at = y * (stride + 1);
    raw[at] = 0;
    rgba.copy(raw, at + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(IHDR_BYTES);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const bytes = Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return { ok: true, bytes };
}
