// The half of a verb's definition of done a test can hold: the surface says which verbs and flags
// exist, and `docs/cli.md` says what each one does. This file joins the two, so a verb cannot arrive
// undocumented and the page cannot describe a flag nobody reads.
//
// The verbs and their flags are read from `src/args.js` rather than repeated here. A second copy of
// the surface is a list that agrees with the grammar until the first flag is added, and then it is a
// test that passes about a tool nobody ships.

import nodeAssert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { VERB_FLAGS } from '../src/args.js';
import { main, VERSION } from '../src/cli.js';

const DOCS = new URL('../docs/', import.meta.url);
const ROOT = new URL('../', import.meta.url);

/**
 * A sentence pin is about the words, not where a human wrapped the line. A line break landing
 * mid-sentence must not turn a true claim red, and a stale sentence must not hide behind one.
 */
function fold(text) {
  return text.replace(/[ \t]*\r?\n[ \t]*/g, ' ');
}

function mentions(text, phrase) {
  const squash = (value) => String(value).replace(/\s+/g, ' ').trim();
  return squash(text).includes(squash(phrase));
}

// Every prose assertion folds wrapped lines before deciding; structural checks that need newlines
// (headings, table rows, blocks) still match raw first, so their shape is held too.
const assert = Object.assign(Object.create(nodeAssert), {
  match(actual, pattern, message) {
    try {
      return nodeAssert.match(actual, pattern, message);
    } catch (error) {
      if (typeof actual !== 'string') throw error;
      try {
        return nodeAssert.match(fold(actual), pattern, message);
      } catch {
        throw error;
      }
    }
  },
  doesNotMatch(actual, pattern, message) {
    nodeAssert.doesNotMatch(actual, pattern, message);
    if (typeof actual === 'string') nodeAssert.doesNotMatch(fold(actual), pattern, message);
  },
});

test('a prose pin matches across a line wrap and still refuses a stale wrap', () => {
  assert.match('the page says one stamp,\n  one journal', /one stamp, one journal/);
  assert.doesNotMatch('the page says one stamp,\n  one journal', /one stamp, one sheet/);
  assert.ok(mentions('the page says one stamp,\n  one journal', 'one stamp, one journal'));
  assert.ok(!mentions('the page says one stamp,\n  one journal', 'one stamp, one sheet'));
  assert.throws(
    () => assert.doesNotMatch('the page says one stamp,\n  one journal', /one stamp, one journal/),
  );
});

/** A page under `docs/`, or '' when it is not there: a missing page is a red test, not a crash. */
function page(name) {
  try {
    return readFileSync(new URL(name, DOCS), 'utf8');
  } catch {
    return '';
  }
}

/** A file at the repository root - the README is checked the same way the pages are. */
function file(name) {
  try {
    return readFileSync(new URL(name, ROOT), 'utf8');
  } catch {
    return '';
  }
}

/** The two streams `main` writes to, and the lines it put there. */
function capture() {
  const out = [];
  const err = [];
  return {
    streams: { out: (line = '') => out.push(line), err: (line = '') => err.push(line) },
    out,
    err,
  };
}

/** The lines under `## <heading>`, up to the next `## `. '' when the heading is absent. */
function section(markdown, heading) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##\s/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The verbs `docs/cli.md` documents, in the order `args.js` declares them, plus the one global flag. */
const VERBS = Object.keys(VERB_FLAGS);
const HEADINGS = [...VERBS, '--version'];

for (const verb of VERBS) {
  test(`docs/cli.md has a calotype ${verb} section`, () => {
    const body = section(page('cli.md'), `## calotype ${verb}`);
    assert.notEqual(body.trim(), '', `docs/cli.md has no \`## calotype ${verb}\` section`);
  });

  test(`the calotype ${verb} section names every flag it reads`, () => {
    const body = section(page('cli.md'), `## calotype ${verb}`);
    const { booleans, values } = VERB_FLAGS[verb];
    for (const name of [...booleans, ...values]) {
      assert.match(body, new RegExp(`--${name}\\b`), `the calotype ${verb} section does not name --${name}`);
    }
  });
}

test('docs/cli.md documents --version beside the verbs', () => {
  const body = section(page('cli.md'), '## calotype --version');
  assert.notEqual(body.trim(), '', 'docs/cli.md has no `## calotype --version` section');
  assert.match(body, /--version/, 'the --version section does not name the flag it is about');
});

