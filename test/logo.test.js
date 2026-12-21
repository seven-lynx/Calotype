// The logo checklist as the tree runs it: the two tables hold every item, the review prompt is built
// from the `critic` rows and nothing else, and the png gate answers with values on frames the fixture
// writer paints. `critic --logo` is pinned end to end - the checklist prints before an answer is spent,
// and the system message is the built instruction - because the research's whole point is that one list
// decides the review, and a second copy of it is a rubric that drifts from the run it grades.

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import test from 'node:test';

import { main } from '../src/cli.js';
import { openJournal } from '../src/journal.js';
import {
  LOGO_GATE,
  LOGO_SCORE,
  bucketColors,
  logoPngGate,
  logoReviewInstruction,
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
