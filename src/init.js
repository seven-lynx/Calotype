// `init` is the only verb that provisions a project, and it writes exactly the five things a first
// `doctor` can read: the config, one profile, one template, one vars grid, and the graph that
// profile names. The grid matters more than it looks: a single-row CSV is what makes the second
// run a batch instead of a repeat. The graph matters because a profile that names a file nobody
// wrote is a render that fails after `doctor` said the project was fine.
//
// Idempotent: a second run keeps what is there and says so, because `init` is run again by
// everyone who clones. It overwrites only with `--force`, since a profile carries a license
// choice and a template carries wording that took thought.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';

import { DEFAULTS } from './config.js';
import { EnvironmentError } from './errors.js';
import { writeAtomic } from './fsx.js';
import {
  configPath,
  gitignorePath,
  graphPath,
  graphsDir,
  profilePath,
  profilesDir,
  templatePath,
  templatesDir,
  varsDir,
  varsPath,
} from './paths.js';
import { weightFiles } from './profiles.js';

/**
 * The graph `init` copies in, read from this package rather than repeated here: the shipped file
 * is the one the suite loads, and two copies of a node chain would drift the first time a node is
 * renamed upstream.
 */
const GRAPH = readFileSync(new URL('../graphs/flux2.json', import.meta.url), 'utf8');

/**
 * The three files a graph reads, named the way docs/install.md lays ComfyUI out. They are kept in
 * one object because `files` is derived from them: a profile whose `files` disagrees with its
 * `model` is a weights check that passes on a machine with no weights.
 *
 * The names are the ones the repositories publish, and a hyphen out of place is the whole defect:
 * `black-forest-labs/FLUX.2-klein-4b-fp8` for the transformer, `Comfy-Org/Flux-2-Klein-4B` under
 * `split_files/text_encoders` for the encoder - bf16, because that repo ships no fp8 build and the
 * only quantized one is fp4, which is Blackwell - and `Comfy-Org/flux2-dev` for the VAE. A name
 * nobody publishes is a `doctor` check that can only fail and a `run` that submits a `unet_name` the
 * engine has never heard of, which is a node error and not a missing file.
 */
const WEIGHTS = {
  model: 'flux-2-klein-4b-fp8.safetensors',
  textEncoder: 'qwen_3_4b.safetensors',
  vae: 'flux2-vae.safetensors',
};

/**
 * Apache-2.0, four steps, fits an 8 GiB card: the default has no license arithmetic in it. No
 * `name` key: the profile is called `klein-4b-fp8` because that is what the file is called, and a
 * second copy of the name inside the file is a second thing to keep in step. No `scheduler` key
 * either, and that one was a defect: `graphs/flux2.json` declares no scheduler, so `run` printed
 * `warn klein-4b-fp8.scheduler is "simple" ... declares no scheduler` on every image of every run
 * of a project nobody had edited. A profile `init` writes should be one its own graph can honor.
 */
const PROFILE = {
  note: 'FLUX.2 klein 4B, Apache-2.0: unrestricted commercial use. Set files to the names your ComfyUI installation has.',
  graph: 'flux2',
  ...WEIGHTS,
  width: 1024,
  height: 1024,
  steps: 4,
  cfg: 1,
  sampler: 'euler',
  license: 'apache-2.0',
  expect: { vramGb: 5, secPerImage: null },
  files: weightFiles(WEIGHTS),
};

const TEMPLATE = `---
profile: klein-4b-fp8
count: 1
---
{{product}} on {{surface}}, soft window light, 35mm film, no text overlays
`;

const VARS = `product,surface
a matte black coffee tumbler,a weathered oak desk
a cream knit sweater,raw linen
`;

/**
 * The other starter pair: one whole sentence per row, which is how a prompt written by hand
 * arrives. The template is the sentence and the grid is a label plus it, so `variant` is the file
 * name and `prompt` is the whole body. A project scaffolded this way has one template and one grid,
 * which is what bare `plan` prices.
 */
const PROMPT_TEMPLATE = `---
profile: klein-4b-fp8
count: 1
---
{{prompt}}
`;

const PROMPT_VARS = `variant,prompt
window-light,a matte black coffee tumbler on a weathered oak desk in soft window light
linen,a cream knit sweater on raw linen in soft window light
`;

const CONFIG = () => ({
  ...DEFAULTS,
  engine: { ...DEFAULTS.engine, home: '' },
});

function writeFile(file, text, force) {
  if (existsSync(file) && !force) return { file, state: 'kept' };
  writeAtomic(file, text);
  return { file, state: 'wrote' };
}

function ensureDir(dir) {
  if (existsSync(dir)) return 'kept';
  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    throw new EnvironmentError(`${dir} cannot be created: ${error.message}`);
  }
  return 'wrote';
}

/**
 * `runs/` in the project's own ignore file. A run is an artifact: an edition of images and the
 * log that explains them, which belongs on the machine that made it and not in the diff of a
 * template change.
 */
function ensureIgnore(root) {
  const file = gitignorePath(root);
  const line = 'runs/';
  const has = (text) => text.split(/\r?\n/).some((entry) => entry.trim() === line || entry.trim() === `/${line}`);
  if (!existsSync(file)) {
    writeAtomic(file, `${line}\n`);
    return { file, state: 'wrote' };
  }
  const text = readFileSync(file, 'utf8');
  if (has(text)) return { file, state: 'kept' };
  const glued = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  writeAtomic(file, `${glued}${line}\n`);
  return { file, state: 'wrote' };
}

export function init({ root = process.cwd(), force = false, promptCsv = false } = {}) {
  const lines = [];
  const written = [];

  for (const dir of [templatesDir(root), profilesDir(root), varsDir(root), graphsDir(root)]) {
    const state = ensureDir(dir);
    lines.push(`${state.padEnd(7)}${dir}`);
  }

  const starter = promptCsv
    ? { template: ['prompt', PROMPT_TEMPLATE], vars: ['prompts', PROMPT_VARS] }
    : { template: ['smoke', TEMPLATE], vars: ['example', VARS] };
  const files = [
    ['config', configPath(root), `${JSON.stringify(CONFIG(), null, 2)}\n`],
    ['profile', profilePath(root, 'klein-4b-fp8'), `${JSON.stringify(PROFILE, null, 2)}\n`],
    ['template', templatePath(root, starter.template[0]), starter.template[1]],
    ['vars', varsPath(root, starter.vars[0]), starter.vars[1]],
    ['graph', graphPath(root, 'flux2'), GRAPH],
  ];

  for (const [, file, text] of files) {
    const result = writeFile(file, text, force);
    lines.push(`${result.state.padEnd(7)}${result.file}`);
    written.push(result.file);
  }

  const ignore = ensureIgnore(root);
  lines.push(`${ignore.state.padEnd(7)}${ignore.file}${ignore.state === 'wrote' ? ' (+runs/)' : ''}`);

  lines.push('');
  lines.push('next    calotype doctor');

  return { code: 0, lines, root, files: written, ignore: ignore.file };
}
