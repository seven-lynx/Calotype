// One place decides which image engine a project selected, so `doctor`, `run`, `resume` and `eject`
// cannot disagree about a config file. ComfyUI is the default; `engine.provider: "duck"` (or the
// shorthand `"engine": "duck"`) selects the Duck AI API client and its own `duck.url` / `duck.model`
// block, leaving every ComfyUI profile, graph and CLI flag where it was.

import { PlanError } from '../errors.js';
import { createComfy } from './comfyui.js';
import { createDuck } from './duck.js';

export const ENGINES = ['comfyui', 'duck'];

export const COMFY_URL = 'http://127.0.0.1:8188';
export const DUCK_URL = 'http://127.0.0.1:4141';
export const DUCK_MODEL = 'gpt-4o-mini';

/**
 * The selected provider, normalized to a lowercase name. A missing or empty selection is ComfyUI,
 * because that is the engine every project written before the duck engine existed expects.
 */
export function engineProvider(config) {
  const raw = config?.engine;
  if (typeof raw === 'string') {
    const name = raw.trim().toLowerCase();
    return name === '' ? 'comfyui' : name;
  }
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const name = String(raw.provider ?? raw.kind ?? raw.type ?? 'comfyui').trim().toLowerCase();
    return name === '' ? 'comfyui' : name;
  }
  return 'comfyui';
}

/**
 * The active engine's settings, with the provider's own defaults. A bad provider is the operator's
 * project file and exits 3 before a socket is opened.
 */
export function engineSettings(config) {
  const provider = engineProvider(config);
  if (!ENGINES.includes(provider)) {
    throw new PlanError(
      `calotype.json engine.provider is ${JSON.stringify(provider)} - name comfyui or duck`,
    );
  }
  if (provider === 'duck') {
    const duck = config?.duck ?? {};
    return {
      provider,
      url: String(duck.url ?? DUCK_URL).trim(),
      model: String(duck.model ?? DUCK_MODEL).trim(),
      home: '',
    };
  }
  const engine = config?.engine !== null && typeof config?.engine === 'object' ? config.engine : {};
  return {
    provider,
    url: String(engine.url ?? COMFY_URL).trim(),
    model: '',
    home: String(engine.home ?? ''),
  };
}

/** The URL `doctor` checks and `run` records for the selected engine. */
export function engineUrl(config) {
  return engineSettings(config).url;
}

/** The engine object the verbs receive when the caller did not inject one. */
export function engineForConfig(config, { clock, fetch, timeoutMs } = {}) {
  const settings = engineSettings(config);
  if (settings.provider === 'duck') {
    if (settings.url === '') {
      throw new PlanError(
        'calotype.json duck.url is empty - point it at the duck-ai-api server, like http://127.0.0.1:4141',
      );
    }
    if (settings.model === '') {
      throw new PlanError(
        'calotype.json duck.model is empty - name the image model, like gpt-4o-mini',
      );
    }
    return createDuck({
      baseUrl: settings.url,
      model: settings.model,
      ...(clock === undefined ? {} : { clock }),
      ...(fetch === undefined ? {} : { fetch }),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
  }
  return createComfy({
    baseUrl: settings.url,
    ...(clock === undefined ? {} : { clock }),
    ...(fetch === undefined ? {} : { fetch }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}
