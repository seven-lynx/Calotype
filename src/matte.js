// A matte pass turns one key color transparent: every image the log calls done is read, each pixel
// within the tolerance of the key gets alpha 0, and the result lands beside the original as
// `images/<stem>.rgba.png` with its record in `<stem>.matte.json`.
//
// The original PNG, its sidecar and the log are never rewritten, because a run's `sha256` describes
// the bytes the engine returned and `verify` re-hashes them: keying over the file it recorded would
// make every image disagree with the edition that made it. The matte is a second file and a second
// record, and the counts in that record are the only claim it makes - what the key matched and what
// it left opaque.
//
// The tolerance is the greatest difference in any one channel from the key (`#RRGGBB`), not a
// Euclidean distance: a field drifted from `#FF00FF` to `#FA02FA` is five away in its worst channel,
// and a person holding a color picker can check that number. A frame `pngRead` refuses is a `skip`
// line and not a crash, because one unreadable artefact is a sentence on the screen and not a stack
// trace in the middle of an edition.
//
// Nothing here opens a socket or reads the clock: the verb reads the log, the images and the two
// flags, and writes one pair per done step.

import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { EnvironmentError, PlanError } from './errors.js';
import { writeAtomic } from './fsx.js';
import { readEvents } from './journal.js';
import { NAME_PATTERN } from './naming.js';
import {
  EVENTS_FILE,
  IMAGES_DIR,
  RUNS_DIR,
  eventsPath,
  imagePath,
  mattePath,
  rgbaPath,
  sidecarPath,
} from './paths.js';
import { pngRead, pngWrite } from './png.js';
import { sha256 } from './shots.js';
import { emptyState, fold, stepList } from './state.js';
import { chooseStamp } from './status.js';

/** The `version` every matte record carries (D6). Bumped only when a field's meaning changes. */
export const MATTE_VERSION = 1;

/** The column every headline sits in, the width `status`, `plan` and `verify` use. */
const LABEL_WIDTH = 8;

/** Four digits, because that is what `naming.js` puts in front of a step. */
const STEP_WIDTH = 4;

