// `plan` prices an edition before an image exists: every step, the seed it will be rendered at and
// the file it will be written to, then the totals a person plans around - images, minutes, disk.
//
// It opens no socket and writes nothing, which is the whole point of the verb: an edition that costs
// an hour of a card is worth reading as text first, and a `plan` that probed the engine or reserved a
// run directory would be a run with the images left out. What it decides, it decides from the three
// files a render reads - a template, a grid, and the profile the template points at - and from the
// runs the project already holds when the profile is silent about time: the minutes line falls back
// to the median `step.done` `ms` folded from the logs of the same profile and graph, because the
// record is on disk and a stopwatch is not an answer the tool should ask for. Every refusal names
// the file and the line the person has to go and edit.
//
// The seed and the file name come from `seed.js` and `naming.js` rather than from a second
// implementation in here. A plan that computed its own seed would agree with a run until the first
// time one of them changed, and from then on it would be a report about an edition nobody rendered.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { readConfig, DEFAULTS } from './config.js';
import { PlanError } from './errors.js';
import { graphFor } from './graph.js';
import { readEvents } from './journal.js';
import { imageName } from './naming.js';
import {
  CONFIG_FILE,
  EVENTS_FILE,
  GRAPHS_DIR,
  RUNS_DIR,
  TEMPLATES_DIR,
  VARS_DIR,
  eventsPath,
  runJsonPath,
  runsDir,
  templatesDir,
  varsDir,
} from './paths.js';
import { duckInert, hashProfile, loadProfile, licenseOf } from './profiles.js';
import { slotOf } from './slots.js';
import { engineProvider } from './engine/choose.js';
import { lintPrompt, parseLintMeta, quotedRuns, warningLines } from './prompt.js';
import { seed } from './seed.js';
import { emptyState, fold, stepList } from './state.js';
import { fillTemplate, parseTemplate } from './template.js';
import { crossGrid, parseVars, selectRows } from './vars.js';

/** The column every total sits in: one space past the longest label, which is `minutes`. */
const LABEL_WIDTH = 8;

/** A seed is at most 52 bits, so 16 digits. The column is as wide as the widest, not as wide as one. */
const SEED_WIDTH = 16;

/** Four digits, because that is what `naming.js` gives a step; the column widens with the edition. */
const STEP_WIDTH = 4;

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

/**
 * An 8-bit RGBA pixel: what a PNG of this size holds before it compresses. The disk line says so in
 * as many words, because a number arrived at by rounding is not the same thing as a measurement.
 */
const BYTES_PER_PIXEL = 4;

/** What `--template` and `--vars` name: a stem, and the extension the directory decides. */
const EXTENSIONS = { template: '.md', vars: '.csv' };

function listNames(dir, ext) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((entry) => entry.toLowerCase().endsWith(ext))
    .map((entry) => entry.slice(0, -ext.length))
    .sort();
}

/**
 * A flag names a file by its stem, so `--template smoke` and `--template smoke.md` are one request.
 * A path is refused: the directory a template lives in is the project's business, and `..` in a flag
 * is how a verb reads a file nobody in this project wrote.
 */
function stemOf(given, kind) {
  const name = String(given ?? '').trim();
  if (name === '') return '';
  if (/[\\/]/.test(name) || name === '.' || name === '..') {
    throw new PlanError(`--${kind} takes a name, not a path: ${JSON.stringify(name)}`);
  }
  const ext = EXTENSIONS[kind];
  return name.toLowerCase().endsWith(ext) ? name.slice(0, -ext.length) : name;
}

/**
 * The one file of a kind the flags ask for. With no flag the project has to be unambiguous: a
 * directory holding two templates is not a default, it is a question, and the refusal names both
 * candidates and the flag that answers it. With a flag, a name nobody wrote lists what exists -
 * `have: none in templates/` is a place a person can go, and `ENOENT` is not.
 *
 * `expand` resolves its two names through this same function, so a path in `--template` and two
 * templates with no flag are refused in one sentence for both verbs. A second chooser here would
 * agree with this one until the first time either was edited.
 */
