// The CLI is a table and a dispatcher, and the table is the contract: a verb that does not work
// is not listed, and a verb that is listed returns the code its row promises. These tests drive
// `main` itself, with a captured stream, so the contract is checked rather than described.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { BOOLEANS, main, parseArgs, VERSION } from '../src/cli.js';
import { openJournal } from '../src/journal.js';
import { imageName } from '../src/naming.js';
import { eventsPath, mattePath, rgbaPath, runDir } from '../src/paths.js';
import { writeShot } from '../src/shots.js';
import { downEngine, fakeEngine } from './fake-engine.js';
import { pngOf } from './png-fixture.js';
import { PROFILE, PROJECT, fastClock, makeRoot, read, remove, write } from './tree.js';

const noFetch = async () => {
  throw new TypeError('fetch failed');
};

function capture() {
  const out = [];
  const err = [];
  return {
    streams: { out: (line = '') => out.push(line), err: (line = '') => err.push(line) },
    out,
    err,
  };
}

test('parseArgs reads a flag, a value, an equals form and a positional', () => {
  assert.deepEqual(parseArgs(['doctor', '--live']), { positional: ['doctor'], opts: { live: true } });
  assert.deepEqual(parseArgs(['doctor', '--profile', 'heavy']), {
    positional: ['doctor'],
    opts: { profile: 'heavy' },
  });
  assert.deepEqual(parseArgs(['--profile=heavy', 'init']), { positional: ['init'], opts: { profile: 'heavy' } });
  assert.deepEqual(parseArgs(['-h']), { positional: [], opts: { help: true } });
  assert.deepEqual(parseArgs(['--force', 'init']), { positional: [], opts: { force: 'init' } });
  assert.deepEqual(parseArgs(['--force', 'init'], BOOLEANS), { positional: ['init'], opts: { force: true } });
  assert.deepEqual(parseArgs(['doctor', '--live', '--profile', 'heavy'], BOOLEANS), {
    positional: ['doctor'],
    opts: { live: true, profile: 'heavy' },
  });
});

test('help prints the table, including the exit codes a shell reads', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  const text = out.join('\n');
  assert.match(text, /calotype init \[--force\]/);
  assert.match(text, /^  calotype note \[--run STAMP\] TEXT/m);
  assert.match(text, /^  calotype status \[--run STAMP\]/m);
  assert.match(text, /exit codes/);
});

test('--version prints the version and nothing else', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['--version'], streams), 0);
  assert.deepEqual(out, [VERSION]);
});

test('a verb that is not implemented is not a verb', async () => {
  const { streams, err } = capture();
  // `nonesuch` is no verb and never will be. It used to be `critic`, which was the right word until this
  // tool grew the verb: a placeholder that becomes real turns this test into a green tick over something
  // that works, so the example moved rather than the assertion.
  assert.equal(await main(['nonesuch'], streams), 2);
  assert.match(err.join('\n'), /not a verb: nonesuch/);
});

test('init provisions the project and exits 0', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const { streams, out } = capture();
  assert.equal(await main(['init'], streams, root), 0);
  assert.match(out.join('\n'), /wrote\s+.*calotype\.json/);
  assert.match(read(root, 'profiles/klein-4b-fp8.json'), /apache-2\.0/);
});

test('doctor without --live decides nothing about the engine and exits 0', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);
  const engine = fakeEngine();
  const { streams, out } = capture();
  assert.equal(await main(['doctor'], streams, root, { engine, fetch: noFetch }), 0);
  assert.equal(engine.calls.stats, 0);
  assert.match(out.join('\n'), /skip\s+engine\s+not probed/);
});

test('doctor --live exits 0 on a healthy engine and 2 on a dark one', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);

  const healthy = capture();
  assert.equal(await main(['doctor', '--live'], healthy.streams, root, { engine: fakeEngine(), fetch: noFetch }), 0);

  const dark = capture();
  assert.equal(await main(['doctor', '--live'], dark.streams, root, { engine: downEngine(), fetch: noFetch }), 2);
});

test('doctor --profile reads the profile the flag names', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);
  const { streams, out } = capture();
  assert.equal(await main(['doctor', '--profile', 'hoard'], streams, root, { engine: fakeEngine(), fetch: noFetch }), 3);
  assert.match(out.join('\n'), /have: klein-4b-fp8/);
});

test('doctor --json prints one parseable document and the same exit code', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);
  const { streams, out, err } = capture();
  assert.equal(await main(['doctor', '--json'], streams, root, { engine: fakeEngine(), fetch: noFetch }), 0, err.join('\n'));
  const document = JSON.parse(out.join('\n'));
  assert.equal(document.version, 1);
  assert.equal(document.code, 0);
  assert.equal(document.reports[0].profile, 'klein-4b-fp8');
});

