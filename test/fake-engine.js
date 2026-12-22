// An engine that answers from a script instead of a GPU, so no suite depends on what happens
// to be installed on the machine. `failCount` is how many calls fail before the engine starts
// answering: `Infinity` is a machine where ComfyUI was never started.

import { EngineError } from '../src/engine/comfyui.js';

export const STATS = {
  version: '0.3.60',
  devices: [{ name: 'cuda:0', type: 'cuda', vramTotal: 8589934592, vramFree: 7516192768 }],
  vramTotal: 8589934592,
  vramFree: 7516192768,
};

export function fakeEngine({ stats = STATS, fail = null, failCount = 0, baseUrl = 'http://127.0.0.1:8188' } = {}) {
  const calls = { stats: 0, free: 0, submit: 0, history: 0, queue: 0, objectInfo: 0 };
  let left = failCount;
  return {
    baseUrl,
    calls,
    async stats() {
      calls.stats += 1;
      if (fail !== null && left > 0) {
        left -= 1;
        throw fail;
      }
      return stats;
    },
    async free() {
      calls.free += 1;
      return true;
    },
    async submit(prompt, clientId = '', promptId = '') {
      calls.submit += 1;
      return { promptId: promptId !== '' ? promptId : `prompt-${calls.submit}`, number: calls.submit };
    },
    async history() {
      calls.history += 1;
      return null;
    },
    async queue() {
      calls.queue += 1;
      return { running: [], pending: [] };
    },
    async objectInfo() {
      calls.objectInfo += 1;
      return {};
    },
  };
}

/** The engine that is not there: what `doctor --live` meets on a machine with no ComfyUI. */
export function downEngine(baseUrl = 'http://127.0.0.1:8188') {
  return fakeEngine({
    baseUrl,
    fail: new EngineError(`engine unreachable at ${baseUrl}/system_stats: fetch failed`, { code: 'unreachable' }),
    failCount: Infinity,
  });
}

/**
 * An engine that finishes every prompt, or refuses the ones `answer` names, or goes away on the ones
 * `die` names, and calls `onStep` on each history poll so a test can do something at a step boundary
 * - emit a signal, write a sentinel, advance the clock - without a thread of its own. The last hook
 * is a kill: an `EngineError` leaves `renderStep` as the environment's failure, so a run stops
 * between two images with the step it was waiting on left underway.
 */
export function scriptedEngine({ onStep = () => {}, answer = () => 'done', die = () => false, version = '0.3.60', queue = () => ({ running: [], pending: [] }) } = {}) {
  const calls = { stats: 0, submits: [], histories: [], queues: 0, promptIds: [] };
  const steps = new Map();
  return {
    baseUrl: 'http://127.0.0.1:8188',
    calls,
    async stats() {
      calls.stats += 1;
      return { version, devices: [], vramTotal: 0, vramFree: 0 };
    },
    async submit(prompt, clientId = '', promptId = '') {
      calls.submits.push(prompt);
      const id = promptId !== '' ? promptId : `prompt-${calls.submits.length}`;
      calls.promptIds.push(id);
      steps.set(id, calls.submits.length);
      return { promptId: id, number: calls.submits.length };
    },
    async queue() {
      calls.queues += 1;
      return queue();
    },
    async history(promptId) {
      calls.histories.push(promptId);
      if (!steps.has(promptId)) return null;
      const step = steps.get(promptId);
      if (die(step)) {
        throw new EngineError(`the engine went away while step ${step} rendered`, { code: 'unreachable' });
      }
      if (answer(step) === 'failed') {
        return {
          state: 'failed',
          outputs: {},
          error: { type: 'execution_error', message: `node 7 blew up on step ${step}`, nodeId: '7', nodeType: 'KSampler' },
          raw: {},
        };
      }
      onStep(step);
      return {
        state: 'done',
        outputs: { save: { images: [{ filename: `calotype_0000${step}_.png`, subfolder: '', type: 'output' }] } },
        error: null,
        raw: {},
      };
    },
  };
}
