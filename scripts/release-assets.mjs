// The files a GitHub release attaches, built from a checkout with nothing but Node.
//
// A release asset has to be reproducible: the zip is written here with node:zlib (deflate and
// crc32), entries are sorted, timestamps are fixed at the DOS epoch, and the file list is the
// source tree with hidden and local directories left out, so the archive ships no machine state
// and a second build over one commit is the same bytes. SHA256SUMS.txt is plain sha256sum
// format, so the reader can verify the download with tools they already have, and `--check`
// recomputes every hash and reads the zip back verifying each entry's crc.
//
// `main` takes its streams and root as arguments, the way scripts/badges.mjs does, so a test
// drives it in a temp directory without spawning a process or touching this tree.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/** Local state and output directories that never travel in a release archive. */
const LOCAL_DIRS = new Set(['node_modules', 'runs', 'models', 'dist']);
const LOCAL_FILES = new Set(['docs/plan.md']);

/** A fixed DOS timestamp (1980-01-01 00:00:00) keeps the zip bytes stable across builds. */
const ZIP_TIME = 0;
const ZIP_DATE = 0x0021;
const UTF8_FLAG = 0x0800;

export const ASSET_NOTICES = Object.freeze(['THIRD_PARTY_NOTICES.md', 'LICENSE']);

/** Every source file the archive carries: relative, forward slashes, sorted. */
export function releaseFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isSymbolicLink()) continue;
      const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (LOCAL_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name), childRel);
        continue;
      }
      if (!entry.isFile()) continue;
      if (LOCAL_FILES.has(childRel)) continue;
      if (entry.name.endsWith('.tmp')) continue;
      out.push(childRel);
    }
  };
  walk(root, '');
  return out.sort();
}

/** A deterministic zip: stored or deflated per entry, fixed dates, no extra fields. */
export function zipBytes(files) {
  if (files.length > 0xffff) throw new Error(`a zip holds at most 65535 entries, not ${files.length}`);
  const entries = [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const file of entries) {
    const name = Buffer.from(file.name, 'utf8');
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
    if (raw.length > 0xffffffff || name.length > 0xffff) throw new Error(`entry too large for a zip: ${file.name}`);
    const crc = crc32(raw) >>> 0;
    const deflated = deflateRawSync(raw, { level: 9 });
    const method = deflated.length < raw.length ? 8 : 0;
    const payload = method === 8 ? deflated : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(ZIP_TIME, 10);
    local.writeUInt16LE(ZIP_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const headerOffset = offset;
    chunks.push(local, name, payload);
    offset += local.length + name.length + payload.length;
    if (offset > 0xffffffff) throw new Error('a zip without zip64 holds at most 4 GiB');

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(UTF8_FLAG, 8);
    dir.writeUInt16LE(method, 10);
    dir.writeUInt16LE(ZIP_TIME, 12);
    dir.writeUInt16LE(ZIP_DATE, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(payload.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt16LE(0, 30);
    dir.writeUInt16LE(0, 32);
    dir.writeUInt16LE(0, 34);
    dir.writeUInt16LE(0, 36);
    dir.writeUInt32LE(0, 38);
    dir.writeUInt32LE(headerOffset, 42);
    central.push(dir, name);
  }
  const directory = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(directory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, directory, eocd]);
}

/** Read a zip back into `[{name, data}]`, refusing a bad signature, size or crc. */
export function readZip(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (bytes.length < 22) throw new Error('not a zip: shorter than an end record');
  let end = -1;
  for (let at = bytes.length - 22; at >= 0; at -= 1) {
    if (bytes.readUInt32LE(at) === 0x06054b50) { end = at; break; }
  }
  if (end === -1) throw new Error('not a zip: no end of central directory');
  if (bytes.readUInt16LE(end + 20) !== 0) throw new Error('not a zip: unexpected comment length');
  const count = bytes.readUInt16LE(end + 10);
  const size = bytes.readUInt32LE(end + 12);
  const start = bytes.readUInt32LE(end + 16);
  if (start + size > bytes.length) throw new Error('not a zip: central directory runs past the bytes');
  const entries = [];
  let at = start;
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) {
      throw new Error(`not a zip: central entry ${index + 1} is missing its signature`);
    }
    const flags = bytes.readUInt16LE(at + 8);
    const method = bytes.readUInt16LE(at + 10);
    const crc = bytes.readUInt32LE(at + 16);
    const packed = bytes.readUInt32LE(at + 20);
    const sizeOf = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extra = bytes.readUInt16LE(at + 30);
    const comment = bytes.readUInt16LE(at + 32);
    const localAt = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString(flags & UTF8_FLAG ? 'utf8' : 'latin1');
    at += 46 + nameLength + extra + comment;
    if (localAt + 30 > bytes.length || bytes.readUInt32LE(localAt) !== 0x04034b50) {
      throw new Error(`not a zip: local header for ${name} is missing its signature`);
    }
    const localName = bytes.readUInt16LE(localAt + 26);
    const localExtra = bytes.readUInt16LE(localAt + 28);
    const dataAt = localAt + 30 + localName + localExtra;
    if (dataAt + packed > bytes.length) throw new Error(`not a zip: payload for ${name} runs past the bytes`);
    const payload = bytes.subarray(dataAt, dataAt + packed);
    let data;
    if (method === 0) data = Buffer.from(payload);
    else if (method === 8) {
      try { data = inflateRawSync(payload); } catch (error) { throw new Error(`not a zip: ${name} will not inflate: ${error.message}`); }
    } else throw new Error(`not a zip: ${name} uses method ${method}`);
    if (data.length !== sizeOf) throw new Error(`not a zip: ${name} inflated to ${data.length} bytes, not ${sizeOf}`);
    if ((crc32(data) >>> 0) !== crc) throw new Error(`not a zip: ${name} does not match its crc`);
    entries.push({ name, data });
  }
  return entries;
}

