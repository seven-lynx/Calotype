// Clean-install proof for the shipped tree: does it pack, install into a throwaway
// global prefix, run offline in an empty project, and uninstall without leaving a bin
// or package directory behind? The release-readiness audit found that path proven
// nowhere (RR-09).
//
// The stage copies exactly the files `releaseFiles` says ship, so hidden guidance trees
// and local state never enter the package. Every process goes through the injected
// `run`, so the suite drives the sequence against a temp tree; only `main` runs npm.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { releaseFiles } from './release-assets.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN_NAMES = ['calotype', 'calotype.cmd', 'calotype.ps1', 'bin/calotype'];

/** npm's CLI beside the running node, so a child never needs a shell or a PATH guess. */
export function npmCliPath(node = process.execPath) {
  const dir = path.dirname(node);
  const candidates = [
    path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`npm-cli.js not found beside ${node}`);
}

export function defaultRun(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) return { status: 1, stdout: '', stderr: String(result.error.message) };
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function firstLine(text) {
  return String(text).trim().split(/\r?\n/).filter(Boolean)[0] ?? '';
}

/** Copy the shipped files from `root` into `stage`; answers the relative paths. */
export function stageTree(root, stage) {
  const files = releaseFiles(root);
  if (files.length === 0) throw new Error(`no shippable files under ${root}`);
  for (const rel of files) {
    const target = path.join(stage, ...rel.split('/'));
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(root, ...rel.split('/')), target);
  }
  return files;
}

/** Pack, install, run the installed CLI offline, uninstall, and check the prefix is clean. */
export function cleanInstall({ root = ROOT, run = defaultRun, node = process.execPath, npmCli = npmCliPath(node), tmpParent = tmpdir() } = {}) {
  const lines = [];
  const temp = mkdtempSync(path.join(tmpParent, 'calotype-install-'));
  const npm = (args, options = {}) => run(node, [npmCli, ...args], options);
  const cli = (cliPath, args, options) => run(node, [cliPath, ...args], options);
  try {
    const stage = path.join(temp, 'stage');
    const files = stageTree(root, stage);
    lines.push(`ok   stage     ${files.length} shipped files`);
    const version = JSON.parse(readFileSync(path.join(stage, 'package.json'), 'utf8')).version;

    const packDir = path.join(temp, 'pack');
    mkdirSync(packDir);
    const packed = npm(['pack', '--pack-destination', packDir], { cwd: stage });
    if (packed.status !== 0) throw new Error(`npm pack failed: ${firstLine(packed.stderr || packed.stdout)}`);
    const tarballs = readdirSync(packDir).filter((name) => name.endsWith('.tgz'));
    if (tarballs.length !== 1) throw new Error(`npm pack wrote ${tarballs.length} tarballs, expected 1`);
    lines.push(`ok   pack      ${tarballs[0]}`);

    const prefix = path.join(temp, 'prefix');
    mkdirSync(prefix);
    const tarball = path.join(packDir, tarballs[0]);
    const installed = npm(
      ['install', '--global', '--prefix', prefix, '--offline', '--no-audit', '--no-fund', '--ignore-scripts', tarball],
      { cwd: temp },
    );
    if (installed.status !== 0) throw new Error(`npm install failed: ${firstLine(installed.stderr || installed.stdout)}`);
    const rootRun = npm(['root', '--global', '--prefix', prefix], { cwd: temp });
    if (rootRun.status !== 0) throw new Error(`npm root failed: ${firstLine(rootRun.stderr || rootRun.stdout)}`);
    const packageDir = path.join(rootRun.stdout.trim(), 'calotype');
    const cliPath = path.join(packageDir, 'src', 'cli.js');
    if (!existsSync(cliPath)) throw new Error(`installed CLI missing at ${cliPath}`);
    lines.push(`ok   install   calotype under ${rootRun.stdout.trim()}`);

    const reported = cli(cliPath, ['--version'], { cwd: temp });
    if (reported.status !== 0) throw new Error(`--version exited ${reported.status}: ${firstLine(reported.stderr)}`);
    const printed = reported.stdout.trim();
    if (printed !== version) throw new Error(`--version printed ${JSON.stringify(printed)}, package.json says ${version}`);
    lines.push(`ok   version   ${printed}`);

    const project = path.join(temp, 'project');
    mkdirSync(project);
    for (const [verb, note] of [['init', 'default project'], ['doctor', 'offline report'], ['plan', 'offline edition']]) {
      const result = cli(cliPath, [verb], { cwd: project });
      if (result.status !== 0) throw new Error(`${verb} exited ${result.status}: ${firstLine(result.stderr || result.stdout)}`);
      lines.push(`ok   ${verb.padEnd(9)} ${note}`);
    }

    const removed = npm(['uninstall', '--global', '--prefix', prefix, 'calotype'], { cwd: temp });
    if (removed.status !== 0) throw new Error(`npm uninstall failed: ${firstLine(removed.stderr || removed.stdout)}`);
    const left = [packageDir, ...BIN_NAMES.map((name) => path.join(prefix, ...name.split('/')))].filter((file) => existsSync(file));
    if (left.length > 0) throw new Error(`uninstall left ${left.map((file) => path.relative(temp, file)).join(', ')}`);
    lines.push('ok   uninstall bin and package directory removed');
    return { ok: true, code: 0, lines };
  } catch (error) {
    lines.push(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, code: 1, lines };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function main(argv = [], { stdout = () => {}, stderr = () => {} } = {}, root = ROOT, deps = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    stdout('usage: node scripts/install-check.mjs');
    return 0;
  }
  const unknown = argv.find((arg) => arg !== '');
  if (unknown !== undefined) {
    stderr(`unknown flag: ${unknown}`);
    stderr('usage: node scripts/install-check.mjs');
    return 2;
  }
  const result = cleanInstall({ root, ...deps });
  for (const line of result.lines) (result.ok ? stdout : stderr)(line);
  return result.code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2), {
    stdout: (line) => console.log(line),
    stderr: (line) => console.error(line),
  });
}
