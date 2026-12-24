// Animated terminal demo of the real CLI output, rendered to one looping SVG from the
// commands' own stdout.
//
// Same contract as the captures beside it in `docs/screenshots/`: one generator command,
// deterministic ASCII bytes, and `--check` exits 1 when the committed file disagrees with a
// fresh render. The demo reuses the screenshot fixture so both pictures show one project.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMain, terminalLines, writeDemo } from './screenshots.mjs';

export const DEMO_DIR = 'docs/screenshots';
export const DEMO_FILE = 'demo.svg';
export const DEMO_PATH = `${DEMO_DIR}/${DEMO_FILE}`;
export const FRAME_SECONDS = 4;

export const DEMO_FRAMES = Object.freeze([
  { argv: ['plan'] },
  { argv: ['graph'] },
  { argv: ['status'] },
  { argv: ['help'] },
]);

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * One looping terminal-window SVG: the same dark canvas and monospace face as a capture,
 * with each command's frame shown in turn for FRAME_SECONDS and hidden the rest of the loop.
 */
export function renderDemo(captures) {
  const frames = captures.map((capture) => ({
    argv: capture.argv,
    lines: terminalLines(capture, capture.output),
  }));
  const fontSize = 14;
  const charWidth = 8.4;
  const lineHeight = 20;
  const padX = 18;
  const top = 32 + 14;
  const total = frames.length * FRAME_SECONDS;
  const slot = String(FRAME_SECONDS / total);
  const maxLines = frames.reduce((most, frame) => Math.max(most, frame.lines.length), 0);
  const longest = frames.reduce(
    (most, frame) => frame.lines.reduce((lineMost, line) => Math.max(lineMost, line.length), most),
    0,
  );
  const width = Math.ceil(longest * charWidth + padX * 2);
  const height = top + maxLines * lineHeight + 10;
  const commands = frames.map((frame) => frame.argv.join(' ')).join(', ');
  const aria = escapeXml(`Animated terminal demo of calotype ${commands}`);

  const groups = frames
    .map((frame, index) => {
      const lines = frame.lines
        .map((line, lineIndex) => {
          const y = top + lineIndex * lineHeight + 14;
          const cls = lineIndex === 0 ? 'prompt' : 'line';
          return `    <text class="${cls}" x="${padX}" y="${y}" xml:space="preserve">${escapeXml(line)}</text>`;
        })
        .join('\n');
      return [
        '  <g opacity="0">',
        `    <animate attributeName="opacity" values="1;1;0;0" keyTimes="0;${slot};${slot};1" begin="${index * FRAME_SECONDS}s" dur="${total}s" repeatCount="indefinite"/>`,
        lines,
        '  </g>',
      ].join('\n');
    })
    .join('\n');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${aria}" font-family="Consolas, 'Cascadia Mono', 'Courier New', monospace">`,
    '  <title>calotype - terminal demo</title>',
    '  <style>',
    `    text { font-size: ${fontSize}px; }`,
    '    .prompt { fill: #7ee787; font-weight: bold; }',
    '    .line { fill: #e6edf3; }',
    '    .title { fill: #8b949e; font-size: 12px; }',
    '  </style>',
    `  <rect width="${width}" height="${height}" rx="8" fill="#0d1117"/>`,
    `  <rect width="${width}" height="32" rx="8" fill="#21262d"/>`,
    '  <circle cx="18" cy="16" r="5" fill="#ff5f56"/>',
    '  <circle cx="36" cy="16" r="5" fill="#ffbd2e"/>',
    '  <circle cx="54" cy="16" r="5" fill="#27c93f"/>',
    '  <text class="title" x="72" y="20">calotype - terminal demo</text>',
    groups,
    '</svg>',
    '',
  ].join('\n');
}

/** Every frame, captured from the real CLI against `root`. */
export async function captureDemo(root) {
  await writeDemo(root);
  const captures = [];
  for (const frame of DEMO_FRAMES) {
    const result = await runMain(frame.argv, root);
    if (result.code !== 0) {
      throw new Error(
        `calotype ${frame.argv.join(' ')} exited ${result.code}${result.stderr.trim() === '' ? '' : `: ${result.stderr.trim()}`}`,
      );
    }
    if (result.stderr.trim() !== '') {
      throw new Error(`calotype ${frame.argv.join(' ')} wrote to stderr: ${result.stderr.trim()}`);
    }
    captures.push({ ...frame, output: result.stdout });
  }
  return { frames: captures, svg: renderDemo(captures) };
}

/** Write the demo under `outDir`, and return the report lines. */
export async function writeDemoSvg(root, outDir) {
  mkdirSync(outDir, { recursive: true });
  const demo = await captureDemo(root);
  writeFileSync(path.join(outDir, DEMO_FILE), demo.svg, 'utf8');
  return {
    code: 0,
    lines: [`write ${DEMO_PATH}  (${Buffer.byteLength(demo.svg)} bytes)`, '1 demo written'],
  };
}

/** Compare the committed demo under `outDir` with a fresh render. */
export async function checkDemo(root, outDir) {
  const demo = await captureDemo(root);
  let current = '';
  try {
    // A clone whose core.autocrlf wrote CRLF into the worktree still holds the same demo.
    current = readFileSync(path.join(outDir, DEMO_FILE), 'utf8').replace(/\r\n/g, '\n');
  } catch {
    current = '';
  }
  if (current === demo.svg) {
    return { code: 0, lines: [`ok   ${DEMO_PATH}`, 'ok - 1 demo current'] };
  }
  return {
    code: 1,
    lines: [`FAIL ${DEMO_PATH} differs from a fresh capture`, 'failed - 1 demo stale; run node scripts/demo.mjs'],
  };
}

async function withDemo(callback) {
  const temp = mkdtempSync(path.join(tmpdir(), 'calotype-demo-'));
  try {
    return await callback(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const invoked =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invoked) {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const outDir = path.join(repo, ...DEMO_DIR.split('/'));
  const check = process.argv.includes('--check');
  const result = await withDemo((root) =>
    check ? checkDemo(root, outDir) : writeDemoSvg(root, outDir),
  );
  for (const line of result.lines) console.log(line);
  process.exitCode = result.code;
}
