// A graph is the file a family's render is: the API-format nodes ComfyUI is asked to run, plus the
// two lists that let this tool refuse the file before a byte is submitted.
//
// `requires` names the class_types the family cannot render without. A FLUX graph that lost its
// guidance node renders a flat image and exits 0, so the check is a load that stops at exit 3
// instead: the class is named, and no engine was asked anything. `doctor` can check the same list
// against `/object_info` later; this file only knows what the file claims to need.
//
// `declare` is the only way a value enters a node. A graph handed a key it does not declare
// refuses it by name, because the alternative - writing the value nowhere and rendering the file's
// own literal - is how a batch quietly renders its example prompt a hundred times. One placeholder
// may name several nodes: the official FLUX.2 chain reads width and height twice, in the sampler's
// sigma schedule and in the empty latent, and those two must not drift apart.
//
// The graph is data, not a builder: `graph()` returns a filled copy and never edits the file, so
// the same loaded graph renders every step of an edition and the file on disk stays the one a
// person can read.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { readConfig } from './config.js';
import { engineProvider } from './engine/choose.js';
import { PlanError } from './errors.js';
import { graphsDir } from './paths.js';
import { loadProfile } from './profiles.js';

/** What a graph file's `version` has to say. A newer number is not this build's to guess at. */
export const GRAPH_VERSION = 1;

/** A placeholder name, the same grammar a template's `{{var}}` answers to. */
const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** A family name: it is a file name, so it holds nothing a path could climb through. */
const FAMILY = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isClassType(value) {
  return typeof value === 'string' && value !== '';
}

/** A node link in API format: `[nodeId, outputSlot]`. */
function isLink(value) {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isSafeInteger(value[1]) && value[1] >= 0;
}

/**
 * The optional `references` block: what a graph needs before `graph()` can chain reference images
 * into its conditioning. It names the conditioning link a reference chain replaces (`target`), the
 * class that loads one path (`load`), the class that turns the loaded image into a latent beside its
 * own other inputs (`encode`), and the class that attaches one latent to the conditioning (`attach`).
 * A graph without the block supports no references, and `graph()` refuses a template that names any.
 */
function referencesSpec(parsed, { file }) {
  const raw = parsed.references;
  if (raw === undefined) return null;
  if (!isObject(raw)) {
    throw new PlanError(`${file}: references has to be an object naming limit, target, load, encode and attach`);
  }
  const limit = raw.limit === undefined ? 10 : raw.limit;
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new PlanError(`${file}: references.limit is ${JSON.stringify(raw.limit)} - a reference limit is a whole number from 1 up`);
  }
  const target = raw.target;
  if (!isObject(target) || typeof target.node !== 'string' || typeof target.input !== 'string') {
    throw new PlanError(`${file}: references.target names the node and input a reference chain replaces, as { node, input }`);
  }
  if (!isObject(parsed.graph[target.node])) {
    throw new PlanError(`${file}: references.target.node ${JSON.stringify(target.node)} is not a node in this graph (have: ${nodeIds(parsed.graph)})`);
  }
  if (!Object.hasOwn(parsed.graph[target.node].inputs, target.input)) {
    throw new PlanError(
      `${file}: references.target fills ${target.node}.${target.input}, and ${target.node} (${parsed.graph[target.node].class_type}) has no input ${target.input}`,
    );
  }
  const original = parsed.graph[target.node].inputs[target.input];
  if (!isLink(original)) {
    throw new PlanError(`${file}: references.target ${target.node}.${target.input} is not a link the reference chain can replace`);
  }
  if (!isObject(parsed.graph[original[0]])) {
    throw new PlanError(`${file}: references.target ${target.node}.${target.input} links node ${original[0]}, and there is no node ${original[0]} (have: ${nodeIds(parsed.graph)})`);
  }
  const load = raw.load;
  if (!isObject(load) || !isClassType(load.class_type) || !isClassType(load.input)) {
    throw new PlanError(`${file}: references.load names the node class that loads one reference and the input that takes its path, as { class_type, input }`);
  }
  const encode = raw.encode;
  if (!isObject(encode) || !isClassType(encode.class_type)) {
    throw new PlanError(`${file}: references.encode names the node class that encodes one reference, as { class_type, inputs? }`);
  }
  const encodeInputs = encode.inputs === undefined ? {} : encode.inputs;
  if (!isObject(encodeInputs)) {
    throw new PlanError(`${file}: references.encode.inputs has to be an object of the encode node's other inputs`);
  }
  if (Object.hasOwn(encodeInputs, 'pixels')) {
    throw new PlanError(`${file}: references.encode.inputs names pixels, and the builder supplies the link to each loaded reference there`);
  }
  for (const [input, value] of Object.entries(encodeInputs)) {
    if (isLink(value) && !isObject(parsed.graph[value[0]])) {
      throw new PlanError(`${file}: references.encode.inputs.${input} links node ${value[0]}, and there is no node ${value[0]} (have: ${nodeIds(parsed.graph)})`);
    }
  }
  const attach = raw.attach;
  if (!isObject(attach) || !isClassType(attach.class_type)) {
    throw new PlanError(`${file}: references.attach names the node class that chains one reference onto the conditioning, as { class_type }`);
  }
  return {
    limit,
    target: { node: target.node, input: target.input },
    load: { class_type: load.class_type, input: load.input },
    encode: { class_type: encode.class_type, inputs: encodeInputs },
    attach: { class_type: attach.class_type },
  };
}

