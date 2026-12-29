// The second image engine: a Duck AI API server speaking the OpenAI-compatible
// `POST /v1/images/generations` route. It implements the same object seam as ComfyUI (`stats`,
// `submit`, `history`, `queue`) so `run` and `resume` drive it unchanged, plus `fetchImage`, which
// turns the stored response bytes into the shot the render path writes. No server, port or GPU is
// touched here beyond the injected `fetch`.
//
// Duck answers synchronously where ComfyUI queues and polls, so `submit` performs the generation and
// records the result under the prompt id the run derived; `history` then reports that prompt done.
// The response may carry either `b64_json` or a `url` (which is fetched once, with the same
// timeout). A JPEG answer is decoded once and written as a PNG, because the route answers JPEG and
// icon and brand work takes a PNG: the bytes stay lossy about what the service lost, so the run's
// sidecar records `derived: { source: 'jpeg', output: 'png' }` and nobody reads the file as vector
// art or a lossless capture. A JPEG this tree cannot decode stays a JPEG, with the reason beside it,
// rather than failing a step that was already paid for. A 502 from the wrapper - for example when
// b64_json was requested and upstream only produced a URL - is an `EngineError` with the status and
// the wrapper's `type`/`message`, so the shell sees exit 2 and the operator sees the cause.

import { createHash, randomUUID } from 'node:crypto';

import { realClock } from '../clock.js';
import { jpegDecode } from '../jpeg.js';
import { PNG_MAGIC, pngWrite } from '../png.js';
import { EngineError } from './comfyui.js';

const ALLOWED_SIZES = new Set([
  '256x256',
  '512x512',
  '1024x1024',
  '1792x1024',
  '1024x1792',
  'auto',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function textOfNode(node) {
  const text = node?.inputs?.text;
  return typeof text === 'string' ? text.trim() : '';
}

/**
 * The prompt and canvas size out of the filled ComfyUI graph the render path builds. The shipped
 * flux2 graph declares the prompt on `positive` and the size on `latent` and `schedule`; the
 * generic fallbacks keep a renamed node working, and an unknown size is sent as `auto` because the
 * duck route accepts only its own size set.
 */
export function extractImageRequest(graph) {
  if (!isObject(graph)) {
    throw new EngineError('duck needs the filled ComfyUI graph object a render submits', { code: 'graph' });
  }
  let prompt = textOfNode(graph.positive);
  if (prompt === '') {
    const fallback = Object.entries(graph).find(
      ([id, node]) => id !== 'negative' && node?.class_type === 'CLIPTextEncode' && textOfNode(node) !== '',
    );
    if (fallback !== undefined) prompt = textOfNode(fallback[1]);
  }
  if (prompt === '') {
    throw new EngineError('duck graph has no non-empty CLIPTextEncode prompt to send', { code: 'graph' });
  }
  const dimensions = graph.latent?.inputs ?? graph.schedule?.inputs ?? {};
  const width = Number.isInteger(dimensions.width) ? dimensions.width : 1024;
  const height = Number.isInteger(dimensions.height) ? dimensions.height : 1024;
  const candidate = `${width}x${height}`;
  return {
    prompt,
    width,
    height,
    size: ALLOWED_SIZES.has(candidate) ? candidate : 'auto',
  };
}

/** The wrapper's error body as one sentence, or the body tail when it is not the OpenAI shape. */
function refusalSentence(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return text.trim().slice(0, 200);
  }
  const error = isObject(payload) && isObject(payload.error) ? payload.error : null;
  if (error === null) return text.trim().slice(0, 200);
  const type = String(error.type ?? '').trim();
  const message = String(error.message ?? '').trim();
  const code = String(error.code ?? '').trim();
  if (type === '' && message === '') return code || text.trim().slice(0, 200);
  if (type === '') return message;
  if (message === '') return type;
  return `${type}: ${message}`;
}

function reasonOf(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return null;
  }
  const error = isObject(payload) && isObject(payload.error) ? payload.error : null;
  if (error === null) return null;
  const type = String(error.type ?? '');
  const message = String(error.message ?? '');
  if (type === '' && message === '') return null;
  return { type, message, details: String(error.code ?? '') };
}

