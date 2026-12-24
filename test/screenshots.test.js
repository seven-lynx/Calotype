// The terminal captures in docs/screenshots are tracked images a visitor reads, so their
// contract is a test: each file is a standalone ASCII SVG rendered from the current CLI's
// own output, and a fresh capture matches byte for byte.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  SCREENSHOT_DIR,
  SHOTS,
  capture,
  checkScreenshots,
} from '../scripts/screenshots.mjs';
import { makeRoot, remove, write } from './tree.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const shotsDir = path.join(root, ...SCREENSHOT_DIR.split('/'));
const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
const page = readFileSync(path.join(shotsDir, 'README.md'), 'utf8');

function demoRoot(t) {
  const temp = makeRoot();
  t.after(() => remove(temp));
  return temp;
}

test('committed terminal captures are a fresh run of the current CLI output', async (t) => {
  const temp = demoRoot(t);
  for (const shot of await capture(temp)) {
    const committed = readFileSync(path.join(shotsDir, shot.file), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(committed, shot.svg, `${shot.file} matches a fresh capture`);
  }
});

test('.gitattributes pins the captures to LF so a Windows clone keeps the bytes the script writes', () => {
  const attrs = readFileSync(path.join(root, '.gitattributes'), 'utf8');
  assert.match(attrs, /^docs\/screenshots\/\*\.svg\s+text\s+eol=lf$/m);
});

test('a CRLF checkout of the captures still checks as current', async (t) => {
  const temp = demoRoot(t);
  const crlfDir = makeRoot();
  t.after(() => remove(crlfDir));
  write(
    crlfDir,
    Object.fromEntries(
      SHOTS.map((shot) => [
        shot.file,
        readFileSync(path.join(shotsDir, shot.file), 'utf8').replace(/\r?\n/g, '\r\n'),
      ]),
    ),
  );
  const current = await checkScreenshots(temp, crlfDir);
  assert.equal(current.code, 0, current.lines.join('\n'));
  assert.match(current.lines.at(-1), /^ok - 4 capture\(s\) current$/);
});

test('each screenshot is a standalone ASCII SVG terminal window', () => {
  for (const shot of SHOTS) {
    const svg = readFileSync(path.join(shotsDir, shot.file), 'utf8');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+" width="\d+" height="\d+" role="img"/);
    assert.match(svg, /<title>calotype - [a-z]+<\/title>/);
    assert.match(svg, /font-family="[^"]*monospace"/);
    assert.match(svg, /xml:space="preserve"/);
    assert.ok(
      svg.includes(`$ calotype ${shot.argv.join(' ')}`),
      `${shot.file} shows the command that printed it`,
    );
    assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\uFFFF]/.test(svg), `${shot.file} is ASCII`);
    assert.ok(svg.trimEnd().endsWith('</svg>'), `${shot.file} closes its root element`);
  }
});

test('the captures show the real help, plan, graph and status output', () => {
  const help = readFileSync(path.join(shotsDir, 'help.svg'), 'utf8');
  const plan = readFileSync(path.join(shotsDir, 'plan.svg'), 'utf8');
  const graph = readFileSync(path.join(shotsDir, 'graph.svg'), 'utf8');
  const status = readFileSync(path.join(shotsDir, 'status.svg'), 'utf8');
  assert.ok(help.includes('calotype help'));
  assert.ok(help.includes('exit codes'));
  assert.ok(help.includes('about'));
  assert.ok(help.includes('MIT licence'));
  assert.ok(plan.includes('templates/smoke.md:5'));
  assert.ok(plan.includes('0001__a-matte-black-coffee-tumbler__s111268747263604.png'));
  assert.ok(plan.includes('images  2'));
  assert.ok(graph.includes('graphs/flux2.json for klein-4b-fp8'));
  assert.ok(graph.includes('CLIPTextEncode'));
  assert.ok(status.includes('status  done'));
  assert.ok(status.includes('counts  2 planned, 2 done, 0 failed, 0 skipped, 0 remaining'));
});

test('README embeds every capture and the screenshots page names how they were made', () => {
  for (const shot of SHOTS) {
    assert.ok(
      readme.includes(`](docs/screenshots/${shot.file})`),
      `README links docs/screenshots/${shot.file}`,
    );
    assert.ok(page.includes(shot.file), `docs/screenshots/README.md names ${shot.file}`);
  }
  assert.match(page, /scripts\/screenshots\.mjs/);
  assert.match(page, /2026-12-23/);
  assert.match(page, /throwaway project/i);
});

test('checkScreenshots passes committed captures and refuses a stale one', async (t) => {
  const temp = demoRoot(t);
  const current = await checkScreenshots(temp, shotsDir);
  assert.equal(current.code, 0, current.lines.join('\n'));
  assert.equal(current.lines.length, SHOTS.length + 1);
  assert.match(current.lines.at(-1), /^ok - 4 capture\(s\) current$/);

  const staleRoot = makeRoot();
  t.after(() => remove(staleRoot));
  mkdirSync(staleRoot, { recursive: true });
  write(staleRoot, { 'help.svg': '<svg>stale</svg>\n' });
  const stale = await checkScreenshots(temp, staleRoot);
  assert.equal(stale.code, 1);
  assert.ok(stale.lines.includes('FAIL docs/screenshots/help.svg differs from a fresh capture'));
  assert.match(stale.lines.at(-1), /^failed - 4 of 4 capture\(s\) stale/);
});

test('the capture script imports node built-ins and the CLI sources, and nothing else', () => {
  const text = readFileSync(new URL('../scripts/screenshots.mjs', import.meta.url), 'utf8');
  const imports = [...text.matchAll(/^import .+ from '([^']+)';$/gm)].map((match) => match[1]);
  assert.ok(imports.length >= 4, `the script imports ${imports.length} module(s)`);
  for (const specifier of imports) {
    assert.ok(
      specifier.startsWith('node:') || specifier.startsWith('../src/'),
      `unexpected import ${specifier}`,
    );
  }
});
