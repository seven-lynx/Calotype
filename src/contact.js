// A contact sheet turns the edition a log describes into one page a person can judge: every done image
// shrunk to a thumbnail, arranged in a row-major grid, with its step ordinal burned into the cell, and
// a record beside it naming the profile, the inputs and the order the thumbnails were drawn in.
//
// The sheet is derived, never a record of a render: the log, the images, the sidecars and `run.json`
// are read and nothing is rewritten. `contact.png` and `contact.md` sit beside the log they folded, not
// under `images/`, because they describe the run rather than one step, and `contact.md` carries the
// step order so the sheet is reproducible from the same edition the way `run.csv` is.
//
// A frame the codec refuses is a `skip` line and not a crash, the rule `matte` and `verify` keep: one
// unreadable artefact is a sentence on the screen, and a sheet missing one cell still shows the rest.
// Nothing here opens a socket, reads the clock or touches the engine.

import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { EnvironmentError, PlanError } from './errors.js';
import { writeAtomic } from './fsx.js';
import { readEvents } from './journal.js';
import { NAME_PATTERN } from './naming.js';
import {
  CONTACT_MD,
  CONTACT_PNG,
  EVENTS_FILE,
  IMAGES_DIR,
  RUNS_DIR,
  RUN_JSON,
  contactMdPath,
  contactPngPath,
  criticPath,
  eventsPath,
  imagePath,
  runJsonPath,
  sidecarPath,
} from './paths.js';
import { pngRead, pngScale, pngWrite } from './png.js';
import { emptyState, fold, stepList } from './state.js';
import { chooseStamp } from './status.js';

/** The column every headline sits in, the width `status`, `plan`, `matte` and `verify` use. */
const LABEL_WIDTH = 8;

/** Four digits, because that is what `naming.js` puts in front of a step. */
const STEP_WIDTH = 4;

/** The thumbnail edge when `--size` is absent: large enough to judge a composition, small enough to read. */
export const DEFAULT_SIZE = 160;

/** The smallest edge a four-digit ordinal still fits inside, and the largest a sheet is allowed to be. */
export const MIN_SIZE = 32;
export const MAX_SIZE = 512;

/** The gutter between cells, in pixels. */
const GAP = 8;

/** The sheet's ground, caption band and ordinal colors. */
const GROUND = [32, 32, 32];
const BAND = [0, 0, 0];
const INK = [255, 255, 255];

/** The 5x7 digits, one array of seven five-bit rows per glyph, so a step number can be burned in. */
const DIGITS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
};

/**
 * The thumbnail edge: blank means the default, and anything that is not a whole number from 32 to 512
 * is a plan error naming the flag, the shape `matte` uses for `--tolerance`.
 */
function sizeOf(value) {
  const text = String(value ?? '').trim();
  if (text === '') return DEFAULT_SIZE;
  if (!/^\d+$/.test(text)) {
    throw new PlanError(`--size ${JSON.stringify(String(value))} is not a whole number from ${MIN_SIZE} to ${MAX_SIZE}`);
  }
  const size = Number(text);
  if (!Number.isSafeInteger(size) || size < MIN_SIZE || size > MAX_SIZE) {
    throw new PlanError(`--size ${JSON.stringify(String(value))} is not a whole number from ${MIN_SIZE} to ${MAX_SIZE}`);
  }
  return size;
}

/** The stem the log recorded, judged by `naming.js`'s own pattern, the check `matte` makes. */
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
 * One done step's image and sidecar, judged before the first read so a hole on step three costs no
 * sheet on step one. This is `export`'s and `matte`'s rule: the log calls the step done, and a done
 * step whose files are gone is a hole to report and not a step to skip.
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
      `${missing} is missing, and the log calls step ${ordinal} done - contact draws the edition the record describes, or none of it`,
    );
  }
  return { step: step.step, stem, name: `${stem}${ext}`, image, row: rowOf(sidecar, stem) };
}

/**
 * The manifest `run` wrote before its first image: the profile, template and grid `contact.md` records
 * so the sheet names the same edition its log does. A missing or malformed manifest is the operator's
 * project at exit 3, the reading `resume` gives it.
 */
