// `plan` is a report about an edition that does not exist yet, so the tests read the report: the seed
// a row will be rendered at, the file it will be written to, and the totals a person plans around.
//
// The tests drive `main`, because the verb's contract is its exit code and its bytes on the stream.
// The one that matters most is that a plan opens no socket: an edition is priced from three files
// before a card is asked for, and a verb that probed the engine would be a run that stopped early.

import assert from 'node:assert/strict';
import test from 'node:test';

import { main } from '../src/cli.js';
import { PlanError } from '../src/errors.js';
import { plan } from '../src/plan.js';
import { hashProfile } from '../src/profiles.js';
import { fakeEngine } from './fake-engine.js';
import { CONFIG, PROJECT, PROFILE, makeRoot, read, remove, write } from './tree.js';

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

function refuses(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.name, 'PlanError');
    assert.match(error.message, pattern);
    return true;
  });
}

function project(t, extra = {}) {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, { ...PROJECT, ...extra });
  return root;
}

/** The step table, as rows of the three columns: the spacing is the report's, not the assertion's. */
function table(out) {
  return out
    .filter((line) => /^\d{4,} {2}/.test(line))
    .map((line) => line.split(/ {2,}/));
}

/** The template `init` writes, with its `count:` line changed: a bigger edition from one project. */
function templateWith(count) {
  return (
    '---\n' +
    'profile: klein-4b-fp8\n' +
    `count: ${count}\n` +
    '---\n' +
    '{{product}} on {{surface}}, soft window light, 35mm film, no text overlays\n'
  );
}

const TWO_ROWS = 'product,surface\na matte black coffee tumbler,a weathered oak desk\na cream knit sweater,raw linen\n';

/** A run's manifest and folded log under `runs/<stamp>/`, the shape a history lookup reads. */
function history(stamp, { profile = 'klein-4b-fp8', graph = 'graphs/flux2.json', events = [] }) {
  const lines = events.map((event, index) =>
    JSON.stringify({ v: 1, ts: '2026-12-20T10:00:00-05:00', seq: index + 1, ...event }),
  );
  return {
    [`runs/${stamp}/run.json`]: `${JSON.stringify({ profile: { name: profile }, graph: { file: graph } }, null, 2)}\n`,
    [`runs/${stamp}/events.jsonl`]: lines.length === 0 ? '' : `${lines.join('\n')}\n`,
  };
}

test('plan prices what init writes, at the seed and the file a run would use', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);

  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root, { engine: fakeEngine(), fetch: noFetch }), 0);
  // The template `init` writes ends on `no text overlays`, so the lint opens the report with the one
  // thing a person can fix in an edit: a negation on line 6, which is the body and not the fence.
  assert.deepEqual(out, [
    'warn  templates/smoke.md:5: "no text overlays" names what is not there, and FLUX.2 has no negative prompt - say what fills the frame instead',
    '',
    'plan    templates/smoke.md x vars/example.csv at klein-4b-fp8 - 1024x1024, 4 steps, 2 rows',
    '',
    'step  seed              file',
    '0001  111268747263604   0001__a-matte-black-coffee-tumbler__s111268747263604.png',
    '0002  3692251092261053  0002__a-cream-knit-sweater__s3692251092261053.png',
    '',
    'images  2',
    'minutes unknown - the profile does not say expect.secPerImage',
    'disk    8.0 MiB - 2 images at 4 bytes per pixel of 1024x1024: the raw size, not a measurement',
  ]);
});

test('a duck profile that sets model and steps warns once, and still prices the edition', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
  });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root, { fetch: noFetch }), 0);
  assert.equal(
    out[0],
    'warn  templates/smoke.md:1: profile klein-4b-fp8: model "flux2-klein-4b-fp8.safetensors" and steps 4 are set, ' +
      'and the duck service reads neither - the picture cannot change, so neither is hashed',
  );
  assert.match(out.join('\n'), /^plan\s+templates\/smoke\.md x vars\/example\.csv at klein-4b-fp8 - 1024x1024, 4 steps, 1 row$/m);
});

test('a duck profile without model and steps prices with a size and no step count', async (t) => {
  const { model, steps, ...duck } = PROFILE;
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' }, defaultProfile: 'dev' }, null, 2)}\n`,
    'profiles/dev.json': `${JSON.stringify({ ...duck, name: 'dev' }, null, 2)}\n`,
    'templates/smoke.md': '---\nprofile: dev\n---\na cup on a desk\n',
  });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root, { fetch: noFetch }), 0);
  assert.match(out.join('\n'), /^plan\s+templates\/smoke\.md x vars\/example\.csv at dev - 1024x1024, 1 row$/m);
  assert.doesNotMatch(out.join('\n'), /undefined|duck service reads/);
});

test('a duck profile with terms and no license prices without an acknowledgement', async (t) => {
  const { model, steps, license, ...duck } = PROFILE;
  const terms = { text: 'the duck service terms govern this output', url: 'https://example.com/terms' };
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
    'profiles/dev.json': `${JSON.stringify({ ...duck, name: 'dev', terms }, null, 2)}\n`,
    'templates/smoke.md': '---\nprofile: dev\n---\na cup on a desk\n',
  });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root, { fetch: noFetch }), 0);
  assert.match(out.join('\n'), /^plan\s+templates\/smoke\.md x vars\/example\.csv at dev - 1024x1024, 1 row$/m);
});

