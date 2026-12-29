// A profile has one job: describe a render completely enough that the seed, the VRAM warning
// and the license line are all derived from the same object. The hash is the part that has to
// hold still: two profiles that mean the same thing must hash the same, or a resume decides the
// work is different when it is not.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  DUCK_SEED_VERSION,
  RENDER_KEYS,
  SEED_VERSION,
  canonical,
  hashProfile,
  licenseOf,
  listProfiles,
  loadProfile,
  renderSubset,
  seedPreimage,
  validateProfile,
} from '../src/profiles.js';
import { PlanError } from '../src/errors.js';
import { PROFILE, PROJECT, makeRoot, remove, write } from './tree.js';

test('a profile without steps names the key it is missing', () => {
  const { steps, ...rest } = PROFILE;
  assert.throws(() => validateProfile(rest), /needs steps/);
});

test('a step count of zero is not a render', () => {
  assert.throws(() => validateProfile({ ...PROFILE, steps: 0 }), /steps must be a positive whole number/);
  assert.throws(() => validateProfile({ ...PROFILE, width: 1024.5 }), /width must be a positive whole number/);
});

test('an unknown license is refused by name, not defaulted', () => {
  assert.throws(() => validateProfile({ ...PROFILE, license: 'cc-by' }), /unknown license "cc-by"/);
});

const TERMS = { text: 'the duck service terms govern this output', url: 'https://example.com/terms' };

test('a duck profile with terms and no license is a complete profile', () => {
  const { model, steps, license, ...duck } = PROFILE;
  const loaded = validateProfile({ ...duck, terms: TERMS }, { provider: 'duck' });
  assert.deepEqual(loaded.terms, TERMS);
  assert.equal(loaded.license, undefined);
  assert.throws(() => validateProfile(duck, { provider: 'duck' }), /needs license/);
  const { license: dropped, ...withoutLicense } = PROFILE;
  assert.throws(() => validateProfile({ ...withoutLicense, terms: TERMS }), /needs license/);
});

test('terms needs a sentence and an absolute http url', () => {
  const { model, steps, ...rest } = PROFILE;
  const duck = (terms) => validateProfile({ ...rest, terms }, { provider: 'duck' });
  assert.throws(() => duck('text'), /terms must hold an object/);
  assert.throws(() => duck({ url: 'https://example.com' }), /terms needs text/);
  assert.throws(() => duck({ text: 'the terms' }), /terms needs url/);
  assert.throws(() => duck({ text: 'the terms', url: 'ftp://example.com' }), /http or https/);
  assert.throws(() => duck({ text: 'the terms', url: 'not a url' }), /absolute/);
  assert.equal(duck({ text: 'the terms', url: 'https://example.com/t' }).terms.url, 'https://example.com/t');
});

test('terms are prose, so they move no hash', () => {
  assert.equal(hashProfile({ ...PROFILE, terms: TERMS }), hashProfile(PROFILE));
});

test('a seedPolicy other than derived is refused by name, not silently derived', () => {
  assert.equal(validateProfile({ ...PROFILE, seedPolicy: 'derived' }).seedPolicy, 'derived');
  assert.equal(validateProfile(PROFILE).seedPolicy, undefined);
  for (const seedPolicy of ['random', 'RANDOM', 1, true, null]) {
    assert.throws(
      () => validateProfile({ ...PROFILE, seedPolicy }),
      (error) =>
        error instanceof PlanError &&
        error.message.includes(`seedPolicy ${JSON.stringify(seedPolicy)} is not supported`),
      `seedPolicy ${String(seedPolicy)}`,
    );
  }
});

test('a duck profile may omit model and steps, because the request carries neither', () => {
  const { model, steps, ...rest } = PROFILE;
  assert.equal(validateProfile(rest, { provider: 'duck' }).model, undefined);
  assert.throws(() => validateProfile(rest, { provider: 'comfyui' }), /needs model/);
  assert.throws(() => validateProfile(rest), /needs model/);
  assert.throws(() => validateProfile({ ...rest, width: undefined }, { provider: 'duck' }), /needs width/);
  assert.throws(() => validateProfile({ ...rest, license: '' }, { provider: 'duck' }), /needs license/);
});