test('doctor --all-profiles prints one block per profile', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const extra = { ...PROFILE, name: 'second' };
  write(root, { ...PROJECT, 'profiles/second.json': `${JSON.stringify(extra, null, 2)}\n` });
  const { streams, out, err } = capture();
  assert.equal(await main(['doctor', '--all-profiles'], streams, root, { engine: fakeEngine(), fetch: noFetch }), 0, err.join('\n'));
  const lines = out.join('\n');
  assert.equal(lines.match(/^summary\s+/gm).length, 2);
  assert.match(lines, /^ok\s+profile\s+second/m);
  assert.match(lines, /^ok\s+profile\s+klein-4b-fp8/m);
});

test('doctor refuses --all-profiles with --profile', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, PROJECT);
  const { streams, err } = capture();
  assert.equal(await main(['doctor', '--all-profiles', '--profile', 'klein-4b-fp8'], streams, root, {
    engine: fakeEngine(),
    fetch: noFetch,
  }), 3);
  assert.match(err.join('\n'), /--all-profiles and --profile NAME cannot both be given - pick one/);
});

test('doctor --fix runs through the dispatcher and reports each repair', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, {
    ...PROJECT,
    'profiles/klein-4b-fp8.json': `${JSON.stringify({ ...PROFILE, files: ['wrong.safetensors'] }, null, 2)}\n`,
  });
  const { streams, out, err } = capture();
  assert.equal(await main(['doctor', '--fix'], streams, root, { engine: fakeEngine(), fetch: noFetch }), 0, err.join('\n'));
  assert.match(out.join('\n'), /^fix\s+dir\s+graphs\/ created$/m);
  assert.match(out.join('\n'), /^fix\s+profile\s+klein-4b-fp8\.json: files set to 1 derived path/m);
  assert.equal(existsSync(path.join(root, 'graphs')), true);
  assert.deepEqual(JSON.parse(read(root, 'profiles/klein-4b-fp8.json')).files, [
    'models/diffusion_models/flux2-klein-4b-fp8.safetensors',
  ]);
});

test('a broken calotype.json is a plan error at the CLI boundary', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, { ...PROJECT, 'calotype.json': '{ nope' });
  const { streams, err } = capture();
  assert.equal(await main(['doctor'], streams, root), 3);
  assert.match(err.join('\n'), /FAIL\s+calotype\.json is not JSON/);
});

test('run --dry-run crosses the dispatcher whole: the preflight prints and runs/ stays absent', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  // The project `init` writes, the same one `test/run.test.js` renders against: a run prices an
  // edition, and the edition needs its graph, which the doctor fixture alone does not carry.
  assert.equal(await main(['init'], capture().streams, root), 0);
  const engine = fakeEngine();
  const { streams, out } = capture();

  assert.equal(await main(['run', '--dry-run'], streams, root, { engine, fetch: noFetch }), 0);
  const text = out.join('\n');
  assert.match(text, /^stamp {3}\d{4}-\d{2}-\d{2}T.*not written$/m);
  assert.match(text, /^writes {2}nothing - this stopped before the first image$/m);
  // The one read the verb makes is the one a real run makes before its first image, and nothing else:
  // no submit, and the `runs/` directory `run` mkdirs before it writes a manifest never appears.
  assert.equal(engine.calls.stats, 1);
  assert.equal(engine.calls.submit, 0);
  assert.equal(existsSync(path.join(root, 'runs')), false);
});

test('the licence refusal crosses the dispatcher whole, and the flag answers it', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);
  const file = 'profiles/klein-4b-fp8.json';
  write(root, {
    [file]: `${JSON.stringify({ ...JSON.parse(read(root, file)), license: 'non-commercial' }, null, 2)}\n`,
  });

  // `plan` prices nothing and `doctor` bills nothing until the terms are read: the refusal is the
  // whole answer at exit 3, and the engine never hears that a run was considered.
  const refused = capture();
  assert.equal(await main(['plan'], refused.streams, root, { engine: fakeEngine(), fetch: noFetch }), 3);
  assert.match(refused.err.join('\n'), /--accept-license/);

  const priced = capture();
  assert.equal(await main(['plan', '--accept-license'], priced.streams, root, { engine: fakeEngine(), fetch: noFetch }), 0);
  assert.match(priced.out.join('\n'), /^plan    templates\/smoke\.md/m);

  // The same crossing for the two verbs that spend something: a dry-run refuses without the flag
  // and answers with it, and the card is asked in neither case.
  const engine = fakeEngine();
  const dry = capture();
  assert.equal(await main(['run', '--dry-run'], dry.streams, root, { engine, fetch: noFetch }), 3);
  assert.equal(engine.calls.stats, 0);

  const billed = capture();
  assert.equal(await main(['run', '--dry-run', '--accept-license'], billed.streams, root, { engine, fetch: noFetch }), 0);
  assert.match(billed.out.join('\n'), /^writes {2}nothing/m);
  assert.equal(existsSync(path.join(root, 'runs')), false);
});

