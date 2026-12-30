// `run` is the verb that spends the card, so these tests mostly read what it leaves behind: two
// images and two sidecars on a fake engine, a manifest whose counts are the log's fold, and an image
// that is on disk before the event that claims it. What it says while it renders is read here too -
// one line per image, carrying the `ms` the log records, above the report `calotype status` prints.
//
// No engine, no port, no GPU: `engine` answers from a script and `fetch` answers `/view` with the
// bytes of a PNG this file built, so the two seams a render has are both in the suite's hands. The
// clock is `fastClock`, which is what lets a poll loop and a thirty-minute deadline cost nothing.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { main } from '../src/cli.js';
import { PlanError } from '../src/errors.js';
import { readEvents } from '../src/journal.js';
import { eventsPath, imagesDir, runJsonPath, runsDir } from '../src/paths.js';
import { pngTexts } from '../src/png.js';
import { run, resume } from '../src/run.js';
import { PNG_MAGIC, sha256 } from '../src/shots.js';
import { emptyState, fold } from '../src/state.js';
import { scriptedEngine } from './fake-engine.js';
import { solid } from './png-fixture.js';
import { PROFILE, fastClock, makeRoot, read, remove, write } from './tree.js';

/** The seeds and prompts `init`'s own template and grid resolve to, pinned by `test/plan.test.js`. */
const FIRST_SEED = 111268747263604;
const SECOND_SEED = 3692251092261053;
const FIRST_PROMPT = 'a matte black coffee tumbler on a weathered oak desk, soft window light, 35mm film, no text overlays';
const FIRST_IMAGE = '0001__a-matte-black-coffee-tumbler__s111268747263604';
const SECOND_IMAGE = '0002__a-cream-knit-sweater__s3692251092261053';

/**
 * The shape a run speaks in, one line per image: the verb's label, the step's ordinal as the report's
 * table writes it, the word the step's own event carries, and the `ms` that event recorded. The
 * report's header is `step  status     file`, so the shape is matched and not the prefix.
 */
const STEP_LINE = /^step {2}\d{4} {2}(done|fail) {2}\d+\.\d s$/;

function capture() {
  const out = [];
  const err = [];
  return {
    streams: { out: (line = '') => out.push(line), err: (line = '') => err.push(line) },
    out,
    err,
  };
}

/** A `fetch` that answers `/view` with a PNG whose tail is the url, so two shots hash differently. */
function answering(body = null) {
  const urls = [];
  return {
    urls,
    fetch: async (url) => {
      urls.push(String(url));
      return new Response(body ?? Buffer.concat([PNG_MAGIC, Buffer.from(String(url), 'utf8')]), { status: 200 });
    },
  };
}

/** The project `run` is measured against: exactly what `init` writes, and nothing else. */
async function project(t) {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);
  return root;
}

/** `main` with the three seams a run needs, and the clock a poll loop needs to be free. */
async function render(root, argv = ['run'], { engine = null, fetch = null } = {}) {
  const { streams, out, err } = capture();
  const script = engine ?? scriptedEngine();
  const view = fetch === null ? answering() : { urls: [], fetch };
  const code = await main(argv, streams, root, { engine: script, fetch: view.fetch, clock: fastClock(10) });
  return { code, out, err, engine: script, view };
}

/** The one run this root holds: a test that makes two is a test that needs a second root. */
function onlyStamp(root) {
  const stamps = readdirSync(runsDir(root)).sort();
  assert.equal(stamps.length, 1, 'one run per root');
  return stamps[0];
}

/** What landed in a run's `images/`, split the way a person reads it. */
function shots(root, stamp) {
  const dir = imagesDir(root, stamp);
  if (!existsSync(dir)) return { images: [], sidecars: [] };
  const names = readdirSync(dir).sort();
  return {
    images: names.filter((name) => name.endsWith('.png')),
    sidecars: names.filter((name) => name.endsWith('.json')),
  };
}

/** The manifest, and the fold of the log beside it: the two have to agree about the counts. */
function manifestAndState(root, stamp) {
  const read = readEvents(eventsPath(root, stamp));
  const state = fold(read.events, emptyState(read.warnings));
  return { manifest: JSON.parse(readFileSync(runJsonPath(root, stamp), 'utf8')), state };
}


test('the init edition renders two images and two sidecars, and the manifest counts what the log says', async (t) => {
  const root = await project(t);
  const { code, out, err } = await render(root);
  assert.equal(code, 0);
  assert.deepEqual(err, []);

  const stamp = onlyStamp(root);
  const landed = shots(root, stamp);
  assert.deepEqual(landed.images, [`${FIRST_IMAGE}.png`, `${SECOND_IMAGE}.png`]);
  assert.deepEqual(landed.sidecars, [`${FIRST_IMAGE}.json`, `${SECOND_IMAGE}.json`]);

  const { manifest, state } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 2, done: 2, failed: 0, skipped: 0 });
  assert.deepEqual(manifest.counts, {
    planned: state.counts.planned,
    done: state.counts.done,
    failed: state.counts.failed,
    skipped: state.counts.skipped,
  });
  // The bracketing a resume reads: an event before the work, and `done` after the bytes.
  const read = readEvents(eventsPath(root, stamp));
  assert.deepEqual(
    read.events.map((event) => event.type),
    ['run.start', 'step.start', 'step.submit', 'step.done', 'step.start', 'step.submit', 'step.done', 'run.end'],
  );
  // The report is `status`'s, printed by the verb that made the log.
  assert.match(out.join('\n'), /^status\s+done$/m);
  assert.match(out.join('\n'), /2 planned, 2 done, 0 failed, 0 skipped, 0 remaining/);
  // The template's own finding is on the run's report too, in the words `plan` uses for it: one
  // implementation of the line, so whoever read the plan reads nothing new here.
  assert.match(
    out.join('\n'),
    /^warn {2}templates\/smoke\.md:5: "no text overlays" names what is not there/m,
  );
});

test('a template with references submits reference nodes and records them on the sidecar', async (t) => {
  const root = await project(t);
  write(root, {
    'refs/logo.png': 'logo bytes',
    'templates/smoke.md':
      '---\nprofile: klein-4b-fp8\nreferences: refs/logo.png\n---\n' +
      '{{product}} on {{surface}}, soft window light, 35mm film, shallow focus\n',
  });
  const { code, engine } = await render(root, ['run', '--limit', '1']);
  assert.equal(code, 0);
  const submitted = engine.calls.submits[0];
  assert.equal(submitted.reference_load_1.inputs.image, 'refs/logo.png');
  assert.equal(submitted.reference_attach_1.class_type, 'ReferenceLatent');
  assert.deepEqual(submitted.guider.inputs.positive, ['reference_attach_1', 0]);

  const stamp = onlyStamp(root);
  const sidecar = JSON.parse(readFileSync(path.join(imagesDir(root, stamp), shots(root, stamp).sidecars[0]), 'utf8'));
  assert.deepEqual(sidecar.references, ['refs/logo.png']);
});

test('a run prints an accepted lint finding above the step lines', async (t) => {
  const root = await project(t);
  const body = '{{product}} on {{surface}}, ' + 'soft window light, '.repeat(40) + 'shallow focus\n';
  write(root, {
    'templates/smoke.md': `---\nprofile: klein-4b-fp8\nlint: length\n---\n${body}`,
  });
  const { code, out, err } = await render(root);
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.match(
    out[0],
    /^accepted {2}templates\/smoke\.md:5: prompts run \d+(?:-\d+)? words, past the 80 a long prompt needs/,
  );
  assert.equal(out.filter((line) => line.startsWith('warn')).length, 0);
});