export function choose({ dir, kind, name, not = '' }) {
  const ext = EXTENSIONS[kind];
  const relative = kind === 'template' ? TEMPLATES_DIR : VARS_DIR;
  const all = listNames(dir, ext);
  // A template that names its cross grid in frontmatter has already picked one grid in vars/; the
  // default primary choice must not count that grid as a second candidate and ask which is which.
  const known = not === '' ? all : all.filter((entry) => entry !== not);
  const stem = stemOf(name, kind);
  if (stem === '') {
    if (known.length === 0) {
      throw new PlanError(`no ${kind} in ${relative}/ - write one, or run \`calotype init\``);
    }
    if (known.length > 1) {
      throw new PlanError(`${relative}/ holds ${known.join(', ')} - name one with --${kind} NAME`);
    }
    return {
      name: known[0],
      file: path.join(dir, `${known[0]}${ext}`),
      where: `${relative}/${known[0]}${ext}`,
    };
  }
  const file = path.join(dir, `${stem}${ext}`);
  if (!existsSync(file)) {
    const hint = all.length === 0 ? `none in ${relative}/` : all.join(', ');
    throw new PlanError(`no ${kind} ${JSON.stringify(name)} (have: ${hint})`);
  }
  return { name: stem, file, where: `${relative}/${stem}${ext}` };
}

/**
 * `count:` says how many images each row renders. It arrives as a string, because frontmatter is
 * strings, and it is read here as a whole number rather than trusted: a `count: 0` is an edition of
 * no images that exits 0, which is the empty pass this project keeps refusing to print.
 */
function countOf(template, where) {
  const raw = template.meta.count;
  if (raw === undefined) return 1;
  const text = String(raw).trim();
  const count = /^\d+$/.test(text) ? Number(text) : 0;
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new PlanError(
      `${where}: count is ${JSON.stringify(raw)}, and a count says how many images each row renders - a whole number from 1 up`,
    );
  }
  return count;
}

/**
 * The project's cell cap, read from `calotype.json`. A cap is a whole number of images from 0 up,
 * and 0 turns it off; anything else is a question about the config file, refused before a grid is
 * priced. The default lives in `DEFAULTS` so the file `init` writes and the value a bare project
 * reads are one number.
 */
function maxCellsOf(settings) {
  const raw = settings?.maxCells ?? DEFAULTS.maxCells;
  const text = typeof raw === 'number' ? String(raw) : String(raw).trim();
  const cap = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(cap) || cap < 0) {
    throw new PlanError(
      `${CONFIG_FILE}: maxCells is ${JSON.stringify(raw)} - a cell cap is a whole number of images from 0 up, where 0 turns it off`,
    );
  }
  return cap;
}

/**
 * Every placeholder has to answer to a column before an image exists. This is the project-wide
 * version of the refusal `fillTemplate` makes per row, and it is worth making once: the fix is a
 * column in the grid, and one line naming both files is a better place to read it than the same
 * sentence once per row.
 */
function checkColumns(template, columns, templateWhere, described) {
  const missing = template.placeholders.filter((name) => !columns.includes(name));
  if (missing.length === 0) return;
  const asks = missing.map((name) => `{{${name}}}`).join(', ');
  throw new PlanError(
    `${templateWhere} asks for ${asks}, and ${described} - a placeholder is a column, so the grid needs one by that name`,
  );
}

/** The location of a row in a warning or refusal: both files and lines when grids were crossed. */
export function rowWhere(row, gridWhere) {
  return row.where ?? `${gridWhere}:${row.line} (${row.name})`;
}

/**
 * The second grid a template's `cross:` key names. The value is a stem like `--vars`, resolved by the
 * same chooser; the template's path leads the refusal so the line the operator edits is on screen.
 */