function manifestOf(root, stamp) {
  const where = `${RUNS_DIR}/${stamp}/${RUN_JSON}`;
  let text;
  try {
    text = readFileSync(runJsonPath(root, stamp), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new PlanError(
        `${where} is missing - contact records the profile the edition was made from, and a run writes its manifest before its first image`,
      );
    }
    throw new EnvironmentError(`${where} cannot be read: ${error.message}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new PlanError(`${where} is not JSON - whatever wrote over it took the profile it named with it`);
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new PlanError(`${where} is not a manifest - it holds ${JSON.stringify(manifest)}`);
  }
  const profile = typeof manifest.profile?.name === 'string' ? manifest.profile.name.trim() : '';
  if (profile === '') {
    throw new PlanError(`${where} names no profile, so the sheet has nothing to say about how the edition was made`);
  }
  const pairs =
    Array.isArray(manifest.editions) && manifest.editions.length > 0
      ? manifest.editions
      : [{ template: manifest.template, vars: manifest.vars }];
  const templates = pairs
    .map((entry) => (typeof entry?.template?.file === 'string' ? entry.template.file : ''))
    .filter((file) => file !== '');
  const vars = pairs
    .map((entry) => (typeof entry?.vars?.file === 'string' ? entry.vars.file : ''))
    .filter((file) => file !== '');
  const crosses = pairs
    .map((entry) => (typeof entry?.vars?.cross?.file === 'string' ? entry.vars.cross.file : ''))
    .filter((file) => file !== '');
  return {
    profile,
    hash: typeof manifest.profile?.hash === 'string' ? manifest.profile.hash : '',
    templates,
    vars,
    crosses,
  };
}

/** The row name a stem carries between its two `__` separators (`naming.js`'s shape). */
function rowName(stem) {
  const parts = stem.split('__');
  return parts.length >= 2 ? parts[1] : stem;
}

/**
 * The row the sidecar recorded, falling back to the stem's own slug when the record is absent or holds
 * no name: the sheet's column is for a person, and a slug still says which row the picture is.
 */
function rowOf(sidecar, stem) {
  try {
    const record = JSON.parse(readFileSync(sidecar, 'utf8'));
    if (typeof record?.name === 'string' && record.name.trim() !== '') return record.name.trim();
  } catch {
    // A sidecar that is not readable JSON is `verify`'s finding; the sheet still shows the file it was drawn from.
  }
  return rowName(stem);
}

/** One pixel block set opaque, walking the sheet's RGBA buffer row by row. */
function fill(rgba, width, x, y, w, h, color) {
  for (let py = y; py < y + h; py += 1) {
    for (let px = x; px < x + w; px += 1) {
      const at = (py * width + px) * 4;
      rgba[at] = color[0];
      rgba[at + 1] = color[1];
      rgba[at + 2] = color[2];
      rgba[at + 3] = 255;
    }
  }
}

/**
 * The scale and height of the caption band for a cell wide enough for `digits` glyphs: the largest
 * whole multiple that leaves a 3px margin each side, so a 32px cell still fits four digits at 1x.
 */
function captionOf(size, digits) {
  const unit = digits * 5 + (digits - 1);
  const scale = Math.max(1, Math.floor((size - 6) / unit));
  return { scale, band: 7 * scale + 6 };
}

/** One glyph drawn at `(dx, dy)`: each lit bit of the 5x7 table becomes a `scale`-pixel block. */
function drawGlyph(rgba, width, dx, dy, glyph, scale) {
  for (let row = 0; row < glyph.length; row += 1) {
    for (let col = 0; col < glyph[row].length; col += 1) {
      if (glyph[row][col] !== '1') continue;
      fill(rgba, width, dx + col * scale, dy + row * scale, scale, scale, INK);
    }
  }
}

/**
 * One thumbnail pasted over the ground, blended by its alpha, then its ordinal burned into a black band
 * across the bottom of the cell. The band is drawn after the paste, so the digits are never covered.
 */
function paintCell(rgba, width, x, y, size, scaled, ordinal) {
  const edge = scaled.width;
  const ox = x + Math.floor((size - edge) / 2);
  const oy = y + Math.floor((size - edge) / 2);
  for (let py = 0; py < edge; py += 1) {
    for (let px = 0; px < edge; px += 1) {
      const source = py * edge + px;
      const at = ((oy + py) * width + (ox + px)) * 4;
      const alpha = scaled.alpha[source];
      const inv = 255 - alpha;
      rgba[at] = Math.round((scaled.pixels[source * 3] * alpha + rgba[at] * inv) / 255);
      rgba[at + 1] = Math.round((scaled.pixels[source * 3 + 1] * alpha + rgba[at + 1] * inv) / 255);
      rgba[at + 2] = Math.round((scaled.pixels[source * 3 + 2] * alpha + rgba[at + 2] * inv) / 255);
      rgba[at + 3] = 255;
    }
  }

  const text = String(ordinal).padStart(STEP_WIDTH, '0');
  const { scale, band } = captionOf(size, text.length);
  const bandY = y + size - band;
  fill(rgba, width, x, bandY, size, band, BAND);
  const glyphWidth = 5 * scale;
  const advance = glyphWidth + scale;
  const textWidth = text.length * glyphWidth + (text.length - 1) * scale;
  let dx = x + Math.floor((size - textWidth) / 2);
  const dy = bandY + Math.floor((band - 7 * scale) / 2);
  for (const char of text) {
    drawGlyph(rgba, width, dx, dy, DIGITS[char], scale);
    dx += advance;
  }
}

/** The grid's shape: `ceil(sqrt(n))` columns, so a square edition lands square and every count is stable. */
export function gridOf(count) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(count)));
  return { columns, rows: Math.ceil(count / columns) };
}

/**
 * The whole sheet from its thumbnails: a dark ground, a gutter around and between cells, each cell a
 * thumbnail with its step burned in, encoded as one PNG. Every number is derived from the count and
 * `--size`, so the same edition and size make the same bytes.
 */
function renderSheet(cells, size) {
  const { columns, rows } = gridOf(cells.length);
  const width = columns * size + (columns + 1) * GAP;
  const height = rows * size + (rows + 1) * GAP;
  const rgba = Buffer.alloc(width * height * 4);
  fill(rgba, width, 0, 0, width, height, GROUND);
  cells.forEach((cell, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = GAP + column * (size + GAP);
    const y = GAP + row * (size + GAP);
    paintCell(rgba, width, x, y, size, cell.scaled, cell.step);
  });
  const encoded = pngWrite({ width, height, pixels: rgba });
  if (encoded.ok !== true) throw new EnvironmentError(`contact.png could not be encoded: ${encoded.reason}`);
  return { bytes: encoded.bytes, width, height, columns, rows };
}

/** The `contact.md` page: what the sheet is, the inputs it names, and one row per step in order. */
function renderContact({ stamp, manifest, size, columns, steps, hasCritic }) {
  const drawn = steps.filter((step) => step.drawn).length;
  const skipped = steps.length - drawn;
  const thumbnails = `${drawn} ${drawn === 1 ? 'thumbnail' : 'thumbnails'}`;
  const columnCount = `${columns} ${columns === 1 ? 'column' : 'columns'}`;
  const skipNote = skipped === 0 ? '' : `, ${skipped} skip`;
  const lines = [
    `# ${RUNS_DIR}/${stamp}/${CONTACT_MD}`,
    '',
    `contact sheet of the steps the log calls done: ${thumbnails}, ${columnCount} at ${size} px${skipNote}`,
    '',
    `![contact sheet](${CONTACT_PNG})`,
    '',
  ];
  if (hasCritic) {
    lines.push("See also [critic.md](critic.md) - the vision model's reading of these images.", '');
  }
  lines.push(
    `- profile: ${manifest.profile}${manifest.hash === '' ? '' : ` (${manifest.hash})`}`,
    `- template: ${manifest.templates.join(', ')}`,
    `- vars: ${manifest.vars.join(', ')}`,
    ...(manifest.crosses.length === 0 ? [] : [`- cross: ${manifest.crosses.join(', ')}`]),
    `- size: ${size}`,
    `- columns: ${columns}`,
    '',
    '## steps',
    '',
    '| step | image | row | sheet |',
    '| --- | --- | --- | --- |',
  );
  for (const step of steps) {
    lines.push(
      `| ${String(step.step).padStart(STEP_WIDTH, '0')} | ${step.file} | ${step.row} | ${step.drawn ? 'drawn' : 'skip'} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Adds the sheet link to a `critic.md` that predates the sheet, after its first heading and only once:
 * the page belongs to `critic`, and a second pass of `contact` has nothing to add to a review that
 * already names it. A missing or unreadable review is not this verb's failure to report.
 */
function linkCritic(root, stamp) {
  const file = criticPath(root, stamp);
  if (!isFile(file)) return false;
  let markdown;
  try {
    markdown = readFileSync(file, 'utf8');
  } catch {
    return false;
  }
  if (markdown.includes(`](${CONTACT_PNG})`)) return false;
  const lines = markdown.split(/\r?\n/);
  const entry = `![contact sheet](${CONTACT_PNG})`;
  if (lines.length > 0 && lines[0].startsWith('# ')) {
    let at = 1;
    if (lines[at] === '') at += 1;
    lines.splice(at, 0, entry, '');
  } else {
    lines.unshift(entry, '');
  }
  writeAtomic(file, lines.join('\n'));
  return true;
}

/**
 * `{ code, lines, files, counts }`, shaped like `matte` and `verify`. Every code is 0: a frame the
 * codec refuses is a `skip` line, and the plan errors are the flags, the run, the manifest and a done
 * step whose files are gone, all at exit 3. A run whose every frame was skipped writes nothing and
 * says so, because a grid with no cell would be a sheet claiming an edition it does not show.
 */
export function contactSheet(options = {}) {
  const { root = process.cwd(), run = '', size = '' } = options;
  const edge = sizeOf(size);
  const stamp = chooseStamp(root, run, 'there is nothing to contact yet');
  const manifest = manifestOf(root, stamp);

  const read = readEvents(eventsPath(root, stamp), { where: `${RUNS_DIR}/${stamp}/${EVENTS_FILE}` });
  const state = fold(read.events, emptyState(read.warnings));
  const done = stepList(state).filter((step) => step.status === 'done');
  if (done.length === 0) {
    throw new PlanError(`no step in ${RUNS_DIR}/${stamp}/ is done, and there is nothing to contact yet`);
  }
  const planned = done.map((step) => sourcesOf(root, stamp, step));

  const lines = [];
  for (const warning of state.warnings) lines.push(`warn  ${warning.message}`);

  const cells = [];
  const steps = [];
  let skipped = 0;
  for (const one of planned) {
    const sourceWhere = `${RUNS_DIR}/${stamp}/${IMAGES_DIR}/${one.name}`;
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
      steps.push({ step: one.step, stem: one.stem, file: one.name, row: one.row, drawn: false });
      continue;
    }
    const scaled = pngScale(data, Math.min(edge, frame.width, frame.height));
    if (scaled.ok !== true) {
      lines.push(`${'skip'.padEnd(LABEL_WIDTH)}${sourceWhere}  could not be scaled: ${scaled.reason}`);
      skipped += 1;
      steps.push({ step: one.step, stem: one.stem, file: one.name, row: one.row, drawn: false });
      continue;
    }
    cells.push({ step: one.step, scaled });
    steps.push({ step: one.step, stem: one.stem, file: one.name, row: one.row, drawn: true });
  }

  if (cells.length === 0) {
    lines.push(
      `${'skip'.padEnd(LABEL_WIDTH)}${RUNS_DIR}/${stamp}/  every done image could not be read, so there is no sheet`,
    );
    return { code: 0, lines, files: 0, counts: { thumbnails: 0, skip: skipped } };
  }

  const sheet = renderSheet(cells, edge);
  const hasCritic = isFile(criticPath(root, stamp));
  // Record first, image second, the order `shots.js` and `matte.js` write in: a kill between the two
  // leaves a record whose image is absent, which a second pass overwrites, never an image nobody can name.
  writeAtomic(
    contactMdPath(root, stamp),
    renderContact({ stamp, manifest, size: edge, columns: sheet.columns, steps, hasCritic }),
  );
  writeAtomic(contactPngPath(root, stamp), sheet.bytes);
  linkCritic(root, stamp);

  const skipNote = skipped === 0 ? '' : `, ${skipped} skip`;
  const drawn = cells.length;
  const thumbnails = `${drawn} ${drawn === 1 ? 'thumbnail' : 'thumbnails'}`;
  const columns = `${sheet.columns} ${sheet.columns === 1 ? 'column' : 'columns'}`;
  lines.push(
    `${'sheet'.padEnd(LABEL_WIDTH)}${RUNS_DIR}/${stamp}/${CONTACT_PNG}  ${thumbnails}, ${columns}, ${edge} px${skipNote}`,
  );
  lines.push(`${'wrote'.padEnd(LABEL_WIDTH)}${RUNS_DIR}/${stamp}/${CONTACT_MD}`);
  return { code: 0, lines, files: drawn, counts: { thumbnails: drawn, skip: skipped } };
}
