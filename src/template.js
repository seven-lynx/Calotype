// A template is two things: a few decisions in frontmatter, and the sentence that gets rendered.
//
// The frontmatter parser is deliberately a subset - `key: value` lines between two `---` fences,
// no nesting, no lists, no quotes - because YAML's next feature is always the one that turns a
// template into a program. A plan that reads `meta:` and guesses a shape is worse than one that
// stops at exit 3 and names the line.
//
// The body is text with `{{var}}` in it. Every placeholder has to answer to a column of the grid
// before an image exists, and the refusal names the row and the column: the two things a person
// needs in front of them to fix it.

import path from 'node:path';

import { PlanError } from './errors.js';

const FENCE = '---';
const KEY = /^[A-Za-z][A-Za-z0-9_-]*$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;

function parseFrontmatter(lines, file) {
  const meta = {};
  const at = new Map();
  for (const [index, line] of lines.entries()) {
    const number = index + 2;
    const where = `${file}:${number}`;
    if (line.trim() === '') throw new PlanError(`${where}: blank line inside the frontmatter`);
    if (/^\s/.test(line)) {
      throw new PlanError(`${where}: ${JSON.stringify(line.trim())} is indented - frontmatter is flat key: value lines, with nothing under them`);
    }
    const colon = line.indexOf(':');
    if (colon === -1) throw new PlanError(`${where}: ${JSON.stringify(line)} is not a key: value line`);
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!KEY.test(key)) throw new PlanError(`${where}: ${JSON.stringify(key)} is not a key`);
    if (value === '') {
      throw new PlanError(`${where}: ${key} has no value, and a key with nothing under it is nesting this parser does not guess at`);
    }
    if (at.has(key)) throw new PlanError(`${where}: ${key} is already set at line ${at.get(key)}`);
    at.set(key, number);
    meta[key] = value;
  }
  return meta;
}

/**
 * A template's `references:` line into the paths it names: comma-separated, trimmed, and always a
 * relative path under the project root. A path that is absolute, climbs with `..`, or is empty is
 * refused here, before any verb tries to open it; whether the file exists is `plan`'s check, because
 * only `plan` knows the root.
 */
export function parseReferences(raw, { file = 'template' } = {}) {
  if (raw === undefined) return [];
  const text = String(raw).trim();
  if (text === '') {
    throw new PlanError(`${file}: references has no paths - name one or more paths under the project root, separated by commas`);
  }
  const paths = [];
  for (const part of text.split(',')) {
    const given = part.trim();
    if (given === '') {
      throw new PlanError(`${file}: references has an empty path - a reference list is comma-separated paths, none of them blank`);
    }
    const slashed = given.replace(/\\/g, '/');
    if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed) || slashed.split('/').includes('..')) {
      throw new PlanError(
        `${file}: reference ${JSON.stringify(given)} is not a path under the project root - a reference is relative to the project, with no drive and no ..`,
      );
    }
    const clean = path.posix.normalize(slashed);
    if (clean === '.' || clean === '' || clean.startsWith('../')) {
      throw new PlanError(`${file}: reference ${JSON.stringify(given)} is not a path under the project root - a reference names a file in the project`);
    }
    paths.push(clean);
  }
  return paths;
}

/**
 * `{ meta, body, bodyLine, placeholders, references }`. Placeholders are the body's `{{var}}` names in the order
 * they first appear, uniquely: the same column twice is one column, not two. `bodyLine` is the file
 * line the body starts on, 1-based and counted past the blank lines `trim()` drops: a finding that
 * says `templates/x.md:6` is a place a person can go, and `:1` is the frontmatter fence.
 */
export function parseTemplate(text, { file = 'template' } = {}) {
  const lines = String(text ?? '').split(/\r?\n/);
  if (lines[0]?.trim() !== FENCE) {
    throw new PlanError(`${file}: the first line has to be ${FENCE}, because a template without decisions is a prompt with nowhere to put them`);
  }
  const close = lines.findIndex((line, index) => index > 0 && line.trim() === FENCE);
  if (close === -1) throw new PlanError(`${file}: no closing ${FENCE} for the frontmatter`);

  const meta = parseFrontmatter(lines.slice(1, close), file);
  const raw = lines.slice(close + 1);
  // The body's own `trim()` eats the blank lines between the fence and the first sentence, so the
  // line it starts on is the first line that survives rather than the one after the fence.
  const first = raw.findIndex((line) => line.trim() !== '');
  const bodyLine = first === -1 ? close + 2 : close + 2 + first;
  const body = raw.join('\n').trim();

  const placeholders = [];
  for (const [, name] of body.matchAll(PLACEHOLDER)) {
    if (!NAME.test(name)) {
      throw new PlanError(`${file}: {{${name}}} is not a placeholder - a name is letters, digits and _, and this one has something else in it`);
    }
    if (!placeholders.includes(name)) placeholders.push(name);
  }
  if (body.replace(PLACEHOLDER, '').includes('{{')) {
    throw new PlanError(`${file}: an unclosed {{ in the body - every placeholder ends with }}`);
  }

  return { meta, body, bodyLine, placeholders, references: parseReferences(meta.references, { file }) };
}

/**
 * The body with the row's values in it. `where` names the row for the refusal, because a missing
 * column is fixed in the grid, not in the template: `row 3 (a matte black tumbler)` is a place a
 * person can go, and `template.md` is not.
 */
export function fillTemplate(template, values, where = 'a row') {
  return template.body.replace(PLACEHOLDER, (match, name) => {
    const value = values[name];
    if (value === undefined || value === null) {
      throw new PlanError(`${where} has no column ${JSON.stringify(name)}, and the body asks for {{${name}}}`);
    }
    return String(value);
  });
}
