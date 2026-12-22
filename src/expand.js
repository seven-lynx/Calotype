// `expand` lengthens what a grid row makes of a template: one chat call to the sidecar per row, and one
// page under `prompts/` with a heading per row and the longer sentence beneath it.
//
// It is prose and not pixels, so it prices nothing and renders nothing: no profile, no seed, no `runs/`
// directory, no event, no journal. The page it writes is a draft the operator edits, which is why a
// second run of the same pair rewrites the same page rather than refusing it - `run.csv` is rewritten
// whole for the same reason, and a verb that refused would be a verb nobody could retry.
//
// The names and the sentence are not this file's to invent. `plan`'s `choose` resolves `--template` and
// `--vars`, so a path in a flag is refused in the same words here as there, and `fillTemplate` builds
// the row's prompt, so the model is shown exactly the sentence a render would be given.

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { readConfig } from './config.js';
import { PlanError } from './errors.js';
import { writeAtomic } from './fsx.js';
import { OllamaError, createOllama } from './ollama.js';
import { promptPath, templatesDir, varsDir } from './paths.js';
import { choose, crossOf, rowWhere } from './plan.js';
import { fillTemplate, parseTemplate } from './template.js';
import { crossGrid, parseVars, selectRows } from './vars.js';

/** The label column of the report: one space past `expand`, which is the widest label it prints. */
const LABEL_WIDTH = 8;

/** A count is at most three digits for any grid a card would render tonight. The column is measured. */
const COUNT_WIDTH = 5;

/**
 * What the model is told, which is `docs/prompts.md` handed to the model instead of checked on the
 * operator. Every clause is a rule that page already argues for: FLUX weights earlier words, so the
 * prompt's own order survives; a negation is read as the thing it names, so the answer describes the
 * frame; and a quality tag is a word no camera can act on, so the answer adds none.
 */
const INSTRUCTION =
  'Rewrite the prompt you are given as one longer sentence for a text-to-image model. ' +
  'Keep every object, material, color and named thing it already has, in the order they appear. ' +
  'Add only what the scene already implies: the setting, the light, the framing. ' +
  'Describe what is in the frame instead of what to leave out, and never write "no", "without", "avoid" or "not". ' +
  'Answer with the sentence alone, with no preamble and no quotation marks.';

/**
 * The two settings a chat call cannot be made up without, each refused by the key that sets it. The
 * defaults in `config.js` fill both, so this fires on a `calotype.json` that emptied one - and a verb
 * asked to do its work should name the line to edit rather than send `/api/chat` an empty model.
 */
function settingsFor(config) {
  const url = String(config?.ollama?.url ?? '').trim();
  if (url === '') {
    throw new PlanError('calotype.json sets no ollama.url, and expand is the verb that asks it for a sentence');
  }
  const model = String(config?.ollama?.textModel ?? '').trim();
  if (model === '') {
    throw new PlanError('calotype.json names no ollama.textModel, and expand has no model to ask for a longer sentence');
  }
  return { url, model };
}

/**
 * Where the page lands. The default is named for both stems, so a second grid writes a second page and
 * cannot overwrite the first. `--out` is a path and not a stem, because the reason to move the page is
 * to write it outside the project - and a directory is refused, since `writeAtomic` would rename onto
 * whatever it found there and report a file nobody named.
 */
function targetOf({ root, template, vars, cross, out }) {
  const given = String(out ?? '').trim();
  if (given === '') {
    const gridName = cross === null ? vars.name : `${vars.name}--${cross.name}`;
    return promptPath(root, template.name, gridName);
  }
  const file = path.resolve(root, given);
  if (/[\\/]$/.test(given) || (existsSync(file) && statSync(file).isDirectory())) {
    throw new PlanError(`--out takes a file, not a directory: ${given}`);
  }
  return file;
}

