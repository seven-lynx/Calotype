# calotype user guide

calotype batch-renders local image models from prompt templates. One template plus a
variable grid becomes an edition of images, rendered in order, logged as it goes, and
reproducible from the log afterwards (package.json "description"; README.md:1-3).

## Table of contents

1. [What this tool is](#1-what-this-tool-is)
2. [Install and requirements](#2-install-and-requirements)
3. [Quick start](#3-quick-start)
4. [Concepts and data model](#4-concepts-and-data-model)
5. [Command reference (every verb, every flag)](#5-command-reference-every-verb-every-flag)
6. [Configuration and environment](#6-configuration-and-environment)
7. [Input and output formats](#7-input-and-output-formats)
8. [Typical workflows and recipes](#8-typical-workflows-and-recipes)
9. [Errors and troubleshooting](#9-errors-and-troubleshooting)
10. [Limits, guarantees and caveats](#10-limits-guarantees-and-caveats)
11. [For skill authors](#11-for-skill-authors)
12. [Proof appendix](#12-proof-appendix)

## 1. What this tool is

calotype renders a reproducible batch of images from a prompt family. You write one
template and a small table of variables; calotype expands the grid, renders each image in
order, and logs everything, so the same grid renders the same edition later.

It is named for Talbot's negative-positive process: the template is the negative, each
image is a print, and a run is an edition (README.md). Three design bets (README.md "Why
this and not a node graph"):

- a prompt is a file, not a widget;
- the log is the record;
- a seed is derived, not rolled (`sha256(template + resolved vars + profile hash)`,
  src/seed.js:72-83).

Rendering goes through a local engine service on loopback. ComfyUI is the default; a project can
instead select the Duck AI API server (`engine.provider: "duck"` or the shorthand `"engine": "duck"`
in `calotype.json`), which talks to the OpenAI-compatible `POST /v1/images/generations` route at
`duck.url` (default `http://127.0.0.1:4141`) with `duck.model` (default `gpt-4o-mini`) and decodes a
JPEG answer once into a PNG under `runs/<stamp>/images/`, recording in the sidecar that the PNG came
from a JPEG (src/engine/choose.js; src/engine/duck.js; src/jpeg.js).

Who it is for: someone with a local GPU and ComfyUI who wants a reproducible batch of
images from a prompt family, without a node graph editor.

What it is not:

- It does not bundle, link, or manage ComfyUI. The engine is a service it talks to over
  HTTP on 127.0.0.1:8188, never vendored (README.md "Install"; docs/install.md:2-4).
- It does not generate images through Ollama. Ollama is an optional sidecar for prompt
  expansion (`expand`) and vision review (`critic`) only (README.md "The one thing to
  know about Ollama"; src/ollama.js:1-9, src/expand.js:19).
- It is not a GUI. It is a CLI whose artifacts (the log and run.csv) are the record.

License: MIT (package.json "license"; LICENSE). Model weights carry their own licenses;
`doctor` prints the selected profile's license each run (README.md "License").

Repository: https://github.com/seven-lynx/calotype

Current version: 0.1.0 (package.json "version"; `node src/cli.js --version` -> `0.1.0`).

## 2. Install and requirements

- OS and runtime: Node 22 or newer. Nothing else to install for the CLI itself
  (package.json "engines": `"node": ">=22"`; README.md "Install").
- Runtime dependencies: none. The only package is the devDependency `fast-check`
  (package.json). Rendering needs an engine on the machine; ComfyUI is not a dependency
  and is never vendored (README.md "Install").
- Install:

  ```
  npm install --global .
  ```

  The bin name is `calotype`, entry `src/cli.js` (package.json "bin").

- Engine and weights (manual, documented in docs/install.md): ComfyUI Portable NVIDIA,
  moved to master 0.47.0 for the FLUX.2 nodes; three weight files recorded in the
  profile; Ollama optional. The optional duck-ai-api engine is a loopback HTTP service
  selected in `calotype.json` with no weights of its own (docs/install.md).

Check the install works:

```
calotype --version   -> 0.1.0
calotype doctor      -> a report of what is present and what is missing
```

Observed on this machine (2026-12-21, read-only, no project on disk), running the
unpublished CLI through Node:

```
$ node src/cli.js --version
0.1.0
$ node src/cli.js doctor
warn project    no calotype.json - run `calotype init`
FAIL profile    no profile "klein-4b-fp8" (have: none in this project)
ok   engine.url http://127.0.0.1:8188
skip engine     not probed (pass --live)
skip ollama     not probed (pass --live)
ok   disk       181.8 GiB free

summary  2 ok, 1 warn, 1 FAIL, 2 skip
```

Exit code 3 (a FAIL whose scope is plan).

## 3. Quick start

The smallest end-to-end flow (README.md "Quickstart"):

```
calotype init          # calotype.json, a profile, a template, a vars grid
calotype doctor        # what is missing, offline
calotype doctor --live # the same, with the engine and Ollama probed
calotype run           # render the edition, one image at a time
```

Real output for the same four commands is the whole of docs/guide.md (a run on one
machine, 2026-12-03, scratch dir `%TEMP%\calotype-live-03`, on a `vars/example.csv`
extended from the shipped two rows to six). A fresh `calotype plan` prices the two shipped
rows. The `plan` step from that run:

```
plan    templates/smoke.md x vars/example.csv at klein-4b-fp8 - 1024x1024, 4 steps, 6 rows

step  seed              file
0001  752788257012442   0001__a-matte-black-coffee-tumbler__s752788257012442.png
0002  2303586621784840  0002__a-cream-knit-sweater__s2303586621784840.png
...
images  6
minutes unknown - the profile does not say expect.secPerImage
disk    24.0 MiB - 6 images at 4 bytes per pixel of 1024x1024: the raw size, not a measurement
```

Then `run --limit 4` renders the first four, and `resume` completes the remaining two.
`run.csv`, `export --out editions/smoke`, and `verify` close the loop (docs/guide.md
sections 4-5).

## 4. Concepts and data model

Terms, one line each:

- template: `templates/*.md`, a prompt family. Flat frontmatter (`profile:`, `count:`)
  plus a body with `{{placeholders}}` (src/template.js).
- vars grid: `vars/*.csv`, the table the template expands over. A header row of columns;
  the first column is the row name (src/vars.js).
- profile: `profiles/*.json`, everything a render needs except the prompt: model files,
  width, height, steps, license or the hosted service's `terms`, expected VRAM
  (src/profiles.js:1-14).
- graph: `graphs/*.json`, the API-format ComfyUI node chain, with `requires` and
  `declare` lists. A profile names one via `graph:` (src/graph.js).
- seed: a 52-bit integer derived from `sha256(template + resolved vars + profile hash)`,
  never rolled (src/seed.js:72-83).
- run: one edition attempt, a directory `runs/<stamp>/` named for the millisecond it
  started, UTC ISO (src/paths.js:154-157).
- events.jsonl: the log, the record. One JSON object per line, appended, never edited
  (src/journal.js:1-3).
- sidecar: the `.json` beside each PNG holding the prompt, vars, seed, bytes, sha256,
  width and height (src/shots.js:1-7).
- run.csv: the log folded to a spreadsheet, derived and rewritten whole
  (src/evidence.js:1-5).
- critic.md: what a vision model wrote about the images the log calls done, derived
  (src/evidence.js "critic is that same fold").
- `.pause` sentinel: a file in the run's own directory that stops a render from outside
  the process, since a sibling process cannot signal a render on Windows
  (src/control.js:1-5).

Where state lives (src/paths.js:11-31):

```
authored by a person          derived (safe to delete)
---------------------         -------------------------------
calotype.json                 prompts/         (expand writes a draft)
profiles/                     runs/<stamp>/    (run.json, events.jsonl,
templates/                                      images/, run.csv, critic.md)
vars/
graphs/
```

Status is folded from the log and never stored (src/state.js:1-6).

Reset or clean: delete `runs/` (a run is an artifact). `init` is idempotent and never
overwrites an existing file without `--force` (src/init.js:1-9). There is no uninstall
verb; remove the package with `npm uninstall --global calotype`.

## 5. Command reference (every verb, every flag)

The surface is one table in `src/cli.js` USAGE (src/cli.js:40-123), the same text
`calotype help` prints. Per-verb grammar is `src/args.js` VERB_FLAGS (src/args.js:76-154).
A verb appears only once it works; `eject --live` is refused because the flag belongs to
`doctor`.

Global flags, every verb: `--help`/`-h` (the help text), `--version`/`-v` (the version
only). A boolean flag takes `=true|false|1|0`; any other word is a plan error naming the
flag (`own`, src/args.js:192, coerceBoolean). Flags a verb does not declare are refused by name
with a nearest-flag hint (src/args.js:unknownFlag).

Verbs:

- `init [--force] [--prompt-csv]` - writes calotype.json, profiles/klein-4b-fp8.json,
  templates/smoke.md, vars/example.csv, graphs/flux2.json, the four dirs, and appends
  `runs/` to .gitignore. `--prompt-csv` writes templates/prompt.md (`{{prompt}}`) and
  vars/prompts.csv (`variant,prompt`) instead of the product-by-surface pair. Idempotent;
  `--force` overwrites. Exit 0. No socket, no engine
  (src/init.js; docs/cli.md "init").
- `doctor [--live] [--profile NAME] [--all-profiles] [--fix] [--json] [--accept-license]` -
  one line per check: project, profile, duck.inert (when a duck profile sets model or steps),
  license, terms (when recorded), weights, engine.url, engine, vram, ollama,
  disk. `terms { text, url }` is printed beside the licence, because a
  hosted service's terms are not a weight licence and get no licence value of their own.
  `--live` probes engine and Ollama over HTTP (without it, no socket); with
  `engine.provider: "duck"` the probe is `GET /health` at `duck.url` and the engine line
  carries the duck-ai-api version. `--profile` overrides defaultProfile. `--all-profiles`
  checks every profile `profiles/` holds, one block each, exiting with the worst code;
  `--profile` with `--all-profiles` exits 3. `--fix` creates missing project directories and
  rewrites any checked profile whose `files` disagree with its model/encoder/vae names,
  printing a `fix` line per repair. `--json` prints one `{version, code, summary, reports,
  fixes}` document instead of the tables. `--accept-license` prints the license line as `ok`
  for terms already read on this call. Exit 0 nothing missing, 2 environment (engine down,
  card too small, less than 5 GiB free), 3 plan (no profile, unparseable JSON, missing
  weight, forbidden license). Reads, never writes except `--fix` (src/doctor.js; docs/cli.md
  "doctor").
- `graph [PROFILE]` - what `run` will build from a profile: the `graph` header, a
  `placeholder` table naming each declared placeholder's source (`profile`, `template`,
  `step` or `missing`) and the profile's value where it has one, and a `node` table of every
  node's class_type and inputs with the profile's values filled in and the rest left as
  `{{placeholder}}`. `PROFILE` defaults to `defaultProfile`. No engine, no socket, no clock;
  writes nothing. Exit 0, or 3 for a profile or graph that cannot be loaded
  (src/graph.js graphReport; docs/cli.md "graph").
- `plan [--template NAME] [--vars NAME] [--select NAME[,NAME]] [--from NAME] [--accept-license]` - prices the
  edition: seeds, file names, images/minutes/disk. No engine, no socket, no clock.
  `--template`/`--vars` take a stem (with or without extension); with no flag the project must
  hold exactly one of each; a path is refused. Repeating `--template`/`--vars` pairs prices
  one edition of pairs with one flat step list. `--select` prices only the named rows and
  `--from` starts at its row inclusive; the row is found from the top of the full grid, not
  from the selection, and the two intersect. `--accept-license` prices a profile whose
  licence the table does not allow. Exit 0 or 3 (src/plan.js; docs/cli.md "plan").
- `expand [--template NAME] [--vars NAME] [--select NAME[,NAME]] [--from NAME] [--out FILE]` -
  one Ollama chat call per selected row, writes `prompts/<template>--<vars>.md` (default) or
  `--out`. Model is `ollama.textModel` (default qwen3:8b). Exit 0, 2 (sidecar
  down/5xx/empty), 3 (src/expand.js; docs/cli.md "expand").
- `critic [--run STAMP] [--limit N] [--skip N[,N]] [--logo]` - one vision call per image the
  log calls done, prints `read  n/N  <name>` as each answer lands, writes
  `runs/<stamp>/critic.md`. `--limit N` reviews a prefix of the edition and `--skip N[,N]`
  leaves ordinals out, both over the edition's ordinals; a selection that leaves no done
  image exits 3. Model `ollama.visionModel` (default qwen3-vl:8b). Exit 0, 2, 3; a run with
  no done step prints `skip` and exits 0 (src/evidence.js reviewEdition).
- `run [--template NAME] [--vars NAME] [--select NAME[,NAME]] [--from NAME] [--limit N] [--max-minutes N] [--skip N[,N]] [--dry-run] [--accept-license]` -
  renders the edition one image at a time. Repeating `--template`/`--vars` pairs renders one
  edition of pairs under one stamp and one journal. `--select` renders only the named rows and
  `--from` starts at its row inclusive from the top of the full grid; the selection is
  recorded in `run.json` so `resume` finishes the same rows. `--limit N` a prefix of the
  selected edition (whole number 1 up); `--max-minutes N` stops at the first image boundary
  past the budget (whole minutes 1 up); `--skip N[,N]` records ordinals as decided-against
  (comma list). `--dry-run` prints the preflight lines and stops before the first image,
  writing nothing. `--accept-license` records the licence terms as read (`license.ack`) and
  lets a refused licence through. With the duck engine selected, each step's `b64_json` or URL
  result is written as `<step-stem>.png`; a JPEG is decoded once and its sidecar says
  `derived: { source: "jpeg", output: "png" }`, and a JPEG this build cannot decode is kept as
  `<step-stem>.jpg` with the reason recorded. Exit 0 (finished
  or paused), 1 (a step failed), 2 (engine absent, asked before the dir is created), 3 (plan),
  4 (aborted or out of budget) (src/run.js; src/engine/duck.js; docs/cli.md "run").
- `resume [--run STAMP] [--accept-license]` - finishes the steps a run's log does not call
  done, at the seeds the manifest recorded, re-reading template/grid/profile/graph and
  refusing if any of the four hashes moved. `--accept-license` answers a licence the log does
  not yet name; a run started with the flag carries its acceptance in the fold. Exit
  0/1/2/3/4 (src/run.js resume; docs/cli.md "resume").
- `note [--run STAMP] TEXT` - appends one `run.note` to a run's log and prints it; `status`
  shows each note under the counts. Append-only, so it works after `run.end`. Exit 0, 3
  (empty sentence or stamp not found), 2 (runs/ unreadable) (src/note.js).
- `status [--run STAMP] [--json]` - the fold of a run's log. `--json` emits a document
  with its own `version`. Exit 0, 3 (stamp not found), 2 (runs/ unreadable). Reads one
  file, no config/engine/clock (src/status.js).
- `run.csv [--run STAMP]` - the fold as a spreadsheet beside the log,
  `runs/<stamp>/run.csv`, columns step,name,seed,status,image,sidecar. Always exit 0
  (src/evidence.js runCsv; CSV_COLUMNS src/evidence.js:97).
- `export --out DIR [--run STAMP]` - copies the images the log calls done plus their
  sidecars, flat into an empty DIR. `--out` required; target refused if not empty or a
  file. Exit 0, 3, 2 (src/evidence.js exportEdition).
- `verify [--run STAMP] [--logo]` - re-hashes each done image against its sidecar and the log
  digest, and opens the PNG. `--logo` also reads each image against the logo checklist. Exit
  0 all agree, 1 any FAIL, 3 stamp not found, 2 unreadable. Writes nothing
  (src/evidence.js verifyEdition).
- `matte [--run STAMP] --key '#RRGGBB' [--tolerance N]` - keys the images the log calls
  done to alpha, writing `runs/<stamp>/images/<stem>.rgba.png` and `<stem>.matte.json`
  (version, key, tolerance, step, stem, pixelsKeyed, pixelsLeftOver, bytes, sha256)
  beside each sidecar; the original PNG, sidecar and log are never rewritten. Tolerance
  is the greatest per-channel difference from the key, 0..255, default 0. Exit 0
  (including a codec skip), 3 for a missing or malformed key, a tolerance outside
  0..255, no run or nothing done, or 2 when a file cannot be read (src/matte.js
  matteEdition; docs/cli.md "matte").
- `contact [--run STAMP] [--size N]` - draws the done images as one thumbnail grid,
  `runs/<stamp>/contact.png`, with each four-digit step ordinal burned into its cell, and
  writes `runs/<stamp>/contact.md` naming the profile, template, grid, size, columns and
  step order. `--size` is the thumbnail edge, 32..512, default 160. Exit 0 (including
  codec skips), 3 for no run, an unknown stamp, nothing done, a missing or malformed
  manifest naming no profile, a bad `--size`, or a done step whose image or sidecar is
  gone, or 2 when a file cannot be read (src/contact.js contactSheet; docs/cli.md
  "contact").
- `assets [--run STAMP] [--slot NAME] [--key '#RRGGBB'] [--tolerance N] [--into DIR]` - crops every done image to
  one project slot's aspect from its center, resamples it to the slot's exact pixels, and writes it
  under `runs/<stamp>/assets/<slot>/` with the render's own stem, plus `assets.json` recording the
  step, the source and written files, both hashes, the crop and whether it was scaled `same`, `down`
  or `up`. `--slot` is `emblem` (1024x1024, the default), `icon-512`, `icon-192`, `tray-32`, `banner`
  (1024x576) or `card` (1200x630); any other name is a plan error listing the six. `--key` makes that
  color transparent before the crop - the alpha is resampled with the color, so an icon or badge keeps
  its soft edges - and `--tolerance` is the greatest channel difference that still counts, 0..255,
  default 0; a tolerance with no key is a plan error. Exit 0 (including codec skips), 3 for an unknown
  slot, no run, an unknown stamp, nothing done, a bad key or tolerance, a done step whose image or
  sidecar is gone, or an `--into` folder that holds anything, is a file, or sits inside `runs/`, or 2
  when a file cannot be read. Writes `assets/<slot>/` under the run - or, with `--into DIR`, straight
  into that folder with each image's `file` the bare name and `into` recorded - and nothing else,
  never the source image, its sidecar or the log (src/assets.js assetsEdition; src/slots.js;
  src/frame.js coverFrame; src/key.js keyFrame; docs/cli.md "assets"). The art-asset recipe, with
  the project each slot comes from, is [docs/assets.md](assets.md).
- `eject [--wait MS]` - `/system_stats`, `POST /free`, then `/system_stats` every 250 ms
  for up to 2000 ms by default until free VRAM rises and holds or the window expires;
  prints the settled GiB reclaimed and the elapsed wait. `--wait` takes a whole number
  of milliseconds from 0 up. Exit 0, 3 for a bad `--wait`, or 2 for the engine.
  Writes nothing, opens no run (src/control.js eject; src/cli.js eject block).
- `help` / `--version` - the help table, ending with an about line that names the version,
  the MIT licence and the repository URL (`calotype 0.1.0 - MIT licence -
  https://github.com/seven-lynx/calotype`); the version line (src/cli.js:94-95).

Exit codes (src/cli.js:119-120; docs/cli.md table):

| Code | Means | Whose problem |
|---|---|---|
| 0 | done, nothing missing, or the run finished (a pause also exits 0) | nobody |
| 1 | a check found something: a step failed, or verify found a digest mismatch | project or engine |
| 2 | the environment: no engine, no disk, no permission | the machine |
| 3 | the plan: a file, a flag or a license is wrong | the project |
| 4 | a stop: budget ran out or the run was aborted; a resume finishes the log | nobody |

stdout vs stderr: verbs print reports to stdout; an uncaught error prints
`FAIL  <message>` (plus stack for a bug) to stderr and maps PlanError->3,
EnvironmentError->2, else->1 (src/cli.js:438-444). An unknown verb prints
`not a verb: <word>` to stderr, exit 2 (src/cli.js:446-448). Verified:
`node src/cli.js bogus` -> `not a verb: bogus`, exit 2.

## 6. Configuration and environment

- Environment variable: `CALOTYPE_ROOT` - the directory to operate on (default: the
  working directory). Read once in `main` (src/cli.js:152, root default on :155).
- Config file: `calotype.json` (committed), a JSON object merged one level deep over the
  defaults (src/config.js:mergeConfig). Defaults (src/config.js:13-22):
  - `engine.provider comfyui` (or `duck`; `"engine": "duck"` is shorthand)
  - `engine.url http://127.0.0.1:8188`
  - `engine.home ''`
  - `duck.url http://127.0.0.1:4141`
  - `duck.model gpt-4o-mini`
  - `ollama.url http://127.0.0.1:11434`
  - `ollama.textModel qwen3:8b`
  - `ollama.visionModel qwen3-vl:8b`
  - `defaultProfile klein-4b-fp8`
  - `maxCells 500` (the grid-size guardrail)
- Project files: `profiles/*.json`, `templates/*.md`, `vars/*.csv`, `graphs/*.json`,
  `prompts/*.md`. Precedence: a template's `profile:` overrides `defaultProfile`
  (src/plan.js:profileName line); a `--profile` flag overrides the default for doctor.
- Gitignored / local-only (.gitignore): `node_modules/`, `runs/`, `models/`,
  `*.safetensors`, `*.gguf`, `*.ckpt`, `*.tmp`. `init` appends `runs/` to a project's own
  .gitignore (src/init.js:ensureIgnore).

## 7. Input and output formats

- Template: first line `---`, flat `key: value` frontmatter between two `---` fences (no
  nesting, no lists, no quotes), then a body with `{{name}}` placeholders
  (src/template.js:parseFrontmatter). Real example written by init (src/init.js TEMPLATE):
  `profile: klein-4b-fp8`, `count: 1`,
  body `{{product}} on {{surface}}, soft window light, 35mm film, no text overlays`.
- Vars CSV: header row then one row per entry, RFC-4180 subset (quote wraps a whole
  field, no embedded newline, every row fills every column). First column is the row name
  (src/vars.js). init writes `product,surface` with two rows (src/init.js VARS).
- Profile JSON: required keys `model,width,height,steps,license` (src/profiles.js:34 REQUIRED);
  render keys `model,textEncoder,vae,width,height,steps,cfg,sampler,scheduler,loras,
  seedPolicy` (src/profiles.js:29-41). Licenses: apache-2.0, openrail++-m, kommunity-1.0,
  non-commercial (src/profiles.js:67-75).
- events.jsonl: one JSON object per line, stamped `{"v":1,"ts":"<local ISO>","seq":N,
  "type":"..."}` (src/journal.js:19 EVENT_VERSION, :append). Real line from docs/guide.md
  section 6:

  ```
  {"v":1,"ts":"2026-12-03T18:25:25.493-05:00","seq":4,"type":"step.done","step":1,"seed":752788257012442,"ms":52999,"image":"0001__a-matte-black-coffee-tumbler__s752788257012442.png","sha256":"5ce3b2073950..."}
  ```

- run.json manifest: `version` 1 (`RUN_JSON_VERSION`, src/run.js:50), with template/vars hashes, profile
  hash+license, graph hash, engine version, weight files, counts, startedAt/endedAt.
- Sidecar `.json`: `version` 1 (`SIDECAR_VERSION`, src/shots.js:44), plus the record (negative, template,
  profile, profileHash, graph, width, height, name, step, seed, prompt, vars) and the
  byte-derived `bytes` and `sha256` (src/shots.js:sidecarOf).
- Image name: `NNNN__slug__sSS` - ordinal, row slug, seed; slug is lowercase letters,
  digits and single hyphens, stem capped at 60 chars (src/naming.js:24 MAX_NAME, :57 slugOf).
  The duck engine's own ref name is `duck-<promptId>.png`; a JPEG answer is converted before it is
  named, and one this build refuses keeps `duck-<promptId>.jpg` (src/engine/duck.js,
  src/jpeg.js). The written file keeps the step stem and takes `.png`, or `.jpg` only for a JPEG
  that could not be decoded.
- run.csv columns: `step,name,seed,status,image,sidecar` (`CSV_COLUMNS`, src/evidence.js:97).

## 8. Typical workflows and recipes

First use:

```
calotype init
calotype doctor
calotype doctor --live
# set engine.home and the three weight names in the profile (docs/install.md)
calotype plan
calotype run --limit 4
calotype resume
```

Daily loop:

```
plan              # price the edition
run --limit 4     # try a prefix
status            # see the fold
resume            # finish the rest
run.csv           # a spreadsheet beside the log
export --out DIR  # hand off the done images and sidecars
verify            # confirm the bytes on disk match the record
```

Recovery: one Ctrl-C during `run`/`resume` finishes the image in flight and pauses (log
`run.pause`, exit 0); a second Ctrl-C aborts (`run.abort`, exit 4); a `.pause` file in the
run's directory stops from outside the process; `--max-minutes` stops at an image
boundary. All of these are finished by `calotype resume` (docs/cli.md "run"/"resume";
src/control.js).

Automation: `status --json` for scripts; `run.csv` for spreadsheets; the exit codes
0/1/2/3/4 are the contract with CI.

## 9. Errors and troubleshooting

The five codes decide who fixes it; docs/troubleshooting.md maps sentence -> cause ->
fix. Representative rows (verbatim sentences from that page):

- `--live=yes is not a boolean` -> a boolean takes =true|=false|=1|=0 -> write
  `--live` or `--live=false`.
- `--life is not a flag of doctor - did you mean --live?` -> slipped finger, nearest
  flag named -> use `doctor --live`.
- `no profile "heavy" (have: klein-4b-fp8)` -> name is the file stem -> create the
  profile or name a listed one.
- `unknown license "mit"` -> four licenses known -> one of apache-2.0, openrail++-m,
  kommunity-1.0, non-commercial.
- `asks for {{surface}}, and vars/example.csv names: product` -> a placeholder is a
  column -> add the column or fix the template.
- `engine unreachable at http://127.0.0.1:8188/system_stats: fetch failed` -> ComfyUI
  is not listening -> run `run_nvidia_gpu.bat`, then `doctor --live`.
- `engine answered 400 at /prompt: KSampler (node 3) - ...` -> the graph names a node
  this install lacks -> fix `graphs/<family>.json` or install it.
- `FAIL  0002  KSampler: ...` beside `counts 2 planned, 1 done, 1 failed` -> one image
  refused, the edition carried on -> read the reason, fix, `calotype resume`.
- `FAIL  ... sha256 1a2b... is not the 9f8e... its sidecar records` -> the PNG changed
  after the run -> find what rewrote it.
- `stop  paused on SIGINT after 2 of 6 images` -> resume finishes the rest.

Where evidence lives: the run's own `runs/<stamp>/events.jsonl` (the record), `run.json`
(the inputs), the sidecar beside each image, and `run.csv`/`critic.md` derived from them.

## 10. Limits, guarantees and caveats

- Deterministic: seeds are derived, so the same grid renders the same edition byte for
  byte (docs/compat.md section 3: two editions measured with identical six sha256 values).
  `plan` printed twice prints the same bytes; `status`/`run.csv` never consult the
  filesystem or clock, only the log.
- Side effects are narrow. Writers: `init` (project files), `expand` (a page under
  prompts/ or --out), `run`/`resume` (runs/<stamp>/), `export` (--out), `run.csv`
  (run.csv), `critic` (critic.md), `matte` (runs/<stamp>/images/), `contact`
  (runs/<stamp>/contact.png and contact.md). `doctor`, `plan`, `graph`,
  `status`, `verify`, `help`,
  `--version` write nothing; `verify` and `eject` write nothing at all (docs/cli.md "Four
  things hold for every verb").
- Every file write is atomic (write-beside, fsync, rename, src/fsx.js), so a kill leaves
  either the whole file or none; the sidecar lands before its image, so a reader always
  finds the sentence beside the picture (src/shots.js:writeShot).
- Known limits (docs/compat.md section 4): measured on one engine (ComfyUI 0.47.0), one
  card (RTX 3060 Ti), one profile (klein-4b-fp8); Windows only for those numbers (CI runs
  against a fake engine); `expand` and `critic` have met Ollama 0.40.19 on 2026-12-22 with
  `qwen3:8b` and `qwen3-vl:8b` (one 33-word row in 90.8 s and a two-image review in
  150.6 s), while another model's answer shape and a call longer than the 120 s deadline
  remain unmeasured; `eject` polls for at most its settle window (2000 ms by default), so
  a slower unload or a worker that never acts reads 0.0 after the wait (docs/compat.md;
  src/control.js).
- No uninstall or cleanup verb beyond deleting `runs/`; `init` never overwrites without
  `--force`. The package itself is removed with `npm uninstall --global calotype`.

## 11. For skill authors

Verbs an agent calls: `init`, `doctor`/`doctor --live`, `graph [PROFILE]`, `plan`, `expand`,
`critic`, `run`, `resume`, `note [--run STAMP] TEXT`, `status [--json]`, `run.csv`, `export --out DIR`, `verify`, `matte`,
`contact`, `eject`, `help`,
`--version`. Every verb is driven through `main(argv, streams, root, deps)` with injected
engine/fetch/clock/signals, so the suite drives each without a port or a GPU
(src/cli.js:5-7).

What an agent must never do:

- Never edit `events.jsonl` by hand, or rewrite a line already on disk: it is appended,
  the record (src/journal.js:1-3). Status is folded, never stored.
- Never commit `runs/` (gitignored; an artifact, not source).
- Never commit weights (`*.safetensors`, `*.gguf`, `*.ckpt` are gitignored).
- Never name a template/vars/profile/graph by path; flags take stems, and `..` is refused
  (src/plan.js:stemOf; src/status.js:chooseStamp).
- Never pass a boolean a non-boolean word: `--live=yes` is a plan error (src/args.js
  coerceBoolean), not a skipped probe.

Gates: `doctor` is the pre-run gate (exit 0/2/3); `verify` is the post-run gate (exit 1
on any disagreement); a step's `Verify:` is local and offline on the machine the session
runs on, and the CI OS matrix (`.github/workflows/test.yml`: ubuntu, windows and macos at
Node 22 and 24) is an explicit post-landing second reader, not a step gate; a step's
`Verify:` must be able to fail; the run directory is
created only after the engine answers `stats` (src/run.js: "The engine is read before
anything lands on disk"), so a run that cannot happen leaves nothing behind. Source of
truth: `events.jsonl` (the log), and the seeds/hashes `run.json` records.

## 12. Proof appendix

| Assertion | Evidence |
|---|---|
| version 0.1.0 | package.json "version"; `node src/cli.js --version` -> `0.1.0` |
| Node floor >=22 | package.json "engines": "node": ">=22" |
| MIT license | package.json "license"; LICENSE |
| no runtime deps | package.json has only devDependencies fast-check |
| bin calotype -> src/cli.js | package.json "bin" |
| default engine url 127.0.0.1:8188, home '' | src/config.js:14 |
| ollama url 11434, textModel qwen3:8b, visionModel qwen3-vl:8b | src/config.js:16 |
| defaultProfile klein-4b-fp8 | src/config.js:17 |
| duck url 127.0.0.1:4141, model gpt-4o-mini | src/config.js:15; src/engine/choose.js DUCK_URL, DUCK_MODEL |
| duck accepts PNG or JPEG by magic bytes | src/engine/duck.js imageFormat |
| a JPEG answer is decoded once and written as PNG, `derived` on the sidecar | src/engine/duck.js pngFromJpeg; src/jpeg.js jpegDecode |
| boolean flags force/live/help/version/json/logo/accept-license/all-profiles/fix | src/args.js:69 |
| boolean words true,false,1,0 | src/args.js:157 |
| per-verb flag grammar | src/args.js:76 VERB_FLAGS; `own` at :172 |
| exit codes 0/1/2/3/4 | src/cli.js:152 main; docs/cli.md table |
| unknown verb -> stderr, exit 2 | `node src/cli.js bogus` -> `not a verb: bogus`, exit 2 |
| nearest-flag refusal | `node src/cli.js doctor --life` -> `--life is not a flag of doctor - did you mean --live?`, exit 3 |
| plan/status in a project-less dir exit 3 | `node src/cli.js plan` -> `FAIL  no template in templates/...`; `node src/cli.js status` -> `FAIL  no runs in runs/...` |
| run stamp UTC ISO, colon-free | src/paths.js:154-157 |
| seed = sha256(...) 52 bits | src/seed.js:39 SEED_BITS, :91-93 |
| profile required keys | src/profiles.js:34 REQUIRED |
| licenses and commercial terms | src/profiles.js:67-75 |
| run.json version 1 | src/run.js:50 RUN_JSON_VERSION |
| poll 500 ms, wait 30 min | src/run.js:60-61 |
| event version 1 | src/journal.js:19 |
| sidecar version 1 | src/shots.js:44 SIDECAR_VERSION |
| status --json report version 1 | src/status.js:27 |
| run.csv columns | src/evidence.js:97 CSV_COLUMNS |
| image name pattern, 60-char cap | src/naming.js:24 MAX_NAME, :57 slugOf |
| abort on second signal | src/control.js:34 ABORT_AFTER = 2 |
| engine HTTP timeout 8000 ms | src/engine/comfyui.js:202 |
| ollama HTTP timeout 120000 ms | src/ollama.js:37 |
| graph version 1 | src/graph.js:28 |
| gitignored runs/, weights, tmp | .gitignore |
| eject reads --wait MS (settle window, default 2000) | src/args.js VERB_FLAGS.eject; src/control.js waitOf |
| doctor/plan/status/verify write nothing | docs/cli.md "Four things hold"; src/evidence.js verifyEdition "Writes nothing" |
| seed reproducibility (byte-for-byte) | docs/compat.md section 3; docs/guide.md |
| quick-start output | docs/guide.md sections 1-5 (real run, 2026-12-03) |

Unverified or not independently re-measured in this guide (carried from the source
brief, which read the repo read-only on 2026-12-21):

- `expand` and `critic` have met Ollama 0.40.19 at `qwen3:8b` and `qwen3-vl:8b` on
  2026-12-22, but another model's answer shape and a call longer than the 120 s deadline
  are still unmeasured (docs/compat.md section 4).
- `eject`'s settle window is 2000 ms by default (`--wait MS`), so an unload slower than
  that is reported as the wait found it (docs/compat.md; src/control.js).
- The byte-for-byte determinism claim rests on docs/compat.md section 3 (two measured
  editions) plus docs/guide.md, not on a fresh render performed for this guide.

