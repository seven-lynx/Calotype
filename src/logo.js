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
// `verify` does not read - the ink count and the edge padding - is what the two checks here add.
// Every refusal is a value and never a throw, the rule `png.js` states for itself: a frame this
// module cannot judge comes back as a finding naming the reason, not a stack trace mid-report.

import { pngRead } from './png.js';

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
