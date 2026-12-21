// The logo checklist as the tree runs it: the two tables hold every item, the review prompt is built
// from the `critic` rows and nothing else, and the png gate answers with values on frames the fixture
// writer paints - including the legibility shrink and the contrast floors `verify --logo` measures.
// `critic --logo` is pinned end to end - the checklist prints with the report, and the system message
// is the built instruction - because the research's whole point is that one list decides the review,
// and a second copy of it is a rubric that drifts from the run it grades.

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import test from 'node:test';

import { main } from '../src/cli.js';
import { openJournal } from '../src/journal.js';
import {
  CONTRAST_FLOORS,
  LEGIBILITY_SIZES,
  LOGO_GATE,
  LOGO_SCORE,
  bucketColors,
  contrastCheck,
  contrastRatio,
  logoChecks,
  logoPngGate,
  logoReviewInstruction,
  luminance,
  smallSizeReads,
  touchesEdge,
} from '../src/logo.js';
import { imageName } from '../src/naming.js';
import { pngRead } from '../src/png.js';
import { eventsPath, runDir } from '../src/paths.js';
import { PNG_MAGIC, writeShot } from '../src/shots.js';
import { pngOf, solid, twoColor } from './png-fixture.js';
import { fastClock, makeRoot, remove, write } from './tree.js';

const WHITE = [255, 255, 255];
const INK = [10, 12, 18];

/**
 * A ground with a painted centre: `paint(x, y)` answers inside the inset square and the rest is
 * `ground`. The padding fixture the edge check needs, and the frame every flat-logo PNG is.
 */
function insetFrame({ size = 12, inset = 4, paint = () => INK, ground = WHITE } = {}) {
  const rows = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) =>
      x >= inset && x < size - inset && y >= inset && y < size - inset ? paint(x - inset, y - inset) : ground,
    ),
  );
  return pngOf({ width: size, height: size, rows });
}

test('every checklist item is a named question with a named judge', () => {
  const ids = new Set();
  for (const item of [...LOGO_GATE, ...LOGO_SCORE]) {
    assert.ok(/^[a-z][a-z-]+$/.test(item.id), `${item.id} is not an id`);
    assert.ok(!ids.has(item.id), `${item.id} is a gate row and a score row`);
    ids.add(item.id);
    assert.ok(['png', 'critic', 'human'].includes(item.judge), `${item.id} names ${item.judge}, not a judge`);
    assert.ok(item.says.length > 10, `${item.id} says nothing a reader could act on`);
  }
});

test('the review prompt is built from the critic rows and carries none of the others', () => {
  const instruction = logoReviewInstruction();
  for (const item of [...LOGO_GATE, ...LOGO_SCORE]) {
    if (item.judge === 'critic') {
      assert.ok(instruction.includes(item.says), `the instruction dropped ${item.id}`);
    }
  }
  assert.doesNotMatch(instruction, /distinct at 16px/, 'a human row reached the model as its own question');
  assert.match(instruction, /never write "no"/, 'the negation rule left with the prompt rewrite');
});

test('a flat mark inset from the edges clears the png gate', () => {
  const verdict = logoPngGate(insetFrame());
  assert.equal(verdict.ok, true, JSON.stringify(verdict.findings));
  assert.deepEqual(verdict.findings.map((f) => f.id), ['single-ink', 'edge']);
});

test('a frame of one colour fails single-ink as itself', () => {
  const verdict = logoPngGate(solid(10, 10, WHITE));
  assert.equal(verdict.ok, false);
  const [ink] = verdict.findings;
  assert.equal(ink.id, 'single-ink');
  assert.match(ink.note, /no ink, only ground/);
});

test('a mark that runs to the canvas edge fails the padding check', () => {
  const verdict = logoPngGate(twoColor(10, 10, INK, WHITE));
  const edge = verdict.findings.find((f) => f.id === 'edge');
  assert.equal(edge.ok, false);
  assert.match(edge.note, /touches the (top or bottom|left or right) edge/);
});

test('a photographic frame fails single-ink on its buckets', () => {
  // A two-axis colour ramp inset inside white, so the edge check passes and only the ink fails:
  // a painted gradient stands in for the photographic frame no flat concept should be.
  const frame = insetFrame({ size: 20, inset: 4, paint: (x, y) => [x * 20, y * 20, 0] });
  assert.ok(bucketColors(pngRead(frame)) > 4, 'the fixture is not photographic after all');
  const verdict = logoPngGate(frame);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.findings.find((f) => f.id === 'single-ink').ok, false);
  assert.equal(verdict.findings.find((f) => f.id === 'edge').ok, true);
});

