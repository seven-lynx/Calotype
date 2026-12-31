# calotype

Batch render local image models from prompt templates. One template plus a variable grid
becomes an edition of images, rendered in order, logged as it goes, and reproducible from
the log afterwards.

Named for Talbot's negative-positive process: the template is the negative, each image is a
print, and a run is an edition of them.

![calotype social preview](docs/branding/social-card.png)

## Why this and not a node graph

- **A prompt is a file, not a widget.** `templates/outdoor-gear.md` with frontmatter and
  `{{placeholders}}` is diffable, reviewable and greppable.
- **The log is the record.** `runs/<stamp>/events.jsonl` is appended, never edited; status is
  folded from it. That is what makes `resume` possible after a crash and `run.csv` possible
  afterwards.
- **A seed is derived, not rolled.** `sha256(template + resolved vars + profile hash)` means
  the same edition renders the same way next month, on this machine, and a changed step count
  changes the seed with it.

## The one thing to know about Ollama

Ollama cannot generate images. It shipped text-to-image as a macOS-only experiment on
20 January 2026, removed it in v0.32.6 (4 August 2026), and never shipped it on Windows; the
Windows pull request was closed unmerged on 24 August 2026.

calotype drives **ComfyUI** for rendering by default. It can also render through a local
**Duck AI API** server (`engine.provider: "duck"` in `calotype.json`, `duck.url` default
`http://127.0.0.1:4141`, `duck.model` default `gpt-4o-mini`), which talks to the
OpenAI-compatible `POST /v1/images/generations` route and leaves existing ComfyUI profiles and
CLI flags unchanged. Ollama is the optional sidecar: expand a terse prompt into a full one, and
review a finished batch with a vision model. See
[the Ollama blog post](https://ollama.com/blog/image-generation) and
[PR #13806](https://github.com/ollama/ollama/pull/13806) for the timeline.

## Install

Node 22 or newer, and nothing else to install for the CLI itself.

```powershell
npm install --global .
```

Remove it with `npm uninstall --global calotype`. `node scripts/install-check.mjs` from a
checkout is the offline proof: it stages the shipped tree, archives it with the release
builder, unpacks that archive and packs the unpacked copy, installs the tarball into a
throwaway prefix without dev dependencies, runs `--version`, `init`, `doctor` and `plan` in
an empty project, then uninstalls and checks nothing is left. The archive is the tree a
download has, so `docs/cli.md`, `docs/guide.md`, `docs/install.md` and
`docs/troubleshooting.md` travel in it and the run refuses an archive that leaves one out.

A release cut from a tree that carries `.github/workflows/release.yml` attaches
`calotype-vX.Y.Z.zip` beside `SHA256SUMS.txt`, `THIRD_PARTY_NOTICES.md` and `LICENSE`. The v0.1.0
release predates that workflow and its release page carries the release notes only, so build from
the tag or a checkout. The builder and the checker are the same script, so what a download carries is
something you can settle yourself before unzipping: `node scripts/release-assets.mjs --out $env:TEMP\dist` builds
the four assets and `node scripts/release-assets.mjs --check --out $env:TEMP\dist` reads them back, printing
`ok 3 asset(s) match SHA256SUMS.txt` and `ok calotype-v0.1.0.zip entries match their crc`.
Verify a download before unzipping - `sha256sum -c SHA256SUMS.txt` on Linux or macOS,
`Get-FileHash calotype-vX.Y.Z.zip -Algorithm SHA256` in PowerShell - then run
`npm install --global .` from the unzipped directory.

Rendering needs an engine on the machine. ComfyUI is not bundled, is not a dependency, and is
never vendored: it is a service this tool talks to over HTTP on 127.0.0.1:8188. The optional
duck-ai-api server is likewise a service on loopback (default 127.0.0.1:4141), selected through
`calotype.json`.

## Quickstart

```powershell
calotype init          # calotype.json, a profile, a template, a vars grid
calotype doctor        # what is missing, offline
calotype doctor --live # the same, with the engine and Ollama probed
calotype run           # render the edition, one image at a time
```

`doctor` exits 0 when nothing is missing, 2 when the environment is broken (engine down,
GPU too small, disk full) and 3 when the plan is wrong (no profile, unparseable JSON, a
license that forbids commercial output).

[docs/guide.md](docs/guide.md) is that walk with the output each command printed: the same grid,
rendered on one machine, from `init` to `verify`.

## Screenshots

Terminal captures of the real CLI output on the demo project `scripts/screenshots.mjs` builds:
`help`, `plan`, `graph`, and `status`. [`docs/screenshots/README.md`](docs/screenshots/README.md)
says how they were captured; regenerate them with `node scripts/screenshots.mjs`, or prove
they are current with `node scripts/screenshots.mjs --check`.

`docs/screenshots/demo.svg` is an animated terminal walkthrough of the same project, looping over
`plan`, `graph`, `status` and `help`. Regenerate it with `node scripts/demo.mjs`, or prove it
is current with `node scripts/demo.mjs --check`.

![calotype terminal demo](docs/screenshots/demo.svg)

![calotype help](docs/screenshots/help.svg)

![calotype plan](docs/screenshots/plan.svg)

![calotype graph](docs/screenshots/graph.svg)

![calotype status](docs/screenshots/status.svg)

## Project layout

```
calotype.json          engine provider, engine url/home, duck url/model, ollama url, default profile
profiles/*.json        model files, size, steps, license, expected VRAM
templates/*.md         a prompt family, with frontmatter
vars/*.csv             the grid a template is expanded over
prompts/*.md           what expand wrote - one heading per grid row, and the longer sentence
runs/<stamp>/          run.json, events.jsonl, images/ - never committed, and run.csv once folded,
                       critic.md once a vision model has read the images back
```

## Docs

| File | For |
|---|---|
| [docs/guide.md](docs/guide.md) | one edition end to end: the command, then the output it printed, from `init` to `verify` |
| [docs/screenshots/README.md](docs/screenshots/README.md) | terminal captures of the real `help`, `plan`, `graph` and `status` output, and how to regenerate them |
| [docs/user-guide.md](docs/user-guide.md) | the full human guide: every verb and flag, the data model, workflows, troubleshooting, limits, and the proof appendix behind each claim |
| [docs/cli.md](docs/cli.md) | every verb: what it prints, what it writes, what it exits with, and the five exit codes |
| [docs/troubleshooting.md](docs/troubleshooting.md) | the sentence you were shown, the exit code that sent you there, and the fix |
| [docs/prompts.md](docs/prompts.md) | how to write the sentence: order, length, positive framing, text to render, and the sources it rests on |
| [docs/logo-example.md](docs/logo-example.md) | the logo recipe as two copyable files: a template, a four-row concept grid, and the edition read back |
| [docs/assets.md](docs/assets.md) | the art-asset recipe: the six slots the other projects vendor, a template, the `assets` commands and their output, and the limits |
| [docs/install.md](docs/install.md) | ComfyUI, the weights, the optional duck-ai-api engine, Ollama as a sidecar, and what eject looks like when it actually reclaims memory |
| [docs/compat.md](docs/compat.md) | the engine version, startup flags and per-image time this tree was measured against, and what that leaves untested |
| [docs/research.md](docs/research.md) | the evidence the design rests on: the Ollama timeline, the model and license matrix with sizes and VRAM, the ComfyUI routes, this machine, dated 2026-12-02 |
| [docs/launch.md](docs/launch.md) | the announcement draft, the launch checklist and first-days support coverage |
| [docs/branding/README.md](docs/branding/README.md) | the brand baseline: mark, wordmark lockup, palette, clear space, social card and canonical assets |
| [CHANGELOG.md](CHANGELOG.md) | one line per commit, under the heading its type names, and the version `--version` prints |
| [v0.1.0 release](https://github.com/seven-lynx/calotype/releases/tag/v0.1.0) | the first release notes, dated 2026-12-19 (the page predates the release workflow, so it carries no attached assets) |

## Status

![scripts](docs/badges/scripts.svg) ![cli](docs/badges/cli.svg)
![progress](docs/badges/progress.svg)

The images are rendered from `docs/platforms.json`, the module and CLI images carry the state each
entry declares, and the count is folded from the plan's segment pages; CI refuses a stale image, and
`test/badges.test.js` refuses a count the plan has outgrown.


Every verb `calotype help` lists works, and a verb appears there only once it does:

| Verb | Does |
|---|---|
| `init` | writes the config, one profile, one template, one grid and the graph the profile names |
| `doctor` | says what is missing before a run, offline; `--live` probes the configured engine (ComfyUI or duck /health) and Ollama too, `--json` prints the document, `--all-profiles` checks every profile and `--fix` repairs the known gaps |
| `graph` | prints the resolved graph a profile's render will submit: nodes, placeholders and their sources |
| `plan` | prices an edition from the template, the grid and the profile, opening no socket |
| `expand` | lengthens each grid row's sentence with Ollama, and writes the pages under `prompts/` |
| `critic` | reads the images the log calls done with a vision model, and writes `runs/<stamp>/critic.md` |
| `run` | renders the edition one image at a time, appending to the log as it goes |
| `resume` | finishes the steps a run's log does not call done, at the seeds it recorded |
| `note` | appends a sentence about a run to its log, and `status` prints it |
| `status` | prints the fold of a run's log, with `--json` for a script |
| `run.csv` | folds that log into `runs/<stamp>/run.csv`: one row per planned step |
| `export` | copies the images the log calls done, with their records, into an empty `--out` directory |
| `verify` | re-hashes those images against the sidecar and the log, and exits 1 when one disagrees |
| `matte` | keys each done image's key color to alpha, writing `.rgba.png` and `.matte.json` beside the sidecar |
| `contact` | draws the done images into one thumbnail grid, `contact.png` with step numbers burned in, and `contact.md` |
| `assets` | crops the done images to one project slot under `runs/<stamp>/assets/<slot>/`, with `assets.json` tying each written hash to its render |
| `eject` | unloads the models and prints the settled GiB the card reclaimed over a settle window |
| `help` | the whole surface on one screen |

The first release is tagged `v0.1.0` and its notes are on the
[release page](https://github.com/seven-lynx/calotype/releases/tag/v0.1.0). The npm release is not
built and is not promised. What comes next is kept in a local
plan record beside the working tree,
deliberately not part of this repository: stages, acceptance criteria and the defects in the code
that exists are working notes, and a public tree carries claims rather than drafts.

## Privacy and support

calotype collects no telemetry and sends no usage data: every command reads and writes files in the
working tree and talks only to the engine and the optional Ollama sidecar configured in
`calotype.json`. No analytics, accounts or remote service are involved.

Bugs, questions and feature requests go to the GitHub issue tracker:
https://github.com/seven-lynx/calotype/issues. Report security findings through the private route
in [SECURITY.md](SECURITY.md).

## License

MIT for this tool. Model weights carry their own licenses, and they differ sharply: FLUX.2
klein 4B is Apache-2.0, FLUX 3 Image Klein is free for commercial use only below 5M USD
annual revenue, and FLUX.1 [dev] is non-commercial. `doctor` prints the license of the
selected profile every time it runs. A profile rendered by a hosted service records that
service's `terms` instead - a sentence and a URL, printed beside the license - because another
party's terms are not a license this tool can price. See `THIRD_PARTY_NOTICES.md`.