/** The nodes under a name, for a refusal that lists what the file does have. */
function nodeIds(graph) {
  return Object.keys(graph).join(', ');
}

function targetsOf(file, key, entry) {
  const list = Array.isArray(entry) ? entry : [entry];
  if (list.length === 0) {
    throw new PlanError(`${file}: declare.${key} names no node, so the value has nowhere to go`);
  }
  return list.map((target) => {
    const { node, input } = isObject(target) ? target : {};
    if (typeof node !== 'string' || node === '') {
      throw new PlanError(`${file}: declare.${key} needs a node id, and this is ${JSON.stringify(target ?? null)}`);
    }
    if (typeof input !== 'string' || input === '') {
      throw new PlanError(`${file}: declare.${key} needs the input of ${node} to fill, and this is ${JSON.stringify(target ?? null)}`);
    }
    return { node, input };
  });
}

/**
 * Validate a parsed graph file and normalize what it claims. Every refusal names the node or the
 * placeholder, because both are things a person can open the file and change.
 */
export function parseGraph(parsed, { file = 'graph' } = {}) {
  if (!isObject(parsed)) throw new PlanError(`${file}: a graph file holds one JSON object`);

  if (parsed.version !== GRAPH_VERSION) {
    throw new PlanError(
      `${file}: version ${JSON.stringify(parsed.version ?? null)} is not ${GRAPH_VERSION}` +
        ' - a graph file this build does not know is not one it should render',
    );
  }

  if (typeof parsed.family !== 'string' || !FAMILY.test(parsed.family)) {
    throw new PlanError(`${file}: family has to be a name like "flux2", and this is ${JSON.stringify(parsed.family ?? null)}`);
  }

  if (!isObject(parsed.graph) || Object.keys(parsed.graph).length === 0) {
    throw new PlanError(`${file}: graph holds no nodes, so there is nothing to submit`);
  }
  for (const [id, node] of Object.entries(parsed.graph)) {
    if (!isObject(node)) throw new PlanError(`${file}: node ${id} is not an object with class_type and inputs`);
    if (typeof node.class_type !== 'string' || node.class_type === '') {
      throw new PlanError(`${file}: node ${id} has no class_type - that string is the node the engine is asked to run`);
    }
    if (!isObject(node.inputs)) {
      throw new PlanError(`${file}: node ${id} (${node.class_type}) has no inputs object, and a node with no inputs still has one`);
    }
  }

  const classes = new Set(Object.values(parsed.graph).map((node) => node.class_type));
  const requires = parsed.requires ?? [];
  if (!Array.isArray(requires)) throw new PlanError(`${file}: requires holds the class_type names the family needs, as a list`);
  for (const name of requires) {
    if (typeof name !== 'string' || name === '') {
      throw new PlanError(`${file}: requires holds ${JSON.stringify(name ?? null)}, and each entry is a class_type name`);
    }
    if (!classes.has(name)) {
      throw new PlanError(
        `${file}: requires ${name}, and no node in this graph is a ${name}` +
          ' - the family cannot render without it, and this is checked before the engine is asked',
      );
    }
  }

  const declare = parsed.declare ?? {};
  if (!isObject(declare)) {
    throw new PlanError(`${file}: declare maps a placeholder to the node that holds it, and this is not an object`);
  }
  const targets = {};
  for (const [key, entry] of Object.entries(declare)) {
    if (!NAME.test(key)) {
      throw new PlanError(`${file}: declare.${JSON.stringify(key)} is not a placeholder name - letters, digits and _, and nothing else`);
    }
    targets[key] = targetsOf(file, key, entry).map(({ node, input }) => {
      if (!isObject(parsed.graph[node])) {
        throw new PlanError(`${file}: declare.${key} fills ${node}.${input}, and there is no node ${node} (have: ${nodeIds(parsed.graph)})`);
      }
      if (!Object.hasOwn(parsed.graph[node].inputs, input)) {
        throw new PlanError(
          `${file}: declare.${key} fills ${node}.${input}, and ${node} (${parsed.graph[node].class_type}) has no input ${input}`,
        );
      }
      return { node, input };
    });
  }

  return {
    version: GRAPH_VERSION,
    family: parsed.family,
    requires: [...requires],
    declare: targets,
    references: referencesSpec(parsed, { file }),
    graph: parsed.graph,
    file,
  };
}

