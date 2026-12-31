// The grammar of the command line, kept apart from the table of verbs: `parseArgs` splits argv and
// coerces nothing, `coerceBooleans` turns a written value into a boolean, and `VERB_FLAGS` is the
// per-verb list both of them read.
//
// Splitting them is the point. `--live=true` used to reach `doctor` as the string `'true'`, which
// reads as false at `opts.live === true`, so the probe the operator asked for was skipped and the
// run exited 0 reporting that nothing was missing.

import { PlanError } from './errors.js';

/**
 * The value flags whose repetition is a list rather than a correction. `--template` and `--vars`
 * repeat as pairs for one edition (`plan` and `run`); every other value flag keeps the last writing,
 * because a second `--select` is one decision told twice.
 */
export const REPEATED = new Set(['template', 'vars']);

/**
 * `--flag`, `--key value`, `--key=value`, `-h`, `-v`, `--`, and positionals.
 *
 * A flag that takes no value has to be named in `booleans`, or `--force init` would read `init`
 * as the value of `force` and lose the verb. Naming them is the price of a grammar where
 * `--profile heavy` works without a quoting rule; the alternative, guessing, is how a CLI
 * silently does the wrong thing.
 */
export function parseArgs(argv, booleans = new Set(), repeat = REPEATED) {
  const positional = [];
  const opts = {};
  const setValue = (name, value) => {
    if (!repeat.has(name) || !(name in opts)) {
      opts[name] = value;
      return;
    }
    if (Array.isArray(opts[name])) opts[name].push(value);
    else opts[name] = [opts[name], value];
  };
  let rest = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    // `--` is the end-of-flags marker, not a flag: every later word is a positional exactly as typed,
    // so a profile or a path that starts with a dash can be reached at all. Reading it as a flag name
    // set an empty key that `checkFlags` then refused as `-- is not a flag` - the operator's marker
    // reported as their mistake.
    if (rest) {
      positional.push(arg);
      continue;
    }
    if (arg === '--') {
      rest = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      const name = equals > 2 ? arg.slice(2, equals) : arg.slice(2);
      // A name that is only dashes lost a dash to the split: `---json` is not a flag called `-json`,
      // it is a three-dash word, and the refusal has to say so rather than name a flag nobody wrote.
      if (name === '' || name.startsWith('-')) {
        throw new PlanError(`${arg} is not a flag - a flag's name has no dash in it (--name)`);
      }
      if (equals > 2) {
        const value = arg.slice(equals + 1);
        if (value === '') throw new PlanError(`--${name} takes a value (--${name} NAME)`);
        setValue(name, value);
        continue;
      }
      const following = argv[index + 1];
      if (booleans.has(name) || following === undefined || following.startsWith('--')) {
        opts[name] = true;
      } else {
        setValue(name, following);
        index += 1;
      }
      continue;
    }
    if (arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '-v') {
      opts.version = true;
      continue;
    }
    positional.push(arg);
  }
  return { positional, opts };
}

/** The flags that never take a value. Every one of them is documented in `USAGE`. */
export const BOOLEANS = new Set(['force', 'live', 'help', 'version', 'json', 'logo', 'accept-license', 'all-profiles', 'fix']);

/**
 * The flags each verb reads. A verb that is not listed reads nothing but the global `help` and
 * `version`, so the table is also the answer to "may `doctor` be given this?". Only flags a verb
 * actually reads appear here: a reserved name is a promise `calotype help` would have to keep.
 */