test('a run says one line per image, and the report it printed before is under them', async (t) => {
  const root = await project(t);
  const { code, out, err } = await render(root);
  assert.equal(code, 0);
  assert.deepEqual(err, []);

  // `0.0 s` is this clock's measurement and not a stopped watch: the scripted engine answers `done`
  // on the first `/history`, so the poll loop never sleeps and the `ms` each event records is zero.
  const said = out.filter((line) => STEP_LINE.test(line));
  assert.deepEqual(said, ['step  0001  done  0.0 s', 'step  0002  done  0.0 s']);

  // Under them is the report a run printed before this step: a blank line, then the fold, unchanged.
  const tail = out.slice(out.lastIndexOf(said[1]) + 1);
  assert.deepEqual(tail.slice(0, 2), ['', `run     ${onlyStamp(root)}`]);
  assert.match(tail.join('\n'), /^status\s+done$/m);
  assert.match(tail.join('\n'), /2 planned, 2 done, 0 failed, 0 skipped, 0 remaining/);

  // The warnings stay above the lines, because a run is read from its findings down: the blocks are
  // said in the order they were collected and not in the order they were decided.
  assert.ok(out.indexOf(said[0]) > out.findIndex((line) => line.startsWith('warn  ')));
  assert.equal(out[out.indexOf(said[0]) - 1], '', 'a blank line above the first image, as before');
});

test('a run with no say answers with the lines it always did, and no step line among them', async (t) => {
  const root = await project(t);
  const view = answering();

  const result = await run({ root, engine: scriptedEngine(), fetch: view.fetch, clock: fastClock(10) });

  assert.equal(result.code, 0);
  assert.deepEqual(
    result.lines.filter((line) => STEP_LINE.test(line)),
    [],
    'a verb with no screen says nothing it was not asked to say',
  );
  // The drain is conditional, so a caller that hands in no `say` keeps the warnings in `lines`: the
  // answer this verb gave before it had a screen at all.
  assert.match(result.lines.join('\n'), /^warn {2}templates\/smoke\.md:5:/m);
  assert.match(result.lines.join('\n'), /^status\s+done$/m);
});

test('a repeated template and vars pair renders one stamp, one journal and sidecars naming each pair', async (t) => {
  const root = await project(t);
  write(root, {
    'templates/lockup.md':
      '---\nprofile: klein-4b-fp8\nnegative: text, logo\n---\n{{product}} lockup on {{surface}}\n',
  });
  const result = await render(root, [
    'run',
    '--template', 'smoke', '--vars', 'example',
    '--template', 'lockup', '--vars', 'example',
  ]);
  assert.equal(result.code, 0, result.out.join('\n') + result.err.join('\n'));
  assert.equal(result.engine.calls.submits.length, 4, 'two pairs over two rows render four steps');

  const stamp = onlyStamp(root);
  const { manifest, state } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 4, done: 4, failed: 0, skipped: 0 });
  assert.equal(state.counts.planned, 4);
  assert.equal(manifest.template.file, 'templates/smoke.md');
  assert.equal(manifest.vars.steps, 4);
  assert.equal(manifest.editions.length, 2);
  assert.equal(manifest.editions[0].template.file, 'templates/smoke.md');
  assert.equal(manifest.editions[1].template.file, 'templates/lockup.md');
  assert.notEqual(manifest.editions[0].template.sha256, manifest.editions[1].template.sha256);
  assert.equal(manifest.editions[0].vars.steps, 2);
  assert.equal(manifest.editions[1].vars.steps, 2);
  assert.equal(manifest.editions[0].vars.sha256, manifest.editions[1].vars.sha256);

  const dir = imagesDir(root, stamp);
  const sidecars = shots(root, stamp).sidecars.map((name) =>
    JSON.parse(readFileSync(path.join(dir, name), 'utf8')),
  );
  assert.equal(sidecars.length, 4);
  const byStep = [...sidecars].sort((left, right) => left.step - right.step);
  assert.equal(byStep[0].template.file, 'templates/smoke.md');
  assert.equal(byStep[0].negative, '');
  assert.equal(byStep[2].template.file, 'templates/lockup.md');
  assert.equal(byStep[2].negative, 'text, logo');
  assert.equal(byStep[2].template.sha256, manifest.editions[1].template.sha256);
});

test('a cross-grid run records the cross grid and renders the product with merged sidecars', async (t) => {
  const root = await project(t);
  write(root, {
    'templates/smoke.md':
      '---\nprofile: klein-4b-fp8\ncross: looks\n---\n{{product}} on {{surface}}, {{light}}\n',
    'vars/looks.csv': 'composition,light\nstudio,soft box light\nwindow,overcast window light\n',
  });
  const result = await render(root);
  assert.equal(result.code, 0, result.out.join('\n') + result.err.join('\n'));
  assert.equal(result.engine.calls.submits.length, 4, 'two subjects times two compositions render four steps');

  const stamp = onlyStamp(root);
  const { manifest, state } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 4, done: 4, failed: 0, skipped: 0 });
  assert.equal(state.counts.planned, 4);
  assert.equal(manifest.vars.steps, 4);
  assert.deepEqual(manifest.vars.cross, {
    file: 'vars/looks.csv',
    sha256: sha256(readFileSync(path.join(root, 'vars', 'looks.csv'))),
  });
  assert.deepEqual(manifest.editions[0].vars.cross, manifest.vars.cross);

  const dir = imagesDir(root, stamp);
  const sidecars = shots(root, stamp).sidecars
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8')))
    .sort((left, right) => left.step - right.step);
  assert.equal(sidecars.length, 4);
  assert.deepEqual(sidecars.map((sidecar) => sidecar.name), [
    'a matte black coffee tumbler x studio',
    'a matte black coffee tumbler x window',
    'a cream knit sweater x studio',
    'a cream knit sweater x window',
  ]);
  assert.deepEqual(sidecars[0].vars, {
    product: 'a matte black coffee tumbler',
    surface: 'a weathered oak desk',
    composition: 'studio',
    light: 'soft box light',
  });
  assert.match(sidecars[0].prompt, /a matte black coffee tumbler on a weathered oak desk, soft box light/);
  assert.equal(sidecars[1].vars.light, 'overcast window light');
});

test('the sidecar beside an image is the record of that image, and its sha256 is the bytes on disk', async (t) => {
  const root = await project(t);
  await render(root, ['run', '--limit', '1']);
  const stamp = onlyStamp(root);
  const name = FIRST_IMAGE;
  const sidecar = JSON.parse(readFileSync(path.join(imagesDir(root, stamp), `${name}.json`), 'utf8'));
  const bytes = readFileSync(path.join(imagesDir(root, stamp), `${name}.png`));

  assert.equal(sidecar.version, 1);
  assert.equal(sidecar.step, 1);
  assert.equal(sidecar.seed, FIRST_SEED);
  assert.equal(sidecar.name, 'a matte black coffee tumbler');
  assert.equal(sidecar.prompt, FIRST_PROMPT);
  assert.equal(sidecar.negative, '');
  assert.deepEqual(sidecar.vars, { product: 'a matte black coffee tumbler', surface: 'a weathered oak desk' });
  // The graph's bytes are in the sidecar because they are a render input the seed cannot see.
  assert.equal(sidecar.graph.file, 'graphs/flux2.json');
  assert.match(sidecar.graph.sha256, /^[0-9a-f]{64}$/);
  assert.equal(sidecar.sha256, sha256(bytes));
  assert.equal(sidecar.bytes, bytes.length);
});