test('a frame the codec refuses comes back as the refusal and not a throw', () => {
  const verdict = logoPngGate(Buffer.from('not a png at all', 'utf8'));
  assert.equal(verdict.ok, false);
  assert.equal(verdict.findings.length, 1);
  assert.equal(verdict.findings[0].id, 'unreadable');
});

test('touchesEdge reads an inset mark as clear', () => {
  assert.equal(touchesEdge(pngRead(insetFrame())).ok, true);
});

test('critic --logo prints the checklist and asks the model the built instruction', async (t) => {
  // The page and its boundaries are pinned by `critic.test.js`; this pins the two `--logo`
  // differences - the checklist rows print before any call is made, and the system message is
  // `logoReviewInstruction` - and that without the flag the default instruction is untouched.
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, {});

  const stamp = '2026-12-21T12-00-00-000Z';
  const seed = 665593907688707;
  const row = 'a fox head built from three triangles';
  const stem = imageName({ step: 1, row: { name: row }, seed });
  writeShot({
    root,
    stamp,
    name: stem,
    bytes: Buffer.concat([PNG_MAGIC, Buffer.from(stem, 'utf8')]),
    record: { name: row, step: 1, seed, prompt: `${row}, black ink on a solid white background`, vars: {} },
  });
  mkdirSync(runDir(root, stamp), { recursive: true });
  const journal = openJournal({ file: eventsPath(root, stamp), clock: fastClock() });
  journal.append({ type: 'run.start', stamp, planned: 1 });
  journal.append({ type: 'step.start', step: 1, seed });
  journal.append({ type: 'step.done', step: 1, seed, ms: 900, image: `${stem}.png`, sha256: 'deadbeef' });
  journal.append({ type: 'run.end' });
  journal.close();

  const calls = [];
  const fetch = async (url, init = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push(body);
    return new Response(JSON.stringify({ message: { role: 'assistant', content: 'The mark is flat; the text is the text.' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const out = [];
  assert.equal(await main(['critic', '--logo'], { out: (line = '') => out.push(line), err: () => {} }, root, { fetch }), 0);

  const text = out.join('\n');
  assert.match(text, /^gate {2}png single-ink: /m, 'the checklist did not print before the reviews');
  assert.match(text, /^score critic elements: /m);

  assert.equal(calls.length, 1);
  const system = calls[0].messages[0].content;
  assert.ok(system.includes('flat vector look'), 'the system message is not the logo instruction');
  assert.ok(!system.includes('every object, material and color'), 'the default instruction answered anyway');

  const plain = [];
  const plainFetch = async (url, init = {}) => {
    plain.push(typeof init.body === 'string' ? JSON.parse(init.body) : undefined);
    return new Response(JSON.stringify({ message: { role: 'assistant', content: 'Reviewed.' } }), { status: 200 });
  };
  assert.equal(await main(['critic'], { out: () => {}, err: () => {} }, root, { fetch: plainFetch }), 0);
  assert.match(plain[0].messages[0].content, /every object, material and color/);
  assert.doesNotMatch(plain[0].messages[0].content, /flat vector look/);
});

test("contrastRatio is WCAG's arithmetic: 21 for black on white, 1 for a colour on itself", () => {
  const BLACK = [0, 0, 0];
  const WHITE = [255, 255, 255];
  assert.equal(luminance(WHITE), 1);
  assert.equal(luminance(BLACK), 0);
  assert.equal(contrastRatio(BLACK, WHITE), 21);
  assert.equal(contrastRatio(WHITE, WHITE), 1);
  assert.equal(contrastRatio(WHITE, BLACK), contrastRatio(BLACK, WHITE), 'the ratio is symmetric');
});

test('smallSizeReads keeps an inset mark and names a blob as one', () => {
  const big = insetFrame({ size: 64, inset: 16 });
  for (const size of LEGIBILITY_SIZES) {
    const answer = smallSizeReads(big, size);
    assert.equal(answer.ok, true, `a 64px mark did not read at ${size}: ${answer.note}`);
  }
  const blob = smallSizeReads(solid(64, 64, WHITE), 16);
  assert.equal(blob.ok, false);
  assert.match(blob.note, /collapses to one colour at 16x16/);
});

test('a frame too small to shrink is refused the question instead of failing it', () => {
  const answer = smallSizeReads(insetFrame({ size: 12 }), 16);
  assert.equal(answer.ok, false);
  assert.match(answer.note, /larger than the frame/);
});

test('contrastCheck reads ink against the modal ground and keeps the two floors apart', () => {
  const sharp = insetFrame({ size: 64, inset: 16, paint: () => [0, 0, 0] });
  const strong = contrastCheck(sharp);
  assert.equal(strong.ok, true);
  assert.match(strong.note, /contrast 21\.00:1/);

  // Mid grey on white: 3.95:1 - clears the 3:1 shape floor, under the 4.5:1 small-element one, and
  // the note says which side of the line the mark is on.
  const muddy = insetFrame({ size: 64, inset: 16, paint: () => [128, 128, 128] });
  const middle = contrastCheck(muddy);
  assert.equal(middle.ok, true);
  assert.match(middle.note, /clears the shape floor, under the small-element one/);

  // 160 grey on white is 2.61:1 - a mark a person cannot see at any size is a FAIL, not a score.
  const faint = insetFrame({ size: 64, inset: 16, paint: () => [160, 160, 160] });
  const failed = contrastCheck(faint);
  assert.equal(failed.ok, false);
  assert.match(failed.note, /contrast 2\.\d\d:1/);
  assert.ok(CONTRAST_FLOORS.large < CONTRAST_FLOORS.small);
});

test('logoChecks answers every png leg in print order, and skips sizes the frame cannot give', () => {
  const ids = logoChecks(insetFrame({ size: 64, inset: 16, paint: () => [0, 0, 0] })).map((item) => item.id);
  assert.deepEqual(ids, ['single-ink', 'edge', 'small-16', 'small-64', 'contrast']);
  assert.deepEqual(
    logoChecks(insetFrame({ size: 12 })).map((item) => item.id),
    ['single-ink', 'edge', 'contrast'],
    'a 12px frame was asked a 16px question',
  );
  assert.deepEqual(logoChecks(Buffer.from('no png')).map((item) => item.id), ['unreadable']);
});

test('verify --logo prints the measured answers as match lines, and exits 1 on a faint mark', async (t) => {
  const stamp = '2026-12-21T13-00-00-000Z';
  const row = { step: 1, row: 'a fox head built from three triangles', seed: 7 };

  async function verdictFor(paint) {
    const root = makeRoot();
    t.after(() => remove(root));
    write(root, {});
    const stem = imageName({ ...row, row: { name: row.row } });
    const { sha256: digest } = writeShot({
      root,
      stamp,
      name: stem,
      bytes: insetFrame({ size: 64, inset: 16, paint }),
      record: { name: row.row, step: row.step, seed: row.seed, width: 64, height: 64, prompt: 'a mark', vars: {} },
    });
    mkdirSync(runDir(root, stamp), { recursive: true });
    const journal = openJournal({ file: eventsPath(root, stamp), clock: fastClock() });
    journal.append({ type: 'run.start', stamp, planned: 1 });
    journal.append({ type: 'step.start', step: row.step, seed: row.seed });
    journal.append({ type: 'step.done', step: row.step, seed: row.seed, ms: 900, image: `${stem}.png`, sha256: digest });
    journal.append({ type: 'run.end' });
    journal.close();

    const plain = [];
    assert.equal(await main(['verify'], { out: (l = '') => plain.push(l), err: () => {} }, root), 0);
    assert.ok(!plain.some((line) => line.includes('logo ')), 'the plain verb printed logo lines it was not asked for');

    const logo = [];
    const code = await main(['verify', '--logo'], { out: (l = '') => logo.push(l), err: () => {} }, root);
    return { code, text: logo.join('\n') };
  }

  const sharp = await verdictFor(() => [0, 0, 0]);
  assert.equal(sharp.code, 0);
  assert.match(sharp.text, /^match runs\//m);
  assert.match(sharp.text, /logo single-ink: 2 colour buckets at 2 raw colors/m);
  assert.match(sharp.text, /logo small-16: reads at 16x16/m);
  assert.match(sharp.text, /logo contrast: contrast 21\.00:1/m);

  const faint = await verdictFor(() => [160, 160, 160]);
  assert.equal(faint.code, 1, 'a mark at 2.61:1 against its ground passed the verb');
  assert.match(faint.text, /^FAIL {2}runs\/.*logo contrast: contrast 2\.\d\d:1/m);
});
