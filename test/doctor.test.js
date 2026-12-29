// doctor is a report, so the test is a report too: a handful of engines and projects, and the
// exit code is the assertion that matters. The rule under test is that a check which could not
// decide is never a pass - an offline run says `skip`, it does not say `ok`.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { doctor } from '../src/doctor.js';
import { downEngine, fakeEngine } from './fake-engine.js';
import { CONFIG, PROFILE, PROJECT, makeRoot, read, remove, write } from './tree.js';

const noFetch = async () => {
  throw new TypeError('fetch failed');
};

function project(t, extra = {}) {
  const root = makeRoot();
  t.after(() => remove(root));
  write(root, { ...PROJECT, ...extra });
  return root;
}

function text(result) {
  return result.lines.join('\n');
}

test('offline, a clean project passes and says which checks it skipped', async (t) => {
  const root = project(t);
  const engine = fakeEngine();
  const result = await doctor({ root, engine, live: false, fetch: noFetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^skip\s+engine\s+not probed \(pass --live\)$/m);
  assert.equal(engine.calls.stats, 0);
  assert.match(text(result), /summary\s+5 ok, 0 warn, 0 FAIL, 3 skip/);
});

test('--json returns one versioned document with the checks and summary', async (t) => {
  const root = project(t);
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, json: true });
  assert.equal(result.code, 0);
  const document = JSON.parse(result.lines.join('\n'));
  assert.equal(document.version, 1);
  assert.equal(document.code, 0);
  assert.deepEqual(document.summary, { ok: 5, warn: 0, fail: 0, skip: 3 });
  assert.equal(document.reports.length, 1);
  assert.equal(document.reports[0].profile, 'klein-4b-fp8');
  assert.equal(document.reports[0].code, 0);
  assert.deepEqual(document.reports[0].summary, document.summary);
  assert.equal(document.reports[0].checks.length, 8);
  assert.ok(document.reports[0].checks.some((check) => check.label === 'engine' && check.level === 'skip'));
});

