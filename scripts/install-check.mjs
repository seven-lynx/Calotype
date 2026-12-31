// Clean-install proof for the shipped tree: does it pack, install into a throwaway
// global prefix, run offline in an empty project, and uninstall without leaving a bin
// or package directory behind? The release-readiness audit found that path proven
// nowhere (RR-09).
//
// The person this proves it for has the zip, not the checkout, so the sequence installs
// from the directory the archive unpacks to: the stage is archived with the release
// builder's own bytes, the archive is read back by the reader the release check uses, and
// the pack runs in the unpacked copy. That is also why the four local docs travel in it -
// the README sends a reader to them, and a page outside `npm pack`'s allowlist is a link a
// download cannot follow - and why the install carries `--omit=dev`: a checkout's dev
// dependency is not a thing the download has, so a child install of it is not a proof.
//
// `checkPack` reads `npm pack --dry-run --json` from the checkout, because `files` in
// package.json is what keeps local state out of `npm install --global .`; `--check-pack`
// runs that check alone. The stage copies the files `releaseFiles` says ship, and every
// process goes through the injected `run`, so the suite drives the sequence against a
// temp tree; only `main` runs npm.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { assetName, buildAssets, readZip, releaseFiles } from './release-assets.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN_NAMES = ['calotype', 'calotype.cmd', 'calotype.ps1', 'bin/calotype'];

/**
 * The local pages a downloader is sent to: `docs/plan.md` is excluded from git and a page the
 * `npm pack` allowlist leaves out of the tarball. Each one is a link the README or an archive
 * page prints, so the archive carries it or the download has a dead end.
 */
export const ARCHIVE_DOCS = Object.freeze([
  'docs/cli.md',
  'docs/guide.md',
  'docs/install.md',
  'docs/troubleshooting.md',
]);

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

/** Runtime paths a packed package must carry: the manifest, the CLI and the graph `init` copies. */
export const REQUIRED_PACK = Object.freeze(['package.json', 'src/cli.js', 'graphs/flux2.json']);

/** Top-level paths a packed package may carry; everything else is local state or a dev file. */
export const ALLOWED_PACK = Object.freeze([
  'package.json',
  'README.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'src',
  'graphs',
]);

/** Read the paths `npm pack --dry-run --json` says npm would carry from `root`. */
export function packList({ root = ROOT, run = defaultRun, node = process.execPath, npmCli = npmCliPath(node) } = {}) {
  const answer = run(node, [npmCli, 'pack', '--dry-run', '--json'], { cwd: root });
  if (answer.status !== 0) throw new Error(`npm pack --dry-run failed: ${firstLine(answer.stderr || answer.stdout)}`);
  let parsed;
  try {
    parsed = JSON.parse(String(answer.stdout));
  } catch (error) {
    throw new Error(`npm pack --dry-run --json printed no JSON: ${error.message}`);
  }
  const entry = Array.isArray(parsed) ? parsed[0] : parsed?.[Object.keys(parsed ?? {})[0]];
  const listed = Array.isArray(entry?.files) ? entry.files : [];
  const files = listed
    .map((item) => (typeof item === 'string' ? item : String(item?.path ?? '')))
    .filter((name) => name !== '');
  if (files.length === 0) throw new Error('npm pack --dry-run --json listed no files');
  return files;
}

/** What a packlist is missing or would leak; empty when it carries exactly the runtime files. */
export function packFindings(files) {
  const list = Array.isArray(files) ? files : [];
  const findings = [];
  for (const required of REQUIRED_PACK) {
    if (!list.includes(required)) findings.push(`missing ${required}`);
  }
  for (const rel of list) {
    const first = String(rel).split('/')[0];
    if (!ALLOWED_PACK.includes(first)) findings.push(`outside the allowlist: ${rel}`);
  }
  return findings;
}