/** `#RRGGBB` and nothing else: the flag takes a color a picker can name, not a named word. */
function keyOf(value) {
  const text = String(value ?? '').trim();
  if (text === '') {
    throw new PlanError("matte needs --key '#RRGGBB': the color to key out");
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
function toleranceOf(value) {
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
 * The stem of the image the log says this step wrote, judged by `naming.js`'s own pattern. A log
 * that names a file this tool would not have written is a plan error and not a file to key.
 */
function stemOf(image, ordinal) {
  if (typeof image === 'string' && (image.endsWith('.png') || image.endsWith('.jpg'))) {
    const stem = image.slice(0, -4);
    if (NAME_PATTERN.test(stem)) return stem;
  }
  throw new PlanError(
    `step ${ordinal} is done and the log names ${JSON.stringify(image ?? null)}, which is not a file a run would build`,
  );
}

/** The extension the log recorded for a done step: `.jpg` when duck answered JPEG, `.png` otherwise. */
function extOf(image) {
  return typeof image === 'string' && image.endsWith('.jpg') ? '.jpg' : '.png';
}

/** Whether a path is a file on disk, answering false for a missing or unreadable one. */
function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * One done step's image and sidecar, judged before the first write so a hole on step three costs no
 * matte pair on step one. This is `export`'s rule: the log calls the step done, and a done step
 * whose files are gone is a hole to report and not a step to skip.
 */
function sourcesOf(root, stamp, step) {
  const ordinal = String(step.step).padStart(STEP_WIDTH, '0');
  const stem = stemOf(step.image, ordinal);
  const ext = extOf(step.image);
  const image = imagePath(root, stamp, stem, ext);
  const sidecar = sidecarPath(root, stamp, stem);
  for (const file of [sidecar, image]) {
    if (isFile(file)) continue;
    const missing = `${RUNS_DIR}/${stamp}/${IMAGES_DIR}/${path.basename(file)}`;
    throw new PlanError(
      `${missing} is missing, and the log calls step ${ordinal} done - matte keys the edition the record describes, or none of it`,
    );
  }
  return { step: step.step, stem, name: `${stem}${ext}`, image, sidecar };
}

/**
 * `{ code, lines, files, counts }`, shaped like `verify` and `export`. Every code is 0: a frame the
 * codec refuses is a `skip` line, not a failure of the record, exactly as `verify` treats one; the
 * plan errors are the flags, the run and a done step whose files are gone, all at exit 3.
 */
export function matteEdition(options = {}) {
  const { root = process.cwd(), run = '', key = '', tolerance = '' } = options;
  const colour = keyOf(key);
  const range = toleranceOf(tolerance);
  const stamp = chooseStamp(root, run, 'there is nothing to key yet');

  const read = readEvents(eventsPath(root, stamp), { where: `${RUNS_DIR}/${stamp}/${EVENTS_FILE}` });
  const state = fold(read.events, emptyState(read.warnings));
  const done = stepList(state).filter((step) => step.status === 'done');
  if (done.length === 0) {
    throw new PlanError(`no step in ${RUNS_DIR}/${stamp}/ is done, and there is nothing to matte yet`);
  }
  const planned = done.map((step) => sourcesOf(root, stamp, step));

  const lines = [];
  for (const warning of state.warnings) lines.push(`warn  ${warning.message}`);

  let written = 0;
  let skipped = 0;
  let keyedTotal = 0;
  let leftTotal = 0;
  for (const one of planned) {
    const sourceWhere = `${RUNS_DIR}/${stamp}/${IMAGES_DIR}/${path.basename(one.image)}`;
    const targetWhere = `${RUNS_DIR}/${stamp}/${IMAGES_DIR}/${one.stem}.rgba.png`;
    let data;
    try {
      data = readFileSync(one.image);
    } catch (error) {
      throw new EnvironmentError(`${sourceWhere} cannot be read: ${error.message}`);
    }
    const frame = pngRead(data);
    if (frame.ok !== true) {
      lines.push(`${'skip'.padEnd(LABEL_WIDTH)}${sourceWhere}  could not be read: ${frame.reason}`);
      skipped += 1;
      continue;
    }

    const total = frame.width * frame.height;
    const rgba = Buffer.alloc(total * 4);
    let keyed = 0;
    for (let index = 0; index < total; index += 1) {
      const at = index * 3;
      const red = frame.pixels[at];
      const green = frame.pixels[at + 1];
      const blue = frame.pixels[at + 2];
      const distance = Math.max(
        Math.abs(red - colour.red),
        Math.abs(green - colour.green),
        Math.abs(blue - colour.blue),
      );
      const isKey = distance <= range;
      if (isKey) keyed += 1;
      const out = index * 4;
      rgba[out] = red;
      rgba[out + 1] = green;
      rgba[out + 2] = blue;
      rgba[out + 3] = isKey ? 0 : frame.alpha[index];
    }
    const leftOver = total - keyed;

    const encoded = pngWrite({ width: frame.width, height: frame.height, pixels: rgba });
    if (encoded.ok !== true) {
      lines.push(`${'skip'.padEnd(LABEL_WIDTH)}${sourceWhere}  could not be keyed: ${encoded.reason}`);
      skipped += 1;
      continue;
    }

    const record = {
      version: MATTE_VERSION,
      key: colour.hex,
      tolerance: range,
      step: one.step,
      stem: one.stem,
      pixelsKeyed: keyed,
      pixelsLeftOver: leftOver,
      bytes: encoded.bytes.length,
      sha256: sha256(encoded.bytes),
    };
    // Record first, image second, the order `shots.js` writes a shot in: a kill between the two
    // leaves a record with no image, which a second matte pass overwrites, and never an image
    // nobody can explain.
    writeAtomic(mattePath(root, stamp, one.stem), `${JSON.stringify(record, null, 2)}\n`);
    writeAtomic(rgbaPath(root, stamp, one.stem), encoded.bytes);

    written += 1;
    keyedTotal += keyed;
    leftTotal += leftOver;
    lines.push(
      `${'matte'.padEnd(LABEL_WIDTH)}${targetWhere}  ${keyed} keyed, ${leftOver} left over`,
    );
  }

  const pairs = written === 1 ? 'pair' : 'pairs';
  const skipNote = skipped === 0 ? '' : `, ${skipped} skip`;
  lines.push(
    `${'wrote'.padEnd(LABEL_WIDTH)}${RUNS_DIR}/${stamp}/${IMAGES_DIR}/ - ${written} matte ${pairs}, ` +
      `${keyedTotal} keyed, ${leftTotal} left over${skipNote}`,
  );
  return {
    code: 0,
    lines,
    files: written,
    counts: { keyed: keyedTotal, leftOver: leftTotal, skip: skipped },
  };
}
