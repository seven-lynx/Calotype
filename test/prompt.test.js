// The lint is advice, so the tests read it as a report: which rule, which line, and what to fix.
//
// The near-misses carry the weight. A lint that fired on `know`, on `24k` or on a sign that happens
// to read `"NO PARKING"` would be a warning the operator learns to scroll past, and a warning nobody
// reads is worse than none: it costs the plan a line and buys nothing.

import assert from 'node:assert/strict';
import test from 'node:test';

import { PlanError } from '../src/errors.js';
import { lintPrompt, parseLintMeta, quotedRuns, warningLines } from '../src/prompt.js';

/** What `init` writes to `templates/smoke.md`, body only, on the line it sits on. */
const SMOKE = '{{product}} on {{surface}}, soft window light, 35mm film, no text overlays';

const codes = (findings) => findings.map((finding) => finding.code);

test('a clean sentence is no findings at all, and no pass line either', () => {
  const clean = 'a brushed steel kettle on a slate counter, overcast window light, 50mm, shallow focus';
  assert.deepEqual(lintPrompt(clean), []);
});

test('naming what is not there is one finding, with the phrase and what to do instead', () => {
  const [finding, ...rest] = lintPrompt(SMOKE, { where: 'templates/smoke.md', bodyLine: 6 });
  assert.deepEqual(rest, []);
  assert.equal(finding.code, 'negative');
  assert.equal(finding.level, 'warn');
  assert.equal(finding.where, 'templates/smoke.md');
  assert.equal(finding.line, 6);
  assert.match(finding.message, /^"no text overlays" names what is not there/);
  assert.match(finding.message, /say what fills the frame instead$/);
});

test('every negation FLUX cannot read is one, and a word that contains one is not', () => {
  for (const body of ['a portrait without glasses', 'a plate, avoid the rim', 'a scene exclude the sky']) {
    assert.deepEqual(codes(lintPrompt(body)), ['negative'], body);
  }
  assert.deepEqual(codes(lintPrompt('not blurry, tack sharp')), ['negative']);
  for (const body of ['know the difference', 'north light', 'a notable kettle', 'an otter, playful']) {
    assert.deepEqual(lintPrompt(body), [], body);
  }
});

test('two negations on one line are two edits, not one phrase', () => {
  const findings = lintPrompt('a poster, no text, no logo');
  assert.deepEqual(codes(findings), ['negative', 'negative']);
  assert.match(findings[0].message, /^"no text"/);
  assert.match(findings[1].message, /^"no logo"/);
});

test('a quality tag is named, and the tag that describes the picture is left alone', () => {
  assert.deepEqual(codes(lintPrompt('masterpiece, 8k, a kettle')), ['quality-tag', 'quality-tag']);
  assert.deepEqual(lintPrompt('a photorealistic kettle'), []);
  assert.deepEqual(lintPrompt('an 18k gold ring'), []);
});

test('an adjective no camera can act on is one finding', () => {
  const [finding] = lintPrompt('a beautiful kettle');
  assert.equal(finding.code, 'vague');
  assert.match(finding.message, /^"beautiful" is an adjective no camera can act on/);
});

test('an artist where a style belongs is named, and the style it names is not', () => {
  assert.deepEqual(codes(lintPrompt('a kettle in the style of Monet')), ['filler']);
  assert.deepEqual(lintPrompt('loose impressionist brushwork, Monet palette'), []);
});

test('the length rule reads the edition, and says nothing when no grid was handed in', () => {
  const short = lintPrompt('a kettle', { words: { min: 2, max: 2 } });
  assert.deepEqual(codes(short), ['length']);
  assert.match(short[0].message, /run 2 words, under the 10 a short prompt needs/);

  const medium = lintPrompt('a kettle', { words: { min: 15, max: 18 } });
  assert.deepEqual(medium, []);

  const long = lintPrompt('a kettle', { words: { min: 85, max: 90 } });
  assert.match(long[0].message, /run 85-90 words, past the 80 a long prompt needs/);

  // No grid in hand is not a pass on length: it is a rule with nothing to read, so it says nothing.
  assert.deepEqual(lintPrompt('a kettle'), []);
});

test('a widened long band clears a long prompt and still warns past it', () => {
  assert.deepEqual(lintPrompt('a kettle', { words: { min: 111, max: 111 }, long: 140 }), []);
  const past = lintPrompt('a kettle', { words: { min: 141, max: 141 }, long: 140 });
  assert.equal(past[0].code, 'length');
  assert.match(past[0].message, /past the 140 a long prompt needs/);
  const accepted = lintPrompt('a kettle', { words: { min: 111, max: 111 }, accept: ['length'] });
  assert.equal(accepted[0].level, 'accepted');
});

test('an accepted finding keeps its place and prints accepted instead of warn', () => {
  const findings = lintPrompt('a beautiful kettle', { where: 'templates/x.md', accept: ['vague'] });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.level]),
    [['vague', 'accepted']],
  );
  const lines = warningLines([...findings, ...lintPrompt('no clouds', { where: 'templates/x.md' })]);
  assert.match(lines[0], /^accepted {2}templates\/x\.md:1: "beautiful" is an adjective/);
  assert.match(lines[1], /^warn {2}templates\/x\.md:1: "no clouds"/);
});

