// init writes five files and one ignore line, and a second run touches none of them. The
// profile it writes is the license-clean one: an init that provisions a non-commercial model
// would be a trap for whoever runs the tool next, and the trap would be invisible until a
// client asked where the image came from.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { main } from '../src/cli.js';
import { readConfig } from '../src/config.js';
import { init } from '../src/init.js';
import { loadProfile, RENDER_KEYS } from '../src/profiles.js';
import { makeRoot, read, remove, write } from './tree.js';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

function sourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

test('init writes what a first doctor can read, and nothing it cannot', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const result = init({ root });
  assert.equal(result.code, 0);

  const config = readConfig(root);
  assert.equal(config.found, true);
  assert.equal(config.defaultProfile, 'klein-4b-fp8');

  const profile = loadProfile(root, 'klein-4b-fp8');
  assert.equal(profile.license, 'apache-2.0');
  assert.equal(profile.steps, 4);
  assert.equal(profile.width, 1024);

  assert.match(read(root, 'templates/smoke.md'), /\{\{product\}\} on \{\{surface\}\}/);
  assert.match(read(root, 'vars/example.csv'), /^product,surface$/m);
  assert.match(read(root, '.gitignore'), /^runs\/$/m);
  assert.match(result.lines.at(-1), /^next\s+calotype doctor$/);
});

// The atomic guarantee is one module's job: a verb, config writer or scaffold that calls node's
// direct write APIs can truncate a project file on a kill and bypass the writeAtomic contract.
test('no src module outside fsx.js writes a file directly', () => {
  const fsx = path.join(SRC, 'fsx.js');
  const direct = [];
  for (const file of sourceFiles(SRC)) {
    if (file === fsx) continue;
    const text = readFileSync(file, 'utf8');
    const hits = [...text.matchAll(/\b(?:writeFileSync|appendFileSync|createWriteStream)\b/g)].map(
      (match) => match[0],
    );
    if (hits.length > 0) direct.push(`${path.relative(SRC, file)}: ${[...new Set(hits)].join(', ')}`);
  }
  assert.deepEqual(direct, []);
});

// The three names are the files ComfyUI actually publishes, with the repository named beside each:
// a default that names a file nobody ships is a weights check `doctor` can only fail, and a `run`
// that submits a `unet_name` the engine has never heard of.
test('the profile init writes names the files ComfyUI ships', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  init({ root });
  const profile = loadProfile(root, 'klein-4b-fp8');
  assert.deepEqual(profile.files, [
    // black-forest-labs/FLUX.2-klein-4b-fp8
    'models/diffusion_models/flux-2-klein-4b-fp8.safetensors',
    // Comfy-Org/Flux-2-Klein-4B, split_files/text_encoders (bf16; there is no fp8 encoder to name)
    'models/text_encoders/qwen_3_4b.safetensors',
    // Comfy-Org/flux2-dev, split_files/vae
    'models/vae/flux2-vae.safetensors',
  ]);
});

test('a second init keeps every file and says so', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  init({ root });
  const again = init({ root });
  assert.equal(again.code, 0);
  const fileLines = again.lines.filter((line) => /^(wrote|kept)\s/.test(line));
  assert.equal(fileLines.filter((line) => line.startsWith('kept')).length, fileLines.length);
});

test('--force is the only thing that overwrites a template someone edited', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  init({ root });
  write(root, { 'templates/smoke.md': 'mine\n' });

  init({ root });
  assert.equal(read(root, 'templates/smoke.md'), 'mine\n');

  init({ root, force: true });
  assert.match(read(root, 'templates/smoke.md'), /\{\{product\}\}/);
});

test('an ignore file that already hides runs is not rewritten', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, { '.gitignore': 'node_modules/\nruns/\n' });
  init({ root });
  assert.equal(read(root, '.gitignore'), 'node_modules/\nruns/\n');
});

test('an ignore file without a final newline gains one line, not a joined one', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, { '.gitignore': 'node_modules/' });
  init({ root });
  assert.equal(read(root, '.gitignore'), 'node_modules/\nruns/\n');
});

// A render key the shipped graph cannot read moves the seed and changes no node, so `run` names it on
// every image. When `init` wrote one, the first run of an untouched project was already warning about
// a file its own author had just written - which is the one warning a fresh project should never see.
test('the profile init writes carries no render key its own graph cannot honor', (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  init({ root });
  const profile = loadProfile(root, 'klein-4b-fp8');
  const graph = JSON.parse(read(root, 'graphs/flux2.json'));
  const declared = new Set(Object.keys(graph.declare));
  const inert = Object.keys(profile).filter((key) => RENDER_KEYS.includes(key) && !declared.has(key));
  assert.deepEqual(inert, []);
});

test('init --prompt-csv writes a whole-sentence template and its grid', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const out = [];
  const streams = { out: (line = '') => out.push(line), err: () => {} };
  assert.equal(await main(['init', '--prompt-csv'], streams, root), 0);

  assert.match(read(root, 'templates/prompt.md'), /^\{\{prompt\}\}$/m);
  assert.match(read(root, 'vars/prompts.csv'), /^variant,prompt$/m);
  assert.equal(existsSync(path.join(root, 'templates', 'smoke.md')), false);
  assert.equal(existsSync(path.join(root, 'vars', 'example.csv')), false);

  const planned = [];
  const planStreams = { out: (line = '') => planned.push(line), err: () => {} };
  assert.equal(await main(['plan'], planStreams, root), 0);
  assert.ok(planned.some((line) => line.startsWith('plan    templates/prompt.md x vars/prompts.csv')));

  const again = [];
  const againStreams = { out: (line = '') => again.push(line), err: () => {} };
  assert.equal(await main(['init', '--prompt-csv'], againStreams, root), 0);
  assert.ok(again.some((line) => /^kept\s+.*prompts\.csv$/.test(line)), again.join('\n'));
});