test('plan prints one text line per quoted run, with hyphen spacing when it has it', async (t) => {
  const spaced =
    '---\nprofile: klein-4b-fp8\n---\n' +
    'a sign reading "N-I-G-H-T-S-H-A-D-E" and "OPEN", soft window light and shallow focus\n';
  const root = project(t, { 'templates/smoke.md': spaced, 'vars/example.csv': TWO_ROWS });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  assert.deepEqual(out.slice(0, 4), [
    'text  "N-I-G-H-T-S-H-A-D-E" - 19 characters, hyphen-spaced, at word 4',
    'text  "OPEN" - 4 characters, at word 6',
    '',
    'plan    templates/smoke.md x vars/example.csv at klein-4b-fp8 - 1024x1024, 4 steps, 2 rows',
  ]);

  const plain =
    '---\nprofile: klein-4b-fp8\n---\na sign reading "Nightshade", soft window light and shallow focus\n';
  write(root, { 'templates/smoke.md': plain });
  const second = capture();
  assert.equal(await main(['plan'], second.streams, root), 0);
  assert.match(
    second.out[0],
    /^warn  templates\/smoke\.md:4: quoted text "Nightshade" is 10 characters/,
  );
  assert.equal(second.out[1], 'text  "Nightshade" - 10 characters, at word 4');
  assert.equal(second.out[2], '');
  assert.equal(second.out[3].startsWith('plan    templates/smoke.md'), true);
});

test('a template lint key widens the long band or accepts a finding as accepted', async (t) => {
  const body = '{{product}} on {{surface}}, ' + 'soft window light, '.repeat(40) + 'shallow focus\n';
  const wide = `---\nprofile: klein-4b-fp8\nlint: length=140\n---\n${body}`;
  const root = project(t, { 'templates/smoke.md': wide, 'vars/example.csv': TWO_ROWS });
  const first = capture();
  assert.equal(await main(['plan'], first.streams, root), 0);
  assert.deepEqual(
    first.out.filter((line) => line.startsWith('warn')),
    [],
  );
  assert.equal(first.out[0].startsWith('plan    templates/smoke.md'), true);

  const accepted = `---\nprofile: klein-4b-fp8\nlint: length\n---\n${body}`;
  write(root, { 'templates/smoke.md': accepted });
  const second = capture();
  assert.equal(await main(['plan'], second.streams, root), 0);
  assert.match(
    second.out[0],
    /^accepted {2}templates\/smoke\.md:5: prompts run \d+(?:-\d+)? words, past the 80 a long prompt needs/,
  );
  assert.equal(second.out[1], '');
  assert.equal(second.out[2].startsWith('plan    templates/smoke.md'), true);
});

