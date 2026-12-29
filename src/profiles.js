// A profile is everything a render needs except the prompt: which weight files, what size,
// how many steps, what that model expects of the card, and what its license allows. Keeping
// the license in the profile is deliberate. The three models worth running in 2026 have three
// different answers to "may I sell this", and an answer that lives in a markdown file nobody
// opens before a run is not an answer.
//
// The provider decides what a profile must carry, because the two engines read different keys. A
// duck render sends the prompt and the size, so `model` is the client's `duck.model` and `steps` is
// no field of the request: a duck profile may omit both, and both are dropped from its render subset
// so editing either cannot move a seed that the picture would not move with. The version tag moves
// with the subset, so the change is a named derivation and not a silent reseed.
//
// A hosted service has terms, not a weight licence, so a duck profile may record `terms` - a sentence
// and the URL it was read at - in place of `license`. The field is shown beside a licence and never in
// its column: this tool does not interpret another party's terms, and a row in the licence table
// would be this tool claiming to.
//
// The hash is what makes a seed reproducible: change a step count and the seed changes with
// it, which is the honest behavior, because a different step count is a different graph. Change
// a comment and nothing moves, which is the other half of the same contract.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { PlanError } from './errors.js';
import { profilesDir } from './paths.js';

/**
 * Keys without which a profile cannot describe a render. `name` is not one of them: a profile is
 * named by its file, and a name inside the file can only disagree with it. `model` and `steps` are
 * skipped for the duck provider, which sends neither.
 */
export const REQUIRED = ['model', 'width', 'height', 'steps', 'license'];

/** The keys only a local ComfyUI graph reads. The duck request carries the prompt and the size. */
export const DUCK_INERT = ['model', 'steps'];

/**
 * The keys a seed may depend on: what the graph reads, in the order it reads them, and nothing
 * a human wrote. `note`, `description`, `expect`, `files`, `name`, `license` and `terms` are all
 * outside it - editing a comment must not re-render an edition that a resume would otherwise keep.
 */
export const RENDER_KEYS = [
  'model',
  'textEncoder',
  'vae',
  'width',
  'height',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'loras',
  'seedPolicy',
];

/** The preimage's version tag. Changing what is hashed is a new version, not a silent reseed. */
export const SEED_VERSION = 'seed:v1';

/** The duck preimage's tag: the same shape, with `model` and `steps` left out of the subset. */
export const DUCK_SEED_VERSION = 'seed:v1-duck';

/** The tag a provider's preimage starts with. */
export function seedVersion(provider = 'comfyui') {
  return provider === 'duck' ? DUCK_SEED_VERSION : SEED_VERSION;
}

/**
 * Where ComfyUI keeps each of the three weight files a profile names, relative to `engine.home`,
 * and the `files` list derived from them. `init` writes a profile from these names and `doctor
 * --fix` repairs one whose `files` disagree, so one derivation answers both verbs.
 */
const WEIGHT_DIRS = {
  model: 'models/diffusion_models',
  textEncoder: 'models/text_encoders',
  vae: 'models/vae',
};

export function weightFiles(profile) {
  return Object.entries(WEIGHT_DIRS)
    .map(([key, dir]) => (profile[key] ? `${dir}/${profile[key]}` : ''))
    .filter((relative) => relative !== '');
}

/**
 * What each license permits, in the words `doctor` prints. `ok: false` is not a warning: a
 * non-commercial profile is a plan error, and the tool says so before an image exists.
 */
export const LICENSES = {
  'apache-2.0': { ok: true, commercial: true, note: 'unrestricted commercial use' },
  'openrail++-m': { ok: true, commercial: true, note: 'commercial use with this license use restrictions' },
  'kommunity-1.0': {
    ok: true,
    commercial: 'conditional',
    note: 'commercial only under 5M USD gross annual revenue, with content filters and attribution',
  },
  'non-commercial': { ok: false, commercial: false, note: 'not licensed for commercial output' },
};

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

/**
 * The two strings a recorded set of terms has to carry: the sentence a person reads, and where it was
 * published. Prose about a hosted service's terms is not this tool's to summarize, so it is kept as
 * written and printed as written.
 */
