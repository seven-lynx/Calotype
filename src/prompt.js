// What a prompt says, read before an image exists.
//
// These rules are Black Forest Labs', not this file's: FLUX.2 has no negative prompt and reads a
// negation as an instruction to include the thing, so a body that excludes by naming what it
// excludes is a body the model may render backwards. The rest are words that name nothing a camera
// can do - a quality tag, a vague adjective - and a style opened by an artist's name where the style
// belongs.
//
// Every finding is a warning unless the template's frontmatter acknowledges it: an accepted finding
// keeps its place and prints as `accepted`, so the record shows a decision rather than an oversight.
// A lint that failed a plan would be this file claiming to know what a good picture is, and a plan
// is a price: it says what an edition costs, not whether it is worth it. What a lint can do is name
// the line a person has to go and edit, which is why it is given the body's first line rather than
// guessing at it.
//
// Nothing here opens a file, reads a clock or asks an engine: the body `template.js` already parsed
// and the word range `plan.js` already resolved go in, findings come out. That is what lets the
// suite lint the template `init` writes with no project on disk.

import { PlanError } from './errors.js';

/**
 * Named by its absence. The word boundary either side is what keeps `know`, `north` and `notable`
 * out, and the whitespace-only separator is what keeps `no text, no logo` two findings and not one.
 */
const NEGATION =
  /\b(no|without|avoid|exclude|not)\s+([A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,2})/gi;

/** A tag that praises the picture instead of describing it. `photorealistic` is absent on purpose. */
const QUALITY =
  /\b(masterpiece|best quality|high quality|highly detailed|ultra[- ]detailed|hyper[- ]?realistic|award[- ]winning|8k|4k)\b/gi;

/** An adjective no camera can act on. */
const VAGUE = /\b(beautiful|stunning|amazing|incredible|gorgeous|breathtaking)\b/gi;

/** An artist where a style belongs. `featuring` and `showing` are left alone: they often carry sense. */
const FILLER = /\bin the style of\b/gi;

/** Text to render, straight or curly. Read for where it sits, and excused for what it says. */
const QUOTED = /"[^"\n]{1,80}"|“[^”\n]{1,80}”/g;

/** The bands `docs/prompts.md` quotes: under ten words is a subject with no frame around it. */
const SHORT = 10;
const LONG = 80;

/** Past this word, the text to render arrives after the model has decided what the picture is. */
const LATE_TEXT = 12;

/** Every code `lintPrompt` can emit, and the vocabulary a template's `lint:` key accepts. */
export const LINT_CODES = ['negative', 'quality-tag', 'vague', 'filler', 'length', 'text-order', 'text-shaped'];

/**
 * Longer than this, a single quoted word is where a small checkpoint starts dropping letters:
 * `Nightshade` rendered as `Nightstade`, while the hyphen-spaced form came back correct.
 */
const TEXT_LONG = 8;

/** Letters or digits separated by hyphens: the shape that measurement rendered correctly. */
const HYPHEN_SPACED = /^[\p{L}\p{N}](?:-[\p{L}\p{N}])+$/u;

/** How far into the prompt an index sits, counted in words. */
function wordsBefore(text, at) {
  return text.slice(0, at).split(/\s+/).filter((word) => word !== '').length;
}

/** The file line an index sits on, from the line the body starts on. */
function lineAt(text, at, first) {
  let line = first;
  for (let index = 0; index < at; index += 1) if (text[index] === '\n') line += 1;
  return line;
}

/** `15-18 words`, or `14 words` when every prompt in the edition is the same length. */
function rangeOf({ min, max }) {
  return min === max ? `${min}` : `${min}-${max}`;
}

/**
 * Every quoted run in a body, with the facts `plan` prints and the lint reads: the inner text, the
 * line, the word it starts at, its character count and whether it is hyphen-spaced. One locator for
 * both verbs means a `text` line and a finding can never disagree about where a quotation sits.
 */