test('a malformed lint key in the template frontmatter is a plan error at exit 3', async (t) => {
  const bad =
    '---\nprofile: klein-4b-fp8\nlint: lenght\n---\n{{product}} on {{surface}}, soft window light\n';
  const root = project(t, { 'templates/smoke.md': bad, 'vars/example.csv': TWO_ROWS });
  const { streams, out, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.match(err.join('\n'), /templates\/smoke\.md: lint "lenght" is not a finding code/);
  assert.deepEqual(out, []);
});

test('a template with nothing to warn about opens on its header', async (t) => {
  const clean =
    '---\nprofile: klein-4b-fp8\n---\n' +
    'a brushed steel kettle on a slate counter, overcast window light, 50mm, shallow focus\n';
  const root = project(t, { 'templates/smoke.md': clean, 'vars/example.csv': TWO_ROWS });
  const { streams, out, err } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  // No `warn` line, and no `ok` line either: the absence of a finding is not a finding, and a plan
  // that printed `ok` would be the empty pass this project keeps refusing to print.
  assert.deepEqual(
    out.filter((line) => line.startsWith('warn')),
    [],
  );
  assert.equal(out[0].startsWith('plan    templates/smoke.md'), true);
  assert.deepEqual(err, []);
});

test('plan twice on one project prints the same bytes', async (t) => {
  const root = project(t, { 'templates/smoke.md': templateWith(1), 'vars/example.csv': TWO_ROWS });
  const first = capture();
  const second = capture();
  assert.equal(await main(['plan'], first.streams, root), 0);
  assert.equal(await main(['plan'], second.streams, root), 0);
  assert.deepEqual(second.out, first.out);
  assert.deepEqual(second.err, []);
});

test('plan opens no socket and calls no engine', async (t) => {
  const root = project(t);
  const engine = fakeEngine();
  const { streams } = capture();
  // `noFetch` throws if it is ever called, and every counter on the engine has to stay at zero.
  assert.equal(await main(['plan'], streams, root, { engine, fetch: noFetch }), 0);
  assert.deepEqual(engine.calls, { stats: 0, free: 0, submit: 0, history: 0, queue: 0, objectInfo: 0 });
});

test('a grid with two rows of one name is refused at plan time, before any selection', async (t) => {
  const root = project(t, {
    'vars/example.csv': 'product,surface\na mug,oak\na mug,slate\n',
  });
  const { streams, out, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.deepEqual(out, []);
  assert.match(err.join('\n'), /vars\/example\.csv:3: row name "a mug" is already at line 2/);
});

test('an edition over maxCells is refused with the cap and the ways to narrow it', async (t) => {
  const root = project(t, {
    'vars/example.csv': 'product,surface\n' + 'a mug,oak\n' + 'a sweater,linen\n' + 'a bowl,slate\n',
    'calotype.json': `${JSON.stringify({ ...CONFIG, maxCells: 2 }, null, 2)}\n`,
  });
  const { streams, out, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.deepEqual(out, []);
  assert.match(err.join('\n'), /prices 3 images, over the maxCells cap of 2 in calotype\.json/);
  assert.match(err.join('\n'), /--select, --from or a smaller count/);

  // 0 turns the cap off, so a project that really means to spend the card can say so.
  write(root, { 'calotype.json': `${JSON.stringify({ ...CONFIG, maxCells: 0 }, null, 2)}\n` });
  const allowed = capture();
  assert.equal(await main(['plan'], allowed.streams, root), 0);
  assert.match(allowed.out.join('\n'), /^images  3$/m);
});

test('a malformed maxCells is a plan error naming the key, not an edition priced past it', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, maxCells: 'many' }, null, 2)}\n`,
  });
  const { streams, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.match(err.join('\n'), /calotype\.json: maxCells is "many"/);
});

test('editing a column the template never renders leaves every seed unchanged', async (t) => {
  const body = '{{product}}, soft window light, 35mm film, shallow focus\n';
  const root = project(t, {
    'templates/smoke.md': `---\nprofile: klein-4b-fp8\n---\n${body}`,
    'vars/example.csv': 'product,note\na mug,first label\na sweater,second label\n',
  });
  const before = capture();
  assert.equal(await main(['plan'], before.streams, root), 0);
  const seeds = table(before.out).map(([, value]) => value);

  write(root, { 'vars/example.csv': 'product,note\na mug,changed label\na sweater,also changed\n' });
  const after = capture();
  assert.equal(await main(['plan'], after.streams, root), 0);
  assert.deepEqual(table(after.out).map(([, value]) => value), seeds);
});

test('a template references list is recorded on every plan step and in the report', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);
  write(root, {
    'refs/logo.png': 'logo bytes',
    'refs/style.png': 'style bytes',
    'templates/smoke.md':
      '---\nprofile: klein-4b-fp8\nreferences: refs/logo.png, refs/style.png\n---\n' +
      '{{product}} on {{surface}}, soft window light, 35mm film, shallow focus, gentle shadows\n',
  });
  const priced = plan({ root });
  assert.equal(priced.code, 0);
  assert.deepEqual(
    priced.steps.map((step) => step.references),
    [
      ['refs/logo.png', 'refs/style.png'],
      ['refs/logo.png', 'refs/style.png'],
    ],
  );
  assert.deepEqual(priced.editions[0].template.references, ['refs/logo.png', 'refs/style.png']);

  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  assert.match(out.join('\n'), /^refs {4}refs\/logo\.png, refs\/style\.png$/m);
});

test('references against a graph without a references block are refused clearly', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);
  const graphBody = JSON.parse(read(root, 'graphs/flux2.json'));
  delete graphBody.references;
  write(root, {
    'graphs/flux2.json': `${JSON.stringify(graphBody, null, 2)}\n`,
    'refs/logo.png': 'logo bytes',
    'templates/smoke.md':
      '---\nprofile: klein-4b-fp8\nreferences: refs/logo.png\n---\n' +
      '{{product}} on {{surface}}, soft window light, 35mm film, shallow focus\n',
  });
  const { streams, out, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.deepEqual(out, []);
  assert.match(
    err.join('\n'),
    /references names 1 image\(s\), and graphs\/flux2\.json declares no references block - a graph without reference support refuses reference images/,
  );
});

test('a reference path that is not a file under the project is refused at plan time', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);
  write(root, {
    'templates/smoke.md':
      '---\nprofile: klein-4b-fp8\nreferences: refs/missing.png\n---\n' +
      '{{product}} on {{surface}}, soft window light, 35mm film, shallow focus\n',
  });
  const { streams, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.match(err.join('\n'), /templates\/smoke\.md: reference "refs\/missing\.png" is not a file under this project/);
});

test('a count of three multiplies the steps and leaves the first image where it was', async (t) => {
  const root = project(t, { 'templates/smoke.md': templateWith(1), 'vars/example.csv': TWO_ROWS });
  const one = capture();
  assert.equal(await main(['plan'], one.streams, root), 0);

  write(root, { 'templates/smoke.md': templateWith(3) });
  const three = capture();
  assert.equal(await main(['plan'], three.streams, root), 0);

  const small = table(one.out);
  const large = table(three.out);
  assert.equal(small.length, 2);
  assert.equal(large.length, 6);
  // `seed.js` promises that raising a count re-renders the images it added and none of the one the
  // row already had, so every row's first image keeps its seed. The ordinal is the edition's, so the
  // second row's file moves to `0004` - the seed is what a resume keys on, and it did not move.
  assert.deepEqual(
    large.map(([, value]) => value).filter((_, at) => at % 3 === 0),
    small.map(([, value]) => value),
  );
  assert.equal(large[0][2], small[0][2]);
  assert.match(large[3][2], /^0004__a-cream-knit-sweater__/);
  assert.match(three.out.join('\n'), /^images  6$/m);
});

test('a count that is not a whole number from one up stops at exit 3', async (t) => {
  for (const count of ['0', 'many', '2.5']) {
    const root = project(t, { 'templates/smoke.md': templateWith(count), 'vars/example.csv': TWO_ROWS });
    const { streams, err } = capture();
    assert.equal(await main(['plan'], streams, root), 3);
    assert.match(err.join('\n'), /templates\/smoke\.md: count is "[^"]*", and a count says how many images/);
  }
});

test('a placeholder no column fills stops at the column, naming both files', async (t) => {
  const root = project(t, {
    'templates/smoke.md': '---\nprofile: klein-4b-fp8\n---\n{{product}} on {{surface}}\n',
    'vars/example.csv': 'surface\noak\n',
  });
  const { streams, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.match(
    err.join('\n'),
    /templates\/smoke\.md asks for \{\{product\}\}, and vars\/example\.csv names: surface - a placeholder is a column/,
  );
});

test('a column the template never asks for is not a refusal', async (t) => {
  // `PROJECT` is exactly this shape: a body with no placeholders over a grid with one column.
  const root = project(t);
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  assert.equal(table(out).length, 1);
  assert.match(out.join('\n'), /^disk    4\.0 MiB - 1 image at 4 bytes per pixel of 1024x1024/m);
});

test('two templates are a question, and --template answers it', async (t) => {
  const root = project(t, { 'templates/other.md': '---\nprofile: klein-4b-fp8\n---\na cup on a desk\n' });

  const asked = capture();
  assert.equal(await main(['plan'], asked.streams, root), 3);
  assert.match(asked.err.join('\n'), /templates\/ holds other, smoke - name one with --template NAME/);

  const named = capture();
  assert.equal(await main(['plan', '--template', 'other'], named.streams, root), 0);
  assert.match(named.out.join('\n'), /^plan    templates\/other\.md x vars\/example\.csv/m);

  const suffixed = capture();
  assert.equal(await main(['plan', '--template=other.md'], suffixed.streams, root), 0);
  assert.deepEqual(suffixed.out, named.out);
});

test('repeated template and vars pairs price one flat edition with each step carrying its own template', async (t) => {
  const emblem = '---\nprofile: klein-4b-fp8\nnegative: blur, watermark\n---\n{{product}} emblem on {{surface}}\n';
  const lockup = '---\nprofile: klein-4b-fp8\nnegative: text, logo\n---\n{{product}} lockup on {{surface}}\n';
  const networks = 'product,surface\nnet one,oak\nnet two,slate\n';
  const root = project(t, {
    'templates/emblem.md': emblem,
    'templates/lockup.md': lockup,
    'vars/networks.csv': networks,
  });
  const argv = [
    'plan',
    '--template', 'emblem', '--vars', 'networks',
    '--template', 'lockup', '--vars', 'networks',
  ];
  const { streams, out, err } = capture();
  assert.equal(await main(argv, streams, root), 0, err.join('\n'));
  assert.equal(table(out).length, 4, 'two pairs over two rows make four steps');
  assert.match(
    out.join('\n'),
    /^plan    templates\/emblem\.md x vars\/networks\.csv \+ templates\/lockup\.md x vars\/networks\.csv at klein-4b-fp8 - 1024x1024, 4 steps, 4 rows$/m,
  );
  const both = plan({ root, template: ['emblem', 'lockup'], vars: ['networks', 'networks'] });
  const emblemOnly = plan({ root, template: 'emblem', vars: 'networks' });
  const lockupOnly = plan({ root, template: 'lockup', vars: 'networks' });
  assert.deepEqual(both.steps.map((step) => step.step), [1, 2, 3, 4]);
  assert.deepEqual(both.steps.map((step) => step.edition), [0, 0, 1, 1]);
  assert.deepEqual(both.steps.map((step) => step.negative), ['blur, watermark', 'blur, watermark', 'text, logo', 'text, logo']);
  assert.equal(both.steps[0].seed, emblemOnly.steps[0].seed);
  assert.equal(both.steps[2].seed, lockupOnly.steps[0].seed);
  assert.notEqual(both.steps[0].seed, both.steps[2].seed, 'two templates over one row derive different seeds');
  assert.equal(both.editions.length, 2);
  assert.equal(both.editions[1].template.where, 'templates/lockup.md');
  assert.equal(both.editions[1].grid.where, 'vars/networks.csv');
});

test('a single template or vars broadcasts across repeated pairs, and unequal lists are refused', async (t) => {
  const template = '---\nprofile: klein-4b-fp8\n---\n{{product}} on {{surface}}\n';
  const root = project(t, {
    'templates/emblem.md': template,
    'templates/lockup.md': template,
    'vars/networks.csv': 'product,surface\nnet one,oak\n',
  });
  const { streams, out, err } = capture();
  assert.equal(
    await main(['plan', '--template', 'emblem', '--template', 'lockup', '--vars', 'networks'], streams, root),
    0,
    err.join('\n'),
  );
  assert.equal(table(out).length, 2, 'one grid is broadcast to both templates');
  assert.match(out.join('\n'), /^plan    templates\/emblem\.md x vars\/networks\.csv \+ templates\/lockup\.md x vars\/networks\.csv/m);

  const unequal = capture();
  assert.equal(
    await main(
      ['plan', '--template', 'emblem', '--template', 'lockup', '--vars', 'networks', '--vars', 'networks', '--vars', 'networks'],
      unequal.streams,
      root,
    ),
    3,
  );
  assert.match(unequal.err.join('\n'), /--template is given 2 times and --vars 3 times/);
});

test('templates that name different profiles are refused before a report line', async (t) => {
  const root = project(t, {
    'templates/emblem.md': '---\nprofile: klein-4b-fp8\n---\na cup on a desk\n',
    'templates/lockup.md': '---\nprofile: other\n---\na cup on a desk\n',
  });
  const { streams, err } = capture();
  assert.equal(
    await main(['plan', '--template', 'emblem', '--template', 'lockup', '--vars', 'example'], streams, root),
    3,
  );
  assert.match(err.join('\n'), /templates\/lockup\.md names profile other and templates\/emblem\.md names klein-4b-fp8/);
});

test('a template nobody wrote lists the ones there are, and a missing directory says what to do', async (t) => {
  const root = project(t);
  const named = capture();
  assert.equal(await main(['plan', '--template', 'nope'], named.streams, root), 3);
  assert.match(named.err.join('\n'), /no template "nope" \(have: smoke\)/);

  const bare = makeRoot();
  t.after(() => remove(bare));
  const nothing = capture();
  assert.equal(await main(['plan'], nothing.streams, bare), 3);
  assert.match(nothing.err.join('\n'), /no template in templates\/ - write one, or run `calotype init`/);
});

test('a template that names a profile nobody wrote is a plan error listing what exists', async (t) => {
  const root = project(t, { 'templates/smoke.md': '---\nprofile: nope\n---\na cup on a desk\n' });
  const { streams, err } = capture();
  assert.equal(await main(['plan'], streams, root), 3);
  assert.match(err.join('\n'), /no profile "nope" \(have: klein-4b-fp8\)/);
});

test('minutes come from the profile, and a profile that does not say reads unknown', async (t) => {
  const unsaid = project(t, { 'templates/smoke.md': templateWith(1), 'vars/example.csv': TWO_ROWS });
  const quiet = capture();
  assert.equal(await main(['plan'], quiet.streams, unsaid), 0);
  assert.match(quiet.out.join('\n'), /^minutes unknown - the profile does not say expect\.secPerImage$/m);

  // `expect.secPerImage` is outside `RENDER_KEYS`, so saying it prices the run and moves no seed.
  const said = project(t, {
    'templates/smoke.md': templateWith(1),
    'vars/example.csv': TWO_ROWS,
    'profiles/klein-4b-fp8.json': `${JSON.stringify({ ...PROFILE, expect: { vramGb: 5, secPerImage: 9 } }, null, 2)}\n`,
  });
  const priced = capture();
  assert.equal(await main(['plan'], priced.streams, said), 0);
  assert.match(priced.out.join('\n'), /^minutes 0\.3 - 2 images at 9s each, from expect\.secPerImage$/m);
  assert.deepEqual(
    table(priced.out).map(([, value]) => value),
    table(quiet.out).map(([, value]) => value),
  );
});

test('minutes fall back to the median done step in the project log when the profile is silent', async (t) => {
  const root = project(t, {
    'templates/smoke.md': templateWith(1),
    'vars/example.csv': TWO_ROWS,
    'profiles/klein-4b-fp8.json': `${JSON.stringify({ ...PROFILE, graph: 'flux2' }, null, 2)}\n`,
    ...history('2026-12-20T10-00-00-000Z', {
      events: [
        { type: 'step.done', step: 1, ms: 6000 },
        { type: 'step.done', step: 2, ms: 8000 },
        { type: 'step.fail', step: 3, ms: 1000, error: 'engine answered 500 at /prompt' },
      ],
    }),
    ...history('2026-12-20T11-00-00-000Z', {
      events: [
        { type: 'step.done', step: 1, ms: 10000 },
        { type: 'step.done', step: 2, ms: 20000 },
      ],
    }),
    // Another profile, or another graph: neither belongs in this edition's measurement.
    ...history('2026-12-20T12-00-00-000Z', {
      profile: 'other-profile',
      events: [{ type: 'step.done', step: 1, ms: 999000 }],
    }),
    ...history('2026-12-20T13-00-00-000Z', {
      graph: 'graphs/other.json',
      events: [{ type: 'step.done', step: 1, ms: 999000 }],
    }),
    // A run directory no reader can make a manifest or a log from is skipped, not a refusal.
    'runs/broken/run.json': '{ not json',
    'runs/empty/run.json': '{}\n',
    'runs/nolog/run.json': `${JSON.stringify({ profile: { name: 'klein-4b-fp8' }, graph: { file: 'graphs/flux2.json' } })}\n`,
  });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  // Sorted ms: 6000, 8000, 10000, 20000 - median 9000 ms, 9.0 s. The failed step and the two other
  // corpora are excluded, and the line names both halves of the corpus it did read.
  assert.match(
    out.join('\n'),
    /^minutes 0\.3 - 2 images at 9\.0s each, measured over 4 done steps in 2 runs; the profile does not say expect\.secPerImage$/m,
  );
});

test('expect.secPerImage outranks the log the project also holds', async (t) => {
  const root = project(t, {
    'templates/smoke.md': templateWith(1),
    'vars/example.csv': TWO_ROWS,
    'profiles/klein-4b-fp8.json': `${JSON.stringify({ ...PROFILE, graph: 'flux2', expect: { vramGb: 5, secPerImage: 15 } }, null, 2)}\n`,
    ...history('2026-12-20T10-00-00-000Z', { events: [{ type: 'step.done', step: 1, ms: 1000 }] }),
  });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  assert.match(out.join('\n'), /^minutes 0\.5 - 2 images at 15s each, from expect\.secPerImage$/m);
});

test('the disk line is the raw arithmetic of the profile pixels, and says so', async (t) => {
  const root = project(t, { 'templates/smoke.md': templateWith(1), 'vars/example.csv': TWO_ROWS });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  // Two images at 1024x1024, four bytes a pixel: 8 MiB exactly, which is a number anyone can redo.
  assert.match(
    out.join('\n'),
    /^disk    8\.0 MiB - 2 images at 4 bytes per pixel of 1024x1024: the raw size, not a measurement$/m,
  );
});

test('two grids are a question too, and --vars answers it', async (t) => {
  const root = project(t, { 'vars/second.csv': 'surface\nbrass\n' });

  const asked = capture();
  assert.equal(await main(['plan'], asked.streams, root), 3);
  assert.match(asked.err.join('\n'), /vars\/ holds example, second - name one with --vars NAME/);

  const named = capture();
  assert.equal(await main(['plan', '--vars', 'second'], named.streams, root), 0);
  assert.match(named.out.join('\n'), /^plan    templates\/smoke\.md x vars\/second\.csv/m);
});

const THREE_ROWS =
  'product,surface\na matte black coffee tumbler,a weathered oak desk\na cream knit sweater,raw linen\na stoneware mug,a slate counter\n';

function rowSeeds(out) {
  return table(out).map((row) => ({ step: row[0], seed: row[1], file: row[2] }));
}

test('a template cross key multiplies the primary grid by a second grid', async (t) => {
  const template = '---\nprofile: klein-4b-fp8\ncross: looks\n---\n{{product}} on {{surface}}, {{light}}\n';
  const looks = 'composition,light\nstudio,soft box light\nwindow,overcast window light\n';
  const root = project(t, {
    'templates/smoke.md': template,
    'vars/example.csv': TWO_ROWS,
    'vars/looks.csv': looks,
  });
  const { streams, out, err } = capture();
  assert.equal(await main(['plan'], streams, root), 0, err.join('\n'));
  assert.equal(table(out).length, 4, 'two subjects times two compositions make four steps');
  assert.match(
    out.join('\n'),
    /^plan    templates\/smoke\.md x vars\/example\.csv x vars\/looks\.csv at klein-4b-fp8 - 1024x1024, 4 steps, 4 rows$/m,
  );

  const priced = plan({ root });
  assert.deepEqual(
    priced.steps.map((step) => step.rowName),
    [
      'a matte black coffee tumbler x studio',
      'a matte black coffee tumbler x window',
      'a cream knit sweater x studio',
      'a cream knit sweater x window',
    ],
  );
  assert.match(priced.steps[0].prompt, /a matte black coffee tumbler on a weathered oak desk, soft box light/);
  assert.match(priced.steps[1].prompt, /overcast window light/);
  assert.notEqual(priced.steps[0].seed, priced.steps[1].seed);
  assert.equal(priced.editions[0].cross.where, 'vars/looks.csv');
  assert.equal(priced.editions[0].cross.rows, 2);
});

test('--select and --from choose primary rows before the cross product', async (t) => {
  const template = '---\nprofile: klein-4b-fp8\ncross: looks\n---\n{{product}} on {{surface}}, {{light}}\n';
  const root = project(t, {
    'templates/smoke.md': template,
    'vars/example.csv': TWO_ROWS,
    'vars/looks.csv': 'composition,light\nstudio,soft box light\nwindow,overcast window light\n',
  });
  const picked = capture();
  assert.equal(
    await main(['plan', '--select', 'a cream knit sweater'], picked.streams, root),
    0,
    picked.err.join('\n'),
  );
  assert.equal(table(picked.out).length, 2, 'one selected subject times two compositions');
  assert.match(picked.out.join('\n'), /^plan .* - 1024x1024, 4 steps, 2 rows$/m);
  assert.deepEqual(
    plan({ root, select: 'a cream knit sweater' }).steps.map((step) => step.rowName),
    ['a cream knit sweater x studio', 'a cream knit sweater x window'],
  );
});

test('a cross grid with a shared column or an unknown name stops at exit 3', async (t) => {
  const template = '---\nprofile: klein-4b-fp8\ncross: looks\n---\n{{product}} on {{surface}}, {{light}}\n';
  const root = project(t, {
    'templates/smoke.md': template,
    'vars/example.csv': TWO_ROWS,
    'vars/looks.csv': 'surface,light\noak,soft box light\n',
  });
  const shared = capture();
  assert.equal(await main(['plan'], shared.streams, root), 3);
  assert.match(shared.err.join('\n'), /vars\/example\.csv and vars\/looks\.csv both name column "surface"/);

  write(root, { 'vars/looks.csv': 'composition,light\nstudio,soft box light\n' });
  const same = capture();
  assert.equal(await main(['plan', '--vars', 'looks'], same.streams, root), 3);
  assert.match(same.err.join('\n'), /templates\/smoke\.md: cross "looks" picks the same grid as --vars/);

  write(root, { 'templates/smoke.md': template.replace('cross: looks', 'cross: missing') });
  const missing = capture();
  assert.equal(await main(['plan'], missing.streams, root), 3);
  assert.match(missing.err.join('\n'), /templates\/smoke\.md: cross "missing" - no vars "missing"/);
});

test('plan prices only the rows --select names, at the same seed as the whole edition', async (t) => {
  const root = project(t, { 'templates/smoke.md': templateWith(1), 'vars/example.csv': THREE_ROWS });
  const full = capture();
  assert.equal(await main(['plan'], full.streams, root), 0);
  const whole = rowSeeds(full.out);
  assert.equal(whole.length, 3);

  const picked = capture();
  assert.equal(await main(['plan', '--select', 'a stoneware mug'], picked.streams, root), 0);
  const rows = rowSeeds(picked.out);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].step, '0001');
  assert.equal(rows[0].seed, whole[2].seed);
  assert.match(rows[0].file, /^0001__a-stoneware-mug__s/);
  assert.match(picked.out.join('\n'), /^plan .* - 1024x1024, 4 steps, 1 row$/m);
  assert.match(picked.out.join('\n'), /^images  1$/m);
});

test('plan --from starts at a row and intersects with --select from the top of the grid', async (t) => {
  const root = project(t, { 'templates/smoke.md': templateWith(1), 'vars/example.csv': THREE_ROWS });
  const tail = capture();
  assert.equal(await main(['plan', '--from', 'a cream knit sweater'], tail.streams, root), 0);
  assert.equal(rowSeeds(tail.out).length, 2);
  assert.match(tail.out.join('\n'), /^images  2$/m);

  const both = capture();
  assert.equal(
    await main(
      ['plan', '--from', 'a cream knit sweater', '--select', 'a matte black coffee tumbler,a stoneware mug'],
      both.streams,
      root,
    ),
    0,
  );
  const rows = rowSeeds(both.out);
  assert.equal(rows.length, 1);
  assert.match(rows[0].file, /a-stoneware-mug/);

  const unknown = capture();
  assert.equal(await main(['plan', '--select', 'nope'], unknown.streams, root), 3);
  assert.match(unknown.err.join('\n'), /--select "nope" names no row/);
});

test('plan refuses a flag it does not read instead of ignoring it', async (t) => {
  const root = project(t);
  const { streams, err } = capture();
  assert.equal(await main(['plan', '--nope'], streams, root), 3);
  assert.match(err.join('\n'), /--nope is not a flag of plan \(it reads --accept-license, --template, --vars, --select, --from\)/);
});

test('help lists plan, with the flags it reads', async (t) => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  const text = out.join('\n');
  assert.match(text, /^  calotype plan \[--template NAME\]     what the edition would be/m);
  assert.match(text, /^ {8}\[--vars NAME\] {17}\(default: the only template and grid in the project\)$/m);
  assert.match(text, /^ {8}\[--select NAME\[,NAME\]\] {8}price only the rows named, by first-column row name$/m);
  assert.match(text, /^ {8}\[--from NAME\] {17}start at this row, from the top of the grid$/m);
});

// #6: the fold knows `license.ack` and `doctor` treats a non-commercial licence as fatal, and no
// verb wrote the acknowledgement. The refusal starts in `plan`, which is where `run` and `resume`
// already reach the profile, and it names the flag that answers it.

const DEV = { ...PROFILE, name: 'dev', license: 'non-commercial' };
const DEV_PROJECT = {
  'profiles/dev.json': `${JSON.stringify(DEV, null, 2)}\n`,
  'templates/dev.md': '---\nprofile: dev\n---\na cup on a desk\n',
};

test('plan refuses a non-commercial profile before it prices the edition', async (t) => {
  const root = project(t, DEV_PROJECT);
  const { streams, out, err } = capture();
  assert.equal(await main(['plan', '--template', 'dev'], streams, root), 3);
  // Nothing of the report prints: the refusal is the whole answer, and an edition priced under a
  // licence nobody read is a number the operator would plan around anyway.
  assert.deepEqual(out, []);
  const said = err.join('\n');
  assert.match(said, /profile dev: license "non-commercial" is not licensed for commercial output/);
  assert.match(said, /--accept-license/);
});

test('acceptLicense prices the edition an unallowed licence could not', async (t) => {
  const root = project(t, DEV_PROJECT);
  assert.throws(() => plan({ root, template: 'dev' }), PlanError);
  const priced = plan({ root, template: 'dev', acceptLicense: true });
  assert.equal(priced.code, 0);
  assert.equal(priced.steps.length, 1);
  // The seeds are the edition's, not the acknowledgement's: accepting terms moves no number.
  const plain = plan({ root, template: 'dev', licenseAck: 'non-commercial' });
  assert.deepEqual(plain.steps.map((step) => step.seed), priced.steps.map((step) => step.seed));
});

test('a licence ack names this licence or it answers nothing', async (t) => {
  const root = project(t, DEV_PROJECT);
  assert.throws(() => plan({ root, template: 'dev', licenseAck: 'apache-2.0' }), PlanError);
  assert.doesNotThrow(() => plan({ root, template: 'dev', licenseAck: 'non-commercial' }));
});

test('a duck plan does not apply FLUX.2 negation or length rules', async (t) => {
  const body = '---\nprofile: klein-4b-fp8\n---\n{{surface}} with no text overlays\n';
  const duck = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
    'templates/smoke.md': body,
  });
  const first = capture();
  assert.equal(await main(['plan'], first.streams, duck), 0);
  // The duck provider turns the FLUX.2 lint off; its own `duck.inert` warning is not a lint finding,
  // so the assertion names the finding rather than every `warn` line.
  assert.equal(first.out.some((line) => /names what is not there/.test(line)), false, first.out.join('\n'));
  assert.equal(first.out.some((line) => line.includes('FLUX.2')), false);

  const comfy = project(t, { 'templates/smoke.md': body });
  const second = capture();
  assert.equal(await main(['plan'], second.streams, comfy), 0);
  assert.ok(second.out.some((line) => /names what is not there/.test(line)), second.out.join('\n'));
});

test('a duck plan says the route decides the returned size, so the totals are estimates', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
  });
  const { streams, out } = capture();
  assert.equal(await main(['plan'], streams, root), 0);
  const line = out.find((entry) => entry.startsWith('engine'));
  assert.ok(line, out.join('\n'));
  assert.match(line, /^engine {2}duck - the server decides the returned size/);
  assert.match(line, /minutes and disk are estimates/);
});

test('one template and one grid are the default, with no --template or --vars', async (t) => {
  const root = project(t);
  const { streams, out, err } = capture();
  assert.equal(await main(['plan'], streams, root), 0, err.join('\n'));
  assert.ok(out.some((line) => line.startsWith('plan    templates/smoke.md x vars/example.csv')));
});

test('render: card prices the edition at the slot size, with a hash computed from it', (t) => {
  const root = project(t, {
    'templates/card.md': '---\nprofile: klein-4b-fp8\nrender: card\n---\n{{surface}}, centered, filling the frame\n',
  });

  const priced = plan({ root, template: 'card', vars: 'example' });
  assert.equal(priced.code, 0);
  assert.deepEqual([priced.profile.width, priced.profile.height], [1200, 640]);
  assert.equal(priced.profile.hash, hashProfile(priced.profile), 'the hash follows the size the edition renders at');
  const printed = priced.lines.join('\n');
  assert.match(printed, /at klein-4b-fp8 - 1200x640, 4 steps, 1 row/);
  assert.match(printed, /of 1200x640: the raw size/);

  const plain = plan({ root, template: 'smoke', vars: 'example' });
  assert.notEqual(priced.steps[0].seed, plain.steps[0].seed, 'the size is a render input, so the seed moves');
});

test('an unknown preset, a duck profile and two pairs at two presets are refused', async (t) => {
  const unknown = project(t, {
    'templates/bad.md': '---\nprofile: klein-4b-fp8\nrender: feed\n---\n{{surface}}\n',
  });
  refuses(() => plan({ root: unknown, template: 'bad', vars: 'example' }), /"feed" is not a slot/);

  const mixed = project(t, {
    'templates/card.md': '---\nprofile: klein-4b-fp8\nrender: card\n---\n{{surface}}\n',
    'templates/plain.md': '---\nprofile: klein-4b-fp8\n---\n{{surface}}\n',
  });
  refuses(
    () => plan({ root: mixed, template: ['card', 'plain'], vars: ['example', 'example'] }),
    /one edition renders at one size/,
  );

  const duck = makeRoot();
  t.after(() => remove(duck));
  assert.equal(await main(['init'], capture().streams, duck), 0);
  const config = JSON.parse(read(duck, 'calotype.json'));
  write(duck, {
    'calotype.json': `${JSON.stringify(
      {
        ...config,
        engine: { ...config.engine, provider: 'duck' },
        duck: { url: 'http://127.0.0.1:4141', model: 'gpt-4o-mini' },
      },
      null,
      2,
    )}\n`,
    'templates/carded.md': '---\nprofile: klein-4b-fp8\nrender: card\n---\n{{surface}}\n',
  });
  const { streams, err } = capture();
  assert.equal(await main(['plan', '--template', 'carded'], streams, duck), 3);
  assert.match(err.join('\n'), /render: card names a size, and the duck service returns the size it chooses/);
});