export const VERB_FLAGS = {
  init: { booleans: ['force', 'prompt-csv'], values: [] },
  // `--accept-license` is the answer to the refusal `plan` throws for a licence the table does not
  // allow; `doctor` reads it because it is the verb that meets that licence before the operator
  // types the second command, and it lifts the FAIL line the same way - a check that refuses
  // without naming the flag that proceeds is the dead end (issue #6).
  doctor: { booleans: ['live', 'accept-license', 'json', 'all-profiles', 'fix'], values: ['profile'] },
  // `graph` reads one profile and one graph file and writes nothing, so it declares no flags: the
  // profile is a positional (`calotype graph [PROFILE]`), defaulting to `defaultProfile`. A flag
  // another verb owns is refused by name, so `graph --live` says doctor's flag instead of ignoring it.
  graph: { booleans: [], values: [] },
  // `plan` declares one boolean and four values, so `plan --nope` is refused rather than read and
  // forgotten: a verb that ignores a flag is a verb that reported on a project nobody asked about.
  // `--select` and `--from` narrow the grid through `selectRows` before the edition is priced, so
  // the count `plan` prints is the count `run` renders.
  plan: { booleans: ['accept-license'], values: ['template', 'vars', 'select', 'from'] },
  // `expand` asks the sidecar for one longer sentence per grid row, so it reads the names `plan`
  // reads - the same edition, chosen the same way, including `--select` and `--from` through the
  // same reader - and `--out`, which is where the page lands when `prompts/<template>--<vars>.md`
  // is not the place the person wants it. No `--limit` and no `--count`: a count is how many images
  // a row renders, and this verb writes one sentence per row.
  expand: { booleans: [], values: ['template', 'vars', 'out', 'select', 'from'] },
  // `critic` asks the sidecar's vision model to read back the images a run's log calls done, so the flags
  // it reads are which run - the same stamp `verify` takes and for the same reason - and `--logo`, which
  // swaps the review instruction for the checklist `src/logo.js` carries: the same pictures, the questions
  // a logo has to answer. `--limit` and `--skip` come from the same `src/selection.js` parser `run` uses,
  // counting over the edition's ordinals so the two verbs agree on what a selection is. No `--out`: the
  // review belongs beside the log it reads, because a review in the operator's own directory is a file
  // nothing beside the run will ever open again.
  critic: { booleans: ['logo'], values: ['run', 'limit', 'skip'] },
  // `note` appends one sentence to a run's log, so the only flag it reads is which run - the same
  // stamp `status` takes, and for the same reason: a run is named by its whole stamp, never by a path.
  note: { booleans: [], values: ['run'] },
  // A document and a table are two renderings of one report, so `--json` is a boolean beside them
  // and not a third verb; `--run` names one run out of the ones in `runs/`.
  status: { booleans: ['json'], values: ['run'] },
  // `run.csv` writes the fold beside the log it read, so the one flag it reads is which run - the same
  // one `status` takes, and for the same reason: a run is named by its whole stamp and never by a path.
  'run.csv': { booleans: [], values: ['run'] },
  // `export` hands an edition to someone else, so it reads where the copy lands and which run it is:
  // `--out` is a directory - the verb makes it, and refuses one that already holds files - and `--run`
  // is the same stamp `run.csv` and `status` take, because the edition is a run and not the newest one.
  export: { booleans: [], values: ['out', 'run'] },
  // `verify` re-hashes what the log calls done, so what it reads is which run and whether the logo
  // checklist rides along: no `--out`, because a check that copied the edition it checked would be a
  // second export, and no `--live`, which is `doctor`'s probe of the machine rather than a reading of
  // one run's files.
  verify: { booleans: ['logo'], values: ['run'] },
  // `matte` reads the fold and writes beside the sidecars of the steps the log calls done, so the
  // flags it reads are which run - the stamp `verify` and `export` take - the key it turns
  // transparent and the channel tolerance around it. No `--out`, because the matte pair belongs
  // beside the image it keyed, and no config, engine or clock.
  matte: { booleans: [], values: ['run', 'key', 'tolerance'] },
  // `contact` draws the done edition as one thumbnail grid beside the log, so the flags it reads are
  // which run - the stamp `verify`, `matte` and `export` take - and the thumbnail edge. `--size`
  // changes the sheet's pixels and its `contact.md` record, never the edition it reads.
  contact: { booleans: [], values: ['run', 'size'] },
  // `assets` writes the done edition at one project slot under `runs/<stamp>/assets/<slot>/`, so the
  // flags it reads are which run - the stamp `verify`, `matte` and `contact` take - and which slot. The
  // table is `src/slots.js`; a name it does not hold is refused there with the list, never defaulted
  // here. No `--out`: an asset belongs under the run it was cropped from, and `export` copies a tree.
  assets: { booleans: [], values: ['run', 'slot', 'key', 'tolerance', 'into'] },
  // `run` renders the edition `plan` priced: `--template` and `--vars` choose it the same way, and
  // `--select` and `--from` narrow the grid through the same reader, so the count `plan` prints is
  // the count this verb renders. `--limit` renders a prefix of that edition, which is how a first
  // edition is tried before the whole grid is spent. `--max-minutes` stops at the first image
  // boundary past a budget, so a run longer than the evening costs the images it rendered and not
  // the night. `--skip` takes ordinals - a comma list, because `parseArgs` keeps the last writing of
  // a repeated flag - and records them as a decision the fold reads back; `resume` declares none,
  // because a skip is a decision and not a second run's choice. The selector is recorded in
  // `run.json` so a `resume` finishes the selected edition the log began.
  run: {
    booleans: ['dry-run', 'accept-license'],
    values: ['template', 'vars', 'select', 'from', 'limit', 'max-minutes', 'skip'],
  },
  // `resume` finishes the edition a run's own manifest names, so the flags it reads are which run,
  // and the same acceptance the run was started on for the log that has no ack in it (a licence
  // edited between the two verbs). `--template`, `--vars` and `--limit` do not appear here, because
  // a resume that re-chose the edition would be a second run under the first run's stamp (D2).
  resume: { booleans: ['accept-license'], values: ['run'] },
  // `eject` asks the engine for one thing and reads the card back, so the one flag it reads is
  // `--wait`, the settle window in milliseconds; another verb's flag is still refused by name, so
  // `eject --live` says doctor's flag instead of ignoring it.
  eject: { booleans: [], values: ['wait'] },

  help: { booleans: [], values: [] },
};

