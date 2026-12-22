// A grid decides how many images an edition has and what each one is about. It is read before any
// image exists, so every refusal here has to be something a person can act on: the line, and the
// column the header named that the line did not fill.

import assert from 'node:assert/strict';
import test from 'node:test';

import { PlanError } from '../src/errors.js';
import { crossGrid, parseVars, selectRows } from '../src/vars.js';

/** What `init` writes to `vars/example.csv`, trailing newline and all. */
const GRID = `product,surface
a matte black coffee tumbler,a weathered oak desk
a cream knit sweater,raw linen
`;

test('a grid is its columns and its rows', () => {
  const { columns, rows } = parseVars(GRID);
  assert.deepEqual(columns, ['product', 'surface']);
  assert.deepEqual(rows, [
    {
      line: 2,
      name: 'a matte black coffee tumbler',
      values: { product: 'a matte black coffee tumbler', surface: 'a weathered oak desk' },
    },
    { line: 3, name: 'a cream knit sweater', values: { product: 'a cream knit sweater', surface: 'raw linen' } },
  ]);
});

test('the first column is the name the run uses for that row', () => {
  const { columns, rows } = parseVars(GRID);
  assert.equal(rows[1].name, rows[1].values[columns[0]]);
  assert.equal(rows[1].name, 'a cream knit sweater');
});

test('a quoted field keeps its comma, and "" is one quote', () => {
  const quoted = 'product,surface\n"a tumbler, black","a desk with a ""live"" edge"\n';
  assert.deepEqual(parseVars(quoted).rows[0].values, {
    product: 'a tumbler, black',
    surface: 'a desk with a "live" edge',
  });
});

test('a short row exits 3 with its line number', () => {
  const short = 'product,surface\na matte black tumbler\n';
  assert.throws(
    () => parseVars(short),
    (error) =>
      error instanceof PlanError &&
      /^vars:2: 1 field where the header names 2 \(product, surface\)/.test(error.message),
  );
});

test('a long row is refused by the same count', () => {
  const long = 'product,surface\na tumbler,a desk,extra\n';
  assert.throws(
    () => parseVars(long),
    (error) => error instanceof PlanError && /^vars:2: 3 fields where the header names 2/.test(error.message),
  );
});

test('a column has to be a name a placeholder can carry', () => {
  assert.throws(
    () => parseVars('product name,surface\na tumbler,a desk\n'),
    (error) => error instanceof PlanError && /^vars:1: "product name" is not a column name/.test(error.message),
  );
  assert.throws(
    () => parseVars('product, surface\na tumbler,a desk\n'),
    (error) => error instanceof PlanError && /^vars:1: " surface" is not a column name/.test(error.message),
  );
});

test('the same column twice is a plan error, not the last one winning', () => {
  assert.throws(
    () => parseVars('product,product\na tumbler,a desk\n'),
    (error) => error instanceof PlanError && /^vars:1: product is already a column/.test(error.message),
  );
});

test('two rows of one name are refused, naming both lines', () => {
  assert.throws(
    () => parseVars('product,surface\na mug,oak\na mug,slate\n', { file: 'vars/twice.csv' }),
    (error) =>
      error instanceof PlanError &&
      /^vars\/twice\.csv:3: row name "a mug" is already at line 2 -/.test(error.message),
  );
});

test('a quote that never closes, or text after one, is refused by line', () => {
  assert.throws(
    () => parseVars('product,surface\n"a tumbler,a desk\n'),
    (error) => error instanceof PlanError && /^vars:2: the quote at character 1 never closes/.test(error.message),
  );
  assert.throws(
    () => parseVars('product,surface\n"a tumbler" black,a desk\n'),
    (error) => error instanceof PlanError && /^vars:2: " black,a desk" follows a closing quote/.test(error.message),
  );
  assert.throws(
    () => parseVars('product,surface\na tumbler "black",a desk\n'),
    (error) => error instanceof PlanError && /^vars:2: a quote inside/.test(error.message),
  );
});

test('a field is kept as it was written, spaces and all', () => {
  const padded = 'product,surface\n a tumbler ,"  a desk  "\n';
  assert.deepEqual(parseVars(padded).rows[0].values, { product: ' a tumbler ', surface: '  a desk  ' });
});

test('a CRLF grid parses exactly like an LF one', () => {
  assert.deepEqual(parseVars(GRID.replace(/\n/g, '\r\n')), parseVars(GRID));
});

test('a BOM is not part of the first column name', () => {
  assert.deepEqual(parseVars(`\uFEFF${GRID}`).columns, ['product', 'surface']);
});

test('a blank line is refused where the header is not above it', () => {
  assert.throws(
    () => parseVars('product,surface\na tumbler,a desk\n\na sweater,raw linen\n'),
    (error) => error instanceof PlanError && /^vars:3: a blank line/.test(error.message),
  );
  assert.equal(parseVars('product,surface\na tumbler,a desk\n').rows.length, 1);
  assert.throws(
    () => parseVars('product,surface\na tumbler,a desk\n\n'),
    (error) => error instanceof PlanError && /^vars:3: a blank line/.test(error.message),
  );
});