function decodeBase64(value) {
  let text = String(value).trim();
  if (text.startsWith('data:')) {
    const comma = text.indexOf(',');
    text = comma === -1 ? '' : text.slice(comma + 1);
  }
  return Buffer.from(text.replace(/\s+/g, ''), 'base64');
}

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

function imageFormat(bytes, where) {
  if (bytes.length >= PNG_MAGIC.length && bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    return 'png';
  }
  if (bytes.length >= JPEG_MAGIC.length && bytes.subarray(0, JPEG_MAGIC.length).equals(JPEG_MAGIC)) {
    return 'jpg';
  }
  throw new EngineError(
    `duck answered ${where} with ${bytes.length} bytes that are not a PNG or JPEG`,
    { code: 'body', body: bytes.subarray(0, 200).toString('utf8') },
  );
}

/**
 * The PNG a JPEG answer becomes: one decode, one encode, and the reason when it cannot. The decode
 * is the only one the answer gets, and the PNG holds the pixels that decode produced, so the file
 * loses nothing further - while the JPEG's own loss is already in those pixels.
 */
function pngFromJpeg(bytes) {
  const decoded = jpegDecode(bytes);
  if (decoded.ok !== true) return { ok: false, reason: decoded.reason };
  const written = pngWrite({ width: decoded.width, height: decoded.height, pixels: decoded.pixels });
  if (written.ok !== true) return { ok: false, reason: written.reason };
  return { ok: true, bytes: written.bytes };
}