test('--json carries the same exit code the text report returns', async (t) => {
  const root = project(t, {
    'profiles/dev.json': `${JSON.stringify({ ...PROFILE, name: 'dev', license: 'non-commercial' }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, profile: 'dev', json: true });
  assert.equal(result.code, 3);
  const document = JSON.parse(result.lines.join('\n'));
  assert.equal(document.code, 3);
  assert.equal(document.summary.fail, 1);
  assert.equal(document.reports[0].profile, 'dev');
  assert.equal(document.reports[0].code, 3);
});

test('--all-profiles checks every profile and exits with the worst code', async (t) => {
  const root = project(t, {
    'profiles/clean.json': `${JSON.stringify({ ...PROFILE, name: 'clean' }, null, 2)}\n`,
    'profiles/dev.json': `${JSON.stringify({ ...PROFILE, name: 'dev', license: 'non-commercial' }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, allProfiles: true });
  assert.equal(result.code, 3);
  assert.deepEqual(result.reports.map((report) => report.profile), ['clean', 'dev', 'klein-4b-fp8']);
  assert.match(text(result), /^ok\s+profile\s+clean/m);
  assert.match(text(result), /^FAIL\s+license\s+non-commercial/m);
  assert.match(text(result), /^summary\s+4 ok, 0 warn, 1 FAIL, 3 skip$/m);
  assert.equal(result.summary.fail, 1);
});

test('--all-profiles --json lists every report and keeps the aggregate code', async (t) => {
  const root = project(t, {
    'profiles/clean.json': `${JSON.stringify({ ...PROFILE, name: 'clean' }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, allProfiles: true, json: true });
  assert.equal(result.code, 0);
  const document = JSON.parse(result.lines.join('\n'));
  assert.equal(document.reports.length, 2);
  assert.deepEqual(document.reports.map((report) => report.profile), ['clean', 'klein-4b-fp8']);
  assert.equal(document.code, 0);
});

test('--all-profiles with no profiles is a plan FAIL naming init', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, allProfiles: true });
  assert.equal(result.code, 3);
  assert.match(text(result), /^FAIL\s+profile\s+no profiles in profiles\/ - run `calotype init`$/m);
  assert.deepEqual(result.reports.map((report) => report.profile), [null]);
});

test('--fix creates the four project directories and says so', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const before = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch });
  assert.deepEqual(before.fixes, []);
  assert.equal(existsSync(path.join(root, 'templates')), false);
  const after = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, fix: true });
  for (const dir of ['templates', 'profiles', 'vars', 'graphs']) {
    assert.equal(existsSync(path.join(root, dir)), true, dir);
  }
  assert.equal(after.fixes.length, 4);
  assert.match(text(after), /^fix\s+dir\s+templates\/ created$/m);
  assert.match(text(after), /^fix\s+dir\s+graphs\/ created$/m);
});

test('--fix derives a profile files from its weight names once', async (t) => {
  const root = project(t, {
    'graphs/flux2.json': '{}\n',
    'profiles/klein-4b-fp8.json': `${JSON.stringify({
      ...PROFILE,
      textEncoder: 'qwen_3_4b.safetensors',
      vae: 'flux2-vae.safetensors',
      files: ['wrong.safetensors'],
    }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, fix: true });
  assert.equal(result.fixes.length, 1);
  assert.match(text(result), /^fix\s+profile\s+klein-4b-fp8\.json: files set to 3 derived paths/m);
  const updated = JSON.parse(read(root, 'profiles/klein-4b-fp8.json'));
  assert.deepEqual(updated.files, [
    'models/diffusion_models/flux2-klein-4b-fp8.safetensors',
    'models/text_encoders/qwen_3_4b.safetensors',
    'models/vae/flux2-vae.safetensors',
  ]);
  const again = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, fix: true });
  assert.deepEqual(again.fixes, []);
});

test('--fix leaves a profile that cannot be parsed untouched', async (t) => {
  const root = project(t, { 'graphs/flux2.json': '{}\n', 'profiles/bad.json': '{ nope\n' });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, profile: 'bad', fix: true });
  assert.equal(result.code, 3);
  assert.equal(read(root, 'profiles/bad.json'), '{ nope\n');
  assert.ok(result.fixes.every((item) => item.label !== 'profile'));
  assert.match(text(result), /^FAIL\s+profile\s+profile bad is not JSON/m);
});

test('--fix does not rewrite a profile whose files already match', async (t) => {
  const raw = `${JSON.stringify({
    ...PROFILE,
    files: ['models/diffusion_models/flux2-klein-4b-fp8.safetensors'],
  }, null, 2)}\n`;
  const root = project(t, { 'graphs/flux2.json': '{}\n', 'profiles/klein-4b-fp8.json': raw });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, fix: true });
  assert.deepEqual(result.fixes, []);
  assert.equal(read(root, 'profiles/klein-4b-fp8.json'), raw);
});

test('--all-profiles --fix repairs every checked profile', async (t) => {
  const raw = (name) => `${JSON.stringify({ ...PROFILE, name, model: 'x.safetensors', files: ['wrong.safetensors'] }, null, 2)}\n`;
  const root = project(t, {
    'graphs/flux2.json': '{}\n',
    'profiles/klein-4b-fp8.json': raw('klein-4b-fp8'),
    'profiles/other.json': raw('other'),
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, allProfiles: true, fix: true });
  assert.equal(result.fixes.length, 2);
  assert.deepEqual(result.fixes.map((item) => item.label), ['profile', 'profile']);
  for (const name of ['klein-4b-fp8', 'other']) {
    assert.deepEqual(JSON.parse(read(root, `profiles/${name}.json`)).files, ['models/diffusion_models/x.safetensors']);
  }
});

