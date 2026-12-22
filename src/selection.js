// `--limit` and `--skip` are the two selection flags `run` and `critic` share: a prefix of the
// edition and the ordinals left out of it. They are parsed here once so the two verbs agree on what
// a whole number is, what a comma list is, and which refusal an ordinal past the edition gets.
// `run` records a skip as a decision in its log and `critic` leaves those images out of the review;
// the reader is the same list of ordinals over the edition the fold names.

import { PlanError } from './errors.js';

/**
 * `--limit N` takes a prefix of the edition. It arrives as a string because a flag is text, and it
 * is read here as a whole number rather than trusted: a limit of zero is an edition of nothing that
 * would exit 0, which is the empty pass this project keeps refusing to print. `what` is the verb's
 * participle for the warning when the count runs past the edition (`rendering`, `reviewing`).
 */
export function limitOf(raw, total, lines, { what = 'rendering' } = {}) {
  const text = String(raw ?? '').trim();
  if (text === '') return total;
  const count = /^\d+$/.test(text) ? Number(text) : 0;
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new PlanError(
      `--limit is ${JSON.stringify(raw)}, and a limit renders a prefix of the edition - a whole number from 1 up, or no flag at all`,
    );
  }
  if (count > total) {
    lines.push(`warn  --limit ${count} is more steps than the edition holds (${total}) - ${what} all of it`);
    return total;
  }
  return count;
}

/**
 * `--skip 2,4` names the ordinals left out of a selection. It arrives as text and is read here rather
 * than trusted, the way `--limit` is: a skip is an ordinal the fold can name, so one outside the
 * edition is a decision about a step the edition has not got. A comma list and not a repeated flag,
 * because `parseArgs` keeps the last writing of one. `why` is the clause that says what the ordinal
 * is refused for, so `run`'s log decision and `critic`'s review keep their own sentence.
 */
export function skipOf(raw, total, { why = 'a skip is a decision the log reads back, so it has to name one of them' } = {}) {
  const text = String(raw ?? '').trim();
  if (text === '') return [];
  const steps = new Set();
  for (const part of text.split(',')) {
    const name = part.trim();
    if (!/^\d+$/.test(name) || !Number.isSafeInteger(Number(name)) || Number(name) < 1) {
      throw new PlanError(
        `--skip is ${JSON.stringify(raw)}, and a skip names ordinals - whole numbers from 1 up, separated by commas, or no flag at all`,
      );
    }
    const step = Number(name);
    if (step > total) {
      throw new PlanError(
        `--skip ${text} names step ${step}, and ${total} steps is the whole edition - ${why}`,
      );
    }
    steps.add(step);
  }
  return [...steps].sort((left, right) => left - right);
}