export function createDuck({
  baseUrl = 'http://127.0.0.1:4141',
  model = 'gpt-4o-mini',
  fetch = globalThis.fetch,
  clock = realClock(),
  timeoutMs = 120000,
} = {}) {
  const base = String(baseUrl).replace(/\/+$/, '');
  const entries = new Map();
  const images = new Map();
  let sequence = 0;

  async function request(pathname, { method = 'GET', body, timeout = timeoutMs } = {}) {
    const url = `${base}${pathname}`;
    const hasBody = body !== undefined;
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: hasBody ? { 'content-type': 'application/json', accept: 'application/json' } : undefined,
        body: hasBody ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      const code = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'unreachable';
      const why = code === 'timeout' ? `no answer within ${timeout} ms` : error.message;
      throw new EngineError(`duck unreachable at ${url}: ${why}`, { code });
    }
    const text = await response.text();
    if (!response.ok) {
      const said = refusalSentence(text);
      const why = said === '' ? '' : `: ${said}`;
      throw new EngineError(`duck answered ${response.status} at ${pathname}${why}`, {
        code: 'status',
        status: response.status,
        body: text.slice(0, 200),
        reason: reasonOf(text),
      });
    }
    if (text === '') return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new EngineError(`duck answered ${pathname} with something that is not JSON`, {
        code: 'body',
        body: text.slice(0, 200),
      });
    }
  }

  async function bytesFromUrl(imageUrl) {
    if (imageUrl.startsWith('data:')) return decodeBase64(imageUrl);
    let response;
    try {
      response = await fetch(imageUrl, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const code = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'unreachable';
      const why = code === 'timeout' ? `no answer within ${timeoutMs} ms` : error.message;
      throw new EngineError(`duck unreachable at ${imageUrl}: ${why}`, { code });
    }
    let body;
    try {
      body = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      throw new EngineError(`duck stopped mid-answer at ${imageUrl}: ${error.message}`, { code: 'body' });
    }
    if (!response.ok) {
      throw new EngineError(`duck image answered ${response.status} at ${imageUrl}`, {
        code: 'status',
        status: response.status,
        body: body.subarray(0, 200).toString('utf8'),
      });
    }
    return body;
  }

  return {
    baseUrl: base,
    model,

    /** `GET /health` is the probe: the version, and no device memory to report. */
    async stats() {
      const payload = await request('/health', { timeout: Math.min(timeoutMs, 8000) });
      return {
        version: String(payload?.version ?? ''),
        devices: [],
        vramTotal: 0,
        vramFree: 0,
      };
    },

    /**
     * One synchronous image generation. A prompt id already in memory answers without a second
     * request, so a resume reconciles against the generation that already succeeded instead of
     * paying for it twice.
     */
    async submit(prompt, clientId = '', promptId = '') {
      if (promptId !== '' && entries.has(promptId)) {
        const existing = entries.get(promptId);
        return { promptId, number: existing.number };
      }
      const requestBody = extractImageRequest(prompt);
      const body = {
        prompt: requestBody.prompt,
        model,
        n: 1,
        size: requestBody.size,
        response_format: 'b64_json',
      };
      const payload = await request('/v1/images/generations', { method: 'POST', body });
      const item = payload?.data?.[0];
      let bytes;
      let source;
      if (typeof item?.b64_json === 'string' && item.b64_json.trim() !== '') {
        bytes = decodeBase64(item.b64_json);
        source = 'b64_json';
      } else if (typeof item?.url === 'string' && item.url.trim() !== '') {
        bytes = await bytesFromUrl(item.url.trim());
        source = 'url';
      } else {
        throw new EngineError('duck answered /v1/images/generations with no image data', {
          code: 'body',
          body: JSON.stringify(payload ?? null).slice(0, 200),
        });
      }
      const ext = imageFormat(bytes, source === 'url' ? 'the image URL' : '/v1/images/generations');
      // The bytes that land, and what to tell a reader about where they came from. A JPEG becomes a
      // PNG here, once; a JPEG this reader refuses is kept as it arrived so the image is not lost.
      let stored = bytes;
      let output = ext;
      let derived;
      if (ext === 'jpg') {
        const png = pngFromJpeg(bytes);
        if (png.ok) {
          stored = png.bytes;
          output = 'png';
          derived = { source: 'jpeg', output: 'png' };
        } else {
          derived = { source: 'jpeg', output: 'jpg', reason: png.reason };
        }
      }

      const id = promptId !== '' ? promptId : randomUUID();
      sequence += 1;
      const filename = `duck-${id}.${output}`;
      entries.set(id, {
        state: 'done',
        outputs: { duck: { images: [{ filename, subfolder: '', type: 'output' }] } },
        error: null,
        raw: { source, ...(derived === undefined ? {} : { derived }) },
        number: sequence,
      });
      images.set(filename, { bytes: stored, source, ...(derived === undefined ? {} : { derived }) });
      return { promptId: id, number: sequence };
    },

    async history(promptId) {
      const entry = entries.get(promptId);
      return entry === undefined ? null : entry;
    },

    /** Synchronous generations are never left queued; the pair is the shape `resume` reconciles with. */
    async queue() {
      return { running: [], pending: [] };
    },

    /** The bytes `submit` stored, handed to the shared render path in place of ComfyUI's `/view`. */
    async fetchImage({ ref } = {}) {
      const filename = ref?.filename;
      const found = images.get(filename);
      if (found === undefined) {
        throw new EngineError(`duck has no stored image for ${JSON.stringify(filename ?? '')}`, {
          code: 'graph',
        });
      }
      return {
        bytes: found.bytes,
        url: `${base}/v1/images/generations#${encodeURIComponent(filename)}`,
        source: found.source,
        ...(found.derived === undefined ? {} : { derived: found.derived }),
        sha256: createHash('sha256').update(found.bytes).digest('hex'),
      };
    },

    /** Duck loads no local models, and the wrapper exposes no unload route. */
    async free() {
      throw new EngineError('the duck engine has no local models to unload', { code: 'unsupported' });
    },
  };
}