test('a header with nothing under it is refused rather than returned empty', () => {
  assert.throws(
    () => parseVars('product,surface\n'),
    (error) => error instanceof PlanError && /a header and no rows/.test(error.message),
  );
  assert.throws(
    () => parseVars(''),
    (error) => error instanceof PlanError && /^vars:1: the first line has to be the header row/.test(error.message),
  );
});

const SELECTOR_GRID = parseVars(
  'product,surface\na matte black tumbler,an oak desk\na cream knit sweater,raw linen\na stoneware mug,a slate counter\n',
  { file: 'vars/grid.csv' },
);

function names(rows) {
  return rows.map((row) => row.name);
}

test('two grids multiply into one row list in primary-then-cross order', () => {
  const main = parseVars('product,surface\ntumbler,oak\nsweater,linen\n', { file: 'vars/subjects.csv' });
  const cross = parseVars('composition,light\nstudio,soft box\nwindow,overcast\n', {
    file: 'vars/looks.csv',
  });
  const product = crossGrid(main, cross, {
    mainWhere: 'vars/subjects.csv',
    crossWhere: 'vars/looks.csv',
  });
  assert.deepEqual(product.columns, ['product', 'surface', 'composition', 'light']);
  assert.deepEqual(
    product.rows.map((row) => row.name),
    ['tumbler x studio', 'tumbler x window', 'sweater x studio', 'sweater x window'],
  );
  assert.deepEqual(product.rows[0].values, {
    product: 'tumbler',
    surface: 'oak',
    composition: 'studio',
    light: 'soft box',
  });
  assert.equal(
    product.rows[3].where,
    'vars/subjects.csv:3 (sweater) x vars/looks.csv:3 (window)',
  );
});

test('a column both grids name is refused, naming both files', () => {
  const main = parseVars('product,surface\ntumbler,oak\n', { file: 'vars/subjects.csv' });
  const cross = parseVars('surface,light\noak,soft box\n', { file: 'vars/looks.csv' });
  assert.throws(
    () => crossGrid(main, cross, { mainWhere: 'vars/subjects.csv', crossWhere: 'vars/looks.csv' }),
    (error) =>
      error instanceof PlanError &&
      /vars\/subjects\.csv and vars\/looks\.csv both name column "surface"/.test(error.message),
  );
});

test('--select picks the rows a person names, in grid order', () => {
  const one = selectRows(SELECTOR_GRID, { select: 'a stoneware mug' }, { where: 'vars/grid.csv' });
  assert.deepEqual(names(one), ['a stoneware mug']);
  const two = selectRows(
    SELECTOR_GRID,
    { select: 'a stoneware mug, a matte black tumbler' },
    { where: 'vars/grid.csv' },
  );
  assert.deepEqual(names(two), ['a matte black tumbler', 'a stoneware mug']);
  const whole = selectRows(SELECTOR_GRID, {}, { where: 'vars/grid.csv' });
  assert.deepEqual(names(whole), names(SELECTOR_GRID.rows));
});

test('--from starts at its row inclusive, measured from the top of the grid', () => {
  const tail = selectRows(SELECTOR_GRID, { from: 'a cream knit sweater' }, { where: 'vars/grid.csv' });
  assert.deepEqual(names(tail), ['a cream knit sweater', 'a stoneware mug']);
  // The anchor is the row's place in the whole grid, not in the selection written beside it.
  const both = selectRows(
    SELECTOR_GRID,
    { from: 'a cream knit sweater', select: 'a matte black tumbler, a stoneware mug' },
    { where: 'vars/grid.csv' },
  );
  assert.deepEqual(names(both), ['a stoneware mug']);
});

test('a selector refuses an unknown name, an ambiguous name and an empty result by flag', () => {
  assert.throws(
    () => selectRows(SELECTOR_GRID, { select: 'nope' }, { where: 'vars/grid.csv' }),
    (error) =>
      error instanceof PlanError &&
      /--select "nope" names no row in vars\/grid\.csv/.test(error.message) &&
      /a matte black tumbler/.test(error.message),
  );
  assert.throws(
    () => selectRows(SELECTOR_GRID, { from: 'nope' }, { where: 'vars/grid.csv' }),
    (error) => error instanceof PlanError && /--from "nope" names no row/.test(error.message),
  );
  assert.throws(
    () => selectRows(SELECTOR_GRID, { select: 'a cream knit sweater', from: 'a stoneware mug' }, { where: 'vars/grid.csv' }),
    (error) =>
      error instanceof PlanError &&
      /--select a cream knit sweater with --from a stoneware mug leaves 0 rows/.test(error.message),
  );
  const twice = {
    columns: ['product', 'surface'],
    rows: [
      { line: 2, name: 'a mug', values: { product: 'a mug', surface: 'oak' } },
      { line: 3, name: 'a mug', values: { product: 'a mug', surface: 'slate' } },
    ],
  };
  assert.throws(
    () => selectRows(twice, { select: 'a mug' }, { where: 'vars/twice.csv' }),
    (error) =>
      error instanceof PlanError &&
      /--select "a mug" names 2 rows in vars\/twice\.csv \(lines 2, 3\)/.test(error.message),
  );
});