test('a rendered PNG carries its seed, profile and prompt in a calotype tEXt chunk', async (t) => {
  const root = await project(t);
  const fetch = async () => new Response(solid(4, 4, [0, 0, 0]), { status: 200 });
  const result = await render(root, ['run', '--limit', '1'], { fetch });
  assert.equal(result.code, 0, result.out.join('\n') + result.err.join('\n'));

  const stamp = onlyStamp(root);
  const bytes = readFileSync(path.join(imagesDir(root, stamp), `${FIRST_IMAGE}.png`));
  const found = pngTexts(bytes);
  assert.equal(found.ok, true, `the rendered PNG was refused: ${found.reason}`);
  assert.equal(found.texts.length, 1);
  assert.equal(found.texts[0].keyword, 'calotype');
  assert.deepEqual(JSON.parse(found.texts[0].text), {
    version: 1,
    seed: FIRST_SEED,
    profile: 'klein-4b-fp8',
    prompt: FIRST_PROMPT,
  });
  const sidecar = JSON.parse(readFileSync(path.join(imagesDir(root, stamp), `${FIRST_IMAGE}.json`), 'utf8'));
  assert.equal(sidecar.sha256, sha256(bytes));
  assert.equal(sidecar.bytes, bytes.length);
});

test('the graph is submitted filled: the prompt, the seed, the size and the profile weights', async (t) => {
  const root = await project(t);
  const { engine } = await render(root);
  assert.equal(engine.calls.submits.length, 2);

  const graph = engine.calls.submits[0];
  assert.equal(graph.positive.inputs.text, FIRST_PROMPT);
  assert.equal(graph.negative.inputs.text, '');
  assert.equal(graph.noise.inputs.noise_seed, FIRST_SEED);
  assert.equal(graph.schedule.inputs.steps, 4);
  assert.equal(graph.schedule.inputs.width, 1024);
  assert.equal(graph.latent.inputs.height, 1024);
  assert.equal(graph.guider.inputs.cfg, 1);
  assert.equal(graph.select.inputs.sampler_name, 'euler');
  assert.equal(graph.unet.inputs.unet_name, 'flux-2-klein-4b-fp8.safetensors');
  assert.equal(graph.vae.inputs.vae_name, 'flux2-vae.safetensors');

  // Two steps are two prompts: the loaded file is read once and filled per step, not submitted as is.
  assert.notEqual(engine.calls.submits[1].positive.inputs.text, FIRST_PROMPT);
  assert.notEqual(engine.calls.submits[1].noise.inputs.noise_seed, FIRST_SEED);
});

test('a render key the graph declares nowhere is named before the first image', async (t) => {
  const root = await project(t);
  // `init` no longer writes an inert key - a profile it authors has to be one its own graph can
  // honor - so the project is given one here. The rule under test is that `run` names a render key
  // the graph cannot read, not that `init` writes one.
  const file = 'profiles/klein-4b-fp8.json';
  write(root, { [file]: `${JSON.stringify({ ...JSON.parse(read(root, file)), scheduler: 'simple' }, null, 2)}\n` });
  const { out } = await render(root);
  // Flux2Scheduler derives its sigmas from steps, width and height, so two values of `scheduler`
  // render one graph: the run says so instead of rendering the key silently.
  assert.match(
    out.join('\n'),
    /warn {2}klein-4b-fp8\.scheduler is "simple", and graphs\/flux2\.json declares no scheduler/,
  );
  assert.match(out.join('\n'), /the key moves the seed and nothing else/);
});

test('--limit renders a prefix and leaves the rest pending', async (t) => {
  const root = await project(t);
  const { code, out } = await render(root, ['run', '--limit', '1']);
  assert.equal(code, 0);

  const stamp = onlyStamp(root);
  assert.equal(shots(root, stamp).images.length, 1);
  const { manifest, state } = manifestAndState(root, stamp);
  // The edition's size, not this run's share: the step it left alone is pending, not missing.
  assert.deepEqual(manifest.counts, { planned: 2, done: 1, failed: 0, skipped: 0 });
  assert.equal(state.counts.pending, 1);
  assert.equal(state.run.closed, true);
  assert.match(out.join('\n'), /1 remaining/);
});

test('--limit 0 and --limit two are refused before a run directory exists', async (t) => {
  const root = await project(t);
  for (const value of ['0', 'two', '2.5']) {
    const { code, err } = await render(root, ['run', '--limit', value]);
    assert.equal(code, 3, value);
    assert.match(err.join('\n'), /--limit/, value);
  }
  assert.equal(existsSync(runsDir(root)), false);
});

test('--select renders only the named row, at the seed the whole edition would give it', async (t) => {
  const root = await project(t);
  const { code, engine } = await render(root, ['run', '--select', 'a cream knit sweater']);
  assert.equal(code, 0);
  assert.equal(engine.calls.submits.length, 1);

  const stamp = onlyStamp(root);
  assert.deepEqual(shots(root, stamp).images, [`0001__a-cream-knit-sweater__s${SECOND_SEED}.png`]);
  const sidecar = JSON.parse(
    readFileSync(path.join(imagesDir(root, stamp), `0001__a-cream-knit-sweater__s${SECOND_SEED}.json`), 'utf8'),
  );
  assert.equal(sidecar.seed, SECOND_SEED);
  assert.match(sidecar.prompt, /cream knit sweater/);
  const { manifest } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 1, done: 1, failed: 0, skipped: 0 });
  assert.equal(manifest.vars.select, 'a cream knit sweater');
  assert.equal(manifest.vars.from, '');
});

test('--from renders the tail of the grid, and --select intersects it from the top', async (t) => {
  const root = await project(t);
  write(root, {
    'vars/example.csv':
      'product,surface\na matte black coffee tumbler,a weathered oak desk\na cream knit sweater,raw linen\na stoneware mug,a slate counter\n',
  });
  const tail = await render(root, ['run', '--from', 'a cream knit sweater']);
  assert.equal(tail.code, 0);
  assert.equal(tail.engine.calls.submits.length, 2);

  const stamp = onlyStamp(root);
  const landed = shots(root, stamp).images;
  assert.equal(landed.length, 2);
  assert.match(landed[0], /^0001__a-cream-knit-sweater__s/);
  assert.match(landed[1], /^0002__a-stoneware-mug__s/);
  assert.equal(manifestAndState(root, stamp).manifest.vars.from, 'a cream knit sweater');
});

test('a selected run records its selector, and resume finishes the same selection', async (t) => {
  const root = await project(t);
  write(root, {
    'vars/example.csv':
      'product,surface\na matte black coffee tumbler,a weathered oak desk\na cream knit sweater,raw linen\na stoneware mug,a slate counter\n',
  });
  const first = await render(root, [
    'run',
    '--select',
    'a matte black coffee tumbler,a stoneware mug',
    '--limit',
    '1',
  ]);
  assert.equal(first.code, 0);
  const stamp = onlyStamp(root);
  assert.equal(shots(root, stamp).images.length, 1);
  const before = manifestAndState(root, stamp);
  assert.equal(before.manifest.vars.select, 'a matte black coffee tumbler,a stoneware mug');
  assert.deepEqual(before.manifest.counts, { planned: 2, done: 1, failed: 0, skipped: 0 });
  assert.equal(before.state.counts.pending, 1);

  const resumed = await render(root, ['resume']);
  assert.equal(resumed.code, 0);
  assert.equal(resumed.engine.calls.submits.length, 1);
  const landed = shots(root, stamp).images;
  assert.deepEqual(landed.map((name) => name.slice(0, 4)), ['0001', '0002']);
  assert.match(landed[1], /^0002__a-stoneware-mug__s/);
  assert.match(resumed.out.join('\n'), /2 planned, 2 done/);
});