/** Read one graph file. `where` names who asked, so a missing file says which verb wanted it. */
export function loadGraph(file, { where = file } = {}) {
  if (!existsSync(file)) throw new PlanError(`${where}: there is no graph file at ${file}`);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new PlanError(`${where}: cannot read ${file}: ${error.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new PlanError(`${file} is not JSON: ${error.message}`);
  }
  return parseGraph(parsed, { file });
}

/** Graph names in a project, sorted. A project without the directory has none. */
export function listGraphs(root = process.cwd()) {
  const dir = graphsDir(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((entry) => entry.toLowerCase().endsWith('.json'))
    .map((entry) => entry.slice(0, -'.json'.length))
    .sort();
}

/**
 * The graph a profile names: `graph: "flux2"` is `graphs/flux2.json`. Same contract as a profile's
 * name - the file's stem is the name, and a file that calls itself something else is a plan error
 * rather than a rename, since both names are then in circulation.
 */
export function graphFor(root = process.cwd(), profile = {}) {
  const name = profile.graph;
  if (typeof name !== 'string' || !FAMILY.test(name)) {
    throw new PlanError(
      `profile ${profile.name ?? '(unnamed)'}: names no graph` + ' - add "graph": "flux2" so a render knows which file to fill',
    );
  }
  const file = path.join(graphsDir(root), `${name}.json`);
  if (!existsSync(file)) {
    const known = listGraphs(root);
    const hint = known.length === 0 ? 'none in this project' : known.join(', ');
    throw new PlanError(`no graph ${JSON.stringify(name)} (have: ${hint})`);
  }
  const loaded = loadGraph(file, { where: `profile ${profile.name ?? '(unnamed)'}` });
  if (loaded.family !== name) {
    throw new PlanError(
      `graph ${name}: this file is ${name}.json but it calls itself ${JSON.stringify(loaded.family)}` +
        " - the name is the file's, so two graphs cannot share one",
    );
  }
  return loaded;
}

/**
 * The loaded graph with the step's values in it. Required, not optional, per placeholder: an input
 * declared and left unfilled is the file's own literal arriving in a render, and the run that does
 * it looks exactly like a run that meant it.
 *
 * `partial` is the duck engine's exception and only its: that client reads the prompt and the two
 * dimensions from the filled graph and sends nothing else, so a declared key the pool cannot answer
 * is a value the request never carried and not a literal arriving in a render. The ComfyUI path keeps
 * the refusal, because every one of its declared keys is a node input.
 */
export function graph(loaded, values = {}, where = `graph ${loaded.family}`, { partial = false } = {}) {
  const out = structuredClone(loaded.graph);
  const declared = Object.keys(loaded.declare).sort();
  const { references, ...rest } = values;

  for (const key of Object.keys(rest)) {
    if (!Object.hasOwn(loaded.declare, key)) {
      throw new PlanError(
        `${where} supplies ${key}, and the graph declares no placeholder for it (declares: ${declared.join(', ') || 'nothing'})`,
      );
    }
  }

  for (const key of declared) {
    const value = rest[key];
    const [first] = loaded.declare[key];
    if (value === undefined || value === null) {
      if (partial) continue;
      throw new PlanError(
        `${where} has no ${key}, and the graph reads it at ${first.node}.${first.input}` +
          " - a placeholder nothing fills renders the file's own literal",
      );
    }
    for (const { node, input } of loaded.declare[key]) {
      const was = out[node].inputs[input];
      if (was !== null && typeof was !== 'object' && typeof was !== typeof value) {
        throw new PlanError(
          `${where}: ${key} is ${JSON.stringify(value)}, and ${node}.${input} holds a ${typeof was}` +
            " - the graph's own value is the type",
        );
      }
      out[node].inputs[input] = value;
    }
  }

  if (references !== undefined && references !== null) {
    if (!Array.isArray(references)) {
      throw new PlanError(`${where}: references is ${JSON.stringify(references)}, and a reference list is an array of paths`);
    }
    if (references.length > 0) {
      if (loaded.references === null) {
        throw new PlanError(
          `${where} supplies references, and the graph declares no references block - a graph without reference support refuses reference images`,
        );
      }
      if (references.length > loaded.references.limit) {
        throw new PlanError(
          `${where}: ${references.length} reference images, and the graph takes at most ${loaded.references.limit}`,
        );
      }
      const spec = loaded.references;
      let link = out[spec.target.node].inputs[spec.target.input];
      references.forEach((reference, index) => {
        if (typeof reference !== 'string' || reference === '') {
          throw new PlanError(`${where}: reference ${index + 1} is ${JSON.stringify(reference)}, and a reference is a path`);
        }
        const n = index + 1;
        const ids = [
          `reference_load_${n}`,
          `reference_encode_${n}`,
          `reference_attach_${n}`,
        ];
        for (const id of ids) {
          if (Object.hasOwn(out, id)) {
            throw new PlanError(`${where}: reference node id ${id} is already in the graph - the builder cannot add a second node of one id`);
          }
        }
        const [loadId, encodeId, attachId] = ids;
        out[loadId] = { class_type: spec.load.class_type, inputs: { [spec.load.input]: reference } };
        out[encodeId] = {
          class_type: spec.encode.class_type,
          inputs: { ...structuredClone(spec.encode.inputs), pixels: [loadId, 0] },
        };
        out[attachId] = {
          class_type: spec.attach.class_type,
          inputs: { conditioning: [...link], latent: [encodeId, 0] },
        };
        link = [attachId, 0];
      });
      out[spec.target.node].inputs[spec.target.input] = link;
    }
  }

  return out;
}

/** A value as a node input reads it: bare when it is one word, JSON when it is not. */
function showValue(value) {
  if (typeof value === 'string') return /[\s,]/.test(value) ? JSON.stringify(value) : value;
  return JSON.stringify(value);
}

/**
 * Where one declared placeholder's value comes from, and what a reader can see of it here. A
 * template contributes the prompt its body fills per grid row; the step contributes the seed an
 * edition derives; the profile contributes every render key it
 * carries; and a placeholder none of them supplies is the refusal `run` would meet at its first
 * step, printed here so the graph is read before an image is paid for.
 */
function placeholderSource(profile, key) {
  if (key === 'prompt') return { source: 'template', value: 'the template body, filled per grid row' };
  if (key === 'negative') {
    return { source: 'template', value: "the template's negative: line, empty when the template has none" };
  }
  if (key === 'seed') return { source: 'step', value: 'derived per step from the template, grid and profile' };
  if (profile[key] !== undefined) return { source: 'profile', value: showValue(profile[key]) };
  return { source: 'missing', value: 'nothing supplies it, and run refuses at the first step' };
}

/**
 * What `run` will build from a profile: the graph's nodes with every placeholder the profile
 * answers filled in, and a table of every declared placeholder naming its source. Reads one
 * profile and one graph file, writes nothing, and needs no engine, no clock and no socket. The
 * graph's own literal inputs and links print as they stand, which is what a wrong weight name or
 * a placeholder nothing supplies is read against.
 */
export function graphReport(options = {}) {
  const { root = process.cwd(), profile: given = '' } = options;
  const config = readConfig(root);
  const name = String(given ?? '').trim() || String(config.defaultProfile ?? '').trim();
  if (name === '') throw new PlanError('graph needs a profile - name one: `calotype graph <profile>`');
  const profile = loadProfile(root, name, { provider: engineProvider(config) });
  const loaded = graphFor(root, profile);

  const keys = Object.keys(loaded.declare).sort();
  const nodes = Object.keys(loaded.graph);
  const lines = [];
  lines.push(
    `${'graph'.padEnd(8)}graphs/${loaded.family}.json for ${profile.name} - ${nodes.length} nodes, ${keys.length} placeholders`,
  );
  lines.push('');

  const sources = Object.fromEntries(keys.map((key) => [key, placeholderSource(profile, key)]));
  const keyWidth = Math.max('placeholder'.length, ...keys.map((key) => key.length));
  const sourceWidth = Math.max('source'.length, ...Object.values(sources).map((entry) => entry.source.length));
  lines.push(['placeholder'.padEnd(keyWidth), 'source'.padEnd(sourceWidth), 'value'].join('  '));
  for (const key of keys) {
    const { source, value } = sources[key];
    lines.push([key.padEnd(keyWidth), source.padEnd(sourceWidth), value].join('  ').trimEnd());
  }
  lines.push('');

  const at = new Map();
  for (const [key, targets] of Object.entries(loaded.declare)) {
    for (const { node, input } of targets) at.set(`${node}.${input}`, key);
  }
  const idWidth = Math.max('node'.length, ...nodes.map((id) => id.length));
  const classWidth = Math.max('class_type'.length, ...nodes.map((id) => loaded.graph[id].class_type.length));
  lines.push(['node'.padEnd(idWidth), 'class_type'.padEnd(classWidth), 'inputs'].join('  '));
  for (const id of nodes) {
    const node = loaded.graph[id];
    const inputs = Object.entries(node.inputs).map(([input, original]) => {
      const key = at.get(`${id}.${input}`);
      let value = original;
      if (key !== undefined) {
        value = sources[key].source === 'profile' ? profile[key] : `{{${key}}}`;
      }
      return `${input}=${showValue(value)}`;
    });
    lines.push([id.padEnd(idWidth), node.class_type.padEnd(classWidth), inputs.join(', ')].join('  ').trimEnd());
  }

  return { code: 0, lines };
}
