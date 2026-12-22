// The logo checklist, as data: one source that `critic --logo`, the tests and the docs all read.
//
// The research (2026-12-21) split logo judgement in two: gate items a concept must pass before it is
// ranked at all, and score items ranked 0-1 after. Each item names its cheapest judge - `png` for
// what a pixel walk can decide, `critic` for what a vision model answers, `human` for what only a
// person decides - because a batch tool that asks a model what a hash can answer wastes the call,
// and one that pretends a hash can judge memorableness is lying on the report.
//
// The `png` items are the only ones this module implements, and only the ones `verify` has not got
// already: a blank frame and a wrong size are `verify`'s checks, recorded beside the data. What
// `verify` does not read - the ink count, the edge padding, the collapse at 16px and the contrast
// against the ground - is what the checks here add: a mark has to survive favicon size and the WCAG
// floors, and both are questions about pixels, not about pictures.
// Every refusal is a value and never a throw, the rule `png.js` states for itself: a frame this
// module cannot judge comes back as a finding naming the reason, not a stack trace mid-report.

import { pngRead, pngScale } from './png.js';

/** The gate: a concept that fails one of these is dropped, not ranked. */
export const LOGO_GATE = [
  { id: 'blank', judge: 'png', says: 'not blank and not one colour - the check verify already makes on every frame' },
  { id: 'size', judge: 'png', says: 'the size the sidecar records - the check verify already makes on every frame' },
  { id: 'single-ink', judge: 'png', says: 'one ink on one ground: no shading, no gradient, no second colour' },
  { id: 'edge', judge: 'png', says: 'the mark does not touch or overflow the canvas edge' },
  { id: 'text', judge: 'critic', says: 'no unwanted or garbled text - stray letterforms where none was prompted' },
  { id: 'flat-look', judge: 'critic', says: 'a flat vector look, not a photograph: no lens blur, no photo texture, no heavy gradient or 3D bevel' },
];

/** The score: each item 0-1, summed, and the top few surface to a human. */
export const LOGO_SCORE = [
  { id: 'small', judge: 'human', says: 'distinct at 16px: the silhouette still reads as a shape, not a blob' },
  { id: 'mono', judge: 'human', says: 'recognisable in one colour: the black-only render still conveys the idea' },
  { id: 'light-dark', judge: 'png', says: 'works on light and dark: small elements hold 4.5:1 and large shapes 3:1 against both' },
  { id: 'elements', judge: 'critic', says: 'element count low: one to three shapes, no clutter' },
  { id: 'memorable', judge: 'human', says: 'one idea, describable in a phrase after a glance' },
  { id: 'appropriate', judge: 'human', says: 'fits the positioning, audience and category the brief names' },
  { id: 'timeless', judge: 'critic', says: 'no obvious trend artefact: no gradient mesh, no thin-trend lettering' },
  { id: 'wordmark', judge: 'critic', says: 'wordmark craft, when text is present: correct spelling, even spacing, consistent stroke weight' },
];

/** `judge`, then the items in table order - the grouping the report and the prompt both print. */
export function itemsByJudge(items) {
  const by = { png: [], critic: [], human: [] };
  for (const item of items) by[item.judge].push(item);
  return by;
}

/**
 * The system sentence `critic --logo` gives the model, built from the checklist above and nothing
 * else: every `critic`-judged gate and score item arrives as a question, so a fifth item added to
 * the table changes the review with no second edit. The negation rule the review prompt already
 * carries holds here too - a fault is described as what the picture holds.
 */
export function logoReviewInstruction() {
  const asked = [...LOGO_GATE, ...LOGO_SCORE].filter((item) => item.judge === 'critic');
  const questions = asked.map((item) => item.says).join('; ');
  return (
    'You are reviewing a generated logo concept, shown one image and the prompt it was rendered from. ' +
    `Judge it against each of these in turn, answering each with one sentence: ${questions}. ` +
    'Describe a fault as what is in the picture, and never write "no", "without", "avoid" or "not". ' +
    'Answer in at most eight sentences, with no preamble and no heading.'
  );
}

/** The buckets each channel quantises into: 8 levels per channel, so anti-aliased blends that read
 *  as one ink land in one bucket pair rather than a hundred near-duplicates. */
const BUCKET = 32;

/** The one ink count a flat concept can carry: one ground, one ink, and the blends between them. */
const FLAT_BUCKETS = 4;

