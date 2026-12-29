// The Duck AI API engine is one HTTP client over an injected `fetch`, so the whole suite answers
// from real `Response` objects: no port, no duck-ai-api server, no network. A tiny PNG built by the
// fixture is the image every success path returns, once as base64 and once behind a URL. A JPEG
// answer is the other path: the fixture writes one this tree can decode, and a hand-cut four-byte
// body is the one it cannot.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { main } from '../src/cli.js';
import { EngineError } from '../src/engine/comfyui.js';
import { createDuck, extractImageRequest } from '../src/engine/duck.js';
import { EnvironmentError } from '../src/errors.js';
import { eventsPath, imagesDir, runJsonPath, runsDir } from '../src/paths.js';
import { readEvents } from '../src/journal.js';
import { emptyState, fold } from '../src/state.js';
import { solid } from './png-fixture.js';
import { jpegFixture } from './jpeg-fixture.js';
import { fastClock, makeRoot, read, remove, write } from './tree.js';

const PNG_A = solid(2, 2, [255, 0, 0]);
const PNG_B = solid(2, 2, [0, 255, 0]);

const GRAPH = {
  positive: { class_type: 'CLIPTextEncode', inputs: { text: 'a simple geometric logo on white' } },
  latent: { class_type: 'EmptyFlux2LatentImage', inputs: { width: 1024, height: 1024 } },
  schedule: { class_type: 'Flux2Scheduler', inputs: { width: 1024, height: 1024 } },
};

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A fetch that answers named paths and records every call body, so assertions read one log. */
function responder(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const textUrl = String(url);
    const pathname = new URL(textUrl).pathname;
    calls.push({
      url: textUrl,
      method: init.method ?? 'GET',
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const route = routes[pathname];
    if (route === undefined) return new Response('no route', { status: 404 });
    const answer = typeof route === 'function' ? await route({ url: textUrl, init, calls }) : route;
    return answer instanceof Response ? answer : json(answer);
  };
  return { fetch, calls };
}

function capture() {
  const out = [];
  const err = [];
  return {
    streams: { out: (line = '') => out.push(line), err: (line = '') => err.push(line) },
    out,
    err,
  };
}

async function project(t) {
  const root = makeRoot();
  t.after(() => remove(root));
  assert.equal(await main(['init'], capture().streams, root), 0);
  const config = JSON.parse(read(root, 'calotype.json'));
  write(root, {
    'calotype.json': `${JSON.stringify(
      {
        ...config,
        engine: { ...config.engine, provider: 'duck' },
        duck: { url: 'http://127.0.0.1:4141', model: 'gpt-4o-mini' },
      },
      null,
      2,
    )}\n`,
  });
  return root;
}

test('extractImageRequest reads the prompt and a duck-supported size from the filled graph', () => {
  assert.deepEqual(extractImageRequest(GRAPH), {
    prompt: 'a simple geometric logo on white',
    width: 1024,
    height: 1024,
    size: '1024x1024',
  });
  const odd = extractImageRequest({
    ...GRAPH,
    latent: { inputs: { width: 640, height: 640 } },
    schedule: { inputs: { width: 640, height: 640 } },
  });
  assert.equal(odd.size, 'auto');
});

test('stats probes GET /health and reports the duck version with no device memory', async () => {
  const { fetch, calls } = responder({
    '/health': { status: 'ok', version: '0.0.7', modelCount: 5, queueDepth: 0, queueMax: 4 },
  });
  const stats = await createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141' }).stats();
  assert.deepEqual(stats, { version: '0.0.7', devices: [], vramTotal: 0, vramFree: 0 });
  assert.equal(calls[0].url, 'http://127.0.0.1:4141/health');
  assert.equal(calls[0].method, 'GET');
});

test('submit posts the prompt and stores a b64_json response for the render path', async () => {
  const { fetch, calls } = responder({
    '/v1/images/generations': { created: 1, data: [{ b64_json: PNG_A.toString('base64') }] },
  });
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141', model: 'gpt-4o-mini' });
  const answer = await engine.submit(GRAPH, '', 'prompt-1');
  assert.deepEqual(answer, { promptId: 'prompt-1', number: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:4141/v1/images/generations');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, {
    prompt: 'a simple geometric logo on white',
    model: 'gpt-4o-mini',
    n: 1,
    size: '1024x1024',
    response_format: 'b64_json',
  });

  const entry = await engine.history('prompt-1');
  assert.equal(entry.state, 'done');
  const ref = entry.outputs.duck.images[0];
  assert.match(ref.filename, /^duck-prompt-1\.png$/);
  const image = await engine.fetchImage({ ref });
  assert.deepEqual(image.bytes, PNG_A);
  assert.equal(image.source, 'b64_json');
  await assert.rejects(() => engine.free(), (error) => error instanceof EngineError && error.code === 'unsupported');

  const again = await engine.submit(GRAPH, '', 'prompt-1');
  assert.equal(again.promptId, 'prompt-1');
  assert.equal(calls.length, 1, 'a known prompt id is reconciled without a second generation');
});

test('submit converts a JPEG answer once and names the file .png, with the source recorded', async () => {
  const JPEG = jpegFixture({ y: 76, cb: 85, cr: 255 });
  const { fetch } = responder({
    '/v1/images/generations': { created: 1, data: [{ b64_json: JPEG.toString('base64') }] },
  });
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141' });
  await engine.submit(GRAPH, '', 'prompt-jpeg');
  const entry = await engine.history('prompt-jpeg');
  assert.match(entry.outputs.duck.images[0].filename, /^duck-prompt-jpeg\.png$/);
  assert.deepEqual(entry.raw.derived, { source: 'jpeg', output: 'png' });
  const image = await engine.fetchImage({ ref: entry.outputs.duck.images[0] });
  assert.deepEqual(image.bytes.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  assert.deepEqual(image.derived, { source: 'jpeg', output: 'png' });
  assert.notDeepEqual(image.bytes, JPEG);
});

test('a JPEG this tree cannot decode stays .jpg, with the reason beside it', async () => {
  const JPEG_A = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const { fetch } = responder({
    '/v1/images/generations': { created: 1, data: [{ b64_json: JPEG_A.toString('base64') }] },
  });
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141' });
  await engine.submit(GRAPH, '', 'prompt-jpg');
  const entry = await engine.history('prompt-jpg');
  assert.match(entry.outputs.duck.images[0].filename, /^duck-prompt-jpg\.jpg$/);
  const image = await engine.fetchImage({ ref: entry.outputs.duck.images[0] });
  assert.deepEqual(image.bytes, JPEG_A);
  assert.equal(image.derived.source, 'jpeg');
  assert.equal(image.derived.output, 'jpg');
  assert.match(image.derived.reason, /past the end|not a PNG or JPEG|entropy/);
});

test('submit fetches a url response once and returns the PNG bytes', async () => {
  const { fetch, calls } = responder({
    '/v1/images/generations': {
      created: 1,
      data: [{ url: 'http://127.0.0.1:4141/files/logo.png' }],
    },
    '/files/logo.png': new Response(PNG_B, { status: 200, headers: { 'content-type': 'image/png' } }),
  });
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141' });
  await engine.submit(GRAPH, '', 'prompt-url');
  const entry = await engine.history('prompt-url');
  const image = await engine.fetchImage({ ref: entry.outputs.duck.images[0] });
  assert.deepEqual(image.bytes, PNG_B);
  assert.equal(image.source, 'url');
  assert.deepEqual(
    calls.map((call) => `${call.method} ${call.url}`),
    [
      'POST http://127.0.0.1:4141/v1/images/generations',
      'GET http://127.0.0.1:4141/files/logo.png',
    ],
  );
});

test('a timeout is a typed EngineError with code timeout', async () => {
  const fetch = async () => {
    throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  };
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141', timeoutMs: 1234 });
  await assert.rejects(
    () => engine.submit(GRAPH, '', 'slow'),
    (error) => {
      assert.ok(error instanceof EngineError);
      assert.ok(error instanceof EnvironmentError);
      assert.equal(error.code, 'timeout');
      assert.match(error.message, /duck unreachable at http:\/\/127\.0\.0\.1:4141\/v1\/images\/generations: no answer within 1234 ms/);
      return true;
    },
  );
});

test('a refused connection is a typed EngineError with code unreachable', async () => {
  const fetch = async () => {
    throw new TypeError('fetch failed');
  };
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141' });
  await assert.rejects(
    () => engine.submit(GRAPH, '', 'down'),
    (error) => {
      assert.ok(error instanceof EngineError);
      assert.equal(error.code, 'unreachable');
      assert.match(error.message, /duck unreachable at http:\/\/127\.0\.0\.1:4141\/v1\/images\/generations: fetch failed/);
      return true;
    },
  );
});

test('a 502 upstream_error names the wrapper reason and keeps its status and type', async () => {
  const { fetch } = responder({
    '/v1/images/generations': json(
      {
        error: {
          message: 'Upstream returned an image URL; b64_json is not available for a URL-only image',
          type: 'upstream_error',
        },
      },
      502,
    ),
  });
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141' });
  await assert.rejects(
    () => engine.submit(GRAPH, '', 'refused'),
    (error) => {
      assert.ok(error instanceof EngineError);
      assert.equal(error.code, 'status');
      assert.equal(error.status, 502);
      assert.equal(error.reason.type, 'upstream_error');
      assert.match(error.message, /duck answered 502 at \/v1\/images\/generations: upstream_error: Upstream returned an image URL/);
      return true;
    },
  );
});

test('non-PNG bytes from the endpoint are refused before a run writes them', async () => {
  const { fetch } = responder({
    '/v1/images/generations': { created: 1, data: [{ b64_json: Buffer.from('not a png').toString('base64') }] },
  });
  const engine = createDuck({ fetch, baseUrl: 'http://127.0.0.1:4141' });
  await assert.rejects(
    () => engine.submit(GRAPH, '', 'bad-bytes'),
    (error) => error instanceof EngineError && error.code === 'body' && /not a PNG/.test(error.message),
  );
});

test('doctor --live probes the configured duck engine through /health', async (t) => {
  const root = await project(t);
  const { fetch, calls } = responder({
    '/health': { status: 'ok', version: '0.0.7', modelCount: 5, queueDepth: 0, queueMax: 4 },
  });
  const { streams, out, err } = capture();
  const code = await main(['doctor', '--live'], streams, root, { fetch, clock: fastClock() });
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  const text = out.join('\n');
  assert.match(text, /^ok\s+duck\.url\s+http:\/\/127\.0\.0\.1:4141$/m);
  assert.match(text, /^ok\s+engine\s+0\.0\.7 at http:\/\/127\.0\.0\.1:4141$/m);
  assert.match(text, /^skip\s+weights\s+duck generates images through the API/m);
  assert.ok(calls.some((call) => call.url === 'http://127.0.0.1:4141/health'));
});

test('run renders an edition through the duck config and writes PNGs and sidecars', async (t) => {
  const root = await project(t);
  let generated = 0;
  const { fetch, calls } = responder({
    '/health': { status: 'ok', version: '0.0.7', modelCount: 5, queueDepth: 0, queueMax: 4 },
    '/v1/images/generations': () => {
      const png = generated === 0 ? PNG_A : PNG_B;
      generated += 1;
      return { created: 1, data: [{ b64_json: png.toString('base64') }] };
    },
  });
  const { streams, out, err } = capture();
  const code = await main(['run'], streams, root, { fetch, clock: fastClock(10) });
  assert.equal(code, 0, out.join('\n') + err.join('\n'));
  assert.deepEqual(err, []);

  const stamps = readdirSync(runsDir(root)).sort();
  assert.equal(stamps.length, 1);
  const stamp = stamps[0];
  const images = readdirSync(imagesDir(root, stamp)).filter((name) => name.endsWith('.png')).sort();
  assert.equal(images.length, 2);
  assert.ok(existsSync(eventsPath(root, stamp)));
  const state = fold(readEvents(eventsPath(root, stamp)).events, emptyState([]));
  assert.equal(state.counts.done, 2);
  assert.equal(state.counts.failed, 0);

  const manifest = JSON.parse(readFileSync(runJsonPath(root, stamp), 'utf8'));
  assert.equal(manifest.engine.url, 'http://127.0.0.1:4141');
  assert.equal(manifest.engine.version, '0.0.7');
  assert.deepEqual(manifest.counts, { planned: 2, done: 2, failed: 0, skipped: 0 });
  assert.equal(calls.filter((call) => call.method === 'POST').length, 2);
  assert.match(out.join('\n'), /^step {2}0001 {2}done/m);

  const dir = imagesDir(root, stamp);
  const sidecars = readdirSync(dir).filter((name) => name.endsWith('.json'));
  const prompts = sidecars.map((name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8')).prompt);
  assert.ok(prompts.some((prompt) => prompt.includes('a matte black coffee tumbler')));
  assert.ok(prompts.some((prompt) => prompt.includes('a cream knit sweater')));
});

test('run keeps a JPEG it cannot decode as <step-stem>.jpg and logs that filename', async (t) => {
  const root = await project(t);
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const { fetch } = responder({
    '/health': { status: 'ok', version: '0.0.7', modelCount: 5, queueDepth: 0, queueMax: 4 },
    '/v1/images/generations': { created: 1, data: [{ b64_json: JPEG.toString('base64') }] },
  });
  const { streams, out, err } = capture();
  const code = await main(['run'], streams, root, { fetch, clock: fastClock(10) });
  assert.equal(code, 0, out.join('\n') + err.join('\n'));
  assert.deepEqual(err, []);

  const stamp = readdirSync(runsDir(root)).sort()[0];
  const files = readdirSync(imagesDir(root, stamp)).sort();
  const jpg = files.find((name) => name.endsWith('.jpg'));
  assert.ok(jpg, `no .jpg written: ${files.join(', ')}`);
  assert.equal(files.some((name) => name.endsWith('.png')), false);
  assert.deepEqual(readFileSync(path.join(imagesDir(root, stamp), jpg)), JPEG);

  const read = readEvents(eventsPath(root, stamp));
  const listed = read.events.filter((event) => event.type === 'step.done').map((event) => event.image);
  assert.equal(listed.length, 2);
  assert.ok(listed.every((image) => image.endsWith('.jpg')), `logged images: ${listed.join(', ')}`);
  assert.ok(listed.every((image) => files.includes(image)), 'the log names files that are not on disk');
  const state = fold(read.events, emptyState([]));
  assert.equal(state.counts.done, 2);

  const verified = capture();
  assert.equal(await main(['verify'], verified.streams, root), 0, verified.out.join('\n'));
  assert.ok(verified.out.some((line) => line.includes(jpg)), 'verify did not name the .jpg file');
  assert.equal(verified.out.some((line) => /not a file a run would build/.test(line)), false);
});

test('run writes a decoded duck JPEG as <step-stem>.png, and the sidecar says where it came from', async (t) => {
  const root = await project(t);
  const JPEG = jpegFixture({ y: 120, cb: 100, cr: 170 });
  const { fetch } = responder({
    '/health': { status: 'ok', version: '0.0.7', modelCount: 5, queueDepth: 0, queueMax: 4 },
    '/v1/images/generations': { created: 1, data: [{ b64_json: JPEG.toString('base64') }] },
  });
  const { streams, out, err } = capture();
  const code = await main(['run'], streams, root, { fetch, clock: fastClock(10) });
  assert.equal(code, 0, out.join('\n') + err.join('\n'));

  const stamp = readdirSync(runsDir(root)).sort()[0];
  const files = readdirSync(imagesDir(root, stamp)).sort();
  assert.equal(files.some((name) => name.endsWith('.jpg')), false, `a .jpg was written: ${files.join(', ')}`);
  const pngs = files.filter((name) => name.endsWith('.png'));
  assert.equal(pngs.length, 2);
  for (const name of pngs) {
    const bytes = readFileSync(path.join(imagesDir(root, stamp), name));
    assert.deepEqual(bytes.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const record = JSON.parse(readFileSync(path.join(imagesDir(root, stamp), name.replace(/\.png$/, '.json')), 'utf8'));
    assert.deepEqual(record.derived, { source: 'jpeg', output: 'png' });
  }
  const listed = readEvents(eventsPath(root, stamp))
    .events.filter((event) => event.type === 'step.done')
    .map((event) => event.image);
  assert.ok(listed.every((image) => image.endsWith('.png')), `logged images: ${listed.join(', ')}`);
});

test('a 502 from the duck endpoint reaches the shell as exit 2', async (t) => {
  const root = await project(t);
  const { fetch } = responder({
    '/health': { status: 'ok', version: '0.0.7' },
    '/v1/images/generations': json(
      { error: { message: 'Upstream chat request rejected the session token (HTTP 418)', type: 'upstream_error' } },
      502,
    ),
  });
  const { streams, err } = capture();
  const code = await main(['run', '--limit', '1'], streams, root, { fetch, clock: fastClock(10), signals: { on: () => {}, off: () => {} } });
  assert.equal(code, 2);
  assert.match(err.join('\n'), /duck answered 502 at \/v1\/images\/generations: upstream_error: Upstream chat request rejected/);
});

test('a duck profile needs no textEncoder or vae, because the request carries only prompt and size', async (t) => {
  const root = await project(t);
  const profile = JSON.parse(read(root, 'profiles/klein-4b-fp8.json'));
  delete profile.textEncoder;
  delete profile.vae;
  write(root, { 'profiles/klein-4b-fp8.json': `${JSON.stringify(profile, null, 2)}\n` });

  const { fetch, calls } = responder({
    '/health': { status: 'ok', version: '0.0.7' },
    '/v1/images/generations': { created: 1, data: [{ b64_json: PNG_A.toString('base64') }] },
  });
  const { streams, out, err } = capture();
  const code = await main(['run', '--limit', '1'], streams, root, { fetch, clock: fastClock(10) });
  assert.equal(code, 0, out.join('\n') + err.join('\n'));
  assert.deepEqual(err, []);
  const posted = calls.find((call) => call.url === 'http://127.0.0.1:4141/v1/images/generations');
  assert.equal(posted.body.size, '1024x1024');
  assert.equal(typeof posted.body.prompt, 'string');
});