test('a resumed step waits on the prompt /history already holds instead of submitting it again', async (t) => {
  const root = await project(t);
  const stalled = await render(root, ['run', '--select', 'a matte black coffee tumbler'], {
    engine: scriptedEngine({ die: (step) => step === 1 }),
  });
  assert.equal(stalled.code, 2);
  const stamp = onlyStamp(root);
  const submitted = readEvents(eventsPath(root, stamp)).events.find((event) => event.type === 'step.submit');
  // A stable canonical UUID, recorded on the shot before the engine is asked: the same value a
  // resume reconciles against, and the value the server may still hold after a timeout.
  assert.match(submitted.promptId, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(manifestAndState(root, stamp).state.steps[1].promptId, submitted.promptId);

  const seen = { submits: 0, queues: 0 };
  const engine = {
    baseUrl: 'http://127.0.0.1:8188',
    async stats() {
      return { version: '0.3.60', devices: [], vramTotal: 0, vramFree: 0 };
    },
    async submit() {
      seen.submits += 1;
      return { promptId: 'fresh', number: 1 };
    },
    async queue() {
      seen.queues += 1;
      return { running: [], pending: [] };
    },
    async history(id) {
      if (id !== submitted.promptId) return null;
      return {
        state: 'done',
        outputs: { save: { images: [{ filename: 'calotype_00001_.png', subfolder: '', type: 'output' }] } },
        error: null,
        raw: {},
      };
    },
  };
  const resumed = await render(root, ['resume'], { engine });
  assert.equal(resumed.code, 0, resumed.err.join('\n'));
  assert.equal(seen.submits, 0, 'history already holds the shot, so a submission would duplicate it');
  assert.equal(seen.queues, 0, 'a history entry answers before the queue is asked');
  assert.equal(shots(root, stamp).images.length, 1);
  const last = readEvents(eventsPath(root, stamp)).events.filter((event) => event.type === 'step.submit').at(-1);
  assert.equal(last.promptId, submitted.promptId);
  assert.equal(last.reconciled, 'history');
});

test('a resumed step waits on a prompt still in /queue instead of submitting it again', async (t) => {
  const root = await project(t);
  const stalled = await render(root, ['run', '--select', 'a matte black coffee tumbler'], {
    engine: scriptedEngine({ die: (step) => step === 1 }),
  });
  assert.equal(stalled.code, 2);
  const stamp = onlyStamp(root);
  const submitted = readEvents(eventsPath(root, stamp)).events.find((event) => event.type === 'step.submit');

  const seen = { submits: 0, queues: 0, histories: 0 };
  const engine = {
    baseUrl: 'http://127.0.0.1:8188',
    async stats() {
      return { version: '0.3.60', devices: [], vramTotal: 0, vramFree: 0 };
    },
    async submit() {
      seen.submits += 1;
      return { promptId: 'fresh', number: 1 };
    },
    async queue() {
      seen.queues += 1;
      return { running: [submitted.promptId], pending: [] };
    },
    async history(id) {
      seen.histories += 1;
      if (id !== submitted.promptId || seen.histories === 1) return null;
      return {
        state: 'done',
        outputs: { save: { images: [{ filename: 'calotype_00001_.png', subfolder: '', type: 'output' }] } },
        error: null,
        raw: {},
      };
    },
  };
  const resumed = await render(root, ['resume'], { engine });
  assert.equal(resumed.code, 0, resumed.err.join('\n'));
  assert.equal(seen.submits, 0, 'the queued prompt is the shot; a submission would duplicate it');
  assert.equal(seen.queues, 1);
  assert.equal(shots(root, stamp).images.length, 1);
  const last = readEvents(eventsPath(root, stamp)).events.filter((event) => event.type === 'step.submit').at(-1);
  assert.equal(last.promptId, submitted.promptId);
  assert.equal(last.reconciled, 'queue');
});

test('--select and --from refuse an unknown row and an empty intersection before a run directory exists', async (t) => {
  const root = await project(t);
  const unknown = await render(root, ['run', '--select', 'nope']);
  assert.equal(unknown.code, 3);
  assert.match(unknown.err.join('\n'), /--select "nope" names no row/);
  const empty = await render(root, [
    'run',
    '--from',
    'a cream knit sweater',
    '--select',
    'a matte black coffee tumbler',
  ]);
  assert.equal(empty.code, 3);
  assert.match(empty.err.join('\n'), /leaves 0 rows/);
  assert.equal(existsSync(runsDir(root)), false);
  assert.equal(unknown.engine.calls.stats, 0);
});

test('--skip records a decision instead of rendering the step, and the log says so first', async (t) => {
  const root = await project(t);
  const { code, out } = await render(root, ['run', '--skip', '2']);
  assert.equal(code, 0);

  const stamp = onlyStamp(root);
  assert.deepEqual(shots(root, stamp).images, [`${FIRST_IMAGE}.png`]);
  const { events } = readEvents(eventsPath(root, stamp));
  assert.deepEqual(
    events.map((event) => event.type),
    ['run.start', 'step.skip', 'step.start', 'step.submit', 'step.done', 'run.end'],
  );
  // The decision is the log's second line, appended before the loop: the log is read back as a
  // sequence, and a skip written after the render would read as a decision made after the fact.
  assert.equal(events[1].step, 2);
  const { manifest, state } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 2, done: 1, failed: 0, skipped: 1 });
  assert.equal(state.counts.pending, 0);
  assert.match(out.join('\n'), /2 planned, 1 done, 0 failed, 1 skipped, 0 remaining/);
  // The report is `status`'s, so a skipped step is a word in the step column and not a blank file.
  assert.match(out.join('\n'), /^0002 {2}skipped$/m);
});

test('--skip refuses a word, an ordinal past the edition, and a list that leaves nothing', async (t) => {
  const root = await project(t);
  for (const value of ['0', 'abc', '2.5', '9']) {
    const { code, err } = await render(root, ['run', '--skip', value]);
    assert.equal(code, 3, value);
    assert.match(err.join('\n'), /--skip/, value);
  }
  // A skip that swallowed the prefix is the empty pass `--limit 0` refuses, arriving through another
  // flag: the run would exit 0 having written no image, and a resume of it would have nothing to do.
  const empty = await render(root, ['run', '--skip', '1,2']);
  assert.equal(empty.code, 3);
  assert.match(empty.err.join('\n'), /leaves 0 of 2 steps to render/);
  assert.equal(existsSync(runsDir(root)), false);
});