/**
 * Distinct colours after quantising every channel to 32: the number that separates a flat mark
 * (ground, ink, a few blend buckets) from a photographic render (dozens). `pngColors` counts raw
 * triples, and an anti-aliased letterform at 1024px would fail a raw count of two.
 */
export function bucketColors(frame) {
  const seen = new Set();
  for (let index = 0; index < frame.width * frame.height; index += 1) {
    const at = index * 3;
    const key = (frame.pixels[at] / BUCKET | 0) * 64 + (frame.pixels[at + 1] / BUCKET | 0) * 8 + (frame.pixels[at + 2] / BUCKET | 0);
    seen.add(key);
  }
  return seen.size;
}

/**
 * Whether the mark touches the canvas edge: the ground is the frame's most common colour - a corner
 * sample would misread a mark that fills half the frame (or sits in a corner) as the ground itself -
 * and every border pixel must read as that colour within one bucket of tolerance, so anti-aliased
 * ground survives and solid ink crossing the border is caught.
 */
export function touchesEdge(frame, tolerance = BUCKET) {
  const { width, height, pixels } = frame;
  const counts = new Map();
  let ground = [255, 255, 255];
  let best = 0;
  for (let index = 0; index < width * height; index += 1) {
    const at = index * 3;
    const key = (pixels[at] << 16) | (pixels[at + 1] << 8) | pixels[at + 2];
    const seen = (counts.get(key) ?? 0) + 1;
    counts.set(key, seen);
    if (seen > best) {
      best = seen;
      ground = [pixels[at], pixels[at + 1], pixels[at + 2]];
    }
  }
  const onBorder = (x, y) => {
    const at = (y * width + x) * 3;
    return Math.abs(pixels[at] - ground[0]) > tolerance ||
      Math.abs(pixels[at + 1] - ground[1]) > tolerance ||
      Math.abs(pixels[at + 2] - ground[2]) > tolerance;
  };
  for (let x = 0; x < width; x += 1) if (onBorder(x, 0) || onBorder(x, height - 1)) return { ok: false, reason: 'the mark touches the top or bottom edge' };
  for (let y = 0; y < height; y += 1) if (onBorder(0, y) || onBorder(width - 1, y)) return { ok: false, reason: 'the mark touches the left or right edge' };
  return { ok: true, reason: '' };
}

/**
 * The png gate for one frame's bytes: `{ ok, findings }`, one finding per item this module can
 * decide, each `{ id, ok, note }`. A frame the codec refuses answers with a single finding saying
 * so, because a check not made is not a check passed - the same rule `verify` prints `skip` for.
 * `blank` and `size` are not re-derived here: `verify` already FAILs a one-colour frame and a
 * frame whose size is not its sidecar's, and a second copy would be a second opinion to disagree
 * with the first.
 */
export function logoPngGate(bytes) {
  const frame = pngRead(bytes);
  if (frame.ok !== true) {
    return { ok: false, findings: [{ id: 'unreadable', ok: false, note: frame.reason }] };
  }
  const buckets = bucketColors(frame);
  const edge = touchesEdge(frame);
  const findings = [
    {
      id: 'single-ink',
      // One raw colour is a ground with no ink on it: the flat check would pass it, and a concept
      // with no mark is the one blank frame `verify` already FAILs - the gate says so in its own words.
      ok: frame.colors >= 2 && buckets <= FLAT_BUCKETS,
      note:
        frame.colors < 2
          ? 'the frame is one colour: there is no ink, only ground'
          : `${buckets} colour buckets at ${frame.colors} raw colors (flat is ${FLAT_BUCKETS} or fewer)`,
    },
    { id: 'edge', ok: edge.ok, note: edge.ok ? 'the mark clears the canvas edge' : edge.reason },
  ];
  return { ok: findings.every((finding) => finding.ok), findings };
}

/**
 * WCAG's relative luminance: the sRGB channels linearised and weighted the way the recommendation
 * defines them. The magic numbers are the standard's, not this file's - WebAIM's contrast article as
 * the research cites it - and a colour is `[r, g, b]` in 0-255.
 */