test('docs/cli.md documents no verb the grammar has not got', () => {
  const headings = page('cli.md')
    .split(/\r?\n/)
    .map((line) => /^## calotype (.+)$/.exec(line.trim()))
    .filter((match) => match !== null)
    .map((match) => match[1].trim());
  for (const heading of headings) {
    assert.ok(HEADINGS.includes(heading), `docs/cli.md documents \`calotype ${heading}\`, and that is not a verb`);
  }
});

// The same claim in prose, which the heading check cannot see: `docs/install.md` wrote
// `calotype off` from the day it was written and `docs/cli.md` wrote a `calotype pause`, and neither
// verb exists - a reader who typed either got exit 2. A backticked `calotype <word>` is the shape a
// page claims a command with, so every page that ships is read. `docs/plan.md` is the one exclusion,
// because it is not in git: a claim there cannot reach a reader.
test('no page names a verb the grammar has not got', () => {
  const pages = [
    ['README.md', file('README.md')],
    // The changelog is a page that ships and names verbs, so it is read by the same rule: a bullet
    // claiming `calotype pause` would be a command a reader tries and the tree answers with exit 2.
    ['CHANGELOG.md', file('CHANGELOG.md')],
    ...readdirSync(DOCS)
      .filter((name) => name.endsWith('.md') && name !== 'plan.md')
      .map((name) => [`docs/${name}`, page(name)]),
  ];
  for (const [name, body] of pages) {
    for (const [, verb] of body.matchAll(/`calotype (-{0,2}[A-Za-z][\w.-]*)/g)) {
      assert.ok(
        HEADINGS.includes(verb),
        `${name} writes \`calotype ${verb}\`, and that is not a verb: ${HEADINGS.join(', ')}`,
      );
    }
  }
});

// The sentences an operator actually meets, with the section each one belongs in. Not every string
// `src/` can throw - a test that pinned all of them would fail on every rewording - but one per
// failure a person is likely to search for, which is what makes the page load-bearing.
const FAILURES = [
  ['## exit 3 - the plan is wrong', '--live=yes is not a boolean'],
  ['## exit 3 - the plan is wrong', '--all-profiles and --profile NAME cannot both be given'],
  ['## exit 3 - the plan is wrong', 'no profiles in profiles/'],
  ['## exit 3 - the plan is wrong', 'not licensed for commercial output'],
  ['## exit 3 - the plan is wrong', 'seedPolicy "random" is not supported'],
  ['## exit 3 - the plan is wrong', 'no profile "heavy"'],
  ['## exit 3 - the plan is wrong', 'names no graph - add "graph": "flux2"'],
  ['## exit 3 - the plan is wrong', 'graphs/flux2.json is not JSON'],
  ['## exit 3 - the plan is wrong', 'asks for {{surface}}'],
  ['## exit 3 - the plan is wrong', 'both name column'],
  ['## exit 3 - the plan is wrong', 'cross "missing" - no vars "missing"'],
  ['## exit 3 - the plan is wrong', 'picks the same grid as --vars'],
  ['## exit 3 - the plan is wrong', 'there is nothing to resume'],
  ['## exit 3 - the plan is wrong', 'no runs in runs/'],
  ['## exit 3 - the plan is wrong', '--out takes a file, not a directory'],
  ['## exit 3 - the plan is wrong', 'names no ollama.textModel'],
  ['## exit 3 - the plan is wrong', 'names no row in vars/example.csv'],
  ['## exit 3 - the plan is wrong', 'names 2 rows in vars/twice.csv'],
  ['## exit 3 - the plan is wrong', 'leaves 0 rows of vars/example.csv'],
  ['## exit 3 - the plan is wrong', '--run takes a stamp, not a path'],
  ['## exit 3 - the plan is wrong', 'export needs --out DIR'],
  ['## exit 3 - the plan is wrong', 'is never merged into half of one'],
  ['## exit 3 - the plan is wrong', 'is not a finding code'],
  ['## exit 3 - the plan is wrong', 'is a file, and export copies into a directory'],
  ['## exit 3 - the plan is wrong', 'export copies a whole edition or none of it'],
  ['## exit 3 - the plan is wrong', 'resolves inside runs/'],
  ['## exit 3 - the plan is wrong', 'there is nothing to export yet'],
  ['## exit 3 - the plan is wrong', 'matte needs --key'],
  ['## exit 3 - the plan is wrong', 'is not a #RRGGBB color'],
  ['## exit 3 - the plan is wrong', 'is not a whole number from 0 to 255'],
  ['## exit 3 - the plan is wrong', 'there is nothing to matte yet'],
  ['## exit 3 - the plan is wrong', 'export copies a whole matte pair or none of it'],
  ['## exit 3 - the plan is wrong', 'is not a whole number from 32 to 512'],
  ['## exit 3 - the plan is wrong', 'there is nothing to contact yet'],
  ['## exit 3 - the plan is wrong', 'contact records the profile'],
  ['## exit 3 - the plan is wrong', 'names no profile, so the sheet has nothing to say'],
  ['## exit 3 - the plan is wrong', 'contact draws the edition the record describes, or none of it'],
  ['## exit 3 - the plan is wrong', 'is not a slot'],
  ['## exit 3 - the plan is wrong', 'there is nothing to write yet'],
  ['## exit 3 - the plan is wrong', 'assets writes the edition the record describes'],
  ['## exit 3 - the plan is wrong', 'assets has no --key to apply --tolerance to'],
  ['## exit 3 - the plan is wrong', 'render: card names a size, and the duck service returns the size it chooses'],
  ['## exit 3 - the plan is wrong', 'one edition renders at one size'],
  ['## exit 3 - the plan is wrong', 'an asset folder is never merged into half of one'],
  ['## exit 3 - the plan is wrong', 'is a file, and assets writes into a directory'],
  ['## exit 3 - the plan is wrong', 'names no ollama.visionModel'],
  ['## exit 3 - the plan is wrong', 'there is nothing to review yet'],
  ['## exit 3 - the plan is wrong', 'critic reviews the edition the record describes, or none of it'],
  ['## exit 3 - the plan is wrong', 'records no prompt, so there is nothing to read the image against'],
  ['## exit 3 - the plan is wrong', 'leaves 0 done steps to review'],
  ['## exit 3 - the plan is wrong', 'engine.provider is'],
  ['## exit 3 - the plan is wrong', 'duck.url is empty'],
  ['## exit 3 - the plan is wrong', 'duck.model is empty'],
  ['## exit 2 - the machine', 'engine unreachable at http://127.0.0.1:8188/system_stats: fetch failed'],
  ['## exit 2 - the machine', 'engine answered 400 at /prompt'],
  ['## exit 2 - the machine', 'duck unreachable at http://127.0.0.1:4141/health: fetch failed'],
  ['## exit 2 - the machine', 'duck answered 502 at /v1/images/generations'],
  ['## exit 2 - the machine', 'with something that is not JSON'],
  ['## exit 2 - the machine', 'bytes that are not a PNG or JPEG'],
  ['## exit 2 - the machine', 'with no image data'],
  ['## exit 2 - the machine', 'not a verb: runn'],
  ['## exit 2 - the machine', 'ollama unreachable at http://127.0.0.1:11434/api/chat: fetch failed'],
  ['## exit 2 - the machine', 'ollama answered 500 at /api/chat'],
  ['## exit 2 - the machine', 'with an empty review'],
  ['## exit 2 - the machine', 'cannot be read:'],
  ['## exit 1 - a check found something', 'is not a whole line'],
  ['## exit 1 - a check found something', 'is not an event'],
  ['## exit 1 - a check found something', 'comes after seq'],
  ['## exit 1 - a check found something', 'its sidecar records'],
  ['## exit 1 - a check found something', 'the log recorded'],
  ['## exit 1 - a check found something', 'records no sha256'],
  ['## exit 1 - a check found something', 'is missing, and the log calls step'],
  ['## exit 4 - a stop you asked for', 'paused on SIGINT'],
  ['## exit 4 - a stop you asked for', 'budget ran out'],
  ['## exit 4 - a stop you asked for', 'aborted on SIGINT'],
  ['## exit 4 - a stop you asked for', 'elapsed 1.0 min'],
];

test('docs/troubleshooting.md answers each failure under its own exit code', () => {
  const doc = page('troubleshooting.md');
  for (const [heading, says] of FAILURES) {
    assert.ok(mentions(doc, says), `docs/troubleshooting.md never mentions \`${says}\``);
    assert.ok(
      mentions(section(doc, heading), says),
      `\`${says}\` is not under \`${heading}\`, so a reader looks in the wrong place`,
    );
  }
});

test('docs/troubleshooting.md keeps the four exit codes apart', () => {
  const doc = page('troubleshooting.md');
  for (const heading of [...new Set(FAILURES.map(([name]) => name))]) {
    assert.notEqual(section(doc, heading).trim(), '', `docs/troubleshooting.md has no \`${heading}\` section`);
  }
  // The five codes are the contract: a sixth section would be a code no verb returns.
  const headings = doc
    .split(/\r?\n/)
    .filter((line) => /^## exit \d/.test(line))
    .map((line) => line.trim());
  for (const heading of headings) {
    assert.match(heading, /^## exit [1-4] /, `\`${heading}\` names an exit code no verb returns`);
  }
});


// The README is the public claim: a verb it calls unwritten is a verb a reader will not look for, and
// a page it does not link is a page nobody opens. `docs/plan.md` is the exception in both directions -
// it is excluded from git, so a link to it would be dead in every clone.
const STATUS = '## Status';

test('the README Status has a row per verb, and calls none of them unwritten', () => {
  const status = section(file('README.md'), STATUS);
  assert.notEqual(status.trim(), '', 'README.md has no `## Status` section');
  for (const verb of VERBS) {
    assert.match(
      status,
      new RegExp(`^\\|\\s*\`${verb}\``, 'm'),
      `the README Status has no row for \`${verb}\`, so a reader has to guess whether it works`,
    );
  }
  assert.doesNotMatch(
    status,
    /not written|unwritten|coming soon/i,
    'the README Status still calls something unwritten, and every verb it lists works',
  );
});

test('docs/assets.md names every slot the table holds, with the command that writes one', () => {
  const body = page('assets.md');
  for (const slot of ['emblem', 'icon-512', 'icon-192', 'tray-32', 'banner', 'card']) {
    assert.ok(body.includes(`\`${slot}\``), `docs/assets.md never names the ${slot} slot`);
  }
  assert.match(body, /calotype assets --slot card/, 'docs/assets.md has no assets command');
  assert.match(body, /calotype assets --slot icon-512 --key/, 'docs/assets.md has no keyed command');
  assert.match(body, /render: card/, 'docs/assets.md never shows the render preset');
  assert.match(body, /1200x640/, 'docs/assets.md does not say what a card renders at');
  assert.match(body, /--into editions\/card/, 'docs/assets.md never shows a folder written straight into');
});

test('the README docs table links every page in docs/', () => {
  const readme = file('README.md');
  const pages = readdirSync(DOCS)
    .filter((name) => name.endsWith('.md') && name !== 'plan.md')
    .sort();
  assert.ok(pages.includes('cli.md'), 'docs/cli.md is missing, and the README table is checked against it');
  for (const name of pages) {
    assert.ok(readme.includes(`(docs/${name})`), `the README docs table has no row for docs/${name}`);
  }
  assert.ok(!readme.includes('(docs/plan.md)'), 'the README links docs/plan.md, which is excluded from git');
});


// The Install block is the first command a reader runs, so it has to be one this tree can answer.
// The registry has no `calotype` package - `npm view calotype version` exits 1 with E404 - while
// `package.json` names `src/cli.js` as the `calotype` bin, so `npm install --global .` installs the
// command from a clone and `npm install --global calotype` sends the reader to a name nobody owns.
const INSTALL = '## Install';

test('the README Install block names a command this tree can run', () => {
  const body = section(file('README.md'), INSTALL);
  assert.notEqual(body.trim(), '', 'README.md has no `## Install` section');
  assert.match(
    body,
    /npm install --global \./,
    'the README Install block does not name `npm install --global .`, which is the only install a clone can do today',
  );
  assert.doesNotMatch(
    body,
    /npm install --global calotype/,
    'the README Install block sends a reader to `npm install --global calotype`, and the registry has no such package',
  );
});


// The run section is where a reader looks for what a run leaves behind, and the spreadsheet is not
// one of them: `calotype run.csv` folds the log after the fact. A page that lists the directory and
// stops at `images/` leaves the fifth file to be discovered by `help`.
// `plan` prints a measured minutes line when the profile is silent, and the plan page is where an
// operator reads where that number comes from and which source wins.
test('the repeated template and vars pair form is named in help, cli.md and troubleshooting', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  assert.match(out.join('\n'), /repeat --template\/--vars/, 'calotype help does not name the repeated pair form');

  const planBody = section(page('cli.md'), '## calotype plan');
  assert.match(
    planBody,
    /--template emblem --vars networks --template lockup --vars networks/,
    'docs/cli.md plan does not show the repeated pair form',
  );
  assert.match(planBody, /broadcasts/, 'docs/cli.md plan does not say a single value broadcasts');
  assert.match(planBody, /different profiles/, 'docs/cli.md plan does not name the disagreeing-profile refusal');

  const runBody = section(page('cli.md'), '## calotype run');
  assert.match(runBody, /editions/, 'docs/cli.md run does not name manifest editions');
  assert.match(runBody, /one stamp, one journal/, 'docs/cli.md run does not say one stamp and journal');
  assert.match(runBody, /own pair's template/, 'docs/cli.md run does not say sidecars name their own pair');

  const resumeBody = section(page('cli.md'), '## calotype resume');
  assert.match(resumeBody, /manifest\.editions/, 'docs/cli.md resume does not name manifest.editions');
  assert.match(resumeBody, /every template pair/, 'docs/cli.md resume does not say every pair is re-checked');

  const trouble = page('troubleshooting.md');
  assert.match(trouble, /--template is given 2 times and --vars 3 times/, 'docs/troubleshooting.md does not answer unequal repeated pairs');
  assert.match(trouble, /one edition has one profile/, 'docs/troubleshooting.md does not answer disagreeing profiles');
  assert.match(trouble, /a template pair's template or grid/, 'docs/troubleshooting.md does not name a changed pair on resume');
});

test('the cross-grid form is named in help, cli.md, guide.md, prompts.md and troubleshooting', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  assert.match(out.join('\n'), /cross: NAME multiplies a second vars grid/, 'calotype help does not name the cross key');

  const planBody = section(page('cli.md'), '## calotype plan');
  assert.match(planBody, /`cross: NAME`/, 'docs/cli.md plan does not name the cross key');
  assert.match(planBody, /primary-then-cross order/, 'docs/cli.md plan does not say the product order');
  assert.match(planBody, /<primary> x <cross>/, 'docs/cli.md plan does not name combined rows');
  assert.match(planBody, /both grids declare/, 'docs/cli.md plan does not name the shared-column refusal');

  const expandBody = section(page('cli.md'), '## calotype expand');
  assert.match(expandBody, /`cross: NAME`/, 'docs/cli.md expand does not name the cross key');
  assert.match(
    expandBody,
    /prompts\/<template>--<vars>--<cross>\.md/,
    'docs/cli.md expand does not name the cross page path',
  );

  const runBody = section(page('cli.md'), '## calotype run');
  assert.match(runBody, /`vars\.cross: \{file, sha256\}`/, 'docs/cli.md run does not name the manifest cross record');
  const resumeBody = section(page('cli.md'), '## calotype resume');
  assert.match(resumeBody, /changed cross grid/, 'docs/cli.md resume does not name the cross-grid refusal');

  const guide = page('guide.md');
  assert.match(guide, /cross: looks/, 'docs/guide.md does not show the cross key');
  assert.match(
    guide,
    /templates\/edition\.md x vars\/subjects\.csv x vars\/looks\.csv/,
    'docs/guide.md does not show the three-file plan transcript',
  );
  assert.match(page('prompts.md'), /`cross: NAME`/, 'docs/prompts.md does not list the cross frontmatter key');

  const trouble = page('troubleshooting.md');
  assert.match(trouble, /both name column/, 'docs/troubleshooting.md does not answer a shared column');
  assert.match(trouble, /cross "missing" - no vars "missing"/, 'docs/troubleshooting.md does not answer an unknown cross grid');
  assert.match(trouble, /cross grid/, 'docs/troubleshooting.md does not answer a changed cross grid on resume');
});

test('the calotype plan section says where a silent profile measures its minutes', () => {
  const body = section(page('cli.md'), '## calotype plan');
  assert.match(body, /median/, 'docs/cli.md plan does not say the fallback is the median done step');
  assert.match(body, /measured over/, 'docs/cli.md plan never names the measured corpus wording');
  assert.match(body, /expect\.secPerImage/, 'docs/cli.md plan does not name the profile source it outranks');
});

// #31: plan prints one text line per quoted run, and the prompt guide records the measured wordmark
// evidence beside the rule the lint enforces.
test('docs/prompts.md carries the measured wordmark evidence and the text-shaped rule', () => {
  const body = page('prompts.md');
  assert.match(
    body,
    /`Nightshade` rendered as `Nightstade`/,
    'docs/prompts.md does not record the measured misspelling',
  );
  assert.match(
    body,
    /`N-I-G-H-T-S-H-A-D-E` came back correct first time/,
    'docs/prompts.md does not record the hyphenated form that rendered correctly',
  );
  assert.match(body, /text-shaped/, 'docs/prompts.md does not name the text-shaped lint rule');
});

// #27: a template acknowledges a lint finding in its frontmatter, and an accepted finding prints
// once as `accepted` in both plan and run.
test('docs/prompts.md and docs/cli.md describe the lint frontmatter acknowledgment', () => {
  const prompts = page('prompts.md');
  assert.match(prompts, /`lint:`/, 'docs/prompts.md does not name the lint frontmatter key');
  assert.match(prompts, /lint: length=140/, 'docs/prompts.md does not show the widened band form');
  assert.match(prompts, /`accepted  file:line: ...`/, 'docs/prompts.md does not say an accepted finding prints as accepted');
  const planBody = section(page('cli.md'), '## calotype plan');
  assert.match(planBody, /lint:/, 'docs/cli.md plan does not name the template lint key');
  assert.match(planBody, /accepted/, 'docs/cli.md plan does not name the accepted lint line');
});

test('the calotype plan section names the text lines for quoted runs', () => {
  const body = section(page('cli.md'), '## calotype plan');
  assert.match(
    body,
    /one `text` line per quoted run/,
    'docs/cli.md plan does not name the quoted-run text lines',
  );
  assert.match(
    body,
    /hyphen-spaced/,
    'docs/cli.md plan does not say a text line marks a hyphen-spaced run',
  );
});

// #7: the graph verb prints the resolved nodes and placeholder sources, and a graph that cannot
// load is answered under exit 3.
test('the calotype graph section shows the placeholder and node tables and exit 3 answers a broken graph', () => {
  const body = section(page('cli.md'), '## calotype graph');
  assert.match(body, /calotype graph \[PROFILE\]/, 'docs/cli.md graph does not show the positional profile');
  assert.match(
    body,
    /graphs\/flux2\.json for klein-4b-fp8 - 13 nodes, 10 placeholders/,
    'docs/cli.md graph does not show the header',
  );
  assert.match(body, /placeholder\s+source\s+value/, 'docs/cli.md graph does not show the placeholder table');
  assert.match(body, /node\s+class_type\s+inputs/, 'docs/cli.md graph does not show the node table');
  assert.match(body, /`missing`/, 'docs/cli.md graph does not name the missing source');
});

test('the calotype export section refuses a target inside runs/', () => {
  const body = section(page('cli.md'), '## calotype export');
  assert.match(
    body,
    /may not resolve inside `runs\/`/,
    'docs/cli.md export does not refuse a target inside runs/',
  );
});

test('the calotype critic section names the progress line and the --limit/--skip selection', () => {
  const body = section(page('cli.md'), '## calotype critic');
  assert.match(body, /read  1\/2  a matte black coffee tumbler/, 'docs/cli.md critic does not show the progress line');
  assert.match(body, /--limit N/, 'docs/cli.md critic does not name --limit N');
  assert.match(body, /--skip N\[,N\]/, 'docs/cli.md critic does not name --skip N[,N]');
  assert.match(body, /leaves 0 done steps to review/, 'docs/cli.md critic does not name the empty-selection refusal');
  assert.match(
    page('troubleshooting.md'),
    /--skip 1,2 leaves 0 done steps to review/,
    'docs/troubleshooting.md does not answer the empty critic selection at exit 3',
  );
});

test('the calotype critic section asks the model to quote visible words and compare them with the prompt', () => {
  const body = section(page('cli.md'), '## calotype critic');
  assert.match(body, /in six sentences/, 'docs/cli.md critic does not count the instruction sentences');
  assert.match(body, /quote every visible word back/, 'docs/cli.md critic does not name the visible-word clause');
  assert.match(
    body,
    /letters differ from the words the prompt quoted/,
    'docs/cli.md critic does not say the model compares letters with the quotation',
  );
});

test('the calotype eject section describes the settle window and --wait', () => {
  const body = section(page('cli.md'), '## calotype eject');
  assert.match(body, /settle window/, 'docs/cli.md eject does not name the settle window');
  assert.match(body, /250 ms/, 'docs/cli.md eject does not name the poll interval');
  assert.match(body, /--wait MS/, 'docs/cli.md eject does not name --wait MS');
});

test('docs/cli.md spells out how --from and --select interact on each grid verb', () => {
  const planBody = section(page('cli.md'), '## calotype plan');
  assert.match(planBody, /from the top of the full grid, not from the selection beside it/);
  for (const verb of ['expand', 'run']) {
    const body = section(page('cli.md'), `## calotype ${verb}`);
    assert.match(body, /--select/, `the calotype ${verb} section does not name --select`);
    assert.match(body, /top of the full grid/, `the calotype ${verb} section does not say where --from counts from`);
  }
});

test('the calotype run section names the spreadsheet its log folds into', () => {
  const body = section(page('cli.md'), '## calotype run');
  assert.match(
    body,
    /run\.csv/,
    'the calotype run section never names run.csv, which `calotype run.csv` writes from that log',
  );
});

// #28: the matte verb writes a second pair beside each sidecar, keyed by one color and a channel
// tolerance, leaving the original PNG and the log in place.
test('the calotype matte section names both flags, the two written files and the refusals', () => {
  const body = section(page('cli.md'), '## calotype matte');
  assert.match(body, /calotype matte \[--run STAMP\] --key '#RRGGBB' \[--tolerance N\]/, 'docs/cli.md matte does not show the signature');
  assert.match(body, /--key '#RRGGBB'/, 'docs/cli.md matte does not name --key');
  assert.match(body, /--tolerance N/, 'docs/cli.md matte does not name --tolerance');
  assert.match(body, /\.rgba\.png/, 'docs/cli.md matte does not name the .rgba.png output');
  assert.match(body, /\.matte\.json/, 'docs/cli.md matte does not name the .matte.json record');
  assert.match(body, /greatest difference in any one\s+channel/, 'docs/cli.md matte does not define the tolerance');
  assert.match(body, /never rewritten/, 'docs/cli.md matte does not say the original is untouched');
  assert.match(body, /Exits 0/, 'docs/cli.md matte does not spell out its exit codes');
  assert.match(body, /outside 0\.\.255/, 'docs/cli.md matte does not name the tolerance refusal');
  assert.match(body, /copies the pair beside the original image and sidecar/, 'docs/cli.md matte does not say export carries the pair');
});

test('docs/user-guide.md and docs/guide.md name matte, its two files and its refusals', () => {
  const user = page('user-guide.md');
  assert.match(user, /`matte \[--run STAMP\] --key '#RRGGBB' \[--tolerance N\]`/, 'docs/user-guide.md does not name the matte verb');
  assert.match(user, /\.rgba\.png/, 'docs/user-guide.md does not name the .rgba.png output');
  assert.match(user, /\.matte\.json/, 'docs/user-guide.md does not name the .matte.json record');
  const guide = page('guide.md');
  assert.match(guide, /calotype matte --key '#FF00FF' --tolerance 5/, 'docs/guide.md does not show the matte command');
  assert.match(guide, /\.rgba\.png/, 'docs/guide.md does not name the .rgba.png output');
  assert.match(guide, /\.matte\.json/, 'docs/guide.md does not name the .matte.json record');
  const trouble = page('troubleshooting.md');
  assert.match(trouble, /matte needs --key/, 'docs/troubleshooting.md does not answer a missing key');
  assert.match(trouble, /is not a #RRGGBB color/, 'docs/troubleshooting.md does not answer a malformed key');
  assert.match(trouble, /export copies a whole matte pair or none of it/, 'docs/troubleshooting.md does not answer a half matte pair');
});

// #30: the contact verb draws the done images into one thumbnail grid and writes the profile and step
// order beside it, and links the sheet from critic.md.
test('the calotype contact section names both flags, the two written files and the refusals', () => {
  const body = section(page('cli.md'), '## calotype contact');
  assert.match(body, /calotype contact \[--run STAMP\] \[--size N\]/, 'docs/cli.md contact does not show the signature');
  assert.match(body, /--run STAMP/, 'docs/cli.md contact does not name --run STAMP');
  assert.match(body, /--size N/, 'docs/cli.md contact does not name --size N');
  assert.match(body, /contact\.png/, 'docs/cli.md contact does not name contact.png');
  assert.match(body, /contact\.md/, 'docs/cli.md contact does not name contact.md');
  assert.match(body, /step ordinal/, 'docs/cli.md contact does not say the step ordinal is burned in');
  assert.match(body, /32 to 512/, 'docs/cli.md contact does not name the size range');
  assert.match(body, /profile/, 'docs/cli.md contact does not say contact.md records the profile');
  assert.match(body, /critic\.md/, 'docs/cli.md contact does not say critic.md links the sheet');
  assert.match(body, /Exits 0/, 'docs/cli.md contact does not spell out its exit codes');
});

test('docs/user-guide.md and docs/guide.md name contact, its two files and its refusals', () => {
  const user = page('user-guide.md');
  assert.match(user, /`contact \[--run STAMP\] \[--size N\]`/, 'docs/user-guide.md does not name the contact verb');
  assert.match(user, /contact\.png/, 'docs/user-guide.md does not name contact.png');
  assert.match(user, /contact\.md/, 'docs/user-guide.md does not name contact.md');
  const guide = page('guide.md');
  assert.match(guide, /calotype contact/, 'docs/guide.md does not show the contact command');
  assert.match(guide, /contact\.png/, 'docs/guide.md does not name contact.png');
  assert.match(guide, /contact\.md/, 'docs/guide.md does not name contact.md');
  const trouble = page('troubleshooting.md');
  assert.match(trouble, /is not a whole number from 32 to 512/, 'docs/troubleshooting.md does not answer a bad size');
  assert.match(trouble, /contact records the profile/, 'docs/troubleshooting.md does not answer a missing manifest');
});

test('the calotype init section names seedPolicy and its derived-only refusal', () => {
  const body = section(page('cli.md'), '## calotype init');
  assert.match(body, /seedPolicy/, 'docs/cli.md init does not name the seedPolicy profile key');
  assert.match(body, /absent or `"derived"` derives/, 'docs/cli.md init does not say which seedPolicy values are accepted');
  assert.match(body, /refused at exit 3/, 'docs/cli.md init does not say any other seedPolicy value is refused');
  assert.match(
    page('troubleshooting.md'),
    /seedPolicy "random" is not supported/,
    'docs/troubleshooting.md does not answer the seedPolicy refusal at exit 3',
  );
});

// #10: each rendered PNG carries its render facts in a calotype tEXt chunk, and the run section says so.
test('the calotype run section and the guide name the calotype PNG text chunk', () => {
  const runBody = section(page('cli.md'), '## calotype run');
  assert.match(runBody, /`calotype` `tEXt` chunk/, 'docs/cli.md run does not name the calotype tEXt chunk');
  for (const key of ['version', 'seed', 'profile', 'prompt']) {
    assert.match(runBody, new RegExp(`\`${key}\``), `docs/cli.md run does not name the ${key} field`);
  }
  assert.match(runBody, /after IHDR/, 'docs/cli.md run does not say where the chunk sits');
  assert.match(runBody, /before the bytes are hashed/, 'docs/cli.md run does not say the chunk precedes the hash');
  const guide = page('guide.md');
  assert.match(guide, /`calotype`\s+`tEXt` chunk/, 'docs/guide.md does not name the calotype tEXt chunk');
  assert.match(guide, /seed, profile and prompt/, 'docs/guide.md does not say which facts the PNG carries');
});

test('the run and status sections name the manifest budget, the stop line and elapsed minutes', () => {
  const runBody = section(page('cli.md'), '## calotype run');
  assert.match(runBody, /maxMinutes/, 'docs/cli.md run does not name the manifest budget');
  assert.match(runBody, /reason/, 'docs/cli.md run does not name the stop event reason');
  const body = section(page('cli.md'), '## calotype status');
  assert.match(body, /stop/, 'docs/cli.md status does not name the stop line');
  assert.match(body, /elapsed/, 'docs/cli.md status does not name the elapsed line');
  assert.match(body, /elapsedMs/, 'docs/cli.md status does not name the JSON elapsedMs field');
  assert.match(
    page('troubleshooting.md'),
    /elapsed 1\.0 min/,
    'docs/troubleshooting.md does not answer the status stop line under exit 4',
  );
});


// `calotype help` is the surface a person meets first, and `args.js` is the grammar. When the two
// disagree the page is wrong, because the grammar is what runs: `--live=true` reading as text was a
// help line nobody had written, not a bug in the parser.
test('calotype help names every flag the grammar reads', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  const text = out.join('\n');
  for (const [verb, { booleans, values }] of Object.entries(VERB_FLAGS)) {
    for (const name of [...booleans, ...values]) {
      assert.ok(text.includes(`--${name}`), `calotype help never names --${name}, which ${verb} reads`);
    }
  }
  assert.match(text, /-h\b/, 'calotype help does not name -h');
  assert.match(text, /-v\b/, 'calotype help does not name -v');
  assert.match(text, /true\|false\|1\|0/, 'calotype help does not say what a boolean flag accepts');
  // The layout line is the one a reader trusts before looking in `runs/`: it names the manifest the
  // code writes (`run.json`), not the `run.log` it never did.
  assert.match(text, /run\.json, events\.jsonl/, 'calotype help lists the run directory without its manifest');
});

// The other half of the same join: a verb that arrived in `args.js` and not on the screen is a verb
// nobody finds. The flags test would pass for a verb whose name was never printed, so this one asks
// for the name itself - `calotype run.csv` and `calotype export` were exactly that shape.
test('calotype help names every verb the grammar has', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  const text = out.join('\n');
  for (const verb of VERBS) {
    assert.ok(
      mentions(text, `calotype ${verb}`),
      `calotype help never names \`calotype ${verb}\`, so a verb that works is missing from the screen`,
    );
  }
});

test('the doctor forms are named in help, cli.md and troubleshooting', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  const help = out.join('\n');
  for (const form of ['--all-profiles', '--fix', '--json']) {
    assert.ok(help.includes(form), `calotype help does not name doctor's ${form}`);
  }
  const body = section(page('cli.md'), '## calotype doctor');
  for (const phrase of ['worst code', '`reports`', '`fixes`', 'fix` line', 'never creates a config']) {
    assert.ok(mentions(body, phrase), `docs/cli.md doctor does not say ${phrase}`);
  }
});

// #17: `resume` gained the per-image `step` line, and docs/guide.md still said it printed none. The
// page pins the corrected sentence and its pointer at the surface page.
test('docs/guide.md says resume prints one step line per image and points at the resume section', () => {
  const guide = page('guide.md');
  assert.doesNotMatch(
    guide,
    /no line per image/,
    'docs/guide.md still says resume prints no line per image',
  );
  assert.match(
    guide,
    /one `step` line per image it renders/,
    'docs/guide.md does not say resume prints one step line per image',
  );
  assert.match(
    guide,
    /`docs\/cli\.md`'s `calotype resume` section/,
    'docs/guide.md does not point at the resume section for the shape',
  );
});

// RR-26: the capture pass re-ran the offline preflight; the guide transcript carries the warning
// the shipped template and profile print, not an older line number or a scheduler line.
test('docs/guide.md prints the warning the shipped template and profile produce', () => {
  const guide = page('guide.md');
  assert.match(guide, /templates\/smoke\.md:5:/, 'docs/guide.md does not print the line 5 warning');
  assert.doesNotMatch(guide, /templates\/smoke\.md:6:/, 'docs/guide.md still prints the line 6 warning');
  assert.doesNotMatch(guide, /scheduler is "simple"/, 'docs/guide.md still prints the stale scheduler warning');
});

// The 2026-12-03 walk quotes a scratch `vars/example.csv` extended from the shipped two rows to
// six, and it predates the weight rename that re-derived the seeds: the page names both rather
// than presenting the old six-row output as what a fresh `calotype init` and `plan` print today.
test('docs/guide.md discloses the extended grid and the dated seeds of its walk', () => {
  const guide = page('guide.md');
  assert.match(guide, /four rows added to `vars\/example\.csv`/, 'docs/guide.md does not name the added rows');
  assert.match(guide, /a brass desk lamp, a stoneware mug, a folded wool blanket and a glass bud vase/);
  assert.match(guide, /2026-12-03/);
  assert.match(guide, /a fresh `calotype plan` prints the shipped two rows/, 'docs/guide.md does not distinguish a fresh two-row plan');
  assert.doesNotMatch(guide, /its only edits are/, 'docs/guide.md still claims only the install edits');
});

// The quick start hands the reader the guide's six-row transcript as the output of the four
// commands on a fresh project; it names the extended grid and what a fresh plan prints beside it.
test('docs/user-guide.md quick start names the extended grid beside the guide transcript', () => {
  const user = page('user-guide.md');
  assert.match(user, /`vars\/example\.csv` extended from the shipped two rows to six/);
  assert.match(user, /A fresh `calotype plan` prices the two shipped rows/);
});

// The guide's limits must agree with docs/compat.md: both sidecar verbs met Ollama 0.40.19 on
// 2026-12-22, so the older "fake Ollama only" limit is a claim the tree has since disproved.
test('docs/user-guide.md matches docs/compat.md on the live Ollama sidecar measurement', () => {
  const user = page('user-guide.md');
  const compat = page('compat.md');
  assert.match(
    compat,
    /Both sidecar verbs have met Ollama 0\.40\.19/,
    'docs/compat.md does not carry the live sidecar measurement',
  );
  assert.match(
    user,
    /`expand` and `critic` have met Ollama 0\.40\.19 on\s+2026-12-22/,
    'docs/user-guide.md does not carry the live sidecar measurement',
  );
  assert.doesNotMatch(
    user,
    /verified against the test fake Ollama/,
    'docs/user-guide.md still limits expand/critic to the fake Ollama',
  );
  assert.doesNotMatch(
    user,
    /unverified against a live Ollama/,
    'docs/user-guide.md still calls the live sidecar unverified',
  );
  assert.match(
    user,
    /another model's answer shape and a call longer than the 120 s deadline\s+remain unmeasured/,
    'docs/user-guide.md does not name what remains unmeasured',
  );
  assert.match(
    user,
    /Verbs an agent calls:[\s\S]*`graph \[PROFILE\]`[\s\S]*`critic`/,
    'docs/user-guide.md agent verbs omit graph or critic',
  );
  assert.match(
    user,
    /`doctor`, `plan`, `graph`,\s+`status`/,
    'docs/user-guide.md write-nothing list omits graph',
  );
});

// #13: a step Verify runs on this machine and offline; the OS matrix reports after the landing.
test('docs/user-guide.md says a step Verify is local and offline and the CI matrix is a second reader', () => {
  const user = page('user-guide.md');
  assert.match(user, /a step's `Verify:` is local and offline/);
  assert.match(user, /CI OS matrix/);
  assert.match(user, /post-landing second reader, not a step gate/);
});

// #2: the shipped graph declares no negative placeholder, pins cfg 1, and docs/cli.md says so.
test('docs/cli.md graph section records the negative ruling and the pinned CFG scale', () => {
  const body = section(page('cli.md'), '## calotype graph');
  assert.doesNotMatch(body, /^negative\s+template\s+/m, 'docs/cli.md graph still lists a negative placeholder');
  assert.match(body, /declares no `negative` placeholder and pins/);
  assert.match(body, /`CFGGuider` at `cfg 1`/);
});

// RR-14: a security finding needs a route that exists in a clone, not "tell the maintainer".
test('SECURITY.md names a private vulnerability reporting route', () => {
  const security = file('SECURITY.md');
  assert.match(security, /private vulnerability reporting/i);
  assert.match(security, /https:\/\/github\.com\/seven-lynx\/calotype\/security\/advisories\/new/);
});

// RR-20: a contributor's clone has the tracked pages, not the local guidance tree.
test('CONTRIBUTING.md sends contributors to docs and commands that exist in a clone', () => {
  const contributing = file('CONTRIBUTING.md');
  for (const name of ['npm test', 'docs/cli.md', 'docs/user-guide.md', 'docs/troubleshooting.md', 'CHANGELOG.md']) {
    assert.ok(mentions(contributing, name), `CONTRIBUTING.md does not name ${name}`);
  }
});

// RR-16 and RR-23: usage reporting and a support channel are stated where a visitor looks.
test('README.md states no telemetry and names the issue tracker for support', () => {
  const readme = file('README.md');
  assert.match(readme, /calotype collects no telemetry/);
  assert.match(readme, /https:\/\/github\.com\/seven-lynx\/calotype\/issues/);
});

// RR-32: what to copy before an upgrade, and how to put it back.
test('docs/install.md section 7 lists the backup paths and the restore steps', () => {
  const body = section(page('install.md'), '## 7. Backup and restore');
  assert.notEqual(body.trim(), '');
  for (const name of ['calotype.json', 'profiles/', 'templates/', 'vars/', 'graphs/', 'runs/']) {
    assert.ok(mentions(body, name), `docs/install.md backup section does not name ${name}`);
  }
  assert.match(body, /Restore by copying/);
  assert.match(body, /never edit/);
});

// RR-30: the release page carries assets, and both pages say what they are and how to verify one.
test('README.md and docs/install.md name the release assets and their checksum', () => {
  const readme = file('README.md');
  assert.match(readme, /calotype-vX\.Y\.Z\.zip/);
  assert.match(readme, /SHA256SUMS\.txt/);
  assert.match(readme, /THIRD_PARTY_NOTICES\.md/);
  assert.match(readme, /Get-FileHash/);
  const body = section(page('install.md'), '## 8. Install from a release asset');
  assert.notEqual(body.trim(), '', 'docs/install.md has no section 8 on release assets');
  assert.match(body, /calotype-vX\.Y\.Z\.zip/);
  assert.match(body, /SHA256SUMS\.txt/);
  assert.match(body, /Get-FileHash/);
  assert.match(body, /calotype --version/);
});

// RR-09: the uninstall command and the offline clean-install proof are named where an operator looks.
test('README.md and docs/install.md name the uninstall command and the install-check proof', () => {
  const readme = file('README.md');
  assert.match(readme, /npm uninstall --global calotype/);
  assert.match(readme, /scripts\/install-check\.mjs/);
  const body = section(page('install.md'), '## 8. Install from a release asset');
  assert.match(body, /npm uninstall --global calotype/);
  assert.match(body, /unsigned/);
  assert.match(body, /scripts\/install-check\.mjs/);
  assert.match(page('user-guide.md'), /npm uninstall --global calotype/);
});

// README.md's Docs table and docs/launch.md say docs/install.md walks the optional duck-ai-api
// engine, and the guide cites that page for its config; the install page has to say so itself.
test('docs/install.md documents the optional duck-ai-api engine', () => {
  const body = section(page('install.md'), '## 2. The optional duck-ai-api engine');
  assert.notEqual(body.trim(), '', 'docs/install.md has no duck engine section');
  for (const claim of ['engine.provider', 'duck.url', 'gpt-4o-mini', 'GET /health', 'skip', '<step-stem>.png', 'derived']) {
    assert.ok(mentions(body, claim), `docs/install.md duck section does not name ${claim}`);
  }
  assert.doesNotMatch(body, /duck-<id>\./, 'docs/install.md still claims a duck-<id> written file');
  assert.match(file('README.md'), /docs\/install\.md.*duck-ai-api/);
  assert.match(page('launch.md'), /docs\/install\.md walks ComfyUI/);
  assert.match(page('launch.md'), /duck-ai-api engine/);
});

// The duck engine emits its own sentences, and the troubleshooting table answers the ones a person
// meets: the plan errors under exit 3 and the engine refusals under exit 2.
test('docs/troubleshooting.md carries the duck plan errors and engine sentences', () => {
  const doc = page('troubleshooting.md');
  const plan = section(doc, '## exit 3 - the plan is wrong');
  const machine = section(doc, '## exit 2 - the machine');
  for (const says of ['engine.provider is', 'duck.url is empty', 'duck.model is empty']) {
    assert.ok(mentions(plan, says), `exit 3 does not answer \`${says}\``);
  }
  for (const says of ['duck unreachable at http://127.0.0.1:4141/health', 'duck answered 502 at /v1/images/generations']) {
    assert.ok(mentions(machine, says), `exit 2 does not answer \`${says}\``);
  }
});

// RR-10: a bad release is withdrawn without rewriting its tag, and the reader knows what to run.
test('SECURITY.md documents how a release is withdrawn', () => {
  const body = section(file('SECURITY.md'), '## Withdrawing a release');
  assert.notEqual(body.trim(), '', 'SECURITY.md has no Withdrawing a release section');
  assert.match(body, /WITHDRAWN/);
  assert.match(body, /Leave the tag in place/);
  assert.match(body, /CHANGELOG\.md/);
  assert.match(body, /calotype --version/);
  assert.match(body, /git checkout vX\.Y\.Z/);
});

// RR-29 and RR-33: a drafted announcement, a launch checklist and first-days support coverage.
test('docs/launch.md carries the announcement draft, checklist and first-days support', () => {
  const launch = page('launch.md');
  assert.match(launch, /^## Announcement draft$/m);
  assert.match(launch, /^## Launch checklist$/m);
  assert.match(launch, /^## First-days support$/m);
  assert.match(launch, /releases\/tag\/v0\.1\.0/);
  assert.match(launch, /MIT/);
  assert.match(launch, /github\.com\/seven-lynx\/calotype\/issues/);
  assert.match(launch, /SECURITY\.md/);
  assert.match(file('README.md'), /docs\/launch\.md/);
});

// RR-29: the in-app About names the version, the licence and the repository.
test('calotype help carries the about line with version, licence and repository', async () => {
  const { streams, out } = capture();
  assert.equal(await main(['help'], streams), 0);
  const text = out.join('\n');
  assert.ok(mentions(text, `calotype ${VERSION} - MIT licence - https://github.com/seven-lynx/calotype`),
    'calotype help has no about line naming the version, licence and repository');
});

// RR-28: the README shows the social card and points at the brand page.
test('README.md links the brand page and embeds the social card', () => {
  const readme = file('README.md');
  assert.match(readme, /!\[calotype social preview\]\(docs\/branding\/social-card\.png\)/);
  assert.match(readme, /docs\/branding\/README\.md/);
});

// 47-duck-image-engine and 48-duck-jpeg-output: the user guide calls itself the full human guide
// and never mentioned the second engine, its three config keys or the PNG/JPEG output.
test('docs/user-guide.md documents the duck engine, its config keys and its PNG/JPEG output', () => {
  const user = page('user-guide.md');
  assert.match(user, /engine\.provider: "duck"/, 'docs/user-guide.md does not name the duck provider');
  assert.match(
    user,
    /duck\.url` \(default `http:\/\/127\.0\.0\.1:4141`\)/,
    'docs/user-guide.md does not name the duck.url default',
  );
  assert.match(
    user,
    /duck\.model` \(default `gpt-4o-mini`\)/,
    'docs/user-guide.md does not name the duck.model default',
  );
  assert.match(user, /GET \/health/, 'docs/user-guide.md does not say doctor --live probes duck /health');
  assert.match(user, /<step-stem>\.png/, 'docs/user-guide.md does not name the duck PNG output');
  assert.match(user, /<step-stem>\.jpg/, 'docs/user-guide.md does not name the duck JPEG output');
  assert.match(user, /derived: \{ source: "jpeg", output: "png" \}/, 'docs/user-guide.md does not name the sidecar record');
  assert.doesNotMatch(user, /duck-<id>\./, 'docs/user-guide.md still claims duck-<id> is the written file');
});

// Issue 88: a hosted service's terms are recorded beside the licence, never as a licence value, so
// the profile page names the field and the matrix gives Terms its own column and the service its own
// table.
test('docs/cli.md and docs/research.md record terms beside the license, not as one', () => {
  const cli = page('cli.md');
  assert.match(section(cli, '### profile keys'), /`terms` records a hosted service's terms/);
  const research = page('research.md');
  assert.match(research, /^\| Model \| License \| Terms \|/m);
  assert.match(research, /^\| duck-ai-api \| `POST \/v1\/images\/generations` \| `terms: \{/m);
  assert.doesNotMatch(section(cli, '### profile keys'), /service-terms|duck-ai-api terms/, 'docs/cli.md invented a service licence value');
});

// 41-doctor-forms, 40-edition-pairs, 23-dryrun, 24-license-ack and 52-launch-prep: the user
// guide claims "every verb, every flag" and its command reference had stopped before those flags.
test('docs/user-guide.md names every flag VERB_FLAGS carries for each verb', () => {
  const user = page('user-guide.md');
  const body = section(user, '## 5. Command reference (every verb, every flag)');
  for (const [verb, { booleans, values }] of Object.entries(VERB_FLAGS)) {
    const names = [...booleans, ...values];
    if (names.length === 0) continue;
    const start = body.search(new RegExp(`^- \`${verb.replace('.', '\\.')}[ \`\\[]`, 'm'));
    assert.notEqual(start, -1, `docs/user-guide.md has no command entry for ${verb}`);
    const rest = body.slice(start + 1);
    const next = rest.search(/^- `/m);
    const block = next === -1 ? rest : rest.slice(0, next);
    for (const name of names) {
      assert.ok(
        mentions(block, `--${name}`),
        `docs/user-guide.md's ${verb} entry never names --${name}, which VERB_FLAGS carries`,
      );
    }
  }
  assert.match(
    body,
    /calotype 0\.1\.0 - MIT licence -\s+https:\/\/github\.com\/seven-lynx\/calotype/,
    'docs/user-guide.md does not name the help about line',
  );
});

// A `src/...:line` citation is the proof a reader can open; a line that moved is a proof that
// no longer resolves. The list names the ranges that had already moved, so a revert is red too.
test('every src line citation in docs/user-guide.md resolves inside the file it names', () => {
  const user = page('user-guide.md');
  const stale = [
    'src/cli.js:37-89', 'src/cli.js:93-96', 'src/cli.js:93-100', 'src/cli.js:123-136',
    'src/cli.js:139-150', 'src/cli.js:240-252', 'src/cli.js:256-259', 'src/cli.js:70,',
    'src/cli.js:1-7', 'src/args.js:61-107', 'src/args.js:61 VERB_FLAGS', 'src/args.js:110',
    'src/args.js:54', 'src/config.js:12-17', 'src/seed.js:52-58', 'src/seed.js:31 SEED_BITS',
    'src/paths.js:123-127', 'src/profiles.js:29-42', 'src/profiles.js:50-58',
    'src/run.js:48', 'src/run.js:58-59', 'src/shots.js:25', 'src/evidence.js:90',
    'src/naming.js:41', 'src/control.js:33', 'src/engine/comfyui.js:185', 'src/graph.js:26',
  ];
  for (const token of stale) {
    assert.ok(!user.includes(token), `docs/user-guide.md still cites moved ${token}`);
  }
  const seen = new Set();
  for (const match of user.matchAll(/src\/[a-z0-9/]+\.js(?::\d+(?:-\d+)?)?/g)) {
    const token = match[0];
    if (seen.has(token)) continue;
    seen.add(token);
    const [rel, spec] = token.split(':');
    assert.ok(existsSync(new URL(rel, ROOT)), `docs/user-guide.md cites ${rel}, not in the tree`);
    if (spec === undefined) continue;
    const count = readFileSync(new URL(rel, ROOT), 'utf8').split(/\r?\n/).length;
    const [from, to] = spec.split('-').map(Number);
    assert.ok(
      from >= 1 && from <= count && (to === undefined || (to >= from && to <= count)),
      `docs/user-guide.md cites ${token} but ${rel} has ${count} lines`,
    );
  }
});

// The v0.1.0 tag predates .github/workflows/release.yml, so its release page carries no assets
// (`gh release view v0.1.0 --json assets` prints `[]`). The public pages said otherwise; this test
// keeps the truthful sentence in place and the old claim out.
test('the docs say v0.1.0 carries notes only and scope attached assets to workflow releases', () => {
  const readme = file('README.md');
  const install = page('install.md');
  const launch = page('launch.md');
  assert.match(readme, /v0\.1\.0\s+release predates that workflow/, 'README.md does not say v0.1.0 predates the release workflow');
  assert.match(install, /v0\.1\.0 release predates/, 'docs/install.md does not say v0.1.0 predates the release workflow');
  assert.match(launch, /v0\.1\.0 attaches no archive/, 'docs/launch.md does not say v0.1.0 attaches no archive');
  assert.doesNotMatch(launch, /its release page carries the archive/, 'docs/launch.md still says v0.1.0 carries the archive');
  assert.doesNotMatch(install, /^Each GitHub release attaches four files/m, 'docs/install.md still says every release attaches four files');
  assert.doesNotMatch(readme, /the first release notes and attached assets/, 'README.md still claims v0.1.0 carries attached assets');
});

// The three command-line shapes `parseArgs` refuses before a verb reads them are operator-facing, so
// the page that is the surface carries them. A rule that moves in the code and not on the page is a
// refusal nobody can look up.
test('docs/cli.md names the end-of-flags rule, a dash-named flag and the empty value', () => {
  const cli = page('cli.md');
  assert.ok(mentions(cli, '`--` ends the flags'), 'docs/cli.md does not name `--` as the end of the flags');
  assert.ok(mentions(cli, 'every word after it is a positional exactly as typed'), 'docs/cli.md does not say what follows `--`');
  assert.ok(mentions(cli, 'A flag whose name starts with a dash is not a flag'), 'docs/cli.md does not name a dash-named flag');
  assert.ok(mentions(cli, '`--select=`'), 'docs/cli.md does not name the empty-value spelling');
  assert.ok(mentions(cli, 'is the same refusal as `--select` with no word after it'), 'docs/cli.md does not say the empty value is the missing-word refusal');
});