test('a skipped step is a decision a resume keeps, not a hole it fills', async (t) => {
  const root = await project(t);
  // A third row, and `--limit 2`, so the edition holds a step after the skipped one: a resume with
  // nothing left refuses, which is its own test and not this one.
  write(root, {
    'vars/example.csv':
      'product,surface\na matte black coffee tumbler,a weathered oak desk\na cream knit sweater,raw linen\na stoneware mug,a slate counter\n',
  });

  const first = await render(root, ['run', '--limit', '2', '--skip', '2']);
  assert.equal(first.code, 0);

  const stamp = onlyStamp(root);
  assert.deepEqual(shots(root, stamp).images, [`${FIRST_IMAGE}.png`]);
  const after = manifestAndState(root, stamp);
  assert.equal(after.state.steps[2].status, 'skipped');
  assert.equal(after.state.counts.pending, 1);

  const second = await render(root, ['resume']);
  assert.equal(second.code, 0);
  // One submission, for the step that was left: the skipped step has no image at all, and the one the
  // run already rendered is not drawn again.
  assert.equal(second.engine.calls.submits.length, 1);
  assert.deepEqual(shots(root, stamp).images.map((name) => name.slice(0, 4)), ['0001', '0003']);
  const resumed = readEvents(eventsPath(root, stamp)).events.filter((event) => event.type === 'run.resume');
  assert.equal(resumed.length, 1);
  assert.equal(resumed[0].remaining, 1);
});

test('a step the engine refused is one image fewer, and the run exits 1 with the reason', async (t) => {
  const root = await project(t);
  const engine = scriptedEngine({ answer: (step) => (step === 2 ? 'failed' : 'done') });
  const { code, out, err } = await render(root, ['run'], { engine });
  assert.equal(code, 1);
  assert.deepEqual(err, []);

  const stamp = onlyStamp(root);
  assert.equal(shots(root, stamp).images.length, 1);
  const { manifest, state } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 2, done: 1, failed: 1, skipped: 0 });
  assert.equal(state.steps[2].status, 'failed');
  assert.equal(state.steps[2].error, 'execution_error: node 7 blew up on step 2');
  assert.match(out.join('\n'), /FAIL {2}0002 {2}execution_error: node 7 blew up on step 2/);
  // A step that failed still lands a line of its own: the screen says so as it happens, and the
  // reason is the report's, one block below.
  assert.ok(out.includes('step  0002  fail  0.0 s'), JSON.stringify(out));
});

test('an image that cannot land writes no step.done, and the manifest is already on disk', async (t) => {
  const root = await project(t);
  const engine = scriptedEngine();
  const html = async () => new Response('<html>sign in</html>', { status: 200 });
  const { code, err } = await render(root, ['run'], { engine, fetch: html });
  // A body that is not a PNG is the environment's failure - a proxy answering for the engine - so the
  // edition stops rather than asking the same proxy about the next step.
  assert.equal(code, 2);
  assert.match(err.join('\n'), /not a PNG/);
  assert.equal(engine.calls.submits.length, 1);

  const stamp = onlyStamp(root);
  assert.deepEqual(shots(root, stamp), { images: [], sidecars: [] });
  assert.equal(existsSync(runJsonPath(root, stamp)), true);
  const { manifest, state } = manifestAndState(root, stamp);
  assert.equal(state.steps[1].status, 'failed');
  assert.equal(state.counts.done, 0);
  assert.deepEqual(manifest.counts, { planned: 2, done: 0, failed: 1, skipped: 0 });
  // A run that stopped on a failure has not ended: there is no `run.end` line to fold a time from.
  assert.equal(manifest.endedAt, null);
});

test('a profile that names no graph stops at exit 3 with the engine untouched', async (t) => {
  const root = await project(t);
  write(root, { 'profiles/klein-4b-fp8.json': `${JSON.stringify(PROFILE, null, 2)}\n` });
  const { code, err, engine } = await render(root);
  assert.equal(code, 3);
  assert.match(err.join('\n'), /names no graph/);
  assert.equal(engine.calls.stats, 0);
  assert.equal(existsSync(runsDir(root)), false);
});

test('a run killed after image 1 resumes with one submission and two images on disk', async (t) => {
  const root = await project(t);
  const killed = scriptedEngine({ die: (step) => step === 2 });
  const first = await render(root, ['run'], { engine: killed });
  assert.equal(first.code, 2);
  assert.match(first.err.join('\n'), /the engine went away while step 2 rendered/);

  const stamp = onlyStamp(root);
  assert.equal(shots(root, stamp).images.length, 1);
  const killedState = manifestAndState(root, stamp);
  assert.equal(killedState.state.steps[2].status, 'failed');
  assert.equal(killedState.state.run.closed, false);
  assert.equal(killedState.manifest.endedAt, null);

  const resumed = await render(root, ['resume'], { engine: scriptedEngine() });
  assert.equal(resumed.code, 0);
  assert.deepEqual(resumed.err, []);
  // The step the log called done is not submitted again: a kill costs the images it lost, not the run.
  assert.equal(resumed.engine.calls.submits.length, 1);

  const landed = shots(root, stamp);
  assert.deepEqual(landed.images, [`${FIRST_IMAGE}.png`, `${SECOND_IMAGE}.png`]);
  assert.deepEqual(landed.sidecars, [`${FIRST_IMAGE}.json`, `${SECOND_IMAGE}.json`]);

  const { manifest, state } = manifestAndState(root, stamp);
  assert.equal(state.run.resumes, 1);
  assert.deepEqual(manifest.counts, { planned: 2, done: 2, failed: 0, skipped: 0 });
  assert.deepEqual(manifest.counts, {
    planned: state.counts.planned,
    done: state.counts.done,
    failed: state.counts.failed,
    skipped: state.counts.skipped,
  });
  // The run had no end time to write, and the verb that finished the edition writes one.
  assert.equal(typeof manifest.endedAt, 'string');

  const log = readEvents(eventsPath(root, stamp));
  assert.deepEqual(log.events.map((event) => event.type), [
    'run.start',
    'step.start',
    'step.submit',
    'step.done',
    'step.start',
    'step.submit',
    'step.fail',
    'run.resume',
    'step.start',
    'step.submit',
    'step.done',
    'run.end',
  ]);
  // One log, numbered once: the resumed events continue where the run stopped.
  assert.deepEqual(
    log.events.map((event) => event.seq),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
  assert.match(resumed.out.join('\n'), /^status\s+done$/m);
  assert.match(resumed.out.join('\n'), /2 planned, 2 done, 0 failed, 0 skipped, 0 remaining/);
});

test('a two-pair run stopped after the first pair resumes the second, and a changed pair is refused', async (t) => {
  const root = await project(t);
  write(root, {
    'templates/lockup.md':
      '---\nprofile: klein-4b-fp8\nnegative: text, logo\n---\n{{product}} lockup on {{surface}}\n',
  });
  const argv = [
    'run',
    '--template', 'smoke', '--vars', 'example',
    '--template', 'lockup', '--vars', 'example',
    '--limit', '2',
  ];
  const first = await render(root, argv);
  assert.equal(first.code, 0, first.out.join('\n') + first.err.join('\n'));
  assert.equal(first.engine.calls.submits.length, 2);
  const stamp = onlyStamp(root);
  assert.deepEqual(manifestAndState(root, stamp).manifest.counts, { planned: 4, done: 2, failed: 0, skipped: 0 });

  const resumed = await render(root, ['resume']);
  assert.equal(resumed.code, 0, resumed.out.join('\n') + resumed.err.join('\n'));
  assert.equal(resumed.engine.calls.submits.length, 2, 'the remaining pair renders its two steps');
  const { manifest } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 4, done: 4, failed: 0, skipped: 0 });
  const dir = imagesDir(root, stamp);
  const byStep = shots(root, stamp).sidecars
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8')))
    .sort((left, right) => left.step - right.step);
  assert.equal(byStep.length, 4);
  assert.equal(byStep[2].template.file, 'templates/lockup.md');
  assert.equal(byStep[2].negative, 'text, logo');
  assert.equal(byStep[3].template.file, 'templates/lockup.md');

  write(root, {
    'templates/lockup.md':
      '---\nprofile: klein-4b-fp8\nnegative: text, logo, border\n---\n{{product}} lockup on {{surface}}\n',
  });
  const refused = await render(root, ['resume']);
  assert.equal(refused.code, 3);
  assert.match(refused.err.join('\n'), /templates\/lockup\.md changed since/);
});