test('--json includes each fix the report made', async (t) => {
  const root = project(t, {
    'graphs/flux2.json': '{}\n',
    'profiles/klein-4b-fp8.json': `${JSON.stringify({ ...PROFILE, files: [] }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, fix: true, json: true });
  const document = JSON.parse(result.lines.join('\n'));
  assert.equal(document.fixes.length, 1);
  assert.equal(document.fixes[0].label, 'profile');
  assert.match(document.fixes[0].message, /files set to 1 derived path/);
});

test('live, a healthy engine reports its version and its memory', async (t) => {
  const root = project(t);
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch: noFetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^ok\s+engine\s+0\.3\.60 at http:\/\/127\.0\.0\.1:8188$/m);
  assert.match(text(result), /^ok\s+vram\s+8\.0 GiB total, 7\.0 GiB free$/m);
});

test('live, an engine that is not there is an environment error, not a warning', async (t) => {
  const root = project(t);
  const result = await doctor({ root, engine: downEngine(), live: true, fetch: noFetch });
  assert.equal(result.code, 2);
  assert.match(text(result), /^FAIL\s+engine\s+engine unreachable/m);
});

test('a profile that expects more memory than the card has is a warning with a number', async (t) => {
  const root = project(t, {
    'profiles/heavy.json': `${JSON.stringify({ ...PROFILE, name: 'heavy', expect: { vramGb: 9, secPerImage: null } }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch: noFetch, profile: 'heavy' });
  assert.equal(result.code, 0);
  assert.match(text(result), /^warn\s+vram\s+8\.0 GiB total, 7\.0 GiB free - heavy expects about 9 GiB/m);
});

// The card is one number and the budget is another. A driver turns the sysmem fallback on when the
// free memory runs out and not when the total does, so a profile that fits on the card and not in
// what is left of it streams too - and that is the ten-times slowdown `docs/install.md:68` warns a
// renderer about. Both numbers stay in the line, because the reader checks one against the other.
test('a profile that outgrows what is free warns, though it fits on the card', async (t) => {
  const root = project(t, {
    'profiles/full.json': `${JSON.stringify({ ...PROFILE, name: 'full', expect: { vramGb: 7.5, secPerImage: null } }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch: noFetch, profile: 'full' });
  assert.equal(result.code, 0);
  assert.match(text(result), /^warn\s+vram\s+8\.0 GiB total, 7\.0 GiB free - full expects about 7\.5 GiB/m);
});

test('a non-commercial profile stops the run before it starts', async (t) => {
  const root = project(t, {
    'profiles/dev.json': `${JSON.stringify({ ...PROFILE, name: 'dev', license: 'non-commercial' }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, profile: 'dev' });
  assert.equal(result.code, 3);
  assert.match(text(result), /^FAIL\s+license\s+non-commercial/m);
  // The line that refuses is the line that shows the way out: issue #6 was a dead end because
  // nothing named the acknowledgement, and a refusal nobody can answer is a wall.
  assert.match(text(result), /--accept-license/);

  const accepted = await doctor({
    root, engine: fakeEngine(), live: false, fetch: noFetch, profile: 'dev', acceptLicense: true,
  });
  assert.equal(accepted.code, 0);
  assert.match(text(accepted), /^ok\s+license\s+non-commercial - .*accepted by --accept-license/m);

  // The flag is an answer to a refusal and not a mood: a permitted profile prints the same bill
  // with it and without it, because `doctor` records nothing and there were no terms to accept.
  const plain = project(t);
  const bare = await doctor({ root: plain, engine: fakeEngine(), live: false, fetch: noFetch });
  const waved = await doctor({ root: plain, engine: fakeEngine(), live: false, fetch: noFetch, acceptLicense: true });
  assert.deepEqual(waved.lines, bare.lines);
});

test('a conditional license is a warning that repeats its condition every run', async (t) => {
  const root = project(t, {
    'profiles/klein-3.json': `${JSON.stringify({ ...PROFILE, name: 'klein-3', license: 'kommunity-1.0' }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, profile: 'klein-3' });
  assert.equal(result.code, 0);
  assert.match(text(result), /^warn\s+license\s+kommunity-1\.0 - .*5M USD/m);
});

test('a profile nobody wrote is a plan error that lists the ones that exist', async (t) => {
  const root = project(t);
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch, profile: 'hoard' });
  assert.equal(result.code, 3);
  assert.match(text(result), /no profile "hoard" \(have: klein-4b-fp8\)/);
});

test('a directory that has not been init-ed says so, and says the plan is missing too', async (t) => {
  const root = makeRoot();
  t.after(() => remove(root));
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch });
  assert.equal(result.code, 3);
  assert.match(text(result), /^warn\s+project\s+no calotype\.json - run `calotype init`$/m);
  assert.match(text(result), /^FAIL\s+profile\s+no profile "klein-4b-fp8"/m);
});

test('Ollama absent is a warning: nothing else in the tool needs it', async (t) => {
  const root = project(t);
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch: noFetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^warn\s+ollama\s+not reachable at http:\/\/127\.0\.0\.1:11434/m);
});

test('Ollama present is reported with its version', async (t) => {
  const root = project(t);
  const fetch = async () => new Response(JSON.stringify({ version: '0.40.13' }), { status: 200 });
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^ok\s+ollama\s+0\.40\.13 at http:\/\/127\.0\.0\.1:11434$/m);
});

/** A sidecar that answers both routes the way the real one does, so the models line can be read. */
function sidecar(models, { version = '0.40.13' } = {}) {
  return async (url) => {
    const body = String(url).endsWith('/api/version')
      ? { version }
      : { models: models.map((name) => ({ name, size: 1 })) };
    return new Response(JSON.stringify(body), { status: 200 });
  };
}

// The version proves the sidecar answers and says nothing about the two models `expand` and `critic`
// name, so a machine holding neither reported `ok ollama` and then refused the next command at exit 2.
test('the models expand and critic name are checked against what the sidecar holds', async (t) => {
  const root = project(t);
  const result = await doctor({
    root, engine: fakeEngine(), live: true, fetch: sidecar(['qwen3:8b', 'qwen3-vl:8b']),
  });
  assert.equal(result.code, 0);
  assert.match(text(result), /^ok\s+ollama\.models\s+qwen3:8b, qwen3-vl:8b$/m);
});

test('a model that is not pulled is named, and the code does not move for an optional sidecar', async (t) => {
  const root = project(t);
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch: sidecar(['qwen3:8b']) });
  assert.equal(result.code, 0);
  assert.match(text(result), /^warn\s+ollama\.models\s+not pulled: qwen3-vl:8b - ollama pull qwen3-vl:8b$/m);
});

test('a held latest tag satisfies the same base name, because it is one set of weights', async (t) => {
  const root = project(t);
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch: sidecar(['qwen3:latest', 'qwen3-vl:8b']) });
  assert.equal(result.code, 0);
  assert.match(text(result), /^ok\s+ollama\.models\s+qwen3:8b, qwen3-vl:8b$/m);
});

test('Ollama answering 500 is still a warning here: the verb that needs it is the one that exits 2', async (t) => {
  const root = project(t);
  const fetch = async () => new Response(JSON.stringify({ message: 'model not found' }), { status: 500 });
  const result = await doctor({ root, engine: fakeEngine(), live: true, fetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^warn\s+ollama\s+not reachable at http:\/\/127\.0\.0\.1:11434/m);
});

test('a LAN url warns, because the render then leaves the machine', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { url: 'http://192.168.1.9:8188', home: '' } }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^warn\s+engine\.url\s+http:\/\/192\.168\.1\.9:8188 - not loopback/m);
});

test('a url with no scheme is a plan error, and nothing is sent to it', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { url: '192.168.1.9:8188', home: '' } }, null, 2)}\n`,
  });
  const engine = fakeEngine();
  const result = await doctor({ root, engine, live: true, fetch: noFetch });
  assert.equal(result.code, 3);
  assert.match(text(result), /^FAIL\s+engine\.url\s+192\.168\.1\.9:8188 is not a url/m);
  assert.match(text(result), /^skip\s+engine\s+not probed: the url above/m);
  assert.equal(engine.calls.stats, 0);
});

test('a url that is not http is refused too, because the client speaks http', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { url: 'ws://127.0.0.1:8188', home: '' } }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, fetch: noFetch });
  assert.equal(result.code, 3);
  assert.match(text(result), /^FAIL\s+engine\.url\s+ws:\/\/127\.0\.0\.1:8188 is ws: - engine\.url has to be http or https$/m);
});

