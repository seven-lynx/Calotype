// Where a project and a run live on disk. Every path the tool touches is spelled here, so
// the layout has exactly one implementation and `init`, `doctor` and a later `run` cannot
// disagree about it.
//
// A run is a directory named for the millisecond it started, and everything it produces sits
// inside it: the log that is the record, the human mirror of that log, the images, and the
// sidecar beside each image.

import path from 'node:path';

export const RUNS_DIR = 'runs';
export const IMAGES_DIR = 'images';
export const EVENTS_FILE = 'events.jsonl';
export const RUN_LOG = 'run.log';
export const RUN_JSON = 'run.json';

/** The fold of the log as a spreadsheet: derived, rewritten whole, and beside the log it was read from. */
export const RUN_CSV = 'run.csv';

/**
 * What a vision model wrote about the images the log calls done: a reading of the run and not a part of
 * it, so it sits beside `run.csv` - derived, rewritten whole, and never an event.
 */
export const CRITIC_MD = 'critic.md';

/**
 * The sentinel a render reads between images (D3). It is a file and not a command because a sibling
 * `calotype pause` cannot reach a running render on Windows; a file in the run's own directory can.
 */
export const PAUSE_FILE = '.pause';
export const CONFIG_FILE = 'calotype.json';
export const TEMPLATES_DIR = 'templates';
export const VARS_DIR = 'vars';
export const PROFILES_DIR = 'profiles';
export const GRAPHS_DIR = 'graphs';
export const PROMPTS_DIR = 'prompts';

export function runsDir(root = process.cwd()) {
  return path.join(root, RUNS_DIR);
}

export function runDir(root, stamp) {
  return path.join(runsDir(root), stamp);
}

export function eventsPath(root, stamp) {
  return path.join(runDir(root, stamp), EVENTS_FILE);
}

export function runLogPath(root, stamp) {
  return path.join(runDir(root, stamp), RUN_LOG);
}

export function runJsonPath(root, stamp) {
  return path.join(runDir(root, stamp), RUN_JSON);
}

export function runCsvPath(root, stamp) {
  return path.join(runDir(root, stamp), RUN_CSV);
}

export function criticPath(root, stamp) {
  return path.join(runDir(root, stamp), CRITIC_MD);
}

/** Where a stop from outside the process is written: inside the run it stops, and nowhere else. */
export function pausePath(root, stamp) {
  return path.join(runDir(root, stamp), PAUSE_FILE);
}

export function imagesDir(root, stamp) {
  return path.join(runDir(root, stamp), IMAGES_DIR);
}

/** `<name>.png` (or `<name>.jpg` when the bytes are JPEG) under the run's `images/`. The name carries the index, the vars and the seed. */
export function imagePath(root, stamp, name, ext = '.png') {
  return path.join(imagesDir(root, stamp), `${name}${ext}`);
}

/** The provenance of one image, beside it, so an image is never separated from its prompt. */
export function sidecarPath(root, stamp, name) {
  return path.join(imagesDir(root, stamp), `${name}.json`);
}

/**
 * The matted copy of one image: RGBA, beside the original and never over it, so the hash a run
 * recorded still describes the bytes it wrote.
 */
export function rgbaPath(root, stamp, name) {
  return path.join(imagesDir(root, stamp), `${name}.rgba.png`);
}

/** The matte pass's record for one image, beside the sidecar whose pixels it keyed. */
export function mattePath(root, stamp, name) {
  return path.join(imagesDir(root, stamp), `${name}.matte.json`);
}

/**
 * The contact sheet: every done image as a thumbnail with its step burned in, so judging an edition is
 * one page and not N file opens. It sits beside the log it folded, never under `images/`, because it
 * describes the run rather than one step.
 */
export const CONTACT_PNG = 'contact.png';

/** The sheet's own record: the profile, the inputs and the step order the thumbnails were drawn in. */
export const CONTACT_MD = 'contact.md';

export function contactPngPath(root, stamp) {
  return path.join(runDir(root, stamp), CONTACT_PNG);
}

export function contactMdPath(root, stamp) {
  return path.join(runDir(root, stamp), CONTACT_MD);
}

/**
 * A slot's picture is derived from a done render and rewritten whole: it sits under `assets/<slot>/` so
 * two slots of one edition never overwrite each other, and the manifest beside the images is the record
 * that ties every written hash to the render it came from.
 */
export const ASSETS_DIR = 'assets';
export const ASSET_JSON = 'assets.json';

export function assetsDir(root, stamp, slot) {
  return path.join(runDir(root, stamp), ASSETS_DIR, slot);
}

export function assetJsonPath(root, stamp, slot) {
  return path.join(assetsDir(root, stamp, slot), ASSET_JSON);
}

export function assetImagePath(root, stamp, slot, stem) {
  return path.join(assetsDir(root, stamp, slot), `${stem}.png`);
}

/**
 * Where `assets --into DIR` writes: the operator's directory, resolved against the project root, so a
 * relative path is read from the tree the verb was pointed at and an absolute one lands where it says.
 */
export function assetIntoTarget(root, into) {
  return path.resolve(root, into);
}

export function configPath(root = process.cwd()) {
  return path.join(root, CONFIG_FILE);
}

/** The project's own ignore file: `runs/` is appended here when the directories are scaffolded. */
export function gitignorePath(root = process.cwd()) {
  return path.join(root, '.gitignore');
}

export function templatesDir(root = process.cwd()) {
  return path.join(root, TEMPLATES_DIR);
}

export function templatePath(root, name) {
  return path.join(templatesDir(root), `${name}.md`);
}

export function varsDir(root = process.cwd()) {
  return path.join(root, VARS_DIR);
}

export function varsPath(root, name) {
  return path.join(varsDir(root), `${name}.csv`);
}

export function profilesDir(root = process.cwd()) {
  return path.join(root, PROFILES_DIR);
}

export function profilePath(root, name) {
  return path.join(profilesDir(root), `${name}.json`);
}

export function graphsDir(root = process.cwd()) {
  return path.join(root, GRAPHS_DIR);
}

export function graphPath(root, name) {
  return path.join(graphsDir(root), `${name}.json`);
}

export function promptsDir(root = process.cwd()) {
  return path.join(root, PROMPTS_DIR);
}

/**
 * `prompts/<template>--<vars>.md`: named for both stems, so a second grid cannot overwrite the page a
 * first one wrote. It sits beside the template and the grid rather than under `runs/`, because it is
 * the operator's draft and not a record of anything that happened.
 */
export function promptPath(root, template, vars) {
  return path.join(promptsDir(root), `${template}--${vars}.md`);
}

/**
 * `2026-12-02T14-31-08-123Z`: sortable, and legal on Windows, where a colon in a directory
 * name is not. Milliseconds are in the name because two runs can start in the same second,
 * and the second one must not land inside the first one's directory.
 */
export function runStamp(now = new Date()) {
  const iso = new Date(now).toISOString();
  return `${iso.slice(0, 10)}T${iso.slice(11, 23).replace(/[:.]/g, '-')}Z`;
}