test('a cross-grid run resumes its remaining product steps and refuses a changed cross grid', async (t) => {
  const root = await project(t);
  write(root, {
    'templates/smoke.md':
      '---\nprofile: klein-4b-fp8\ncross: looks\n---\n{{product}} on {{surface}}, {{light}}\n',
    'vars/looks.csv': 'composition,light\nstudio,soft box light\nwindow,overcast window light\n',
  });
  const first = await render(root, ['run', '--limit', '2']);
  assert.equal(first.code, 0, first.out.join('\n') + first.err.join('\n'));
  assert.equal(first.engine.calls.submits.length, 2);
  const stamp = onlyStamp(root);
  const before = manifestAndState(root, stamp);
  assert.deepEqual(before.manifest.counts, { planned: 4, done: 2, failed: 0, skipped: 0 });
  assert.equal(before.state.counts.pending, 2);

  const resumed = await render(root, ['resume']);
  assert.equal(resumed.code, 0, resumed.out.join('\n') + resumed.err.join('\n'));
  assert.equal(resumed.engine.calls.submits.length, 2, 'the remaining product rows render');
  const after = manifestAndState(root, stamp);
  assert.deepEqual(after.manifest.counts, { planned: 4, done: 4, failed: 0, skipped: 0 });
  assert.equal(after.manifest.vars.cross.file, 'vars/looks.csv');

  write(root, {
    'vars/looks.csv': 'composition,light\nstudio,dim tungsten\nwindow,overcast window light\n',
  });
  const refused = await render(root, ['resume']);
  assert.equal(refused.code, 3);
  assert.match(refused.err.join('\n'), /vars\/looks\.csv changed since/);
});

test('a resume says one line per image it renders, and the report is under them', async (t) => {
  const root = await project(t);
  // A resume speaks `inertWarnings` and nothing else before its first image - it re-reads the
  // manifest rather than the template - so a warning to sit above the line needs an inert key, and
  // `init` no longer writes one.
  const file = 'profiles/klein-4b-fp8.json';
  write(root, { [file]: `${JSON.stringify({ ...JSON.parse(read(root, file)), scheduler: 'simple' }, null, 2)}\n` });
  await render(root, ['run'], { engine: scriptedEngine({ die: (step) => step === 2 }) });

  const { code, out, err } = await render(root, ['resume'], { engine: scriptedEngine() });
  assert.equal(code, 0);
  assert.deepEqual(err, []);

  // One line, for the one image this verb landed - at the edition's ordinal, because the line names a
  // file on disk and `0001` is a step the killed run already finished.
  const said = out.filter((line) => STEP_LINE.test(line));
  assert.deepEqual(said, ['step  0002  done  0.0 s']);
  // Above it the graph's own finding, and a blank line between the two: the warnings go out in the order
  // they were collected, which is the order `run` writes them in.
  assert.equal(out[0].startsWith('warn  '), true);
  assert.equal(out[out.indexOf(said[0]) - 1], '', 'a blank line above the first image, as `run` writes it');

  // Under it is the report a resume printed before this step: a blank line, then the fold, unchanged.
  const tail = out.slice(out.lastIndexOf(said[0]) + 1);
  assert.deepEqual(tail.slice(0, 2), ['', `run     ${onlyStamp(root)}`]);
  assert.match(tail.join('\n'), /^status\s+done$/m);
  assert.match(tail.join('\n'), /2 planned, 2 done, 0 failed, 0 skipped, 0 remaining/);
});

test('a resume with no say answers with the lines it always did, and no step line among them', async (t) => {
  const root = await project(t);
  await render(root, ['run', '--limit', '1'], { engine: scriptedEngine({ version: '0.3.60' }) });
  const view = answering();

  // The engine asked here is a version the manifest did not record, so this resume has a warning of its
  // own: it is the line that proves the drain is conditional rather than a line dropped on the floor.
  const result = await resume({
    root,
    engine: scriptedEngine({ version: '0.3.61' }),
    fetch: view.fetch,
    clock: fastClock(10),
  });

  assert.equal(result.code, 0);
  assert.deepEqual(
    result.lines.filter((line) => STEP_LINE.test(line)),
    [],
    'a verb with no screen says nothing it was not asked to say',
  );
  assert.match(result.lines.join('\n'), /^warn {2}the engine is 0\.3\.61/m);
  assert.match(result.lines.join('\n'), /^status\s+done$/m);
});

test('a log torn mid-line is a kill a resume finishes, and the fragment stays a warning', async (t) => {
  const root = await project(t);
  const killed = scriptedEngine({ die: (step) => step === 2 });
  await render(root, ['run'], { engine: killed });
  const stamp = onlyStamp(root);

  // A kill lands mid-write: the last line has no newline on it, and it is not an event. The fold drops
  // it with a warn, so the step it belonged to is one the log calls underway - which is the step a
  // resume renders again.
  const file = path.join(runsDir(root), stamp, 'events.jsonl');
  const text = readFileSync(file, 'utf8');
  const torn = text.slice(0, -6);
  assert.notEqual(torn, text);
  write(root, { [`runs/${stamp}/events.jsonl`]: torn });

  const { code } = await render(root, ['resume']);
  assert.equal(code, 0);
  assert.equal(shots(root, stamp).images.length, 2);

  // The journal terminates the fragment before its first append, so the log is whole again; a later
  // read can no longer tell that line from a log someone edited, and it says so as a warning and not
  // a refusal. The events after it are still the record, which is the point of terminating it.
  const { state } = manifestAndState(root, stamp);
  assert.equal(state.warnings.length, 1);
  assert.equal(state.warnings[0].kind, 'line');
  assert.equal(readFileSync(file, 'utf8').endsWith('\n'), true);
});

test('a resumed step is the seed the log recorded, not a second draw', async (t) => {
  const root = await project(t);
  await render(root, ['run', '--limit', '1']);
  const stamp = onlyStamp(root);

  const { engine } = await render(root, ['resume']);
  assert.equal(engine.calls.submits.length, 1);
  // The submitted graph and the sidecar agree, and both agree with `plan`'s own seed for step 2.
  assert.equal(engine.calls.submits[0].noise.inputs.noise_seed, SECOND_SEED);
  const sidecar = JSON.parse(readFileSync(path.join(imagesDir(root, stamp), `${SECOND_IMAGE}.json`), 'utf8'));
  assert.equal(sidecar.seed, SECOND_SEED);
  assert.equal(sidecar.name, 'a cream knit sweater');

  // A run the `--limit` closed is finished the same way a kill's log is: the fold decides, not the flag.
  const { manifest } = manifestAndState(root, stamp);
  assert.deepEqual(manifest.counts, { planned: 2, done: 2, failed: 0, skipped: 0 });
});