export function quotedRuns(body, { bodyLine = 1 } = {}) {
  const text = String(body ?? '');
  return [...text.matchAll(QUOTED)].map((match) => {
    const inner = match[0].slice(1, -1);
    return {
      quoted: match[0],
      text: inner,
      at: match.index,
      line: lineAt(text, match.index, bodyLine),
      word: wordsBefore(text, match.index) + 1,
      characters: inner.length,
      hyphenSpaced: HYPHEN_SPACED.test(inner),
    };
  });
}

/**
 * The findings as the lines a verb prints. `plan` and `run` both come through here so that the
 * `warn  file:line: ` prefix has one implementation: two verbs printing the same finding differently
 * would be two opinions about one template, and the operator would have to pick one. An accepted
 * finding prints as `accepted  ` and keeps its place, so the record shows the choice.
 */
export function warningLines(findings) {
  return (findings ?? []).map((finding) => {
    const level = finding.level === 'accepted' ? 'accepted' : 'warn';
    return `${level}  ${finding.where}:${finding.line}: ${finding.message}`;
  });
}

/**
 * The template's `lint:` frontmatter value: a comma-separated list of finding codes to accept, or
 * `length=<N>` to widen the long band to N words. The flat frontmatter parser leaves the value a
 * string, so the grammar lives here beside the codes it names, and a typo is a plan error rather
 * than an acknowledgment that silently did nothing.
 */
export function parseLintMeta(value, { where = 'template' } = {}) {
  const settings = { accept: [], long: LONG };
  if (value === undefined || value === null) return settings;
  const text = String(value).trim();
  if (text === '') return settings;
  for (const raw of text.split(',')) {
    const entry = raw.trim();
    if (entry === '') {
      throw new PlanError(
        `${where}: lint has an empty entry - give comma-separated finding codes, or length=<N> to widen the long band`,
      );
    }
    const eq = entry.indexOf('=');
    if (eq === -1) {
      if (!LINT_CODES.includes(entry)) {
        throw new PlanError(
          `${where}: lint ${JSON.stringify(entry)} is not a finding code - one of ${LINT_CODES.join(', ')}, or length=<N> to widen the long band`,
        );
      }
      if (!settings.accept.includes(entry)) settings.accept.push(entry);
      continue;
    }
    const key = entry.slice(0, eq).trim();
    const arg = entry.slice(eq + 1).trim();
    if (key !== 'length') {
      throw new PlanError(
        `${where}: lint ${JSON.stringify(entry)} - only length=<N> takes a value, and a bare code accepts that finding`,
      );
    }
    if (!/^\d+$/.test(arg)) {
      throw new PlanError(`${where}: lint length=${JSON.stringify(arg)} is not a whole number of words`);
    }
    const wide = Number(arg);
    if (!Number.isSafeInteger(wide) || wide <= LONG) {
      throw new PlanError(
        `${where}: lint length=${arg} does not widen the ${LONG}-word long band - give a whole number above ${LONG}`,
      );
    }
    settings.long = wide;
  }
  return settings;
}

/**
 * `[{ level, code, where, line, message }]`, in line order, one per thing to fix.
 *
 * `words` is the filled prompts' narrowest and widest row, and it is optional: a caller linting a
 * body with no grid in hand gets every rule but the length one. A rule that matches nothing adds
 * nothing - there is no `ok` finding, because a check that decided nothing is never a pass. `accept`
 * names codes the template acknowledged, whose findings keep their place with `level: 'accepted'`,
 * and `long` is the widened long band `parseLintMeta` read.
 *
 * `engine` names the renderer the prompt is for. `negative` and `length` are FLUX.2's rules - it has
 * no negative prompt and its word bands were measured on a small checkpoint - so they are not
 * applied to a duck render, whose route read negation and 150-227 word prompts (2026-12-27). The
 * other rules describe a prompt rather than a model and stay for both.
 */