test('the duck hash ignores the weight name and the step count, and names its own version', () => {
  const base = { ...PROFILE };
  const hashed = hashProfile(base, { provider: 'duck' });
  assert.equal(hashProfile({ ...base, model: 'other.safetensors' }, { provider: 'duck' }), hashed);
  assert.equal(hashProfile({ ...base, steps: 12 }, { provider: 'duck' }), hashed);
  assert.notEqual(hashProfile({ ...base, width: 1792 }, { provider: 'duck' }), hashed);
  assert.notEqual(hashProfile(base), hashed);
  assert.match(seedPreimage(base, { provider: 'duck' }), new RegExp(`^${DUCK_SEED_VERSION}\\|`));
  assert.match(seedPreimage(base), new RegExp(`^${SEED_VERSION}\\|`));
  assert.equal(hashProfile(PROFILE), hashProfile(PROFILE, { provider: 'comfyui' }));
});

test('a duck profile on disk loads without model or steps', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const { model, steps, ...duck } = PROFILE;
  write(root, {
    ...PROJECT,
    'profiles/duck.json': JSON.stringify({ ...duck, name: 'duck' }),
  });
  const loaded = loadProfile(root, 'duck', { provider: 'duck' });
  assert.equal(loaded.hash, hashProfile(duck, { provider: 'duck' }));
  assert.throws(
    () => loadProfile(root, 'duck', { provider: 'comfyui' }),
    (error) => error instanceof PlanError && /needs model/.test(error.message),
  );
});

test('a profile on disk with seedPolicy random is refused by loadProfile', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, {
    ...PROJECT,
    'profiles/random.json': JSON.stringify({ ...PROFILE, name: 'random', seedPolicy: 'random' }),
  });
  assert.throws(
    () => loadProfile(root, 'random'),
    (error) => error instanceof PlanError && /seedPolicy "random" is not supported/.test(error.message),
  );
});

test('the hash ignores key order and follows a change that matters', () => {
  const reordered = Object.fromEntries(Object.entries(PROFILE).reverse());
  assert.equal(hashProfile(PROFILE), hashProfile(reordered));
  assert.notEqual(hashProfile(PROFILE), hashProfile({ ...PROFILE, steps: 8 }));
  assert.equal(hashProfile(PROFILE).length, 64);
});

test('canonical keeps an array in order, because a seed depends on it', () => {
  assert.notEqual(canonical({ loras: ['a', 'b'] }), canonical({ loras: ['b', 'a'] }));
  assert.equal(canonical({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test('RENDER_KEYS is the plan\'s list, and it is not a subset of what a profile must carry', () => {
  assert.deepEqual(RENDER_KEYS, [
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
  ]);
  assert.equal(SEED_VERSION, 'seed:v1');
});

test('the preimage is the version, then the render keys, and nothing else', () => {
  // Pinned on purpose: `seed` in 05-plan-surface hashes this string into a golden vector, so a
  // change here has to be a change to `SEED_VERSION` and not a quiet reseed of every edition.
  assert.equal(
    seedPreimage({ ...PROFILE, note: 'a sentence nobody renders' }),
    'seed:v1|{"cfg":1,"height":1024,"model":"flux2-klein-4b-fp8.safetensors","steps":4,"width":1024}',
  );
  assert.equal(hashProfile(PROFILE), createHash('sha256').update(seedPreimage(PROFILE)).digest('hex'));
});

test('a comment moves no seed, and neither does anything a human wrote', () => {
  const base = hashProfile(PROFILE);
  assert.equal(hashProfile({ ...PROFILE, note: 'now with one more sentence' }), base);
  assert.equal(hashProfile({ ...PROFILE, description: 'prose that explains the model' }), base);
  assert.equal(hashProfile({ ...PROFILE, expect: { vramGb: 12, secPerImage: 4 } }), base);
  assert.equal(hashProfile({ ...PROFILE, files: ['unet.safetensors'] }), base);
  assert.equal(hashProfile({ ...PROFILE, name: 'something-else' }), base);
});

test('a license is a license, not a graph: D1 leaves it out of the seed', () => {
  const base = hashProfile(PROFILE);
  assert.equal(hashProfile({ ...PROFILE, license: 'non-commercial' }), base);
  assert.notEqual(licenseOf({ license: 'non-commercial' }).ok, licenseOf(PROFILE).ok);
});

test('the hash moves for a step count or a weight file, which are the graph', () => {
  const base = hashProfile(PROFILE);
  assert.notEqual(hashProfile({ ...PROFILE, steps: 8 }), base);
  assert.notEqual(hashProfile({ ...PROFILE, model: 'flux2-dev-fp8.safetensors' }), base);
  assert.notEqual(hashProfile({ ...PROFILE, cfg: 3.5 }), base);
  assert.notEqual(hashProfile({ ...PROFILE, scheduler: 'karras' }), base);
});

test('a key a profile does not carry is left out, so an empty list is not an absent one', () => {
  assert.deepEqual(renderSubset({ ...PROFILE, loras: undefined }), renderSubset(PROFILE));
  assert.notEqual(hashProfile({ ...PROFILE, loras: [] }), hashProfile(PROFILE));
});

test('profiles are listed sorted, and only the JSON ones', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, {
    ...PROJECT,
    'profiles/zeta.json': JSON.stringify({ ...PROFILE, name: 'zeta' }),
    'profiles/notes.md': 'not a profile\n',
  });
  assert.deepEqual(listProfiles(root), ['klein-4b-fp8', 'zeta']);
});

test('a project with no profiles lists none rather than throwing', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.deepEqual(listProfiles(root), []);
});

test('a missing profile says what the project does have', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);
  assert.throws(() => loadProfile(root, 'hoard'), /no profile "hoard" \(have: klein-4b-fp8\)/);
});