test('a graph edited between two runs stops the resume before the engine is asked', async (t) => {
  const root = await project(t);
  await render(root, ['run', '--limit', '1']);
  const stamp = onlyStamp(root);
  const before = readEvents(eventsPath(root, stamp)).events;

  const text = read(root, 'graphs/flux2.json');
  const edited = text.replace('"filename_prefix": "calotype"', '"filename_prefix": "elsewhere"');
  assert.notEqual(edited, text, 'the graph edit has to change a byte');
  write(root, { 'graphs/flux2.json': edited });

  const { code, err, engine } = await render(root, ['resume']);
  assert.equal(code, 3);
  assert.match(
    err.join('\n'),
    /graphs\/flux2\.json changed since runs\/[^/]+\/run\.json was written \(sha256 [0-9a-f]{12} -> [0-9a-f]{12}\)/,
  );
  // The refusal is before the first socket and before the first line: nothing was asked, nothing appended.
  assert.equal(engine.calls.stats, 0);
  assert.equal(engine.calls.submits.length, 0);
  assert.deepEqual(readEvents(eventsPath(root, stamp)).events, before);
});

test('a template, a grid or a profile edited between two runs is a different edition', async (t) => {
  const cases = [
    // A sentence after the body is a different prompt, so it is a different edition and not a comment.
    { file: 'templates/smoke.md', change: (text) => `${text}\nrender it warm.\n` },
    { file: 'vars/example.csv', change: (text) => `${text}a linen shirt,pine\n` },
    { file: 'profiles/klein-4b-fp8.json', change: (text) => text.replace('"steps": 4', '"steps": 8') },
  ];

  for (const { file, change } of cases) {
    const root = await project(t);
    await render(root, ['run', '--limit', '1']);
    const text = read(root, file);
    const edited = change(text);
    assert.notEqual(edited, text, `${file} has to change a byte`);
    write(root, { [file]: edited });

    const { code, err, engine } = await render(root, ['resume']);
    assert.equal(code, 3, file);
    assert.ok(err.join('\n').includes(`${file} changed since`), `${file}: ${err.join('\n')}`);
    assert.equal(engine.calls.submits.length, 0, file);
  }
});

test('a profile note is prose, so a resume does not refuse it', async (t) => {
  const root = await project(t);
  await render(root, ['run', '--limit', '1']);
  const text = read(root, 'profiles/klein-4b-fp8.json');
  const noted = text.replace('"license"', '"note": "tried on a 3060",\n  "license"');
  assert.notEqual(noted, text);
  write(root, { 'profiles/klein-4b-fp8.json': noted });

  // The manifest compares the profile's render `hash` and not its bytes, so a comment between two
  // runs is not a different edition (D1) - the same rule that keeps a note from reseeding a render.
  const { code, out, engine } = await render(root, ['resume']);
  assert.equal(code, 0);
  assert.equal(engine.calls.submits.length, 1);
  assert.match(out.join('\n'), /2 planned, 2 done/);
});

test('a finished run has nothing to resume, and its log is left alone', async (t) => {
  const root = await project(t);
  await render(root);
  const stamp = onlyStamp(root);
  const before = readEvents(eventsPath(root, stamp)).events;

  const { code, err, engine } = await render(root, ['resume']);
  assert.equal(code, 3);
  assert.match(err.join('\n'), /calls 2 of 2 steps done and 0 skipped - there is nothing to resume/);
  assert.equal(engine.calls.stats, 0);
  assert.deepEqual(readEvents(eventsPath(root, stamp)).events, before);
});