export function crossOf(parsed, source, root) {
  if (parsed.meta.cross === undefined) return null;
  const raw = String(parsed.meta.cross).trim();
  try {
    return choose({ dir: varsDir(root), kind: 'vars', name: raw });
  } catch (error) {
    if (error instanceof PlanError) {
      throw new PlanError(`${source.where}: cross ${JSON.stringify(raw)} - ${error.message}`);
    }
    throw error;
  }
}

function each(items) {
  return items === 1 ? 'image' : 'images';
}

/**
 * The words the edition's prompts run to: the narrowest row and the widest. A template is one body
 * filled by every row of the grid, so the range is what the template *renders*, and reporting it once
 * is what stops a nine-row grid from printing the same warning nine times. `fillTemplate` does the
 * filling for the same reason a run does - a second substitution here would be a second reader of
 * `{{var}}`.
 */
function wordRangeOf(parsed, grid, where) {
  const counts = grid.rows.map((row) => {
    const prompt = fillTemplate(parsed, row.values, rowWhere(row, where));
    return prompt.split(/\s+/).filter((word) => word !== '').length;
  });
  return { min: Math.min(...counts), max: Math.max(...counts) };
}

/**
 * Minutes from the profile's own `expect.secPerImage`, else from the median done step this project's
 * logs measured for the same profile and graph. A profile that does not say and a project with no
 * matching history gets `unknown` and the reason, never a zero: a total that read `0.0 minutes`
 * would be a plan that decided nothing and printed it as a fact.
 */
function minutesOf(profile, images, history) {
  const seconds = profileSeconds(profile);
  if (seconds !== null) {
    const minutes = (images * seconds) / 60;
    return {
      minutes,
      text: `${minutes.toFixed(1)} - ${images} ${each(images)} at ${seconds}s each, from expect.secPerImage`,
    };
  }
  if (history !== null) {
    const minutes = (images * history.seconds) / 60;
    const stepsWord = history.steps === 1 ? 'step' : 'steps';
    const runsWord = history.runs === 1 ? 'run' : 'runs';
    return {
      minutes,
      text:
        `${minutes.toFixed(1)} - ${images} ${each(images)} at ${history.seconds.toFixed(1)}s each, ` +
        `measured over ${history.steps} done ${stepsWord} in ${history.runs} ${runsWord}; ` +
        'the profile does not say expect.secPerImage',
    };
  }
  return { minutes: null, text: 'unknown - the profile does not say expect.secPerImage' };
}

/** Seconds per image from the profile's own `expect.secPerImage`, or null when it is silent. */
function profileSeconds(profile) {
  const per = profile.expect?.secPerImage;
  return typeof per === 'number' && Number.isFinite(per) && per > 0 ? per : null;
}

/** The middle of a list of milliseconds: average of the two middle values on an even count. */
function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * What this project's own logs measured for this profile and graph: the median `ms` of every done
 * step across the runs whose manifest names the same profile (and, when the profile names a graph,
 * the same graph file), with the corpus it came from. The runs are read best-effort: a directory
 * under `runs/` whose manifest or log cannot be read is skipped, because a damaged artefact is not
 * this edition's refusal and the corpus line says what was counted. `null` when nothing matched,
 * which leaves the profile's silence as `unknown` rather than inventing a number.
 */
function historySeconds(root, profile) {
  const dir = runsDir(root);
  if (!existsSync(dir)) return null;
  const graphWhere =
    typeof profile.graph === 'string' && profile.graph !== ''
      ? `${GRAPHS_DIR}/${profile.graph}.json`
      : null;
  const durations = [];
  let runs = 0;
  for (const stamp of readdirSync(dir).sort()) {
    const manifestFile = runJsonPath(root, stamp);
    if (!existsSync(manifestFile)) continue;
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    } catch {
      continue;
    }
    if (manifest?.profile?.name !== profile.name) continue;
    if (graphWhere !== null && manifest?.graph?.file !== graphWhere) continue;
    const file = eventsPath(root, stamp);
    if (!existsSync(file)) continue;
    let state;
    try {
      const read = readEvents(file, { where: `${RUNS_DIR}/${stamp}/${EVENTS_FILE}` });
      state = fold(read.events, emptyState(read.warnings));
    } catch {
      continue;
    }
    const measured = stepList(state).filter(
      (step) => step.status === 'done' && typeof step.ms === 'number' && step.ms > 0,
    );
    if (measured.length === 0) continue;
    runs += 1;
    for (const step of measured) durations.push(step.ms);
  }
  if (durations.length === 0) return null;
  return { seconds: median(durations) / 1000, steps: durations.length, runs };
}