/** The path as the report prints it: project-relative with `/`, or the whole path when it is outside. */
function shown(root, file) {
  const relative = path.relative(root, file);
  const outside = path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`);
  return (outside ? file : relative).split(path.sep).join('/');
}

function wordsIn(text) {
  return String(text).split(/\s+/).filter((word) => word !== '').length;
}

/**
 * The page: the two files it came from, then one `## <row name>` with the sentence under it, in grid
 * order. A heading per row rather than a list, because the page is meant to be edited - a person
 * rewrites one row's sentence, renders it, and reads the picture against the heading it belongs to.
 */
function render({ source, gridFile, crossFile, rows }) {
  const described = [source.where, gridFile.where, ...(crossFile === null ? [] : [crossFile.where])].join(' x ');
  const lines = [`# ${described}`, ''];
  for (const row of rows) lines.push(`## ${row.name}`, '', row.expanded, '');
  return lines.join('\n');
}

/**
 * What the person reads: which edition, which model, and one line per row with the length of the
 * sentence it got. The length is there because `docs/prompts.md` bands a prompt by words - a model that
 * answered in six is a row worth looking at, and the number counts the file just written rather than
 * guessing about it.
 */
function report({ source, gridFile, crossFile, model, rows, target, root }) {
  const countWidth = Math.max(COUNT_WIDTH, ...rows.map((row) => String(row.words).length));
  const described = [source.where, gridFile.where, ...(crossFile === null ? [] : [crossFile.where])].join(' x ');
  const lines = [
    `${'expand'.padEnd(LABEL_WIDTH)}${described} at ${model} - ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`,
    '',
    `row  ${'words'.padEnd(countWidth)}  name`,
  ];
  for (const [index, row] of rows.entries()) {
    lines.push(`${String(index + 1).padEnd(3)}  ${String(row.words).padEnd(countWidth)}  ${row.name}`);
  }
  lines.push('');
  lines.push(`${'wrote'.padEnd(LABEL_WIDTH)}${shown(root, target)}`);
  return lines;
}

/**
 * `{ code, lines, file, rows }`, shaped like `init` and `plan` so `main` prints it and returns the code
 * without knowing which verb it ran. Every row is answered before anything is written, so a sidecar that
 * fails on row three leaves no half page under a name a later read would trust.
 */
export async function expand(options = {}) {
  const {
    root = process.cwd(),
    config = null,
    fetch = globalThis.fetch,
    template = '',
    vars = '',
    select = '',
    from = '',
    out = '',
  } = options;
  const settings = config ?? readConfig(root);

  const { url, model } = settingsFor(settings);
  // Built here the way `doctor` builds its engine, and left on the client's slow default deadline: a
  // generation is not a probe, and a probe's timeout would fail every honest sentence.
  const ollama = createOllama({ baseUrl: url, fetch });

  const source = choose({ dir: templatesDir(root), kind: 'template', name: template });
  const parsed = parseTemplate(readFileSync(source.file, 'utf8'), { file: source.where });
  const crossFile = crossOf(parsed, source, root);
  const gridFile = choose({
    dir: varsDir(root),
    kind: 'vars',
    name: vars,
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
    crossFile === null ? null : parseVars(readFileSync(crossFile.file, 'utf8'), { file: crossFile.where });
  const chosen =
    crossParsed === null
      ? selected
      : crossGrid({ columns: grid.columns, rows: selected }, crossParsed, {
          mainWhere: gridFile.where,
          crossWhere: crossFile.where,
        }).rows;

  const target = targetOf({ root, template: source, vars: gridFile, cross: crossFile, out });

  const rows = [];
  for (const row of chosen) {
    const prompt = fillTemplate(parsed, row.values, rowWhere(row, gridFile.where));
    const answer = await ollama.chat({
      model,
      messages: [
        { role: 'system', content: INSTRUCTION },
        { role: 'user', content: prompt },
      ],
    });
    const expanded = String(answer).trim();
    if (expanded === '') {
      // The client refuses a message with no content; an answer of nothing but spaces would still give a
      // heading with no prompt under it, which is the hole this page must not write.
      throw new OllamaError(
        `ollama answered the row at ${rowWhere(row, gridFile.where)} with an empty sentence, and a heading with nothing under it is not a prompt`,
        { code: 'body' },
      );
    }
    rows.push({ name: row.name, prompt, expanded, words: wordsIn(expanded) });
  }

  writeAtomic(target, render({ source, gridFile, crossFile, rows }));

  return {
    code: 0,
    lines: report({ source, gridFile, crossFile, model, rows, target, root }),
    file: target,
    rows: rows.length,
  };
}