test('parseLintMeta reads accepted codes and a widened long band', () => {
  assert.deepEqual(parseLintMeta(undefined), { accept: [], long: 80 });
  assert.deepEqual(parseLintMeta('length, text-shaped'), { accept: ['length', 'text-shaped'], long: 80 });
  assert.deepEqual(parseLintMeta('length=140, text-shaped'), { accept: ['text-shaped'], long: 140 });
});

test('parseLintMeta refuses an unknown code, a bad value and a band that does not widen', () => {
  assert.throws(
    () => parseLintMeta('lenght', { where: 'templates/x.md' }),
    (error) =>
      error instanceof PlanError &&
      /templates\/x\.md: lint "lenght" is not a finding code - one of negative, quality-tag/.test(error.message),
  );
  assert.throws(
    () => parseLintMeta('length=wide'),
    (error) => error instanceof PlanError && /lint length="wide" is not a whole number of words/.test(error.message),
  );
  assert.throws(
    () => parseLintMeta('length=80'),
    (error) => error instanceof PlanError && /does not widen the 80-word long band/.test(error.message),
  );
  assert.throws(
    () => parseLintMeta('length,,'),
    (error) => error instanceof PlanError && /lint has an empty entry/.test(error.message),
  );
});

test('text to render is left alone when it arrives early, and named when it arrives late', () => {
  assert.deepEqual(lintPrompt('"OPEN" in red neon above the door'), []);
  const late = `a kettle, a counter, a window, ${'warm light, '.repeat(11)}"OPEN"`;
  const [finding] = lintPrompt(late);
  assert.equal(finding.code, 'text-order');
  assert.match(finding.message, /starts at word \d+ - FLUX renders it best when the words come early/);
});

test('text meant for the image is not an instruction to the model', () => {
  // The sign says NO PARKING; the prompt is not asking for an empty street.
  assert.deepEqual(lintPrompt('a roadside sign reading "NO PARKING", empty asphalt'), []);
});

test('quoted runs carry the text, line, word, character count and hyphen spacing', () => {
  const [plain] = quotedRuns('a sign reads "Nightshade" here');
  assert.deepEqual(plain, {
    quoted: '"Nightshade"',
    text: 'Nightshade',
    at: 13,
    line: 1,
    word: 4,
    characters: 10,
    hyphenSpaced: false,
  });

  const [spaced] = quotedRuns('a sign reads "N-I-G-H-T-S-H-A-D-E" here');
  assert.equal(spaced.characters, 19);
  assert.equal(spaced.hyphenSpaced, true);
  assert.equal(spaced.word, 4);

  const [curly] = quotedRuns('a sign reads “ATLAS” here');
  assert.equal(curly.quoted, '“ATLAS”');
  assert.equal(curly.text, 'ATLAS');

  const [second] = quotedRuns('line one\n"ATLAS" here', { bodyLine: 6 });
  assert.equal(second.line, 7);
  assert.equal(second.word, 3);
});

test('a long single-word quotation is warned to hyphenate, and other shapes are left alone', () => {
  const [finding, ...rest] = lintPrompt('a kettle reading "Nightshade" in warm light');
  assert.deepEqual(rest, []);
  assert.equal(finding.code, 'text-shaped');
  assert.equal(finding.line, 1);
  assert.match(finding.message, /^quoted text "Nightshade" is 10 characters/);
  assert.match(finding.message, /misspell a word this long; hyphenate it letter by letter \("N-I-G-H-T-S-H-A-D-E"\)$/);

  assert.deepEqual(lintPrompt('a kettle reading "N-I-G-H-T-S-H-A-D-E" in warm light'), []);
  assert.deepEqual(lintPrompt('a kettle reading "OPEN" in warm light'), []);
  assert.deepEqual(lintPrompt('a roadside sign reading "NO PARKING", empty asphalt'), []);
});

test('a finding names the line inside a body, not just the line the body starts on', () => {
  const body = 'a kettle on a counter\n\nno clouds above the ridge';
  const [finding] = lintPrompt(body, { where: 'templates/x.md', bodyLine: 6 });
  assert.equal(finding.line, 8);
});

test('findings arrive in line order, so a report reads down the file', () => {
  const body = 'a kettle\nbeautiful and sunlit\nno clouds';
  assert.deepEqual(codes(lintPrompt(body)), ['vague', 'negative']);
  assert.deepEqual(
    lintPrompt(body).map((finding) => finding.line),
    [2, 3],
  );
});

test('the duck engine is not judged by FLUX.2 rules for negation or length', () => {
  assert.deepEqual(codes(lintPrompt('a plate with no logo', { engine: 'duck' })), []);
  assert.deepEqual(codes(lintPrompt('a plate with no logo')), ['negative']);
  assert.deepEqual(codes(lintPrompt('a kettle', { words: { min: 4, max: 4 }, engine: 'duck' })), []);
  assert.deepEqual(codes(lintPrompt('a kettle', { words: { min: 4, max: 4 } })), ['length']);
  assert.deepEqual(codes(lintPrompt('a beautiful plate', { engine: 'duck' })), ['vague']);
});