export function luminance([red, green, blue]) {
  const channel = (value) => {
    const unit = value / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/** The contrast ratio between two colours: `21` for black on white, `1` for a colour on itself. */
export function contrastRatio(a, b) {
  const first = luminance(a);
  const second = luminance(b);
  const [lighter, darker] = first >= second ? [first, second] : [second, first];
  return (lighter + 0.05) / (darker + 0.05);
}

/** The frame's most common colour, which everywhere here is read as the ground. */
function groundOf(frame) {
  const counts = new Map();
  let best = null;
  let bestCount = 0;
  for (let index = 0; index < frame.width * frame.height; index += 1) {
    const at = index * 3;
    const key = (frame.pixels[at] << 16) | (frame.pixels[at + 1] << 8) | frame.pixels[at + 2];
    const seen = (counts.get(key) ?? 0) + 1;
    counts.set(key, seen);
    if (seen > bestCount) {
      bestCount = seen;
      best = [frame.pixels[at], frame.pixels[at + 1], frame.pixels[at + 2]];
    }
  }
  return best ?? [255, 255, 255];
}

/** The sizes the legibility gate downscales to: a favicon and a small icon. */
export const LEGIBILITY_SIZES = [16, 64];

/**
 * Whether the silhouette still reads at one size: the box-filtered frame must hold more than one raw
 * colour, or the mark has collapsed into its ground - the blob the research names. It is the cheapest
 * answer the score table asks for, and a human still decides whether what reads is the right shape.
 */
export function smallSizeReads(bytes, size) {
  const shrunk = pngScale(bytes, size);
  if (shrunk.ok !== true) return { ok: false, note: shrunk.reason };
  if (shrunk.colors < 2) return { ok: false, note: `collapses to one colour at ${size}x${size} - the silhouette is a blob` };
  return { ok: true, note: `reads at ${size}x${size} (${shrunk.colors} colours after box-filtering)` };
}

/** The WCAG floors the research names for a mark: 3:1 for large shapes, 4.5:1 for small elements. */
export const CONTRAST_FLOORS = { large: 3, small: 4.5 };

/**
 * The contrast for one frame: the ground is the most common colour, the ink is the mean of every
 * pixel a bucket away from it, and the ratio is read against the floors - under 3:1 fails, and
 * between the floors passes with the shortfall named, because a mark whose small elements only clear
 * the shape floor works as a billboard and not as a favicon. A frame with no ink answers `ok` here
 * and is failed by `single-ink`, so the fault is said once.
 */
export function contrastCheck(bytes) {
  const frame = pngRead(bytes);
  if (frame.ok !== true) return { ok: false, note: frame.reason };
  const ground = groundOf(frame);
  const isGround = (at) =>
    Math.abs(frame.pixels[at] - ground[0]) <= BUCKET &&
    Math.abs(frame.pixels[at + 1] - ground[1]) <= BUCKET &&
    Math.abs(frame.pixels[at + 2] - ground[2]) <= BUCKET;
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let index = 0; index < frame.width * frame.height; index += 1) {
    const at = index * 3;
    if (isGround(at)) continue;
    red += frame.pixels[at];
    green += frame.pixels[at + 1];
    blue += frame.pixels[at + 2];
    count += 1;
  }
  if (count === 0) return { ok: true, note: 'one colour: the ink count answers this frame' };
  const ink = [Math.round(red / count), Math.round(green / count), Math.round(blue / count)];
  const ratio = contrastRatio(ground, ink);
  const said = `contrast ${ratio.toFixed(2)}:1 (floors ${CONTRAST_FLOORS.large}:1 large, ${CONTRAST_FLOORS.small}:1 small)`;
  if (ratio < CONTRAST_FLOORS.large) return { ok: false, note: said };
  if (ratio < CONTRAST_FLOORS.small) return { ok: true, note: `${said} - clears the shape floor, under the small-element one` };
  return { ok: true, note: said };
}

/**
 * Every png-leg check for one frame's bytes, in the order `verify --logo` prints them: the gate
 * findings of `logoPngGate`, then the legibility sizes the frame is big enough to be shrunk to,
 * then the contrast. The levels are the verb's; this is only the measuring.
 */
export function logoChecks(bytes) {
  const gate = logoPngGate(bytes);
  if (!gate.ok && gate.findings[0]?.id === 'unreadable') {
    return [{ id: 'unreadable', ok: false, note: gate.findings[0].note }];
  }
  const sizes = LEGIBILITY_SIZES.filter((size) => pngScale(bytes, size).ok === true);
  return [
    ...gate.findings.map((finding) => ({ id: finding.id, ok: finding.ok, note: finding.note })),
    ...sizes.map((size) => ({ id: `small-${size}`, ...smallSizeReads(bytes, size) })),
    { id: 'contrast', ...contrastCheck(bytes) },
  ];
}