/**
 * The disk an edition spends, as arithmetic anyone can redo: the profile's pixels, four bytes each,
 * times the images. It is the raw size and the line says so, because a PNG compresses and a line of
 * filter bytes per row makes it a little bigger, and a plan that called this a measurement would be
 * claiming something it did not do.
 */
function diskOf(profile, images) {
  const bytes = images * profile.width * profile.height * BYTES_PER_PIXEL;
  const size = bytes >= GIB ? `${(bytes / GIB).toFixed(1)} GiB` : `${(bytes / MIB).toFixed(1)} MiB`;
  return {
    bytes,
    text:
      `${size} - ${images} ${each(images)} at ${BYTES_PER_PIXEL} bytes per pixel of ` +
      `${profile.width}x${profile.height}: the raw size, not a measurement`,
  };
}

/**
 * The template and grid flags as one ordered list of pairs. A single value on one side broadcasts
 * across the other side's pairs, so three templates over one grid is three `--template` flags and
 * one `--vars`; two lists longer than one have to name the same number of pairs, and a refusal names
 * both counts before any file is read.
 */
function pairList(template, vars) {
  const templates = Array.isArray(template) ? template : [template ?? ''];
  const grids = Array.isArray(vars) ? vars : [vars ?? ''];
  if (templates.length !== 1 && grids.length !== 1 && templates.length !== grids.length) {
    throw new PlanError(
      `--template is given ${templates.length} times and --vars ${grids.length} times - repeated pairs need the same count on both sides, or a single value broadcast across the other side`,
    );
  }
  const count = Math.max(templates.length, grids.length);
  const at = (list, index) => (list.length === 1 ? list[0] : list[index]);
  return Array.from({ length: count }, (_, index) => ({ template: at(templates, index), vars: at(grids, index) }));
}

/**
 * `{ code, lines, steps, ... }`, shaped like `init` and `doctor` so `main` prints it and returns the
 * code without knowing which verb it ran. `steps` carries the prompt and the row for the verb that
 * renders next; the lines carry only what a person reads. A plan printed twice prints the same
 * bytes, so nothing here depends on the clock, the machine, or where the project sits on disk.
 */
