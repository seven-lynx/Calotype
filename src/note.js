// A run's log records what the engine did; a note records what a person decided about it. One verb,
// because the only way to add to a log is the journal's append and the only run it may name is one
// that exists under `runs/`.
//
// The note is a sentence and not a status: it does not move a step, a count or an exit code, and a
// later `status` prints it beside the counts it cannot change. The log is append-only, so a note
// lands after `run.end` as well - the plate rejected that afternoon is still worth reading a week
// later, and the alternative is a decision that lives in a chat.

import { realClock } from './clock.js';
import { PlanError } from './errors.js';
import { openJournal, readEvents } from './journal.js';
import { EVENTS_FILE, RUNS_DIR, eventsPath } from './paths.js';
import { emptyState, fold } from './state.js';
import { chooseStamp } from './status.js';

/**
 * `{ code, lines }`, shaped like the other verbs. `text` is the operator's sentence; a path or a
 * stamp that names no run is refused by `chooseStamp`, so `note` and `status` answer "which run"
 * with one implementation.
 */
export function note({ root = process.cwd(), run = '', text = '', clock = realClock() } = {}) {
  const sentence = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (sentence === '') {
    throw new PlanError('note: the text is empty - a note records a sentence about this run');
  }
  const stamp = chooseStamp(root, run, 'note writes to a run and finds none');
  const where = `${RUNS_DIR}/${stamp}/${EVENTS_FILE}`;
  const read = readEvents(eventsPath(root, stamp), { where });
  const state = fold(read.events, emptyState(read.warnings));
  const journal = openJournal({ file: eventsPath(root, stamp), clock, seq: state.nextSeq });
  try {
    journal.append({ type: 'run.note', text: sentence });
  } finally {
    journal.close();
  }
  return {
    code: 0,
    lines: [`note    ${sentence}`, `run     ${stamp}`],
  };
}