export function assetName(version) {
  return `calotype-v${version}.zip`;
}

function readVersion(root) {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = String(pkg.version ?? '').trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`package.json version is not x.y.z: ${JSON.stringify(pkg.version)}`);
  }
  return version;
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** Write the zip, the notices, the licence and SHA256SUMS.txt into `out` (default `dist`). */
export function buildAssets({ root = process.cwd(), out } = {}) {
  const version = readVersion(root);
  for (const notice of ASSET_NOTICES) {
    if (!existsSync(path.join(root, notice))) throw new Error(`missing ${notice} under ${root}`);
  }
  const target = out ?? path.join(root, 'dist');
  const names = releaseFiles(root);
  if (names.length === 0) throw new Error(`no release files under ${root}`);
  const files = names.map((name) => ({ name, data: readFileSync(path.join(root, ...name.split('/'))) }));
  const zipName = assetName(version);
  const zip = zipBytes(files);
  mkdirSync(target, { recursive: true });
  writeFileSync(path.join(target, zipName), zip);
  for (const notice of ASSET_NOTICES) {
    writeFileSync(path.join(target, notice), readFileSync(path.join(root, notice)));
  }
  const listed = [zipName, ...ASSET_NOTICES];
  const sums = listed.map((name) => `${sha256(path.join(target, name))}  ${name}`).join('\n') + '\n';
  writeFileSync(path.join(target, 'SHA256SUMS.txt'), sums);
  return {
    code: 0,
    dir: target,
    files: [...listed, 'SHA256SUMS.txt'],
    lines: [
      `zip    ${zipName}  ${zip.length} bytes, ${files.length} file(s)`,
      `sums   SHA256SUMS.txt  ${listed.length} asset(s)`,
      `wrote  ${target}`,
    ],
  };
}