export function lintPrompt(body, { where = 'template', bodyLine = 1, words = null, accept = [], long = LONG, engine = 'comfyui' } = {}) {
  const text = String(body ?? '');
  const accepted = new Set(accept);
  const longBand = Number.isFinite(long) && long > LONG ? long : LONG;
  const runs = quotedRuns(text, { bodyLine });
  const quotations = runs.map((run) => ({ from: run.at, to: run.at + run.quoted.length }));
  const findings = [];
  // A provider this file does not know keeps the strict rules: a new engine arriving with FLUX's
  // bands is a false finding, and a new engine arriving without them is a silence nobody chose.
  const fluxRules = engine !== 'duck';
  const finding = (code, at, message) => {
    findings.push({ level: 'warn', code, where, line: lineAt(text, at, bodyLine), message });
  };
  // A rule matching inside quotation marks is reading text meant for the image rather than an
  // instruction to the model: `"NO PARKING"` is a sign, and warning about it twice would train the
  // operator to scroll past the warnings that matter.
  const spoken = (at) => quotations.some((run) => at >= run.from && at < run.to);

  for (const match of text.matchAll(NEGATION)) {
    if (!fluxRules || spoken(match.index)) continue;
    const phrase = `${match[1]} ${match[2]}`;
    finding(
      'negative',
      match.index,
      `${JSON.stringify(phrase)} names what is not there, and FLUX.2 has no negative prompt - ` +
        'say what fills the frame instead',
    );
  }
  for (const match of text.matchAll(QUALITY)) {
    if (spoken(match.index)) continue;
    finding(
      'quality-tag',
      match.index,
      `${JSON.stringify(match[0])} is a quality tag that names nothing in the frame - ` +
        'say what makes it good',
    );
  }
  for (const match of text.matchAll(VAGUE)) {
    if (spoken(match.index)) continue;
    finding(
      'vague',
      match.index,
      `${JSON.stringify(match[0])} is an adjective no camera can act on - ` +
        'name the light, the lens or the material instead',
    );
  }
  for (const match of text.matchAll(FILLER)) {
    if (spoken(match.index)) continue;
    finding(
      'filler',
      match.index,
      `${JSON.stringify(match[0])} names an artist where a style belongs - say what the style is`,
    );
  }

  // The length rule is the only one that reads the whole edition rather than one phrase, so it is
  // reported at the body's first line and once: three rows of a template are one finding.
  const min = Number.isFinite(words?.min) ? words.min : null;
  const max = Number.isFinite(words?.max) ? words.max : null;
  if (fluxRules && min !== null && max !== null && max < SHORT) {
    finding(
      'length',
      0,
      `prompts run ${rangeOf({ min, max })} words, under the ${SHORT} a short prompt needs - ` +
        'FLUX is left to invent the subject',
    );
  } else if (fluxRules && min !== null && max !== null && min > longBand) {
    finding(
      'length',
      0,
      `prompts run ${rangeOf({ min, max })} words, past the ${longBand} a long prompt needs - ` +
        'every clause should name something the frame shows',
    );
  }

  for (const run of runs) {
    const before = run.word - 1;
    if (before < LATE_TEXT) continue;
    finding(
      'text-order',
      run.at,
      `the text to render starts at word ${run.word} - FLUX renders it best when the words ` +
        'come early',
    );
  }

  for (const run of runs) {
    if (run.hyphenSpaced || run.characters <= TEXT_LONG || /\s/.test(run.text)) continue;
    const suggested = run.text
      .toUpperCase()
      .split('')
      .join('-');
    finding(
      'text-shaped',
      run.at,
      `quoted text ${run.quoted} is ${run.characters} characters - a small checkpoint can ` +
        `misspell a word this long; hyphenate it letter by letter (${JSON.stringify(suggested)})`,
    );
  }

  findings.sort((a, b) => a.line - b.line || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  for (const item of findings) {
    if (accepted.has(item.code)) item.level = 'accepted';
  }
  return findings;
}