test('weights are only checked when the profile lists them and the home is known', async (t) => {
  const bare = project(t);
  const skipped = await doctor({ root: bare, engine: fakeEngine(), live: false, fetch: noFetch });
  assert.match(text(skipped), /^skip\s+weights\s+the profile lists no files/m);

  const listed = project(t, {
    'calotype.json': `${JSON.stringify({ engine: { url: 'http://127.0.0.1:8188', home: '/nowhere' }, defaultProfile: 'klein-4b-fp8' }, null, 2)}\n`,
    'profiles/klein-4b-fp8.json': `${JSON.stringify({ ...PROFILE, files: ['models/diffusion_models/x.safetensors'] }, null, 2)}\n`,
  });
  const missing = await doctor({ root: listed, engine: fakeEngine(), live: false, fetch: noFetch });
  assert.equal(missing.code, 3);
  assert.match(text(missing), /^FAIL\s+weights\s+missing: models\/diffusion_models\/x\.safetensors$/m);
});

test('a duck profile that sets model and steps is warned about, and never fails', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
    'profiles/dev.json': `${JSON.stringify({ ...PROFILE, name: 'dev' }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, profile: 'dev', fetch: noFetch });
  assert.equal(result.code, 0);
  assert.match(
    text(result),
    /^warn\s+duck\.inert\s+dev: model "flux2-klein-4b-fp8\.safetensors" and steps 4 are set, and the duck service reads neither - the picture cannot change, so neither is hashed$/m,
  );
  assert.match(text(result), /^ok\s+profile\s+dev - 1024x1024, 4 steps, dev\.json$/m);
});

test('a duck profile without model and steps prints its size, and no inert warning', async (t) => {
  const { model, steps, ...duck } = PROFILE;
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
    'profiles/dev.json': `${JSON.stringify({ ...duck, name: 'dev' }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, profile: 'dev', fetch: noFetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^ok\s+profile\s+dev - 1024x1024, dev\.json$/m);
  assert.doesNotMatch(text(result), /duck\.inert/);
  assert.equal(result.summary.warn, 0);
});