/** Recompute every listed hash, refuse an extra file, and read the zip back checking crc. */
export function checkAssets({ root = process.cwd(), out } = {}) {
  const target = out ?? path.join(root, 'dist');
  const sumsFile = path.join(target, 'SHA256SUMS.txt');
  if (!existsSync(sumsFile)) return { code: 1, lines: [`missing ${sumsFile}`] };
  const findings = [];
  const listed = new Map();
  for (const line of readFileSync(sumsFile, 'utf8').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const match = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (match === null) {
      findings.push(`malformed SHA256SUMS.txt line: ${line.slice(0, 72)}`);
      continue;
    }
    listed.set(match[2], match[1]);
  }
  for (const [name, expected] of listed) {
    const file = path.join(target, name);
    if (!existsSync(file)) {
      findings.push(`missing ${name}`);
      continue;
    }
    const actual = sha256(file);
    if (actual !== expected) findings.push(`mismatch ${name}: ${expected} != ${actual}`);
  }
  for (const name of readdirSync(target).sort()) {
    if (name !== 'SHA256SUMS.txt' && !listed.has(name)) findings.push(`extra ${name}`);
  }
  let version = '';
  try {
    version = readVersion(root);
  } catch (error) {
    findings.push(error.message);
  }
  const zipName = version === '' ? '' : assetName(version);
  if (zipName !== '' && listed.has(zipName) && existsSync(path.join(target, zipName))) {
    try {
      const entries = readZip(readFileSync(path.join(target, zipName)));
      const pkg = entries.find((entry) => entry.name === 'package.json');
      if (pkg === undefined) findings.push(`zip ${zipName} carries no package.json`);
      else {
        let inside = '';
        try { inside = String(JSON.parse(pkg.data.toString('utf8')).version ?? ''); } catch { inside = ''; }
        if (inside !== version) findings.push(`zip ${zipName} package.json version ${inside || '(none)'} != ${version}`);
      }
    } catch (error) {
      findings.push(`zip ${zipName}: ${error.message}`);
    }
  }
  if (findings.length > 0) return { code: 1, lines: [...findings, `${findings.length} finding(s) in ${target}`] };
  return { code: 0, lines: [`ok   ${listed.size} asset(s) match SHA256SUMS.txt`, `ok   ${zipName} entries match their crc`] };
}

const USAGE = [
  'release-assets  build and verify the files a GitHub release attaches',
  '',
  '  node scripts/release-assets.mjs [--out DIR]           write the zip, SHA256SUMS.txt, notices and licence',
  '  node scripts/release-assets.mjs --check [--out DIR]   exit 1 when an asset is missing, changed or extra',
];

/** The entry point a release job runs: 0 current, 1 a finding, 2 usage or unreadable input. */
export function main(argv = [], { stdout = () => {}, stderr = () => {} } = {}, root = process.cwd()) {
  let check = false;
  let out = '';
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--check') check = true;
    else if (arg === '--out') {
      out = argv[index + 1] ?? '';
      index += 1;
      if (out === '') {
        stderr('release-assets: --out needs a directory');
        return 2;
      }
    } else if (arg.startsWith('--out=')) {
      out = arg.slice('--out='.length);
      if (out === '') {
        stderr('release-assets: --out needs a directory');
        return 2;
      }
    } else if (arg === '--help' || arg === '-h') {
      for (const line of USAGE) stdout(line);
      return 0;
    } else {
      stderr(`release-assets: not a flag: ${arg}`);
      return 2;
    }
  }
  const target = out === '' ? undefined : path.resolve(root, out);
  try {
    const result = check ? checkAssets({ root, out: target }) : buildAssets({ root, out: target });
    for (const line of result.lines) stdout(line);
    return result.code;
  } catch (error) {
    stderr(`release-assets: ${error.message}`);
    return 2;
  }
}

function isEntry(file) {
  if (typeof file !== 'string' || file === '') return false;
  try {
    const here = pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
    return pathToFileURL(realpathSync(file)).href === here;
  } catch {
    return false;
  }
}

if (isEntry(process.argv[1])) {
  process.exit(
    main(process.argv.slice(2), {
      stdout: (line) => process.stdout.write(`${line}\n`),
      stderr: (line) => process.stderr.write(`${line}\n`),
    }),
  );
}