test('a listed name loads even when the file extension is upper case', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, { 'profiles/Klein.JSON': JSON.stringify({ ...PROFILE, name: 'Klein' }) });
  assert.deepEqual(listProfiles(root), ['Klein']);
  assert.match(loadProfile(root, 'Klein').file, /Klein\.JSON$/);
});

test('a name that is not in the listing is refused rather than joined into a path', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const { name, ...nameless } = PROFILE;
  write(root, { ...PROJECT, 'secret.json': JSON.stringify(nameless) });
  assert.throws(() => loadProfile(root, '../secret'), /no profile "\.\.\/secret"/);
});

test('a profile that is not JSON is a named plan error', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);
  write(root, { 'profiles/broken.json': '{ nope' });
  assert.throws(() => loadProfile(root, 'broken'), /profile broken is not JSON/);
});

test('the license table separates unrestricted, conditional and forbidden', () => {
  assert.equal(licenseOf({ license: 'apache-2.0' }).commercial, true);
  assert.equal(licenseOf({ license: 'kommunity-1.0' }).commercial, 'conditional');
  assert.equal(licenseOf({ license: 'non-commercial' }).ok, false);
});

test('a loaded profile carries its file and its hash', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);
  const profile = loadProfile(root, 'klein-4b-fp8');
  assert.equal(profile.license, 'apache-2.0');
  assert.equal(profile.hash, hashProfile(PROFILE));
  assert.match(profile.file, /klein-4b-fp8\.json$/);
});

test('a profile need not carry a name, because the file has one', () => {
  const { name, ...nameless } = PROFILE;
  assert.equal(validateProfile(nameless).model, PROFILE.model);
});

test('a profile is named by its file, not by anything the file says', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const { name, ...nameless } = PROFILE;
  write(root, { ...PROJECT, 'profiles/other.json': `${JSON.stringify(nameless, null, 2)}\n` });
  const profile = loadProfile(root, 'other');
  assert.equal(profile.name, 'other');
  assert.equal(profile.hash, hashProfile(PROFILE), 'a name is not in the render subset either');
});

test('a name inside the file that disagrees with the file exits 3', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, { ...PROJECT, 'profiles/liar.json': `${JSON.stringify(PROFILE, null, 2)}\n` });
  assert.throws(
    () => loadProfile(root, 'liar'),
    (error) =>
      error instanceof PlanError &&
      /this file is liar\.json but it calls itself "klein-4b-fp8"/.test(error.message) &&
      /two profiles cannot share one/.test(error.message),
  );
});