test('resume reads --run, and refuses a flag of run that it does not read', async (t) => {
  const root = await project(t);
  const none = await render(root, ['resume']);
  assert.equal(none.code, 3);
  assert.match(none.err.join('\n'), /no runs in runs\/ - a run writes one under its stamp, and resume has nothing to finish/);

  await render(root, ['run', '--limit', '1']);
  const stamp = onlyStamp(root);

  // `--limit` is `run` and `critic`'s flag and the edition is already chosen: a resume re-choosing it
  // would be a second run under the first run's stamp (D2).
  const limited = await render(root, ['resume', '--limit', '1']);
  assert.equal(limited.code, 3);
  assert.match(limited.err.join('\n'), /--limit is a flag of critic and run, not of resume/);

  const named = await render(root, ['resume', '--run', stamp]);
  assert.equal(named.code, 0);
  assert.equal(named.engine.calls.submits.length, 1);

  const wrong = await render(root, ['resume', '--run', 'nonesuch']);
  assert.equal(wrong.code, 3);
  assert.match(wrong.err.join('\n'), /no run "nonesuch" \(have: /);
});

test('a dry-run says the preflight and renders nothing, touching no directory at all', async (t) => {
  const root = await project(t);
  const engine = scriptedEngine();
  const result = await run({
    root,
    engine,
    fetch: answering().fetch,
    clock: fastClock(10),
    dryRun: true,
  });

  assert.equal(result.code, 0);
  // The whole point of the verb: the run directory is not made, so there is no stamp to explain
  // away later, and the engine saw the one read-only call a run makes before its first image.
  assert.equal(existsSync(runsDir(root)), false);
  assert.equal(engine.calls.stats, 1);
  assert.deepEqual(engine.calls.submits, []);
  assert.deepEqual(engine.calls.histories, []);

  const text = result.lines.join('\n');
  // The stamp it would use, the graph and weights it names, the card answer, the step count - the
  // six lines the operator stands between a plan that reads right and a spent evening.
  assert.match(text, /^stamp {3}\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z - the run this would be, not written$/m);
  assert.match(text, /^graph {3}graphs\/flux2\.json [0-9a-f]{12}$/m);
  assert.match(text, /^weights \S+\.safetensors/m);
  assert.match(text, /^vram {4}the engine reported no device memory - klein-4b-fp8 expects about 5 GiB$/m);
  assert.match(text, /^images {2}2 of 2 steps - the whole edition$/m);
  assert.match(text, /^writes {2}nothing - this stopped before the first image$/m);
});

test('a dry-run prices the prefix it was handed and reads the card it will render on', async (t) => {
  const root = await project(t);
  const GIB = 1024 ** 3;
  const engine = scriptedEngine();
  engine.stats = async () => ({ version: '0.3.60', devices: [], vramTotal: 24 * GIB, vramFree: 3 * GIB });

  const result = await run({
    root,
    engine,
    fetch: answering().fetch,
    clock: fastClock(10),
    dryRun: true,
    limit: '1',
    skip: '2',
  });

  assert.equal(result.code, 0);
  const text = result.lines.join('\n');
  // `--skip 2` names the second step and `--limit 1` the first, so one renders; the budget is the
  // free memory the driver falls back on, and 5 GiB does not fit in 3 - the same arithmetic
  // `doctor --live` makes, because two wordings of one finding are two chances to disagree.
  assert.match(text, /^images {2}1 of 2 steps - --limit 1, --skip 2$/m);
  assert.match(
    text,
    /^vram {4}24\.0 GiB total, 3\.0 GiB free - klein-4b-fp8 expects about 5 GiB, so part of it will stream from system RAM$/m,
  );
});

test('a profile that names weights gets them on the line, hashed or not', async (t) => {
  const root = await project(t);
  const file = 'profiles/klein-4b-fp8.json';
  write(root, {
    [file]: `${JSON.stringify(
      { ...JSON.parse(read(root, file)), files: ['flux-a.safetensors', 'flux-b.safetensors'] },
      null,
      2,
    )}\n`,
  });

  const result = await run({
    root,
    engine: scriptedEngine(),
    fetch: answering().fetch,
    clock: fastClock(10),
    dryRun: true,
  });

  assert.match(result.lines.join('\n'), /^weights flux-a\.safetensors, flux-b\.safetensors$/m);
  assert.equal(existsSync(runsDir(root)), false);
});

test('a dry-run with a screen says its lines and hands back an empty report', async (t) => {
  const root = await project(t);
  const said = [];
  const result = await run({
    root,
    engine: scriptedEngine(),
    fetch: answering().fetch,
    clock: fastClock(10),
    dryRun: true,
    say: (line) => said.push(line),
  });

  // The same `say` contract as a rendering run: what goes out to the screen is spliced out of the
  // report, so `main` prints the lines once and not twice.
  assert.match(said.join('\n'), /^stamp {3}\d{4}-/m);
  assert.deepEqual(result.lines, []);
});

test('a bad flag stops a dry-run before the engine is asked', async (t) => {
  const root = await project(t);
  const engine = scriptedEngine();
  await assert.rejects(
    run({ root, engine, fetch: answering().fetch, clock: fastClock(10), dryRun: true, limit: '0' }),
    (error) => error instanceof PlanError,
  );
  assert.equal(engine.calls.stats, 0);
  assert.equal(existsSync(runsDir(root)), false);
});

test('an engine that finishes an edition started on another one is named, and the manifest keeps the first', async (t) => {
  const root = await project(t);
  await render(root, ['run', '--limit', '1'], { engine: scriptedEngine({ version: '0.3.60' }) });
  const stamp = onlyStamp(root);

  const { code, out } = await render(root, ['resume'], { engine: scriptedEngine({ version: '0.3.61' }) });
  assert.equal(code, 0);
  assert.match(out.join('\n'), /warn {2}the engine is 0\.3\.61 and runs\/[^/]+\/run\.json says 0\.3\.60/);
  assert.match(out.join('\n'), /the seeds are held and the pixels are not \(D8\)/);
  // The version is the one the run began on: an upgrade between two halves is the machine's business,
  // and rewriting the record would hide that the edition has two of them (D8).
  assert.equal(JSON.parse(readFileSync(runJsonPath(root, stamp), 'utf8')).engine.version, '0.3.60');
});

// #6: the `license.ack` the fold already reads needs a writer, and the writer is the verb that got
// past `plan`'s refusal on the strength of the flag. The CLI half lands with the flag in step 03;
// these drive `run()` and `resume()` across the same seams the dispatcher hands them.

/** The init project's own profile, re-licensed: `license` is no render key, so the hash holds. */
function nonCommercial(root) {
  const file = 'profiles/klein-4b-fp8.json';
  write(root, {
    [file]: `${JSON.stringify({ ...JSON.parse(read(root, file)), license: 'non-commercial' }, null, 2)}\n`,
  });
}

test('a non-commercial run is refused before the engine is asked and no directory exists', async (t) => {
  const root = await project(t);
  nonCommercial(root);
  const first = await render(root, ['run'], { engine: scriptedEngine() });
  assert.equal(first.code, 3);
  assert.match(first.err.join('\n'), /license "non-commercial" is not licensed for commercial output/);
  assert.equal(existsSync(runsDir(root)), false, 'a refusal leaves no run directory');
  assert.equal(first.engine.calls.stats, 0, 'the refusal is before the card is asked');
});

test('the flag runs the edition, and the ack is the first line of the log', async (t) => {
  const root = await project(t);
  nonCommercial(root);
  const { code } = await run({
    root,
    engine: scriptedEngine(),
    fetch: answering().fetch,
    clock: fastClock(10),
    acceptLicense: true,
  });
  assert.equal(code, 0);

  const stamp = onlyStamp(root);
  const log = readEvents(eventsPath(root, stamp));
  assert.equal(log.events[0].type, 'license.ack');
  assert.equal(log.events[0].license, 'non-commercial');
  assert.equal(log.events[1].type, 'run.start');
  // The fold half the issue said was already tested: the event this verb wrote is the one `state.js`
  // turns back into the acknowledgement, so a resume reads the record and not a wish.
  const state = fold(log.events, emptyState(log.warnings));
  assert.equal(state.run.licenseAck, 'non-commercial');
});

test('a resume of an acked run needs no flag, because the log holds the acceptance', async (t) => {
  const root = await project(t);
  nonCommercial(root);
  await run({
    root,
    engine: scriptedEngine({ die: (step) => step === 2 }),
    fetch: answering().fetch,
    clock: fastClock(10),
    acceptLicense: true,
  }).catch(() => {
    // The kill exits 2 through the engine seam; the first image and the ack are already on disk.
  });
  const stamp = onlyStamp(root);

  const resumed = await render(root, ['resume'], { engine: scriptedEngine() });
  assert.equal(resumed.code, 0);
  const shots = readdirSync(path.join(imagesDir(root, stamp))).filter((name) => name.endsWith('.png'));
  assert.equal(shots.length, 2, 'the edition finished without a second acceptance');
});

test('a licence that moved under a finished run is refused until the resume records it', async (t) => {
  const root = await project(t);
  await render(root, ['run', '--limit', '1'], { engine: scriptedEngine() });
  const stamp = onlyStamp(root);
  nonCommercial(root);

  // The licence is not a render key, so no hash moved and `checkEdition` stays silent - the refusal
  // belongs to the fold, and the fold holds no ack for a licence the run never had to answer.
  const cold = await render(root, ['resume'], { engine: scriptedEngine() });
  assert.equal(cold.code, 3);
  assert.equal(readEvents(eventsPath(root, stamp)).events.some((event) => event.type === 'license.ack'), false);

  const accepted = await resume({
    root,
    engine: scriptedEngine(),
    fetch: answering().fetch,
    clock: fastClock(10),
    acceptLicense: true,
  });
  assert.equal(accepted.code, 0);
  const types = readEvents(eventsPath(root, stamp)).events.map((event) => event.type);
  assert.ok(types.indexOf('license.ack') < types.indexOf('run.resume'), 'the ack precedes the resume it authorises');
});

test('the flag on a permitted licence records no acceptance, because there were no terms to read', async (t) => {
  const root = await project(t);
  const { code } = await run({
    root,
    engine: scriptedEngine(),
    fetch: answering().fetch,
    clock: fastClock(10),
    acceptLicense: true,
  });
  assert.equal(code, 0);
  const types = readEvents(eventsPath(root, onlyStamp(root))).events.map((event) => event.type);
  assert.equal(types.includes('license.ack'), false);
});

test('a render: card template submits 1200x640, records the preset, and a resume at another preset refuses', async (t) => {
  const root = await project(t);
  const card = (slot) => ({
    'templates/card.md': `---\nprofile: klein-4b-fp8\nrender: ${slot}\n---\n{{product}} on {{surface}}, centered, filling the frame\n`,
  });
  write(root, card('card'));

  const first = await render(root, ['run', '--template', 'card']);
  assert.equal(first.code, 0, first.err.join('\n'));
  const stamp = onlyStamp(root);
  const submitted = first.engine.calls.submits[0];
  assert.deepEqual(
    [submitted.schedule.inputs.width, submitted.schedule.inputs.height],
    [1200, 640],
    'the graph is filled at the slot size, not the profile size',
  );

  const { manifest } = manifestAndState(root, stamp);
  assert.equal(manifest.profile.slot, 'card');
  assert.match(manifest.profile.hash, /^[0-9a-f]{64}$/);
  const sidecar = JSON.parse(readFileSync(path.join(imagesDir(root, stamp), shots(root, stamp).sidecars[0]), 'utf8'));
  assert.deepEqual([sidecar.width, sidecar.height], [1200, 640]);

  write(root, card('banner'));
  const again = await render(root, ['resume']);
  assert.equal(again.code, 3);
  assert.match(again.err.join('\n'), /changed since runs\/.*\/run\.json was written/);
});
