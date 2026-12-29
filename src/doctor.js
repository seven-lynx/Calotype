// `doctor` answers one question before an image exists: could a run work on this machine, and
// if not, what is missing. It reads unless `--fix` is asked for; then it creates the project
// directories `init` would and derives each checked profile's `files` from its weight names.
//
// It also never guesses. Without `--live` it does not open a socket, and says so on the lines
// it skipped, because a check that decided nothing is not a pass. A non-commercial profile is
// a plan error rather than a warning: the image would exist before anyone read the license.

import { existsSync, mkdirSync, readFileSync, statfsSync } from 'node:fs';
import path from 'node:path';

import { realClock } from './clock.js';
import { readConfig } from './config.js';
import { ENGINES, engineForConfig, engineProvider } from './engine/choose.js';
import { PlanError } from './errors.js';
import { writeAtomic } from './fsx.js';
import { createOllama } from './ollama.js';
import { GRAPHS_DIR, PROFILES_DIR, TEMPLATES_DIR, VARS_DIR, graphsDir, profilesDir, templatesDir, varsDir } from './paths.js';
import { duckInert, licenseOf, listProfiles, loadProfile, weightFiles } from './profiles.js';

const LABEL_WIDTH = 9;
const GIB = 1024 ** 3;
const LOOPBACK = /^(localhost|\[::1\]|::1|127\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i;
const REPORT_VERSION = 1;

function gib(value) {
  return (value / GIB).toFixed(1);
}

/**
 * The address a prompt is sent to, decided before anything is sent. It has to be an http(s) url,
 * and it should be this machine: a LAN address is how a shared ComfyUI box is set up, so it warns
 * rather than fails, but the line says it on every run because it is the operator's call whether a
 * prompt leaves the box. `may` and not `does`: `0.0.0.0` as a target reaches this machine on most
 * stacks and neither answer is worth guessing at.
 */
function checkUrl(value, { name = 'engine.url', example = 'http://127.0.0.1:8188' } = {}) {
  const url = String(value ?? '').trim();
  if (url === '') return { level: 'FAIL', message: `${name} is empty`, scope: 'plan' };
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { level: 'FAIL', message: `${url} is not a url - ${name} needs a scheme, like ${example}`, scope: 'plan' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { level: 'FAIL', message: `${url} is ${parsed.protocol} - ${name} has to be http or https`, scope: 'plan' };
  }
  if (LOOPBACK.test(parsed.hostname)) return { level: 'ok', message: url };
  return { level: 'warn', message: `${url} - not loopback, so a render may leave this machine` };
}

function format(rows, width = Math.max(LABEL_WIDTH, ...rows.map((row) => row.label.length + 1))) {
  return rows.map((row) => `${row.level.padEnd(5)}${row.label.padEnd(width)}${row.message}`);
}

function summaryOf(checks) {
  const count = (level) => checks.filter((check) => check.level === level).length;
  const fails = count('FAIL');
  const warns = count('warn');
  const skips = count('skip');
  return { ok: checks.length - fails - warns - skips, warn: warns, fail: fails, skip: skips };
}

function codeOf(checks) {
  const fails = checks.filter((check) => check.level === 'FAIL');
  return fails.length === 0 ? 0 : fails.some((check) => check.scope === 'plan') ? 3 : 2;
}

/**
 * The repairs `doctor --fix` knows: the four project directories `init` creates, and a profile whose
 * `files` disagree with the names it carries. A profile that cannot be parsed is left alone for the
 * `profile` check to report, and an unchanged file is not rewritten, so a second `--fix` finds
 * nothing to do.
 */
function applyFixes({ root, names, provider = 'comfyui' }) {
  const fixes = [];
  const dirs = [
    [TEMPLATES_DIR, templatesDir(root)],
    [PROFILES_DIR, profilesDir(root)],
    [VARS_DIR, varsDir(root)],
    [GRAPHS_DIR, graphsDir(root)],
  ];
  for (const [name, dir] of dirs) {
    if (existsSync(dir)) continue;
    mkdirSync(dir, { recursive: true });
    fixes.push({ level: 'fix', label: 'dir', message: `${name}/ created` });
  }
  for (const name of names) {
    if (!name) continue;
    let loaded;
    try {
      loaded = loadProfile(root, name, { provider });
    } catch {
      continue;
    }
    let raw;
    try {
      raw = JSON.parse(readFileSync(loaded.file, 'utf8'));
    } catch {
      continue;
    }
    const expected = weightFiles(raw);
    if (expected.length === 0) continue;
    const current = Array.isArray(raw.files) ? raw.files.map(String) : null;
    const same =
      current !== null && current.length === expected.length && current.every((value, index) => value === expected[index]);
    if (same) continue;
    writeAtomic(loaded.file, `${JSON.stringify({ ...raw, files: expected }, null, 2)}\n`);
    fixes.push({
      level: 'fix',
      label: 'profile',
      message: `${path.basename(loaded.file)}: files set to ${expected.length} derived path${expected.length === 1 ? '' : 's'} from model, textEncoder and vae`,
    });
  }
  return fixes;
}

/**
 * The two models `expand` and `critic` name, against the tags the sidecar holds. A `warn` and never
 * a `FAIL`: the sidecar is optional and only a verb the operator asked for treats a named model as
 * required, so a missing pull must not move the exit code (invariant 6). It is still a decision and
 * not a `skip` - the sidecar answered, and the answer was that the model is not there.
 *
 * A held `latest` tag satisfies a wanted tag of the same base name, because `qwen3:latest` and
 * `qwen3:8b` are one set of weights published under two names. The reverse does not hold: a wanted
 * `latest` is satisfied by nothing else, since Ollama would pull a different set.
 */
function sameModel(held, want) {
  if (held === want) return true;
  const [heldBase, heldTag = 'latest'] = held.split(':');
  const [wantBase] = want.split(':');
  return heldBase === wantBase && heldTag === 'latest';
}

async function modelsCheck(ollama, settings) {
  const wanted = [settings.textModel, settings.visionModel]
    .map((name) => String(name ?? '').trim())
    .filter((name) => name !== '');
  if (wanted.length === 0) {
    return ['skip', 'ollama.models', 'calotype.json names no textModel or visionModel'];
  }
  let held;
  try {
    held = await ollama.models();
  } catch (error) {
    return ['warn', 'ollama.models', `the tags route did not answer (${error.message})`];
  }
  const missing = wanted.filter((want) => !held.some((name) => sameModel(name, want)));
  if (missing.length === 0) return ['ok', 'ollama.models', wanted.join(', ')];
  const pull = missing.map((name) => `ollama pull ${name}`).join('; ');
  return ['warn', 'ollama.models', `not pulled: ${missing.join(', ')} - ${pull}`];
}

/**
 * Exit codes: 0 nothing missing, 2 the environment is wrong (engine down, card too small,
 * disk full), 3 the plan is wrong (no profile, unparseable JSON, a license that forbids the
 * work). A `warn` never moves the code: it is something to know, not something that stops.
 */
async function checkOne({ root, settings, engine, live, acceptLicense, fetch }, wanted) {
  const checks = [];
  const add = (level, label, message, scope = 'environment') => {
    checks.push({ level, label, message, scope });
  };
  const provider = engineProvider(settings);
  const providerKnown = ENGINES.includes(provider);

  if (settings.found === false) add('warn', 'project', 'no calotype.json - run `calotype init`');
  else add('ok', 'project', settings.file);
  if (!providerKnown) {
    add('FAIL', 'engine.provider', `${JSON.stringify(provider)} is not an engine - name comfyui or duck`, 'plan');
  }

  let loaded = null;
  try {
    loaded = loadProfile(root, wanted, { provider });
    const steps = loaded.steps === undefined ? '' : `, ${loaded.steps} steps`;
    add('ok', 'profile', `${loaded.name} - ${loaded.width}x${loaded.height}${steps}, ${path.basename(loaded.file)}`);
    // A duck render sends the prompt and the size, so a weight name and a step count describe a graph
    // the service never builds. A warning, not a FAIL: the profile still describes a render, and the
    // key is inert rather than wrong.
    const inert = provider === 'duck' ? duckInert(loaded) : '';
    if (inert !== '') add('warn', 'duck.inert', `${loaded.name}: ${inert}`);
  } catch (error) {
    add('FAIL', 'profile', error.message, 'plan');
  }

  if (loaded) {
    // The refusal `plan` throws is decided from the same table, so the line answers it the same way:
    // without the flag the check FAILs and names the flag, because a bill of health nobody can move
    // past is the dead end issue #6 records; with it the line says what was accepted, by what, and
    // that the terms are the operator's read and not this tool's opinion.
    const license = licenseOf(loaded);
    // A hosted service's terms are not a licence this tool prices: the profile records them, and the
    // licence line says that no weight licence was claimed rather than inventing a row for the service.
    if (loaded.license === undefined && loaded.terms !== undefined) {
      add('skip', 'license', 'no weight licence claimed - the terms recorded in terms govern a hosted service');
    } else if (!license.ok && acceptLicense === true) add('ok', 'license', `${loaded.license} - ${license.note}, accepted by --accept-license`);
    else if (!license.ok) add('FAIL', 'license', `${loaded.license} - ${license.note} - pass --accept-license once the terms are read`, 'plan');
    else if (license.commercial === 'conditional') add('warn', 'license', `${loaded.license} - ${license.note}`, 'plan');
    else add('ok', 'license', `${loaded.license} - ${license.note}`);
    if (loaded.terms !== undefined) add('ok', 'terms', `${loaded.terms.text} - ${loaded.terms.url}`);
  }

  if (loaded) {
    const files = Array.isArray(loaded.files) ? loaded.files : [];
    const home = settings.engine?.home ?? '';
    if (provider === 'duck') add('skip', 'weights', 'duck generates images through the API, so no weight files are checked');
    else if (files.length === 0) add('skip', 'weights', 'the profile lists no files to check');
    else if (home === '') add('skip', 'weights', 'engine.home is empty, so no weight file can be found');
    else {
      const missing = files.filter((relative) => !existsSync(path.join(home, ...String(relative).split('/'))));
      if (missing.length === 0) add('ok', 'weights', `${files.length} files present under ${home}`);
      else add('FAIL', 'weights', `missing: ${missing.join(', ')}`, 'plan');
    }
  }

  const duck = provider === 'duck';
  const url = checkUrl(duck ? settings.duck?.url : settings.engine?.url, {
    name: duck ? 'duck.url' : 'engine.url',
    example: duck ? 'http://127.0.0.1:4141' : 'http://127.0.0.1:8188',
  });
  add(url.level, duck ? 'duck.url' : 'engine.url', url.message, url.scope);

  if (!providerKnown) {
    add('skip', 'engine', 'not probed: the engine.provider above has to name comfyui or duck');
  } else if (url.level === 'FAIL') {
    add('skip', 'engine', 'not probed: the url above has to change first');
  } else if (!live) {
    add('skip', 'engine', 'not probed (pass --live)');
  } else if (engine === null) {
    add('skip', 'engine', 'no engine given to probe');
  } else {
    try {
      const stats = await engine.stats();
      add('ok', 'engine', `${stats.version || 'version unknown'} at ${engine.baseUrl ?? ''}`);
      if (stats.vramTotal > 0) {
        const message = `${gib(stats.vramTotal)} GiB total, ${gib(stats.vramFree)} GiB free`;
        const wants = Number(loaded?.expect?.vramGb ?? 0);
        // The budget is the smaller of the two numbers. A driver turns the sysmem fallback on when
        // free memory runs out and not when the total does, so a profile that fits on the card and
        // not in what is left of it streams too - same card, ten times the time. An engine that
        // reports no free figure is compared with its total, because `0 free` is a full card only
        // when the number is real.
        const budget = stats.vramFree > 0 ? stats.vramFree : stats.vramTotal;
        if (wants > 0 && wants > budget / GIB) {
          add('warn', 'vram', `${message} - ${loaded.name} expects about ${wants} GiB, so part of it will stream from system RAM`);
        } else {
          add('ok', 'vram', message);
        }
      } else {
        add('skip', 'vram', 'the engine reported no device memory');
      }
    } catch (error) {
      // A duck probe that cannot open the socket is the ordinary state of a hand-started server,
      // and the failure sentence says where it failed and not how to make it answer. One hint on
      // this line, because the next command is the operator's and the docs are a page away.
      const hint =
        provider === 'duck'
          ? ' - duck-ai-api is a separate server; start it (npx duck-ai-api@latest), then retry'
          : '';
      add('FAIL', 'engine', `${error.message}${hint}`);
    }
  }

  const ollamaUrl = settings.ollama?.url ?? '';
  if (!live) add('skip', 'ollama', 'not probed (pass --live)');
  else if (ollamaUrl === '') add('skip', 'ollama', 'no ollama.url in calotype.json');
  else {
    // The probe keeps a 1.5 s deadline of its own: the client's default is a generation's, and a
    // check that waits two minutes on an absent sidecar is a check nobody runs. Every failure - a
    // 500 as much as a closed port - is a warning here, because the sidecar is optional and only a
    // verb the operator asked for treats it as required (invariant 6).
    const ollama = createOllama({ baseUrl: ollamaUrl, fetch, timeoutMs: 1500 });
    try {
      add('ok', 'ollama', `${await ollama.version()} at ${ollamaUrl}`);
      // The version proves the sidecar answers; it says nothing about the two models `expand` and
      // `critic` will ask for, and that is the question the operator's next command puts to it.
      add(...(await modelsCheck(ollama, settings.ollama ?? {})));
    } catch {
      add('warn', 'ollama', `not reachable at ${ollamaUrl} - optional, used for prompt expansion and review`);
    }
  }

  try {
    const space = statfsSync(root);
    const free = space.bavail * space.bsize;
    if (free / GIB < 5) add('warn', 'disk', `${gib(free)} GiB free under the project, and a large edition fills that`);
    else add('ok', 'disk', `${gib(free)} GiB free`);
  } catch (error) {
    add('skip', 'disk', `cannot read free space: ${error.message}`);
  }

  const code = codeOf(checks);
  const summary = summaryOf(checks);
  return { report: { profile: wanted, code, summary, checks }, loaded };
}

function summaryLine(checks) {
  const fails = checks.filter((check) => check.level === 'FAIL').length;
  const warns = checks.filter((check) => check.level === 'warn').length;
  const skips = checks.filter((check) => check.level === 'skip').length;
  return (
    `summary  ${checks.length - fails - warns - skips} ok, ${warns} warn, ` +
    `${fails} FAIL, ${skips} skip`
  );
}

export async function doctor(options = {}) {
  const {
    root = process.cwd(),
    config = null,
    engine = null,
    clock = realClock(),
    live = false,
    profile = '',
    acceptLicense = false,
    fetch = globalThis.fetch,
    json = false,
    allProfiles = false,
    fix = false,
  } = options;

  const settings = config ?? readConfig(root);
  // A caller that injected no engine still gets a real probe when live; the CLI injects the same
  // engine `run` would build from this config, and this fallback keeps direct calls honest.
  let probeEngine = engine;
  if (probeEngine === null && live && ENGINES.includes(engineProvider(settings))) {
    try {
      probeEngine = engineForConfig(settings, { clock, fetch });
    } catch (error) {
      if (!(error instanceof PlanError)) throw error;
    }
  }
  const names = allProfiles ? listProfiles(root) : [profile || settings.defaultProfile || ''];
  const fixes = fix ? applyFixes({ root, names, provider: engineProvider(settings) }) : [];
  const reports = [];
  let first = null;
  if (allProfiles && names.length === 0) {
    const checks = [
      { level: 'FAIL', label: 'profile', message: 'no profiles in profiles/ - run `calotype init`', scope: 'plan' },
    ];
    reports.push({ profile: null, code: codeOf(checks), summary: summaryOf(checks), checks });
  } else {
    for (const name of names) {
      const { report, loaded } = await checkOne({ root, settings, engine: probeEngine, live, acceptLicense, fetch }, name);
      reports.push(report);
      if (first === null) first = loaded;
    }
  }

  const checks = reports.flatMap((report) => report.checks);
  const code = codeOf(checks);
  const summary = summaryOf(checks);
  if (json) {
    const document = { version: REPORT_VERSION, code, summary, reports, fixes };
    return { code, checks, lines: JSON.stringify(document, null, 2).split('\n'), reports, summary, fixes, profile: first };
  }
  const width = Math.max(LABEL_WIDTH, ...[...fixes, ...checks].map((row) => row.label.length + 1));
  const lines = [];
  if (fixes.length > 0) lines.push(...format(fixes, width));
  for (const [index, report] of reports.entries()) {
    if (index > 0 || fixes.length > 0) lines.push('');
    lines.push(...format(report.checks, width));
    lines.push('');
    lines.push(summaryLine(report.checks));
  }
  return { code, checks, lines, reports, summary, fixes, profile: first };
}
