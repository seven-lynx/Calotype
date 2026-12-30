// An asset is the edition leaving the screen for another project: every step the log calls done,
// cropped to one project slot and written at that slot's exact pixels under
// `runs/<stamp>/assets/<slot>/`, with an `assets.json` that records - for each image - the step, the
// source file, the written file and both hashes.
//
// The source image, its sidecar and the log are never rewritten. A run's `sha256` describes the bytes
// the engine returned and `verify` re-hashes them, so a crop over the file it recorded would make every
// image disagree with the edition that made it. The asset is a second file and a second record, and the
// manifest is the only claim it makes: these pixels came from those pixels, by this crop, at this scale.
//
// The slot comes from `slots.js` and the crop from `frame.js`; this module decides which steps, which
// files and what the record says. A frame the PNG codec refuses is a `skip` line and not a crash, because
// a `.jpg` answer is already a step `verify` handles, and one unreadable artefact is a sentence on the
// screen rather than a stack trace in the middle of an edition.
//
// Nothing here opens a socket or reads the clock: the verb reads the log, the images and one flag, and
// writes one directory per slot.

import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { EnvironmentError, PlanError } from './errors.js';
import { coverFrame } from './frame.js';
import { writeAtomic } from './fsx.js';
import { readEvents } from './journal.js';
import { keyFrame, keyOf, toleranceOf } from './key.js';
import { NAME_PATTERN } from './naming.js';
import {
  ASSETS_DIR,
  EVENTS_FILE,
  IMAGES_DIR,
  RUNS_DIR,
  assetImagePath,
  assetJsonPath,
  eventsPath,
  imagePath,
  sidecarPath,
} from './paths.js';
import { pngRead, pngWrite } from './png.js';
import { sha256 } from './shots.js';
import { DEFAULT_SLOT, slotOf } from './slots.js';
import { emptyState, fold, stepList } from './state.js';
import { chooseStamp } from './status.js';

/** The `version` every asset manifest carries (D6). Bumped only when a field's meaning changes. */
export const ASSET_VERSION = 1;

/** The column every headline sits in, the width `status`, `plan`, `verify` and `matte` use. */
const LABEL_WIDTH = 8;

/** Four digits, because that is what `naming.js` puts in front of a step. */
const STEP_WIDTH = 4;

/** The stem of the image the log says this step wrote, judged by `naming.js`'s own pattern. */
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
 * asset on step one. This is `export`'s and `matte`'s rule: the log calls the step done, and a done step
 * whose files are gone is a hole to report, not a step to skip.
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
      `${missing} is missing, and the log calls step ${ordinal} done - assets writes the edition the record describes, or none of it`,
    );
  }
  return { step: step.step, stem, name: `${stem}${ext}`, image, sidecar };
}

/** Four bytes a pixel, which is the one shape `pngWrite` encodes. */
function rgbaOf(frame) {
  const out = Buffer.alloc(frame.width * frame.height * 4);
  for (let index = 0; index < frame.width * frame.height; index += 1) {
    const from = index * 3;
    const to = index * 4;
    out[to] = frame.pixels[from];
    out[to + 1] = frame.pixels[from + 1];
    out[to + 2] = frame.pixels[from + 2];
    out[to + 3] = frame.alpha[index];
  }
  return out;
}

/**
 * `{ code, lines, files, counts }`, shaped like `verify`, `export` and `matte`. Every code is 0: a frame
 * the codec refuses is a `skip` line, not a failure of the record. The plan errors are the flag, the run
 * and a done step whose files are gone, all at exit 3.
 */