function validateTerms(profile, terms) {
  const name = profile.name ?? '(unnamed)';
  if (terms === null || typeof terms !== 'object' || Array.isArray(terms)) {
    throw new PlanError(`profile ${name}: terms must hold an object with text and url`);
  }
  if (typeof terms.text !== 'string' || terms.text.trim() === '') {
    throw new PlanError(`profile ${name}: terms needs text - the sentence a person reads`);
  }
  if (typeof terms.url !== 'string' || terms.url.trim() === '') {
    throw new PlanError(`profile ${name}: terms needs url - where those terms are published`);
  }
  let parsed;
  try {
    parsed = new URL(terms.url);
  } catch {
    throw new PlanError(`profile ${name}: terms.url ${JSON.stringify(terms.url)} is not an absolute URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new PlanError(`profile ${name}: terms.url ${JSON.stringify(terms.url)} is ${parsed.protocol}, and terms are published over http or https`);
  }
}

/**
 * Throw a named error rather than returning a list: a profile that cannot describe a render
 * stops the verb that loaded it, and the message says which key is missing.
 */
export function validateProfile(profile, { provider = 'comfyui' } = {}) {
  if (profile === null || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new PlanError('profile: must hold a JSON object');
  }
  for (const key of REQUIRED) {
    if (provider === 'duck' && DUCK_INERT.includes(key)) continue;
    // A hosted service's terms are not a weight licence: with `terms` recorded, a duck profile needs
    // no licence of its own. ComfyUI reads weight files, so it keeps the licence and the table.
    if (provider === 'duck' && key === 'license' && profile.terms !== undefined) continue;
    const value = profile[key];
    const missing = value === undefined || value === null || value === '';
    if (missing) throw new PlanError(`profile ${profile.name ?? '(unnamed)'}: needs ${key}`);
  }
  for (const key of ['width', 'height', 'steps']) {
    if (provider === 'duck' && DUCK_INERT.includes(key) && profile[key] === undefined) continue;
    if (!isPositiveInteger(profile[key])) {
      throw new PlanError(`profile ${profile.name}: ${key} must be a positive whole number`);
    }
  }
  if (profile.cfg !== undefined && typeof profile.cfg !== 'number') {
    throw new PlanError(`profile ${profile.name}: cfg must be a number`);
  }
  if (profile.seedPolicy !== undefined && profile.seedPolicy !== 'derived') {
    throw new PlanError(
      `profile ${profile.name}: seedPolicy ${JSON.stringify(profile.seedPolicy)} is not supported - only "derived" is`,
    );
  }
  if (profile.terms !== undefined) validateTerms(profile, profile.terms);
  if (profile.license !== undefined && !(profile.license in LICENSES)) {
    throw new PlanError(`profile ${profile.name}: unknown license ${JSON.stringify(profile.license)}`);
  }
  if (profile.expect !== undefined && typeof profile.expect !== 'object') {
    throw new PlanError(`profile ${profile.name}: expect must be an object`);
  }
  return profile;
}

/** JSON with its keys sorted, so two objects that mean the same thing hash the same. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const pairs = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`);
    return `{${pairs.join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * The part of a profile a render reads, in `RENDER_KEYS` order, with the absent keys left out.
 * Omitted rather than nulled: a profile that says nothing about `loras` and one that says
 * `loras: []` are two different graphs, but not saying anything and not saying anything twice
 * has to hash the same, or every default added to `init` would reseed every existing project.
 */
export function renderSubset(profile, { provider = 'comfyui' } = {}) {
  const subset = {};
  for (const key of RENDER_KEYS) {
    if (provider === 'duck' && DUCK_INERT.includes(key)) continue;
    if (profile[key] !== undefined) subset[key] = profile[key];
  }
  return subset;
}

/** What is hashed: the version, then the subset with its keys sorted. */
export function seedPreimage(profile, { provider = 'comfyui' } = {}) {
  return `${seedVersion(provider)}|${canonical(renderSubset(profile, { provider }))}`;
}

/** The profile hash a seed is derived from. Stable across key order, across a re-read, and across prose. */
export function hashProfile(profile, options = {}) {
  return createHash('sha256').update(seedPreimage(profile, options)).digest('hex');
}

/**
 * The sentence `doctor` and `plan` print for the keys a duck profile sets and the service never
 * reads, or the empty string when it sets none. One sentence, so the two verbs cannot describe the
 * same inert key two ways.
 */
export function duckInert(profile) {
  const set = DUCK_INERT.filter((key) => profile?.[key] !== undefined);
  if (set.length === 0) return '';
  const listed = set.map((key) => `${key} ${JSON.stringify(profile[key])}`);
  if (set.length === 1) {
    return `${listed[0]} is set, and the duck service does not read it - the picture cannot change, so it is not hashed`;
  }
  return `${listed.join(' and ')} are set, and the duck service reads neither - the picture cannot change, so neither is hashed`;
}

export function licenseOf(profile) {
  return LICENSES[profile.license] ?? { ok: false, commercial: false, note: 'unknown license' };
}

/**
 * The profile entries a project holds, sorted by the name each one is known by. Both readers go
 * through this one list, because two ways of turning a name into a file is how a tool comes to
 * print a name it then refuses: `listProfiles` strips `.json` case-insensitively while the loader
 * joined the name it was given, so `Klein.JSON` listed as `Klein` and would not load on a
 * filesystem that cares about case. A name this list does not carry is refused before any path is
 * joined, so a name made of `..` cannot walk out of `profiles/`.
 */
function profileEntries(root) {
  const dir = profilesDir(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((entry) => entry.toLowerCase().endsWith('.json'))
    .map((entry) => ({ name: entry.slice(0, -'.json'.length), entry }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Profile names in a project, sorted. A project without the directory has none. */
export function listProfiles(root = process.cwd()) {
  return profileEntries(root).map((candidate) => candidate.name);
}

/**
 * Load and validate one profile by name, with the file it came from and its hash. The name is the
 * file's stem: two profiles cannot share one, because a directory cannot hold one file twice, and
 * a run's log is read back by the name it was written under. It is resolved through the listing
 * `listProfiles` reads, so a name that listing printed is a name this opens, on every platform. A
 * file that calls itself something else is a plan error rather than a rename, since both names are
 * then in circulation.
 */
export function loadProfile(root, name, options = {}) {
  const entry = profileEntries(root).find((candidate) => candidate.name === name);
  if (entry === undefined) {
    const known = listProfiles(root);
    const hint = known.length === 0 ? 'none in this project' : known.join(', ');
    throw new PlanError(`no profile ${JSON.stringify(name)} (have: ${hint})`);
  }
  const file = path.join(profilesDir(root), entry.entry);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new PlanError(`profile ${name} is not JSON: ${error.message}`);
  }
  const profile = validateProfile(parsed, options);
  if (profile.name !== undefined && profile.name !== name) {
    throw new PlanError(
      `profile ${name}: this file is ${name}.json but it calls itself ${JSON.stringify(profile.name)}` +
        ' - the name is the file\'s, so two profiles cannot share one',
    );
  }
  return { ...profile, name, file, hash: hashProfile(profile, options) };
}
