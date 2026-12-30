// The matte rule, in one place: a `#RRGGBB` color, the greatest channel difference a pixel may be from
// it and still count as background, and the frame with those pixels' alpha set to zero. `matte` writes
// the keyed frame beside the original; `assets --key` keys it before the crop, so the alpha is resampled
// with the color and a soft edge keeps its gradient instead of wearing a fringe of the old background.
//
// The tolerance is the greatest difference in any one channel, not a Euclidean distance: a field drifted
// from `#FF00FF` to `#FA02FA` is five away in its worst channel, and a person holding a color picker can
// check that number. The color is compared in 0..255 integers, so two readers of the same flag agree.
//
// Nothing here writes a file or reads one: a `pngRead` frame in, a frame of the same shape out, with the
// color untouched and the alpha edited.

import { PlanError } from './errors.js';

/**
 * `#RRGGBB` and nothing else: the flag takes a color a picker can name, not a named word. `verb` is the
 * command that asked, so the refusal sends the reader to the flag they typed.
 */
export function keyOf(value, verb = 'matte') {
  const text = String(value ?? '').trim();
  if (text === '') {
    throw new PlanError(`${verb} needs --key '#RRGGBB': the color to key out`);
  }
  const match = /^#([0-9a-fA-F]{6})$/.exec(text);
  if (match === null) {
    throw new PlanError(`--key ${JSON.stringify(text)} is not a #RRGGBB color (for example #FF00FF)`);
  }
  const hex = match[1].toUpperCase();
  return {
    hex: `#${hex}`,
    red: parseInt(hex.slice(0, 2), 16),
    green: parseInt(hex.slice(2, 4), 16),
    blue: parseInt(hex.slice(4, 6), 16),
  };
}

/** Whole 0..255, the largest difference one channel can have; absent means 0, the exact key. */
export function toleranceOf(value) {
  const text = String(value ?? '').trim();
  if (text === '') return 0;
  if (!/^\d+$/.test(text)) {
    throw new PlanError(`--tolerance ${JSON.stringify(String(value))} is not a whole number from 0 to 255`);
  }
  const tolerance = Number(text);
  if (!Number.isSafeInteger(tolerance) || tolerance > 255) {
    throw new PlanError(`--tolerance ${JSON.stringify(String(value))} is not a whole number from 0 to 255`);
  }
  return tolerance;
}

/**
 * `pngRead`'s frame with every pixel within `range` of `colour` made transparent, and the counts a
 * record needs. The color bytes are shared, not copied: nothing here edits them, and a caller that
 * wrote them back over the original would be the one caller this module cannot stop - which is why
 * both callers write a second file.
 */
export function keyFrame(frame, colour, range) {
  const total = frame.width * frame.height;
  const alpha = Buffer.from(frame.alpha);
  let keyed = 0;
  for (let index = 0; index < total; index += 1) {
    const at = index * 3;
    const distance = Math.max(
      Math.abs(frame.pixels[at] - colour.red),
      Math.abs(frame.pixels[at + 1] - colour.green),
      Math.abs(frame.pixels[at + 2] - colour.blue),
    );
    if (distance <= range) {
      alpha[index] = 0;
      keyed += 1;
    }
  }
  return { ok: true, width: frame.width, height: frame.height, pixels: frame.pixels, alpha, keyed, leftOver: total - keyed };
}