export function assetsEdition(options = {}) {
  const { root = process.cwd(), run = '', slot = '', key = '', tolerance = '' } = options;
  const chosen = slotOf(slot === '' ? DEFAULT_SLOT : slot);
  // A key makes the alpha at the frame's own size, before the crop, so a soft edge keeps its gradient:
  // `keyFrame` edits a copy of the frame's alpha and `coverFrame` then carries that alpha through the
  // resample with the color. A tolerance with no key is inert, and an inert flag is refused rather than
  // read and forgotten.
  const colour = key === '' ? null : keyOf(key, 'assets');
  const range = toleranceOf(tolerance);
  if (colour === null && range !== 0) {
    throw new PlanError('assets has no --key to apply --tolerance to - name the color, or drop the tolerance');
  }
  const stamp = chooseStamp(root, run, 'there is nothing to write yet');

  const read = readEvents(eventsPath(root, stamp), { where: `${RUNS_DIR}/${stamp}/${EVENTS_FILE}` });
  const state = fold(read.events, emptyState(read.warnings));
  const done = stepList(state).filter((step) => step.status === 'done');
  if (done.length === 0) {
    throw new PlanError(`no step in ${RUNS_DIR}/${stamp}/ is done, and there is nothing to write yet`);
  }
  const planned = done.map((step) => sourcesOf(root, stamp, step));

  const lines = [];
  for (const warning of state.warnings) lines.push(`warn  ${warning.message}`);

  const images = [];
  let skipped = 0;
  for (const one of planned) {
    const sourceWhere = `${RUNS_DIR}/${stamp}/${IMAGES_DIR}/${path.basename(one.image)}`;
    const targetWhere = `${RUNS_DIR}/${stamp}/${ASSETS_DIR}/${chosen.name}/${one.stem}.png`;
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

    const working = colour === null ? frame : keyFrame(frame, colour, range);
    const cropped = coverFrame(working, { width: chosen.width, height: chosen.height });
    if (cropped.ok !== true) {
      lines.push(`${'skip'.padEnd(LABEL_WIDTH)}${sourceWhere}  could not be cropped: ${cropped.reason}`);
      skipped += 1;
      continue;
    }

    const encoded = pngWrite({ width: cropped.width, height: cropped.height, pixels: rgbaOf(cropped) });
    if (encoded.ok !== true) {
      lines.push(`${'skip'.padEnd(LABEL_WIDTH)}${sourceWhere}  could not be written: ${encoded.reason}`);
      skipped += 1;
      continue;
    }

    writeAtomic(assetImagePath(root, stamp, chosen.name, one.stem), encoded.bytes);
    images.push({
      step: one.step,
      source: `${IMAGES_DIR}/${one.name}`,
      file: `${ASSETS_DIR}/${chosen.name}/${one.stem}.png`,
      sourceSha256: sha256(data),
      sha256: sha256(encoded.bytes),
      bytes: encoded.bytes.length,
      width: cropped.width,
      height: cropped.height,
      scaled: cropped.scaled,
      crop: cropped.crop,
      ...(colour === null ? {} : { keyed: working.keyed }),
    });
    lines.push(
      `${'asset'.padEnd(LABEL_WIDTH)}${targetWhere}  ${cropped.width}x${cropped.height} from ` +
        `${frame.width}x${frame.height} (${cropped.scaled})` +
        (colour === null ? '' : `, ${working.keyed} keyed`),
    );
  }

  // The manifest lands last and is rewritten whole: it only ever names a file that already exists, and a
  // second `assets` replaces the list instead of appending a second set of the same steps.
  const manifest = {
    version: ASSET_VERSION,
    stamp,
    slot: { name: chosen.name, width: chosen.width, height: chosen.height, note: chosen.note },
    key: colour === null ? null : colour.hex,
    tolerance: range,
    images,
  };
  writeAtomic(assetJsonPath(root, stamp, chosen.name), `${JSON.stringify(manifest, null, 2)}\n`);

  const count = images.length === 1 ? 'image' : 'images';
  const skipNote = skipped === 0 ? '' : `, ${skipped} skip`;
  lines.push(
    `${'wrote'.padEnd(LABEL_WIDTH)}${RUNS_DIR}/${stamp}/${ASSETS_DIR}/${chosen.name}/ - ${images.length} ${count} at ` +
      `${chosen.width}x${chosen.height}${skipNote}`,
  );
  return {
    code: 0,
    lines,
    files: images.length,
    counts: { written: images.length, skip: skipped },
  };
}