/** What a boolean flag accepts, in the order a refusal lists them. */
export const BOOLEAN_WORDS = ['true', 'false', '1', '0'];

const TRUE_WORDS = new Set(['true', '1']);
const FALSE_WORDS = new Set(['false', '0']);

/** Every boolean one verb may be given: the global two, plus its own. */
export function booleanNames(verb) {
  const own = VERB_FLAGS[verb] === undefined ? [] : VERB_FLAGS[verb].booleans;
  return new Set(['help', 'version', ...own]);
}

/**
 * `true|1` is true, `false|0` is false, and anything else is a plan error naming the flag and
 * what it accepts. A `--live=yes` that quietly became a skip is the defect this removes.
 */
export function coerceBoolean(name, value) {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  const text = String(value).trim().toLowerCase();
  if (TRUE_WORDS.has(text)) return true;
  if (FALSE_WORDS.has(text)) return false;
  throw new PlanError(`--${name}=${value} is not a boolean (${BOOLEAN_WORDS.join(', ')})`);
}

/**
 * Coerce, in place, every boolean the verb is allowed to read, and return `opts`. A boolean flag
 * given to a verb that does not declare it is left as text on purpose: `checkFlags` refuses it by
 * name, which reads better than refusing the value of a flag the verb never had.
 */
export function coerceBooleans(opts, names = BOOLEANS) {
  for (const name of names) {
    if (name in opts) opts[name] = coerceBoolean(name, opts[name]);
  }
  return opts;
}

/** Every flag the whole surface declares, so a refusal can point at the nearest one. */
function declaredFlags() {
  const all = new Set(['help', 'version']);
  for (const table of Object.values(VERB_FLAGS)) {
    for (const name of [...table.booleans, ...table.values]) all.add(name);
  }
  return [...all];
}

/** The verbs that declare `name`, so `init --live` can say whose flag it is. */
function verbsDeclaring(name) {
  return Object.entries(VERB_FLAGS)
    .filter(([, table]) => table.booleans.includes(name) || table.values.includes(name))
    .map(([verb]) => verb);
}

/** Levenshtein, because `--life` for `--live` is a slipped finger and not an unknown word. */
function distance(left, right) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost);
    }
    previous = current;
  }
  return previous[right.length];
}

/**
 * The flag someone probably meant: a prefix of it, or one or two keys away. Beyond that the guess
 * stops, because a refusal that names a flag nobody meant is worse than one that names none.
 */
export function nearestFlag(name, candidates = declaredFlags()) {
  let best = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    if (candidate === name) continue;
    const prefix = name.length > 0 && (candidate.startsWith(name) || name.startsWith(candidate));
    const score = prefix ? 0 : distance(name, candidate);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return bestScore <= 2 ? best : null;
}

function unknownFlag(name, verb, table) {
  const owners = verbsDeclaring(name).filter((owner) => owner !== verb);
  // A flag several verbs share names all of them, so a refusal that sends the person to `critic` does
  // not hide that `run` reads the same flag.
  if (owners.length > 0) {
    const who = owners.length === 1 ? owners[0] : `${owners.slice(0, -1).join(', ')} and ${owners.at(-1)}`;
    return `--${name} is a flag of ${who}, not of ${verb}`;
  }
  const nearest = nearestFlag(name);
  if (nearest !== null) return `--${name} is not a flag of ${verb} - did you mean --${nearest}?`;
  const reads = [...table.booleans, ...table.values].map((flag) => `--${flag}`);
  return reads.length === 0
    ? `${verb} reads no flags, and --${name} is not one`
    : `--${name} is not a flag of ${verb} (it reads ${reads.join(', ')})`;
}

/**
 * A verb reads only the flags it declares, and a value flag reads only a value. `doctor --life`
 * used to land in `opts.life`, so the probe it meant was skipped and the run exited 0; here it
 * is a plan error that names `--live`.
 */
export function checkFlags(opts, verb) {
  const table = VERB_FLAGS[verb];
  // An unknown verb is reported as an unknown verb: a flag refusal would answer another question.
  if (table === undefined) return opts;
  const allowed = new Set(['help', 'version', ...table.booleans, ...table.values]);
  for (const [name, value] of Object.entries(opts)) {
    if (!allowed.has(name)) throw new PlanError(unknownFlag(name, verb, table));
    if (!table.values.includes(name)) continue;
    const list = REPEATED.has(name) && Array.isArray(value) && value.every((item) => typeof item === 'string');
    if (typeof value !== 'string' && !list) {
      throw new PlanError(`--${name} takes a value (--${name} NAME)`);
    }
    // `--name=` parses to the empty string, which is no value at all: a selection, a profile or a file
    // that is blank is the same refusal a missing word gets, so the two spellings answer alike.
    if (value === '' || (list && value.some((item) => item === ''))) {
      throw new PlanError(`--${name} takes a value (--${name} NAME)`);
    }
  }
  return opts;
}