test('a duck profile records the service terms, and doctor prints them beside license', async (t) => {
  const { model, steps, license, ...duck } = PROFILE;
  const terms = { text: 'the duck service terms govern this output', url: 'https://example.com/terms' };
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
    'profiles/dev.json': `${JSON.stringify({ ...duck, name: 'dev', terms }, null, 2)}\n`,
  });
  const result = await doctor({ root, engine: fakeEngine(), live: false, profile: 'dev', fetch: noFetch });
  assert.equal(result.code, 0);
  assert.match(text(result), /^skip\s+license\s+no weight licence claimed - the terms recorded in terms govern a hosted service$/m);
  assert.match(text(result), /^ok\s+terms\s+the duck service terms govern this output - https:\/\/example\.com\/terms$/m);
});

test('a down duck engine FAIL names the server to start', async (t) => {
  const root = project(t, {
    'calotype.json': `${JSON.stringify({ ...CONFIG, engine: { provider: 'duck' } }, null, 2)}\n`,
  });
  const result = await doctor({ root, live: true, fetch: noFetch });
  assert.equal(result.code, 2);
  assert.match(
    text(result),
    /^FAIL\s+engine\s+duck unreachable at http:\/\/127\.0\.0\.1:4141\/health: fetch failed - duck-ai-api is a separate server; start it \(npx duck-ai-api@latest\), then retry$/m,
  );
});