/** Check the checkout's own packlist; throws with every finding, answers the file count. */
export function checkPack({ root = ROOT, run = defaultRun, node = process.execPath, npmCli = npmCliPath(node) } = {}) {
  const files = packList({ root, run, node, npmCli });
  const findings = packFindings(files);
  if (findings.length > 0) {
    const more = findings.length > 5 ? `; and ${findings.length - 5} more` : '';
    throw new Error(`npm pack would ship ${findings.length} finding(s): ${findings.slice(0, 5).join('; ')}${more}`);
  }
  return files;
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

/**
 * Stage the tree, then archive it: the zip the release workflow attaches, written into
 * `out` and read back with the release check's own reader. The staged copy stays as the
 * source of the archive; the installed tree is the unpack, because that is what a person
 * who downloaded has. Answers the staged files and the archive's name.
 */
export function archiveTree(root, out) {
  const stage = path.join(out, 'stage');
  const files = stageTree(root, stage);
  const version = JSON.parse(readFileSync(path.join(stage, 'package.json'), 'utf8')).version;
  buildAssets({ root: stage, out });
  const archive = assetName(version);
  const names = readZip(readFileSync(path.join(out, archive))).map((entry) => entry.name);
  const missing = ARCHIVE_DOCS.filter((doc) => !names.includes(doc));
  if (missing.length > 0) throw new Error(`the archive omits ${missing.join(', ')}`);
  return { stage, files, archive, names };
}

/** Pack, install, run the installed CLI offline, uninstall, and check the prefix is clean. */
export function cleanInstall({ root = ROOT, run = defaultRun, node = process.execPath, npmCli = npmCliPath(node), tmpParent = tmpdir() } = {}) {
  const lines = [];
  const temp = mkdtempSync(path.join(tmpParent, 'calotype-install-'));
  const npm = (args, options = {}) => run(node, [npmCli, ...args], options);
  const cli = (cliPath, args, options) => run(node, [cliPath, ...args], options);
  try {
    const { stage, files, archive, names } = archiveTree(root, temp);
    lines.push(`ok   stage     ${files.length} shipped files`);
    lines.push(`ok   archive   ${names.length} files - the tree a download unpacks`);
    const packed = path.join(temp, 'unpacked');
    readZip(readFileSync(path.join(temp, archive))).forEach((entry) => {
      const target = path.join(packed, ...entry.name.split('/'));
      mkdirSync(path.dirname(target), { recursive: true });
      if (!entry.name.endsWith('/')) writeFileSync(target, entry.data);
    });
    const version = JSON.parse(readFileSync(path.join(packed, 'package.json'), 'utf8')).version;

    const packDir = path.join(temp, 'pack');
    mkdirSync(packDir);
    const tarballRun = npm(['pack', '--pack-destination', packDir], { cwd: packed });
    if (tarballRun.status !== 0) throw new Error(`npm pack failed: ${firstLine(tarballRun.stderr || tarballRun.stdout)}`);
    const tarballs = readdirSync(packDir).filter((name) => name.endsWith('.tgz'));
    if (tarballs.length !== 1) throw new Error(`npm pack wrote ${tarballs.length} tarballs, expected 1`);
    lines.push(`ok   pack      ${tarballs[0]}`);

    const prefix = path.join(temp, 'prefix');
    mkdirSync(prefix);
    const tarball = path.join(packDir, tarballs[0]);
    const installed = npm(
      ['install', '--global', '--prefix', prefix, '--omit=dev', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', tarball],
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
    stdout('usage: node scripts/install-check.mjs [--check-pack]');
    return 0;
  }
  const checkOnly = argv.includes('--check-pack');
  const unknown = argv.find((arg) => arg !== '' && arg !== '--check-pack');
  if (unknown !== undefined) {
    stderr(`unknown flag: ${unknown}`);
    stderr('usage: node scripts/install-check.mjs [--check-pack]');
    return 2;
  }
  try {
    const files = checkPack({ root, ...deps });
    stdout(`ok   packlist  ${files.length} files - runtime only`);
  } catch (error) {
    stderr(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (checkOnly) return 0;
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
