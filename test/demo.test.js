// The animated terminal demo in docs/screenshots/demo.svg is a tracked image a visitor reads,
// so its contract is a test: one standalone ASCII SVG rendered from the current CLI's own
// output, looping over the four frames, and a fresh capture matching byte for byte.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEMO_FILE,
  DEMO_FRAMES,
  DEMO_PATH,
  FRAME_SECONDS,
  captureDemo,
  checkDemo,
  writeDemoSvg,
} from '../scripts/demo.mjs';
import { makeRoot, remove, write } from './tree.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const demoPath = path.join(root, ...DEMO_PATH.split('/'));
const demoDir = path.dirname(demoPath);

function demoRoot(t) {
  const temp = makeRoot();
  t.after(() => remove(temp));
  return temp;
}

test('committed terminal demo is a fresh capture of the current CLI output', async (t) => {
  const temp = demoRoot(t);
  const demo = await captureDemo(temp);
  const committed = readFileSync(demoPath, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(committed, demo.svg, 'docs/screenshots/demo.svg matches a fresh capture');
});

test('a CRLF checkout of the demo still checks as current', async (t) => {
  const temp = demoRoot(t);
  const crlfDir = makeRoot();
  t.after(() => remove(crlfDir));
  write(crlfDir, {
    [DEMO_FILE]: readFileSync(demoPath, 'utf8').replace(/\r?\n/g, '\r\n'),
  });
  const current = await checkDemo(temp, crlfDir);
  assert.equal(current.code, 0, current.lines.join('\n'));
  assert.match(current.lines.at(-1), /^ok - 1 demo current$/);
});

test('the demo is a standalone ASCII animated SVG terminal window', () => {
  const svg = readFileSync(demoPath, 'utf8');
  const slot = String(FRAME_SECONDS / (DEMO_FRAMES.length * FRAME_SECONDS));
  assert.match(
    svg,
    /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+" width="\d+" height="\d+" role="img" aria-label="Animated terminal demo of calotype plan, graph, status, help"/,
  );
  assert.match(svg, /<title>calotype - terminal demo<\/title>/);
  assert.match(svg, /font-family="[^"]*monospace"/);
  assert.equal(
    [
      ...svg.matchAll(
        new RegExp(`<animate attributeName="opacity" values="1;1;0;0" keyTimes="0;${slot};${slot};1"`, 'g'),
      ),
    ].length,
    DEMO_FRAMES.length,
  );
  assert.equal([...svg.matchAll(/repeatCount="indefinite"/g)].length, DEMO_FRAMES.length);
  assert.match(svg, new RegExp(`dur="${DEMO_FRAMES.length * FRAME_SECONDS}s"`));
  for (const frame of DEMO_FRAMES) {
    assert.ok(svg.includes(`$ calotype ${frame.argv.join(' ')}`), `demo shows the ${frame.argv.join(' ')} command`);
  }
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\uFFFF]/.test(svg), 'demo.svg is ASCII');
  assert.ok(svg.trimEnd().endsWith('</svg>'), 'demo.svg closes its root element');
});

test('the demo frames show the real plan, graph, status and help output', () => {
  const svg = readFileSync(demoPath, 'utf8');
  for (const expected of [
    '$ calotype plan',
    '0001__a-matte-black-coffee-tumbler__s111268747263604.png',
    '$ calotype graph',
    'graphs/flux2.json for klein-4b-fp8',
    '$ calotype status',
    'counts  2 planned, 2 done, 0 failed, 0 skipped, 0 remaining',
    '$ calotype help',
    'exit codes',
  ]) {
    assert.ok(svg.includes(expected), `demo.svg shows ${expected}`);
  }
});

test('checkDemo passes the committed demo and refuses a stale one', async (t) => {
  const temp = demoRoot(t);
  const current = await checkDemo(temp, demoDir);
  assert.equal(current.code, 0, current.lines.join('\n'));
  assert.deepEqual(current.lines, [`ok   ${DEMO_PATH}`, 'ok - 1 demo current']);

  const staleDir = makeRoot();
  t.after(() => remove(staleDir));
  write(staleDir, { [DEMO_FILE]: '<svg>stale</svg>\n' });
  const stale = await checkDemo(temp, staleDir);
  assert.equal(stale.code, 1);
  assert.ok(stale.lines.includes(`FAIL ${DEMO_PATH} differs from a fresh capture`));
  assert.match(stale.lines.at(-1), /^failed - 1 demo stale; run node scripts\/demo\.mjs$/);
});

test('writeDemoSvg writes the demo and reports its bytes', async (t) => {
  const temp = demoRoot(t);
  const outDir = makeRoot();
  t.after(() => remove(outDir));
  const result = await writeDemoSvg(temp, outDir);
  assert.equal(result.code, 0);
  assert.match(result.lines[0], /^write docs\/screenshots\/demo\.svg  \(\d+ bytes\)$/);
  assert.equal(result.lines[1], '1 demo written');
  assert.equal(
    readFileSync(path.join(outDir, DEMO_FILE), 'utf8').replace(/\r\n/g, '\n'),
    readFileSync(demoPath, 'utf8').replace(/\r\n/g, '\n'),
  );
});

test('README, the screenshots page and the launch checklist name the demo', () => {
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
  const screenshots = readme.slice(
    readme.indexOf('## Screenshots'),
    readme.indexOf('## Project layout'),
  );
  assert.ok(screenshots.includes(`](${DEMO_PATH})`), `README embeds ${DEMO_PATH} under Screenshots`);
  assert.match(readme, /node scripts\/demo\.mjs(?! --check)/, 'README names the demo regeneration command');
  assert.match(readme, /node scripts\/demo\.mjs --check/, 'README names the demo check command');

  const shots = readFileSync(path.join(root, 'docs/screenshots/README.md'), 'utf8');
  assert.ok(shots.includes(`| \`${DEMO_FILE}\` |`), `docs/screenshots/README.md rows ${DEMO_FILE}`);
  assert.match(shots, /^## Animated walkthrough$/m, 'docs/screenshots/README.md has an Animated walkthrough section');
  assert.match(shots, /scripts\/demo\.mjs(?! --check)/, 'docs/screenshots/README.md names the demo script');
  assert.match(shots, /scripts\/demo\.mjs --check/, 'docs/screenshots/README.md names the demo check');
  assert.match(shots, /test\/demo\.test\.js/, 'docs/screenshots/README.md names the demo test');

  const launch = readFileSync(path.join(root, 'docs/launch.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(
    launch,
    /- `node scripts\/demo\.mjs --check` exits 0, so the animated terminal demo in `docs\/screenshots\/demo\.svg` still matches what the current CLI prints;/,
    'docs/launch.md launch checklist carries the demo sentence',
  );
});

test('the demo script imports node built-ins, the CLI sources and the screenshot fixture, and nothing else', () => {
  const text = readFileSync(new URL('../scripts/demo.mjs', import.meta.url), 'utf8');
  const imports = [...text.matchAll(/^import .+ from '([^']+)';$/gm)].map((match) => match[1]);
  assert.ok(imports.length >= 4, `the script imports ${imports.length} module(s)`);
  for (const specifier of imports) {
    assert.ok(
      specifier.startsWith('node:') || specifier.startsWith('../src/') || specifier === './screenshots.mjs',
      `unexpected import ${specifier}`,
    );
  }
});
