// The crop and resample an asset gets: the source's center at the target's aspect, then the exact
// target pixels. A render is one shape and a slot is another, and the two honest ways to close the gap
// are a crop that loses edges and a resample that loses detail; this does both, once, and says which.
//
// The arithmetic is integer where it can be - an aspect is compared as `width * targetHeight` against
// `targetWidth * height`, so a 4:5 portrait is never mistaken for a 0.8 float - and the crop takes the
// upper-middle when a side of the source is even, because an emblem reads from its top third.
//
// A shrink is a box mean over the block each target pixel covers, which is what `pngScale` does for a
// thumbnail and what an eye does at arm's length. An enlarge is a bilinear sample at the pixel's
// center, clamped at the edges, because a box mean repeated over a block is a mosaic. Neither invents a
// scene: the pixels it writes are means and mixtures of the pixels it read, and the verb says on screen
// when it enlarged a source smaller than the slot.
//
// The input is what `pngRead` answered, so a frame the codec refused is that refusal and not a throw: a
// JPEG step is a `skip` line in the verb, exactly as it is in `matte` and `verify`.

import { PlanError } from './errors.js';

/** Two whole sides, each at least one pixel, named the way the caller spelled them. */
function sideOf(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new PlanError(`${name} ${value} is not a whole number of pixels (at least 1)`);
  }
  return value;
}

/**
 * The part of the source the frame keeps: the center, at the target's aspect. The source's aspect is
 * compared by cross-multiplication, so equality is exact and no rounding decides which side is cropped.
 */
export function cropOf(width, height, frameWidth, frameHeight) {
  if (width * frameHeight > frameWidth * height) {
    const kept = Math.min(width, Math.max(1, Math.round((height * frameWidth) / frameHeight)));
    return { x: Math.floor((width - kept) / 2), y: 0, width: kept, height };
  }
  const kept = Math.min(height, Math.max(1, Math.round((width * frameHeight) / frameWidth)));
  return { x: 0, y: Math.floor((height - kept) / 2), width, height: kept };
}

/** The mean of the source block under one target pixel, as `pngScale` computes it. */
function boxPixel(source, crop, tx, ty, frameWidth, frameHeight, out, outAlpha, at) {
  const xFrom = crop.x + Math.floor((tx * crop.width) / frameWidth);
  const xTo = crop.x + Math.floor(((tx + 1) * crop.width) / frameWidth);
  const yFrom = crop.y + Math.floor((ty * crop.height) / frameHeight);
  const yTo = crop.y + Math.floor(((ty + 1) * crop.height) / frameHeight);
  let red = 0;
  let green = 0;
  let blue = 0;
  let alpha = 0;
  let count = 0;
  for (let y = yFrom; y < yTo; y += 1) {
    for (let x = xFrom; x < xTo; x += 1) {
      const pixel = y * source.width + x;
      const from = pixel * 3;
      red += source.pixels[from];
      green += source.pixels[from + 1];
      blue += source.pixels[from + 2];
      alpha += source.alpha[pixel];
      count += 1;
    }
  }
  out[at] = Math.round(red / count);
  out[at + 1] = Math.round(green / count);
  out[at + 2] = Math.round(blue / count);
  outAlpha[at / 3] = Math.round(alpha / count);
}

/** One bilinear channel: four samples, weighted, at the center of the target pixel. */
function bilinear(buffer, stride, offset, source, crop, sx, sy) {
  const x0 = Math.min(Math.max(Math.floor(sx), crop.x), crop.x + crop.width - 1);
  const x1 = Math.min(x0 + 1, crop.x + crop.width - 1);
  const y0 = Math.min(Math.max(Math.floor(sy), crop.y), crop.y + crop.height - 1);
  const y1 = Math.min(y0 + 1, crop.y + crop.height - 1);
  const fx = Math.min(Math.max(sx - x0, 0), 1);
  const fy = Math.min(Math.max(sy - y0, 0), 1);
  const at = (x, y) => (y * source.width + x) * stride + offset;
  const top = buffer[at(x0, y0)] * (1 - fx) + buffer[at(x1, y0)] * fx;
  const bottom = buffer[at(x0, y1)] * (1 - fx) + buffer[at(x1, y1)] * fx;
  return top * (1 - fy) + bottom * fy;
}

/**
 * The frame at the target's size: `{ ok, width, height, pixels, alpha, crop, scaled }`, where `scaled`
 * is `same`, `down` or `up` and `crop` names the source rectangle that was kept. Every refusal the codec
 * made comes back unchanged, so the caller decides whether a skip is a sentence or a failure.
 */
export function coverFrame(source, { width, height } = {}) {
  if (source?.ok !== true) return source;
  const frameWidth = sideOf(width, 'width');
  const frameHeight = sideOf(height, 'height');

  const crop = cropOf(source.width, source.height, frameWidth, frameHeight);
  const pixels = Buffer.alloc(frameWidth * frameHeight * 3);
  const alpha = Buffer.alloc(frameWidth * frameHeight);
  const scaled = crop.width === frameWidth && crop.height === frameHeight ? 'same' : crop.width > frameWidth ? 'down' : 'up';

  for (let ty = 0; ty < frameHeight; ty += 1) {
    for (let tx = 0; tx < frameWidth; tx += 1) {
      const at = (ty * frameWidth + tx) * 3;
      if (scaled === 'same') {
        const from = ((crop.y + ty) * source.width + crop.x + tx) * 3;
        source.pixels.copy(pixels, at, from, from + 3);
        alpha[at / 3] = source.alpha[(crop.y + ty) * source.width + crop.x + tx];
      } else if (scaled === 'down') {
        boxPixel(source, crop, tx, ty, frameWidth, frameHeight, pixels, alpha, at);
      } else {
        const sx = crop.x + ((tx + 0.5) * crop.width) / frameWidth - 0.5;
        const sy = crop.y + ((ty + 0.5) * crop.height) / frameHeight - 0.5;
        pixels[at] = Math.round(bilinear(source.pixels, 3, 0, source, crop, sx, sy));
        pixels[at + 1] = Math.round(bilinear(source.pixels, 3, 1, source, crop, sx, sy));
        pixels[at + 2] = Math.round(bilinear(source.pixels, 3, 2, source, crop, sx, sy));
        alpha[at / 3] = Math.round(bilinear(source.alpha, 1, 0, source, crop, sx, sy));
      }
    }
  }

  return { ok: true, width: frameWidth, height: frameHeight, pixels, alpha, crop, scaled };
}