export function plan(options = {}) {
  const {
    root = process.cwd(),
    config = null,
    template = '',
    vars = '',
    select = '',
    from = '',
    acceptLicense = false,
    licenseAck = '',
  } = options;
  const settings = config ?? readConfig(root);
  // What the engine is decides what a profile must carry: a duck render sends the prompt and the size.
  const provider = engineProvider(settings);
  const pairs = pairList(template, vars);
  const editions = [];
  const steps = [];
  const allWarnings = [];
  const allTexts = [];
  const allReferences = [];
  let loaded = null;
  let profileName = '';
  let firstWhere = '';
  let renderFirst = null;

  for (const pair of pairs) {
    const source = choose({ dir: templatesDir(root), kind: 'template', name: pair.template });
    const parsed = parseTemplate(readFileSync(source.file, 'utf8'), { file: source.where });

    // `render: NAME` is the preset: the edition is priced at the slot's own render size instead of the
    // profile's, and the template asks for it once. An unknown name is `slots.js`'s refusal, a duck
    // profile cannot honor one because the service returns the size it chooses, and two pairs naming
    // different presets are two editions, not one - a run writes one size into its manifest.
    const asked = parsed.meta.render === undefined ? '' : String(parsed.meta.render).trim();
    let preset = null;
    if (asked !== '') {
      try {
        preset = slotOf(asked);
      } catch (error) {
        if (error instanceof PlanError) {
          throw new PlanError(`${source.where}: render: ${asked} - ${error.message}`);
        }
        throw error;
      }
    }
    if (preset !== null && provider === 'duck') {
      throw new PlanError(
        `${source.where}: render: ${asked} names a size, and the duck service returns the size it chooses - ` +
          'drop the line, or render at a ComfyUI profile',
      );
    }
    if (renderFirst === null) renderFirst = { name: asked, where: source.where };
    else if (asked !== renderFirst.name) {
      throw new PlanError(
        `${source.where}: render: ${asked === '' ? 'nothing' : asked} and ${renderFirst.where}: ` +
          `render: ${renderFirst.name === '' ? 'nothing' : renderFirst.name} - one edition renders at one size`,
      );
    }

    const named = parsed.meta.profile || settings.defaultProfile || '';
    if (named === '') {
      throw new PlanError(
        `${source.where} names no profile, and calotype.json sets no defaultProfile - one of them has to say which profile this edition is rendered at`,
      );
    }
    if (profileName === '') {
      profileName = named;
      firstWhere = source.where;
      loaded = loadProfile(root, profileName, { provider });
      // The preset replaces the profile's two sides for this edition and the hash is taken again: the
      // size is a render input in `renderSubset`, so a stale hash would name an edition this run is not
      // drawing, and `resume` compares that hash to know it is finishing the same one.
      if (preset !== null) {
        const sized = { ...loaded, width: preset.render.width, height: preset.render.height };
        sized.hash = hashProfile(sized, { provider });
        // The preset's name rides beside the size so a manifest names the choice and not only its
        // numbers: a reader of `run.json` sees `slot: "card"` and can find the table that defined it.
        sized.slot = preset.name;
        loaded = sized;
      }
      // A duck render reads the prompt and the size. A profile that still carries a weight name or a
      // step count records a graph the service cannot read, and the seed no longer follows either, so
      // the sentence is a warning beside the price: the profile is not wrong, it is describing another
      // engine.
      const inert = provider === 'duck' ? duckInert(loaded) : '';
      if (inert !== '') {
        allWarnings.push({ where: source.where, line: 1, message: `profile ${loaded.name}: ${inert}` });
      }
      // A licence the table says is not `ok` is a refusal before an image exists, not a warning beside
      // the price - the sentence in `profiles.js` about `license` is this line. Two answers lift it, and
      // they are different acts: `acceptLicense` is the operator reading the terms on this call, and
      // `licenseAck` is the tool repeating one a journal already holds (`resume` folds it from the run's
      // own log). An ack that names another licence is not this licence's ack: the key moved after the
      // run was logged, and the terms accepted are not the terms in front of the operator now.
      const license = licenseOf(loaded);
      // A duck profile with `terms` and no `license` has recorded whose terms govern the output; there
      // is no weight licence here for this tool to allow or refuse, so the price prints.
      const serviceTerms = loaded.license === undefined && loaded.terms !== undefined;
      if (!serviceTerms && !license.ok && acceptLicense !== true && licenseAck !== loaded.license) {
        throw new PlanError(
          `profile ${loaded.name}: license ${JSON.stringify(loaded.license)} is ${license.note} - ` +
            'read the terms, then pass --accept-license to record that you did',
        );
      }
    } else if (named !== profileName) {
      throw new PlanError(
        `${source.where} names profile ${named} and ${firstWhere} names ${profileName} - one edition has one profile, so every template pair has to agree`,
      );
    }

    const references = parsed.references;
    for (const reference of references) {
      const full = path.join(root, ...reference.split('/'));
      let info;
      try {
        info = statSync(full);
      } catch {
        throw new PlanError(
          `${source.where}: reference ${JSON.stringify(reference)} is not a file under this project - a template's references: names files relative to the project root`,
        );
      }
      if (!info.isFile()) {
        throw new PlanError(`${source.where}: reference ${JSON.stringify(reference)} is not a file - references: names image files, not directories`);
      }
    }
    if (references.length > 0) {
      const graphFile = graphFor(root, loaded);
      const graphWhere = `${GRAPHS_DIR}/${graphFile.family}.json`;
      if (graphFile.references === null) {
        throw new PlanError(
          `${source.where}: references names ${references.length} image(s), and ${graphWhere} declares no references block - a graph without reference support refuses reference images`,
        );
      }
      if (references.length > graphFile.references.limit) {
        throw new PlanError(
          `${source.where}: references names ${references.length} image(s), and ${graphWhere} takes at most ${graphFile.references.limit}`,
        );
      }
    }
    for (const reference of references) {
      if (!allReferences.includes(reference)) allReferences.push(reference);
    }

    const crossFile = crossOf(parsed, source, root);
    const gridFile = choose({
      dir: varsDir(root),
      kind: 'vars',
      name: pair.vars,
      not: crossFile === null ? '' : crossFile.name,
    });
    if (crossFile !== null && crossFile.file === gridFile.file) {
      throw new PlanError(
        `${source.where}: cross ${JSON.stringify(crossFile.name)} picks the same grid as --vars - two grids multiply two different tables`,
      );
    }
    const grid = parseVars(readFileSync(gridFile.file, 'utf8'), { file: gridFile.where });
    const selected = selectRows(grid, { select, from }, { where: gridFile.where });
    const crossParsed =
      crossFile === null
        ? null
        : parseVars(readFileSync(crossFile.file, 'utf8'), { file: crossFile.where });
    const chosen =
      crossParsed === null
        ? { ...grid, rows: selected }
        : crossGrid({ columns: grid.columns, rows: selected }, crossParsed, {
            mainWhere: gridFile.where,
            crossWhere: crossFile.where,
          });
    const describedColumns =
      crossFile === null
        ? `${gridFile.where} names: ${grid.columns.join(', ')}`
        : `${gridFile.where} x ${crossFile.where} name: ${chosen.columns.join(', ')}`;

    checkColumns(parsed, chosen.columns, source.where, describedColumns);
    const count = countOf(parsed, source.where);

    // What the sentence says, read before it is priced. Warnings and not refusals: the rules are
    // BFL's guidance about pictures, and `plan` is a price rather than a review (docs/prompts.md).
    const words = wordRangeOf(parsed, chosen, gridFile.where);
    const lintAck = parseLintMeta(parsed.meta.lint, { where: source.where });
    const warnings = lintPrompt(parsed.body, {
      where: source.where,
      bodyLine: parsed.bodyLine,
      words,
      accept: lintAck.accept,
      long: lintAck.long,
      engine: engineProvider(settings),
    });
    allWarnings.push(...warnings);
    for (const run of quotedRuns(parsed.body, { bodyLine: parsed.bodyLine })) {
      const shape = run.hyphenSpaced ? ', hyphen-spaced' : '';
      allTexts.push(`text  ${run.quoted} - ${run.characters} characters${shape}, at word ${run.word}`);
    }

    const edition = editions.length;
    for (const row of chosen.rows) {
      const prompt = fillTemplate(parsed, row.values, rowWhere(row, gridFile.where));
      for (let index = 0; index < count; index += 1) {
        // The ordinal is the edition's, not the row's: a run renders this list in order, and the file
        // names sort in that order, so `images/` reads as the run that made it.
        const step = steps.length + 1;
        const value = seed({ template: parsed, row, profile: loaded, index, provider });
        const name = imageName({ step, row, seed: value });
        // `rowName`, `vars`, `edition` and `negative` are carried for the verb that renders next: the
        // sidecar has to name the row, repeat the values it was filled with and say which template
        // pair drew it, and a run that re-parsed the grid to find them would be a second reader of the
        // same CSV.
        steps.push({
          step,
          edition,
          negative: String(parsed.meta.negative ?? ''),
          references: [...references],
          row: row.line,
          rowName: row.name,
          vars: row.values,
          index,
          seed: value,
          name,
          file: `${name}.png`,
          prompt,
        });
      }
    }

    editions.push({
      template: {
        name: source.name,
        file: source.file,
        where: source.where,
        meta: parsed.meta,
        placeholders: parsed.placeholders,
        references: [...references],
      },
      references: [...references],
      grid: {
        name: gridFile.name,
        file: gridFile.file,
        where: gridFile.where,
        columns: grid.columns,
        rows: selected.length,
      },
      cross:
        crossFile === null
          ? null
          : {
              name: crossFile.name,
              file: crossFile.file,
              where: crossFile.where,
              columns: crossParsed.columns,
              rows: crossParsed.rows.length,
            },
    });
  }

  const maxCells = maxCellsOf(settings);
  if (maxCells > 0 && steps.length > maxCells) {
    throw new PlanError(
      `this edition prices ${steps.length} images, over the maxCells cap of ${maxCells} in ${CONFIG_FILE} - ` +
        'raise maxCells there (0 turns the cap off), or narrow the grid with --select, --from or a smaller count:',
    );
  }

  const stepWidth = Math.max(STEP_WIDTH, String(steps.length).length);
  const history = profileSeconds(loaded) === null ? historySeconds(root, loaded) : null;
  const minutes = minutesOf(loaded, steps.length, history);
  const disk = diskOf(loaded, steps.length);
  const totalRows = editions.reduce(
    (sum, edition) => sum + edition.grid.rows * (edition.cross?.rows ?? 1),
    0,
  );
  const rows = totalRows === 1 ? 'row' : 'rows';

  const lines = [];
  // Warnings first, then one `text` line per quoted run, then a blank line and the report - the
  // order `run` prints its warnings in, so a person reads the two verbs the same way. A plan with
  // nothing to warn about and no quotation opens on its header, which is not a pass: it is the
  // absence of a finding, and `warnings` in the return says so structurally.
  lines.push(...warningLines(allWarnings));
  lines.push(...allTexts);
  if (allWarnings.length > 0 || allTexts.length > 0) lines.push('');
  const described = editions
    .map((edition) =>
      [edition.template.where, edition.grid.where, ...(edition.cross ? [edition.cross.where] : [])].join(' x '),
    )
    .join(' + ');
  lines.push(
    `${'plan'.padEnd(LABEL_WIDTH)}${described} at ${loaded.name} - ` +
      `${loaded.width}x${loaded.height}, ${loaded.steps === undefined ? '' : `${loaded.steps} steps, `}${totalRows} ${rows}`,
  );
  // A duck render asks for a size and the route answers with the one it produced: 1792x1024 came
  // back 1672x941 on 2026-12-28. The price is still the profile's arithmetic, so say where it can
  // move instead of printing a total that reads like a measurement.
  if (provider === 'duck') {
    lines.push(
      `${'engine'.padEnd(LABEL_WIDTH)}duck - the server decides the returned size, so minutes and disk are estimates`,
    );
  }
  if (allReferences.length > 0) {
    lines.push(`${'refs'.padEnd(LABEL_WIDTH)}${allReferences.join(', ')}`);
  }
  lines.push('');
  lines.push(['step'.padEnd(stepWidth), 'seed'.padEnd(SEED_WIDTH), 'file'].join('  '));
  for (const step of steps) {
    const ordinal = String(step.step).padStart(STEP_WIDTH, '0').padEnd(stepWidth);
    lines.push([ordinal, String(step.seed).padEnd(SEED_WIDTH), step.file].join('  '));
  }
  lines.push('');
  lines.push(`${'images'.padEnd(LABEL_WIDTH)}${steps.length}`);
  lines.push(`${'minutes'.padEnd(LABEL_WIDTH)}${minutes.text}`);
  lines.push(`${'disk'.padEnd(LABEL_WIDTH)}${disk.text}`);

  return {
    code: 0,
    lines,
    steps,
    warnings: allWarnings,
    images: steps.length,
    bytes: disk.bytes,
    minutes: minutes.minutes,
    profile: loaded,
    template: editions[0].template,
    grid: editions[0].grid,
    editions,
  };
}