test('graph prints what run will build from the default profile and opens no engine', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);
  const engine = fakeEngine();
  const { streams, out } = capture();

  assert.equal(await main(['graph'], streams, root, { engine, fetch: noFetch }), 0);
  const text = out.join('\n');
  assert.match(text, /^graph\s+graphs\/flux2\.json for klein-4b-fp8 - 13 nodes, 10 placeholders$/m);
  assert.match(text, /^model\s+profile\s+flux-2-klein-4b-fp8\.safetensors$/m);
  assert.match(text, /^prompt\s+template\s+/m);
  assert.match(text, /^seed\s+step\s+/m);
  assert.match(text, /^unet\s+UNETLoader\s+unet_name=flux-2-klein-4b-fp8\.safetensors, weight_dtype=default$/m);
  assert.match(text, /^noise\s+RandomNoise\s+noise_seed=\{\{seed\}\}$/m);
  assert.equal(engine.calls.stats, 0);
});

test('graph reads a named profile, and a profile or graph that cannot load exits 3', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);

  const named = capture();
  assert.equal(await main(['graph', 'klein-4b-fp8'], named.streams, root), 0);
  assert.match(named.out.join('\n'), /^graph\s+graphs\/flux2\.json for klein-4b-fp8 /m);

  write(root, { 'profiles/nograph.json': `${JSON.stringify({ ...PROFILE, name: 'nograph' }, null, 2)}\n` });
  const nograph = capture();
  assert.equal(await main(['graph', 'nograph'], nograph.streams, root), 3);
  assert.match(nograph.err.join('\n'), /FAIL\s+profile nograph: names no graph/);

  write(root, { 'graphs/flux2.json': '{"version": 1,\n' });
  const broken = capture();
  assert.equal(await main(['graph', 'klein-4b-fp8'], broken.streams, root), 3);
  assert.match(broken.err.join('\n'), /FAIL\s+.*graphs.*flux2\.json is not JSON: /);
});

const MATTE_STAMP = '2026-12-02T14-31-08-123Z';

/** A one-step finished run whose single frame holds one exact key pixel and one white pixel. */
function keyedRun(root) {
  const step = 1;
  const row = 'a key field';
  const seed = 42;
  const name = imageName({ step, row: { name: row }, seed });
  mkdirSync(runDir(root, MATTE_STAMP), { recursive: true });
  const bytes = pngOf({ width: 2, height: 1, rows: [[[255, 0, 255], [255, 255, 255]]] });
  const shot = writeShot({
    root,
    stamp: MATTE_STAMP,
    name,
    bytes,
    record: { name: row, step, seed, width: 2, height: 1 },
  });
  const journal = openJournal({ file: eventsPath(root, MATTE_STAMP), clock: fastClock() });
  for (const event of [
    { type: 'run.start', stamp: MATTE_STAMP, planned: 1 },
    { type: 'step.start', step, seed },
    { type: 'step.done', step, seed, ms: 100, image: `${name}.png`, sha256: shot.sha256 },
    { type: 'run.end' },
  ]) {
    journal.append(event);
  }
  journal.close();
  return { stamp: MATTE_STAMP, name };
}

test('matte keys a run through the dispatcher and opens no engine', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const { stamp, name } = keyedRun(root);
  const engine = fakeEngine();
  const { streams, out } = capture();

  assert.equal(await main(['matte', '--key', '#FF00FF'], streams, root, { engine, fetch: noFetch }), 0);
  assert.ok(existsSync(rgbaPath(root, stamp, name)));
  const record = JSON.parse(readFileSync(mattePath(root, stamp, name), 'utf8'));
  assert.equal(record.pixelsKeyed, 1);
  assert.equal(record.pixelsLeftOver, 1);
  assert.match(out.join('\n'), /^matte\s+runs\/.*\.rgba\.png\s+1 keyed, 1 left over$/m);
  assert.match(out.join('\n'), /^wrote\s+runs\/.*images\/ - 1 matte pair, 1 keyed, 1 left over$/m);
  assert.equal(engine.calls.stats, 0);
});

test('matte exits 3 on a missing or malformed key and on a stamp it has not got', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  keyedRun(root);

  const missing = capture();
  assert.equal(await main(['matte'], missing.streams, root), 3);
  assert.match(missing.err.join('\n'), /^FAIL\s+matte needs --key '#RRGGBB'/m);

  const bad = capture();
  assert.equal(await main(['matte', '--key', 'magenta'], bad.streams, root), 3);
  assert.match(bad.err.join('\n'), /^FAIL\s+--key "magenta" is not a #RRGGBB color/m);

  const stamp = capture();
  assert.equal(await main(['matte', '--key', '#FF00FF', '--run', 'nope'], stamp.streams, root), 3);
  assert.match(stamp.err.join('\n'), /^FAIL\s+no run "nope"/m);
});
