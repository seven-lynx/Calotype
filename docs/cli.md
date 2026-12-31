# cli

Every verb, what it prints, what it writes and what it exits with. `calotype help` is the same
surface on one screen; this page is the half the screen has no room for.

The exit codes are the contract with a shell and with CI:

| Code | Means | Whose problem |
|---|---|---|
| 0 | done - nothing was missing, or the run finished | nobody |
| 1 | a check found something: a step failed, an edition has a hole | the project, or the engine |
| 2 | the environment: no engine, no disk, no permission | the machine |
| 3 | the plan: a file, a flag or a license is wrong | the project |
| 4 | a stop - a budget ran out, or the run was aborted - whose log a `resume` finishes | nobody; it is a stop |

A crash in this tool also exits 1, with `FAIL  <message>` and its stack: it is not the operator's
project, so it must not exit 3, and the person reading the stack is the one who can report it. Every
section below says which of these its verb can return.

Four things hold for every verb. It takes `--help`/`-h` and `--version`/`-v` without reading anything
else. It operates on `CALOTYPE_ROOT` when that is set, and on the working directory otherwise. A
boolean flag takes `=true|false|1|0`, and any other word is a plan error naming the flag. And nothing
writes outside `runs/` except `init` (the project's own files), `expand` (a page under `prompts/`, or
where `--out` says) and `export` (where `--out` says).

A few shapes of the command line are refused before a verb reads them, all at exit 3. `--` ends the
flags: every word after it is a positional exactly as typed, so `calotype graph -- -weird` asks for a
profile named `-weird` instead of reading it as a flag. A flag whose name starts with a dash is not a
flag - `---json` is refused rather than shortened to `-json`. And a value flag written with nothing
after the `=`, `--select=`, is the same refusal as `--select` with no word after it.

## calotype init

```powershell
calotype init [--force] [--prompt-csv]
```

Writes the five things a first `doctor` can read: `calotype.json`, `profiles/klein-4b-fp8.json`,
`templates/smoke.md`, `vars/example.csv` and `graphs/flux2.json`; creates the four directories they
live in; and appends `runs/` to `.gitignore`. Every line is `wrote` or `kept` and the path it is
about, then `next    calotype doctor`.

It is idempotent, because everyone who clones runs it again: an existing file is kept, and `--force`
is the only thing that overwrites one. A profile carries a license choice and a template carries
wording that took thought, so neither is replaced by a rerun. The `license` key is read, not stored:
a licence the table marks as not permitting commercial output is a plan error in `plan` and a FAIL
in `doctor` until the operator passes `--accept-license`, and a run started under that flag records
the acceptance in its log as the `license.ack` event `resume` and `status` read back.

- `--force` - overwrite a file that is already there.
- `--prompt-csv` - scaffold the whole-sentence pair instead: `templates/prompt.md` carries the body
  `{{prompt}}`, and `vars/prompts.csv` is `variant,prompt` with one sentence per row, so the first
  plan prices two complete prompts without a product-by-surface grid. The same idempotence and
  `--force` rule apply, and `smoke.md`/`example.csv` are not written.
- Exits 0, or 2 when a project directory or file cannot be created or written.
- Writes the files above and nothing else. No socket, no engine, no `runs/`.

### profile keys

`profiles/<name>.json` is one JSON object. The required keys are `model`, `width`, `height`, `steps`
and `license`; `graph` names the graph file. A duck profile may omit `model` and `steps`: the request
carries the prompt and the size, `model` there is `duck.model`, and no step count is sent at all. The
render keys hashed into every seed are `model`, `textEncoder`, `vae`, `width`, `height`, `steps`,
`cfg`, `sampler`, `scheduler`, `loras` and `seedPolicy`; for the duck provider `model` and `steps` are
left out of the subset, under the preimage tag `seed:v1-duck`, because editing either cannot move the
picture.

A duck profile that still sets `model` or `steps` is not an error: `plan` and `doctor` print one
warning naming the key and saying the service ignores it.

`terms` records a hosted service's terms in place of a weight licence: a free-text sentence and the
URL it was read at. On a duck profile `terms` may stand where `license` would, and `doctor` prints the
sentence and the URL on its own `terms` line beside `license`; ComfyUI still needs a `license` from the
table, because it reads weight files. `terms` is prose and is hashed into no seed, and the licence
table keeps no row for a service - this tool does not interpret another party's terms.

| Key | Meaning |
|---|---|
| `seedPolicy` | optional; absent or `"derived"` derives each seed from the template, row and profile, and any other value is refused at exit 3 |
| `terms` | optional; `{ "text": "...", "url": "https://..." }`, a hosted service's terms, printed by `doctor` beside the licence and never turned into a licence value |

## calotype doctor

```powershell
calotype doctor [--live] [--profile NAME] [--all-profiles] [--fix] [--json] [--accept-license]
```

One line per check, in this order: `project`, `profile`, `duck.inert` (when a duck profile sets
`model` or `steps`), `license`, `terms` (when the profile records any), `weights`, `engine.url` (or
`duck.url` when the project selected the duck engine), `engine`, `vram`, `ollama`, `disk`. Each
starts with `ok`, `warn`, `FAIL` or `skip`, then the label, then the sentence; the last line is
`summary  6 ok, 1 warn, 0 FAIL, 2 skip`.

`skip` is a result and not a pass. Offline it prints `skip   engine   not probed (pass --live)` and
still exits 0 - a check that decided nothing is not evidence that something works.

- `--live` - probe the selected engine (`GET /system_stats` at `engine.url` for ComfyUI, or
  `GET /health` at `duck.url` when `engine.provider` is `"duck"`) and `ollama.url` over HTTP.
  Without it no socket is opened at all. The duck engine's `weights` line is a `skip` because it
  needs no local weight files, and its probe reports the duck-ai-api version in the `engine` line.
- `--profile NAME` - check this profile instead of `defaultProfile` in `calotype.json`.
- `--all-profiles` - check every profile `profiles/` holds, one block per profile with its own
  summary, and exit with the worst code: 3 when any profile has a plan FAIL, else 2 when any has an
  environment FAIL, else 0. An empty `profiles/` is a plan FAIL naming `calotype init`, and
  `--all-profiles` with `--profile NAME` exits 3 because the two name different checks.
- `--fix` - write the repairs the tool already knows before checking: create any missing
  `templates/`, `profiles/`, `vars/` or `graphs/` directory, and rewrite each checked profile whose
  `files` disagree with the paths derived from its `model`, `textEncoder` and `vae` names (the same
  derivation `init` uses). Each repair prints a `fix` line before the checks; a profile that cannot
  be parsed or already matches is left alone, and without `--fix` doctor writes nothing.
- `--json` - print one JSON document instead of the tables. The shape is `{version, code, summary,
  reports, fixes}`: `version` is 1, `code` matches the exit code, `summary` counts `ok`, `warn`,
  `fail` and `skip`, `reports` holds one `{profile, code, summary, checks}` per checked profile
  (each check is `{level, label, message, scope}`), and `fixes` holds each repair as `{level, label,
  message}` (`[]` without `--fix`). The exit code is unchanged by `--json`.
- `--accept-license` - print the `license` line as an `ok` for terms already read, naming the flag
  on the line. It answers this call only: `doctor` writes nothing except with `--fix`, and the
  record of an acceptance is the `license.ack` event `calotype run --accept-license` puts in the
  run's own log.
- `engine.provider` - `calotype.json`'s engine selector, `"comfyui"` (default) or `"duck"`. The
  shorthand `"engine": "duck"` is accepted too. The duck engine reads `duck.url` (default
  `http://127.0.0.1:4141`) and `duck.model` (default `gpt-4o-mini`); ComfyUI keeps `engine.url`
  and `engine.home`. An unknown provider is a plan `FAIL` at exit 3 before any socket is opened.
- Exits 0 when nothing is missing, 2 when the environment is wrong (engine down, a card smaller than
  the profile's `expect.vramGb`, under 5 GiB free), 3 when the plan is wrong (no profile, a
  `calotype.json` that is not JSON, a weight file the profile names that is not there, a license that
  forbids the work and has not been accepted). A `warn` never moves the code.
- Reads unless `--fix` is given. It never creates a config, a profile, a template or a grid.

## calotype graph

```powershell
calotype graph [PROFILE]
```

What `run` will build from a profile, read from one profile and one graph file with no engine, no
clock and no socket:

```
graph   graphs/flux2.json for klein-4b-fp8 - 13 nodes, 10 placeholders

placeholder  source    value
cfg          profile   1
height       profile   1024
model        profile   flux-2-klein-4b-fp8.safetensors
prompt       template  the template body, filled per grid row
sampler      profile   euler
seed         step      derived per step from the template, grid and profile
steps        profile   4
textEncoder  profile   qwen_3_4b.safetensors
vae          profile   flux2-vae.safetensors
width        profile   1024

node      class_type             inputs
unet      UNETLoader             unet_name=flux-2-klein-4b-fp8.safetensors, weight_dtype=default
clip      CLIPLoader             clip_name=qwen_3_4b.safetensors, type=flux2, device=default
vae       VAELoader              vae_name=flux2-vae.safetensors
positive  CLIPTextEncode         clip=["clip",0], text={{prompt}}
negative  CLIPTextEncode         clip=["clip",0], text=
schedule  Flux2Scheduler         steps=4, width=1024, height=1024
guider    CFGGuider              model=["unet",0], positive=["positive",0], negative=["negative",0], cfg=1
noise     RandomNoise            noise_seed={{seed}}
select    KSamplerSelect         sampler_name=euler
latent    EmptyFlux2LatentImage  width=1024, height=1024, batch_size=1
sample    SamplerCustomAdvanced  noise=["noise",0], guider=["guider",0], sampler=["select",0], sigmas=["schedule",0], latent_image=["latent",0]
decode    VAEDecode              samples=["sample",0], vae=["vae",0]
save      SaveImage              filename_prefix=calotype, images=["decode",0]
```

The `placeholder` table names where each value the graph declares comes from: `profile` for a render
key the profile carries, with its value; `template` for the `prompt` a row fills; `step` for the seed
the edition derives; and `missing` for a declared placeholder none of them supplies, which is the
refusal `run` meets at its first step. The shipped graph declares no `negative` placeholder and pins
its `CFGGuider` at `cfg 1`: FLUX.2 has no negative prompt, and at a CFG scale of 1 the negative
conditioning carries no weight, so the default template carries no `negative:` line and a template's
`negative:` line moves no seed and reaches no node. The `node` table is every node the graph will
submit, with the profile's values written in and the rest left as `{{placeholder}}`; the graph's own
literals and links print as they stand.

A graph file may carry a `references` block naming the conditioning link a reference chain replaces
(`target`), the class that loads one path (`load`), the class that encodes it beside its other
inputs (`encode`), the class that chains it onto the conditioning (`attach`), and `limit` (default
10). `graphs/flux2.json` supports up to 10 reference images this way: each path adds a
`reference_load_N` (`LoadImage`), `reference_encode_N` (`VAEEncode`) and `reference_attach_N`
(`ReferenceLatent`) node before the target link. A graph without the block refuses a template that
names references.

- `PROFILE` - the profile stem, with or without `.json`. With no argument it is `defaultProfile` in
  `calotype.json`.
- Exits 0, or 3 for a profile that cannot be loaded, a profile whose `graph` names no file, or a
  graph that is not JSON or fails its checks.
- Writes nothing, opens no socket and reads no clock. A graph printed twice prints the same bytes.

## calotype plan

```powershell
calotype plan [--template NAME] [--vars NAME] [--select NAME[,NAME]] [--from NAME] [--accept-license]
```

What the edition would be, priced from three files and the project's own run logs, with no socket:
the lint warnings about the sentence first (`prompts.md`), then one `text` line per quoted run
naming its character count, `hyphen-spaced` when it is, and the word it starts at, then

```
plan    templates/smoke.md x vars/example.csv at klein-4b-fp8 - 1024x1024, 4 steps, 2 rows

step  seed              file
0001  111268747263604   0001__a-matte-black-coffee-tumbler__s111268747263604.png
```

then `images`, `minutes` and `disk`. On a duck project one `engine` line sits under the `plan`
header: the route decides the returned size (1792x1024 came back 1672x941 on 2026-12-28), so the
minutes and disk figures are estimates rather than the size the profile asked for. A template's
`lint:` frontmatter widens the long band
(`length=140`) or accepts a finding code, and an accepted finding prints as `accepted  file:line: ...`
instead of `warn` (`prompts.md`). `minutes` reads `expect.secPerImage` when the profile sets it;
when the profile is silent it folds the project's own runs and takes the median `ms` of their done
steps for the same profile and graph, printing `measured over K done steps in R runs` so the corpus
is on the line. A project with no matching history still reads `unknown - the profile does not say
expect.secPerImage` rather than `0.0`, and `disk` is the raw four bytes per pixel with the arithmetic
in the sentence, because a PNG compresses and a rounded number is not a measurement.

The seed hashes the template, the row columns the template's `{{placeholder}}`s actually render,
and the profile's render keys. A grid column the sentence never uses is a label: editing it moves
no seed, so two rows that differ only in an unused column still render one image. Two rows with
the same name are refused when the grid is read, before any selection or render. Rows are not
de-duplicated on purpose: with a fixed seed, two identical rows rendering the same image is the
comparison a grid exists for, not an accident to collapse.

- `--template NAME` - the stem, with or without `.md`. With no flag the project has to hold exactly
  one template; two is a question, and the refusal names both. The flag repeats as a pair with
  `--vars`: `--template emblem --vars networks --template lockup --vars networks` prices one flat
  step list in pair order, each step at its own template's seed. A single value
  broadcasts across the other side's pairs; two lists longer than one with different counts exit 3,
  and templates that resolve to different profiles exit 3 because one edition has one profile.
- `--vars NAME` - the stem, with or without `.csv`, under the same rule, repeated beside its
  template. A path is refused: `..` in a flag is how a verb reads a file nobody in this project wrote.
- `cross: NAME` - a template's frontmatter key naming a second grid under `vars/` (stem, with or
  without `.csv`; a path is refused the same way). Every selected row of the primary grid is
  multiplied by every row of that grid in primary-then-cross order, so 33 subjects and 3
  compositions stay two files. Each combined row is named `<primary> x <cross>` and carries both
  grids' values; `--select` and `--from` speak the primary grid before the product. The header joins
  all three files (`templates/X.md x vars/A.csv x vars/B.csv`) and counts the product's rows, and
  each edition's `cross` descriptor carries the second grid's file, columns and rows. A column name
  both grids declare, a `cross:` naming no grid, and a `cross:` naming the same grid as `--vars` exit
  3.
- `references: PATH[,PATH]` - a template's frontmatter key naming reference image files under the
  project root: comma-separated, relative, with no drive and no `..`. `plan` checks each is a file,
  records the list on every step and edition, and prints a `refs` line; the profile's graph must
  carry a `references` block or the plan exits 3 saying the graph has no reference support, and a
  list longer than the graph's limit is refused at exit 3. The shipped `graphs/flux2.json` supports
  up to 10 reference images on FLUX.2 klein 4B (Apache-2.0); FLUX.2 and FLUX.1 dev variants are
  non-commercial, so commercial reference work stays on the klein model.
- `render: NAME` - a template's frontmatter key naming one of the slots `assets` writes (`emblem`,
  `icon-512`, `icon-192`, `tray-32`, `banner`, `card`). The edition is priced at the slot's render
  size - its own pixels rounded up to the 16 a FLUX latent grid divides, so `card` is 1200x640 - and
  the profile hash is taken again over that size, because the size is a seed input and the number in
  `run.json` has to describe the edition actually drawn. Without the key, the profile's own
  `width`/`height` price the edition. A name outside the table exits 3 with the six; a duck profile
  exits 3 because the service returns the size it chooses; two pairs naming different presets exit 3
  because one edition renders at one size.
- `--select NAME[,NAME]` - price only the rows named, by the first column's row name - the slug a
  person types and the filename carries. Rows come back in grid order whatever order the names were
  written in, and a name no row carries is exit 3 naming the flag. A grid holding two rows of one
  name is refused before selection, naming the duplicate line and the first.
- `--from NAME` - start at that row, inclusive, and price the tail of the grid. The row is found
  from the top of the full grid, not from the selection beside it, so `--select` with `--from`
  prices the selected rows at or after that anchor; an intersection that names nothing is exit 3.
- `maxCells` - `calotype.json`'s cell cap, a whole number from 0 up (default 500; 0 turns it off).
  An edition's images multiply rows by `count:` and by the cross grid, so a plan over the cap exits 3
  naming the count, the cap and how to narrow it (`--select`, `--from`, a smaller `count:`), before
  any image is priced or rendered.
- `--accept-license` - price an edition whose profile carries a licence the table does not allow, once
  the terms are read. Without it the refusal is exit 3 naming the licence and this flag, and no line
  of the report prints.
- Exits 0, or 3 (no template, no grid, a placeholder with no column, a `count:` that is not 1 or
  more, a grid with two rows of one name, a plan over `maxCells` or a malformed `maxCells`, a profile
  that cannot be loaded, a licence the table does not allow and `--accept-license`
  has not answered, unequal repeated pair counts, templates naming different profiles, a cross
  grid that names no grid, shares a column with the primary grid, or is the same grid as `--vars`,
  a `render:` naming no slot, a `render:` on a duck profile, or two pairs naming two presets).
- Writes nothing, opens no socket and reads no clock. A plan printed twice prints the same bytes. The
  manifests and logs under `runs/` are read for the measured fallback and are never written.


## calotype expand

```powershell
calotype expand [--template NAME] [--vars NAME] [--select NAME[,NAME]] [--from NAME] [--out FILE]
```

The terse prompt a grid row makes, lengthened by the model `ollama.textModel` names - `qwen3:8b` by
default. One chat call per row, and then one page:

```
expand  templates/smoke.md x vars/example.csv at qwen3:8b - 2 rows

row  words  name
1    38     a matte black coffee tumbler
2    41     oak desk

wrote   prompts/smoke--example.md
```

The page is `# templates/smoke.md x vars/example.csv`, then one `## <row name>` heading with the
longer sentence under it, in grid order. It is a draft to edit: the headings are the grid's, the
sentence is the model's, and neither is a ruled prompt.

The instruction the model is given is `prompts.md` in five sentences - keep the named things in the
order they appear, describe what is in the frame instead of what to leave out, add no quality tag and
no artist. It is guidance and not a check: nothing here refuses over what the model wrote, and
`calotype plan` is still the verb that warns about a sentence.

- `--template NAME`, `--vars NAME` - the same choice `plan` makes, from the same files, refused in the
  same words.
- `--select NAME[,NAME]`, `--from NAME` - the same row selection `plan` prices, through the same
  reader: only the named rows are sent to the model, one chat call and one heading each, and `--from`
  is measured from the top of the full grid before `--select` intersects it. An unknown row or an
  empty selection is exit 3 before any call is made.
- A template's `cross: NAME` multiplies the selected primary rows before any call, as `plan` does:
  one chat call per combined row with the merged values, the heading `<primary> x <cross>`, the
  report and page header joining `template x vars x cross`, and the default page path
  `prompts/<template>--<vars>--<cross>.md` so two cross grids cannot overwrite one page.
- `--out FILE` - where the page lands, relative to the project or absolute. The default is
  `prompts/<template>--<vars>.md`, so a second grid writes `prompts/smoke--second.md` and cannot
  overwrite the first page. A directory is refused.
- Exits 0, 2 (the sidecar is down, answered 5xx, or answered nothing usable) or 3 (no template, no
  grid, a placeholder with no column, the cross-grid refusals `plan` names, a `calotype.json` that
  emptied `ollama.url` or `ollama.textModel`, `--out` naming a directory).
- Writes `prompts/<template>--<vars>.md`, or the file `--out` names, and nothing else. It opens no run
  and appends no event: a page is not a record of an image, and `plan` still prices the images.

## calotype critic

```powershell
calotype critic [--run STAMP] [--limit N] [--skip N[,N]] [--logo]
```

The images a run's log calls done, read back by the model `ollama.visionModel` names - `qwen3-vl:8b` by
default - each shown the sentence its own sidecar recorded. One vision call per image, with a
`read  n/N  <name>` progress line spoken as each answer lands and the page written as it arrives:

```
read  1/2  a matte black coffee tumbler
read  2/2  a cream knit sweater
critic  runs/2026-12-02T14-31-08-123Z/ at qwen3-vl:8b - 2 images
read  runs/2026-12-02T14-31-08-123Z/images/0001__a-matte-black-coffee-tumbler__s665593907688707.png  a matte black coffee tumbler
read  runs/2026-12-02T14-31-08-123Z/images/0002__a-cream-knit-sweater__s3760414491458818.png  a cream knit sweater
wrote   runs/2026-12-02T14-31-08-123Z/critic.md
```

The `read  n/N  <name>` lines print as each answer lands, so a long pass shows its progress instead
of a blank screen until the report; the report then repeats the file each answer belongs to.

The page is `# runs/<stamp>/ at qwen3-vl:8b - 2 images`, then one `## <step> <row>` heading per image,
the sentence the image was rendered from quoted under the heading, and the review under the quote. It is
a draft to read beside the pictures: the heading and the quote are the record's, the review is the
model's, and the prompt it argues with is the one in the sidecar. The header lands before the first
call and the page is rewritten after every answer, so a failure at exit 2 keeps the sections already
answered on disk; the header counts the images this review asked for, and a rerun replaces the page
from the first image.

The instruction the model is given is `prompts.md` in six sentences, read from the other side: describe
what the frame holds, name what the prompt asked for and is missing, quote every visible word back
exactly as it is spelled and say where its letters differ from the words the prompt quoted, and describe
a fault as what is in the picture instead of what to leave out. It is a reading and not a check - the
review refuses nothing and changes no status, and `calotype verify` is still the verb that compares
bytes.

With `--logo` the review is asked against the logo checklist instead: `src/logo.js` holds the gate items
and the score items, each named by its judge, and the report prints the rows above the reviews, so the
answers read under the rubric that produced them. The checklist is one source - the verb prints it, the
prompt is built from it, and `docs/prompts.md` points at it rather than recopying it.

- `--run STAMP` - which run, by its whole directory name. With no flag it is the newest in `runs/`, the
  same choice `status`, `run.csv`, `export` and `verify` make.
- `--limit N` - review only a prefix of the edition, counted by the edition's ordinals from 1 up; more
  than the edition holds reviews all of it with a warning. The page header counts the selected scope.
- `--skip N[,N]` - leave those step ordinals out of the review: a comma list (for example `--skip 2,4`),
  counted over the edition's ordinals the same way `run --skip` counts. A selection that leaves no done
  image is refused at exit 3 before a vision call is made.
- `--logo` - ask each image the logo checklist instead of the prompt match: the `critic` items of
  `src/logo.js`, one sentence each, built into the system message by `logoReviewInstruction`.
- Exits 0, 2 (the sidecar is down, answered 5xx, or answered nothing at all - a failure mid-review
  leaves the sections already answered in `critic.md`) or 3 (no `runs/`, a stamp that is not there, a
  `calotype.json` that emptied `ollama.url` or `ollama.visionModel`, a done step whose image or sidecar
  is missing, a sidecar that records no prompt, a bad `--limit` or `--skip`, or a selection that
  leaves 0 done steps to review).
- A run with no step done prints `skip` and exits 0, and writes no page: there is no image to read, and
  a page with no section is a file claiming a review happened.
- Writes `runs/<stamp>/critic.md` and nothing else. It opens no run and appends no event, so the log
  after a review is the log before it - the fold it was made from is the fold it leaves. `--limit` and
  `--skip` narrow which done images that page reviews; they record no decision in the log.
- The images come from the fold and never from a listing of `images/`: a PNG an interrupted render left
  behind is not part of the edition, exactly as `run.csv` treats it. Every image and sidecar is judged
  before the first one is sent, so a hole on step three costs no answer.

## calotype run

```powershell
calotype run [--template NAME] [--vars NAME] [--select NAME[,NAME]] [--from NAME] [--limit N] [--max-minutes N] [--skip N[,N]] [--dry-run] [--accept-license]
```

The edition, one image at a time. It prices the edition exactly as `plan` does, reads the engine
once, then for each step appends `step.start`, submits the graph, polls `/history`, writes the PNG
and its sidecar, and appends `step.done`. An image is written before the event that claims it, so a
kill can leave a step the fold calls underway - never an image the log never mentions.

- `--dry-run` - print the preflight `run` makes before its first image - the stamp it would use, the
  graph and the weights it names, the card's memory against `expect.vramGb`, the step count the
  flags priced - and stop there. Nothing is written: no `runs/` entry, no log, no manifest, and the
  engine is asked only the read-only `/system_stats` every run already reads.
- `--accept-license` - record that the terms of a licence the table does not allow have been read, as
  the log's first event (`license.ack`, naming the licence), and let `plan`'s refusal pass. A run the
  flag started needs no flag to finish: `resume` reads the acceptance back from the fold. A permitted
  licence with the flag records nothing - the event says terms were read, and here there were none.

Two files land before the first image: `run.json` (every template pair's template and grid hashes
under `editions`, with the first pair repeated at top level, `maxMinutes` - the whole-minute budget
`--max-minutes` named, or `null` - the profile's license and render hash, `profile.slot` when the
template's `render:` named a preset, the engine's version, the
weight files) and `events.jsonl`. `run.json` is rewritten after the loop with
the counts the fold reports, and with `endedAt` only for a run the log says ended. The output is the
warnings - the same `warn` and `accepted` lint lines `plan` prints
(`prompts.md`) - then one `step` line per image as it lands - the step, `done`
or `fail`, and the `ms` the event recorded for it - then a `stop` line if there was one, then the
report `calotype status` prints.

- `--select NAME[,NAME]` - render only the rows named, by the first column's row name. The edition
  is the selected rows in grid order, numbered from 1, and each seed is the one the whole grid
  derives for that row. `--limit` and `--skip` then count over this selected edition, and the
  selector is recorded in `run.json` so `calotype resume` finishes the same rows.
- `--from NAME` - start at that row, inclusive, found from the top of the full grid; beside
  `--select` the selection is intersected with that tail, and an empty intersection is exit 3.
- `--limit N` - render a prefix of the edition. A whole number from 1 up; more than the edition holds
  warns and renders all of it.
- `--max-minutes N` - stop at the first image boundary past the budget. Whole minutes from 1 up,
  recorded as `maxMinutes` in `run.json`.
- `--skip N[,N]` - record those ordinals as steps you have decided against. The `step.skip` events are
  appended before the first image, so a step the log calls `skipped` is neither rendered by this run
  nor left for `calotype resume`: it is its own count in `counts` and its own word in the `status`
  step column. Whole ordinals from 1 up, inside the edition - a skip past it is exit 3 naming the
  count - and a list that leaves nothing to render is the same empty pass `--limit 0` refuses.
- `--template`, `--vars` - the same choice `plan` makes, from the same files. Both repeat as pairs
  for one edition: one stamp, one journal and one flat step list, with one `editions` entry in
  `run.json` per pair and each sidecar naming its own pair's template. A single value
  broadcasts across the other side's pairs; unequal pair counts or templates naming different
  profiles exit 3.
- A template's `cross:` grid is part of the same flat edition: `run` hashes it, records
  `vars.cross: {file, sha256}` on each pair's `editions` entry (the top-level `vars` inherits the
  first pair), and each sidecar carries the combined row name and merged `vars`.
- A template's `references:` list is passed to the graph builder, which adds one load/encode/attach
  chain per path (`reference_load_N`, `reference_encode_N`, `reference_attach_N`) before the
  conditioning target; the step's sidecar records `references` when the template names any.
- One SIGINT finishes the image in flight and pauses: the log ends on `run.pause` with `reason` and
  `after` (`signal`, `sentinel` or `budget`; a budget stop also carries the budget's `minutes`), the
  code is 0, and `calotype resume` renders the rest. A second SIGINT aborts (`run.abort`, code 4). A
  file named `.pause` in the run's own directory does the same from outside the process, because a
  second process cannot signal a running render on Windows: there is no `pause` verb, and the sentinel
  is the only handle from outside. A stop that arrives while the last image renders is no stop at
  all: the edition is rendered, so the log ends on `run.end`, no `stop` line is printed, and the code
  is what the counts earned - there is nothing left for a `resume` to render.
- Exits 0 (finished, or paused), 1 (a step failed and the edition has a hole), 2 (the engine is not
  there - it is asked before the directory is created, so a run that cannot happen leaves nothing
  behind), 3 (the plan is wrong), 4 (aborted, or out of budget: the log is whole and a `resume`
  finishes it).
- Writes `runs/<stamp>/run.json`, `runs/<stamp>/events.jsonl`, and
  `runs/<stamp>/images/NNNN__slug__sSS.png` with a `.json` sidecar beside each image; a duck JPEG
  answer becomes that PNG, and only a JPEG this build cannot decode is written as `.jpg`. `run.csv` is
  not one of them: the spreadsheet is `calotype run.csv` folding this log, after the fact.
- The engine is the one `calotype.json` selects. ComfyUI (the default) is submitted through
  `POST /prompt` and polled through `/history`; `engine.provider: "duck"` posts the filled prompt
  and profile size to the duck-ai-api `POST /v1/images/generations` route, accepts either a
  `b64_json` or a `url` image in the response, and hands the bytes to the same image writer. A
  timeout, refused connection or non-2xx answer (including the wrapper's `502 upstream_error` when
  `b64_json` is requested but upstream returns only a URL) is an `EngineError` at exit 2.
- A JPEG answer is decoded once in this process and written as a PNG (`src/jpeg.js` reads baseline
  8-bit Huffman frames; `src/png.js` writes the frame). The sidecar records
  `derived: { source: "jpeg", output: "png" }`, because a PNG frame around a JPEG's pixels is
  lossless about bytes that had already lost colour - it is not vector art and not a lossless
  capture. A JPEG this build refuses (progressive, arithmetic-coded, CMYK, twelve-bit) is written
  unchanged as `.jpg` with `derived: { source: "jpeg", output: "jpg", reason }`, so a paid-for image
  is never thrown away. No SVG is written.
- Each PNG also carries one `calotype` `tEXt` chunk immediately after IHDR when the payload is
  Latin-1, or an `iTXt` chunk (UTF-8) when it is wider: compact JSON with `version` (1), `seed`,
  `profile` and `prompt`. The chunk is inserted before the bytes are hashed, so the sidecar's
  `bytes` and `sha256`, the `step.done` digest and `verify` all describe the PNG on disk; a copied
  picture therefore carries its seed, profile and prompt with it. See "PNG metadata" below for what
  is written, what is not (C2PA), and why.

## PNG metadata

A PNG that `run` or `resume` writes carries two kinds of metadata, and only one of them is inside
the file.

What Calotype writes:

- one private `calotype` chunk immediately after IHDR, before any IDAT: compact JSON with `version`
  (1), `seed`, `profile` and `prompt`. The payload is UTF-8; `pngText` writes a Latin-1 payload as
  `tEXt` and anything wider (or an entry with a language tag or translated keyword) as an `iTXt`
  chunk in the spec's layout - keyword, compression flag 0 and method 0, BCP 47 language tag, null,
  translated keyword, null, UTF-8 text. `pngTexts` reads both `tEXt` and `iTXt`, and inflates an
  iTXt chunk written with compression flag 1 and method 0. Both chunk types are safe-to-copy; the
  chunk is unsigned text that an editor may drop or rewrite.
- the `.json` sidecar beside the image, as the record of the step.

What Calotype does not write, and why:

- **C2PA / Content Credentials.** C2PA embeds a signed manifest store in a `caBX` chunk (private,
  not safe to copy). Its boxes are hash-bound and signed, so inserting, reordering or editing any
  chunk after signing invalidates the manifest; the spec excludes only the `caBX` chunk itself and
  any explicitly excluded boxes such as an XMP `iTXt`. Signing needs a signing credential, a trust
  list and a signing tool (`c2patool` or `c2pa-rs`), none of which belongs in `png.js` or in this
  tool's zero-dependency, offline core. C2PA is therefore a separate step after the final PNG bytes
  are fixed - and `pngText` must not be run on a signed PNG without re-signing it.
- **XMP.** `XML:com.adobe.xmp` is ordinary text in an uncompressed `iTXt` chunk with an empty
  language tag and translated keyword; it is readable by ExifTool and Adobe tools, but it is not a
  provenance guarantee and this tool writes none.

## calotype resume

```powershell
calotype resume [--run STAMP] [--accept-license]
```

Finishes the edition a run began, rendering only the steps the log does not call `done` or
`skipped`. The log is the plan and `run.json` is the inputs: every template pair's template and grid
and cross grid (from `manifest.editions`, falling back to the single top-level pair for older
manifests), the profile and the graph are re-read and their hashes have to be the ones the manifest
recorded, so a changed cross grid is refused at exit 3 with the same changed-input sentence, and a
resumed step is rendered at the seed its sidecar will say rather than at a second draw. The output is `run`'s,
because the line is one implementation: the warnings, then one `step` line per image as it lands - the
edition's ordinal, `done` or `fail`, and the `ms` the event recorded - then a `stop` line if there was
one, then the report `calotype status` prints.

- `--run STAMP` - which run, by its whole directory name. With no flag it is the newest in `runs/`,
  because unlike a template there is one unambiguous answer.
- `--accept-license` - answer a licence the log does not name: a profile re-licensed between the run
  and this resume is a fresh refusal, because `license` is no render key and no hash moved. With the
  flag the resume appends the `license.ack` before its `run.resume`, so the next fold holds the
  acceptance and needs no flag either.
- One SIGINT finishes the image in flight and pauses, exactly as it does in `run`: the log ends on
  `run.pause` with `reason: signal`, the code is 0, and the next `resume` renders the rest. A second
  SIGINT aborts (`run.abort`, code 4). A `.pause` file written while a resume runs is answered at the
  same boundary, because a second process cannot signal a render on Windows either. The listener is
  installed for the length of the verb and removed before it returns, so Ctrl-C still kills the
  process once the verb is over. A stop that lands while the last remaining image renders is discarded
  the way `run` discards it: the log ends on `run.end`, and the code is what the counts earned.
- Exits 0 (finished, or paused), 1 (a step failed), 2 (the engine is not there - it is asked before
  `run.resume` is appended, so a resume that cannot happen leaves the log as the run left it), 3
  (nothing to resume; an input changed since the manifest was written; a manifest that is missing, is
  not JSON, or comes from another build; a log that plans a different number of steps than the edition
  holds; a pair count that disagrees with the manifest; a changed cross grid), 4 (aborted: the log is
  whole, and the next
  `resume` finishes it).
- Writes into the same `runs/<stamp>/` the run opened. Never a second directory.

## calotype note

```powershell
calotype note [--run STAMP] TEXT
```

Appends one `run.note` event carrying the sentence to the run's log, then prints `note` and
`run`. `status` prints each note as a `note` line under the counts. The log is append-only, so a
note may land after `run.end`: it moves no step, no count and no exit code, and it is the place a
decision about an image ("the plate was rejected as a study") can be read a week later.

- `--run STAMP` - which run. The default is the newest.
- Exits 0, or 3 when the sentence is empty or the stamp names no run.

## calotype status

```powershell
calotype status [--run STAMP] [--json]
```

The fold of a run's log - what the run is, what it counted, and every step with its status:

```
run     2026-12-02T14-31-08-123Z
status  done
counts  2 planned, 2 done, 0 failed, 0 skipped, 0 remaining

step  status     file
0001  done       0001__a-matte-black-coffee-tumbler__s111268747263604.png
```

`status` prints one of seven words: `pending` before the log says the run started, `running`, `paused`,
`aborted`, `failed`, and then `done` or `partial` - `done` when every planned step is done, `partial`
when the run ended over an edition it did not finish, which is the log a `run --limit` leaves. A
`paused` outranks that ending, because a `resume` that is stopped continues a log a `--limit` already
closed: the pause is the state the next `resume` answers, and `partial` there would name no verb.

When the last stop is unanswered - the status is `paused` or `aborted` - the head carries a `stop`
line naming why (`the 1-minute budget ran out after 2 steps`, `paused on SIGINT after 2 steps`,
`paused on the .pause file in the run's directory after 2 steps`, or `aborted on SIGINT after 2
steps`) and an `elapsed` line in minutes from the log's timestamps for the active segment. A stop a
resume answered prints neither, because the status word already says the edition moved past it.

A failed step also prints a `FAIL` line with the reason the engine recorded, and a damaged log prints
`warn` lines: the final line torn by a kill is dropped with a warning, an earlier line that is not an
event is named as an edit, and a `seq` that goes backwards is reported rather than guessed at. Every
one of those still exits 0, because the report was made.

- `--run STAMP` - which run. The default is the newest.
- `--json` - the same report as a document with its own `version`, carrying `stop` (the folded stop
  object: `type`, `reason`, `after`, `minutes`, `ts` and `elapsedMs`, or `null`) and the same
  `elapsedMs` at the top level, for a script rather than a reader.
- Exits 0, or 3 for a stamp that does not exist (the refusal lists the ones that do), or 2 when
  `runs/` cannot be read.
- Reads one file. No config, no engine, no clock, so `status` reports on a run and never on the
  machine.

## calotype run.csv

```powershell
calotype run.csv [--run STAMP]
```

The fold of a run's log as a spreadsheet, written beside the log it was read from:
`runs/<stamp>/run.csv`, one row per step the edition planned - the ones that happened and the ones
that did not - with the columns `step`, `name`, `seed`, `status`, `image` and `sidecar`.

`name` is the slug in the file name the log recorded, and the row is read from the record rather
than from listing `images/`, so a run whose images were deleted writes the same rows a whole one
does. `status` is the fold's own word for the step, so the spreadsheet and `calotype status` cannot
disagree about step 4, and a failed step keeps the seed `step.start` named. Every code is 0: the
file is derived and rewritten whole, so folding twice writes the same bytes, and a damaged log is a
`warn` line above the `wrote` line instead of a refusal.

- `--run STAMP` - which run. The default is the newest in `runs/`.
- Exits 0, or 3 for a stamp that does not exist (the refusal lists the ones that do), or 2 when
  `runs/` cannot be read.
- Writes `runs/<stamp>/run.csv` and nothing else. No config, no engine, no clock.

## calotype export

```powershell
calotype export --out DIR [--run STAMP]
```

An edition handed to someone else: the images the log calls `done`, each with the sidecar beside
it, copied flat into `DIR` - no `images/` under it, because the recipient wants the pictures and
their prompts rather than this project's layout. A step `calotype matte` keyed carries its
`.rgba.png` and `.matte.json` pair beside the original image and sidecar too, four files for that
step; a step that holds only one of the matte pair is refused like any other hole. The last line is
`wrote   editions/smoke - 6 files from 3 of 4 steps`.

The target has to be empty or not there yet, and it may not resolve inside `runs/`: the log and the
images it copies are read from that tree, and `--out runs/<stamp>/images` would aim the copy at a
directory it is reading. Two editions merged into one directory is neither, and an `--out` that
already holds files is refused before anything is copied. The log is the plan, so a step it calls
done whose image or sidecar is missing is a refusal and not a skip - half an edition that looks
whole is the failure this verb exists to prevent.

- `--out DIR` - where the copy lands, resolved against the project root. A path inside `runs/`, a
  directory that is not empty, or a path that is a file, is a plan error.
- `--run STAMP` - which run. The default is the newest.
- Exits 0, 3 (no `--out`, a target inside `runs/` or not empty, no step done, a done step whose
  files are gone, a matte pair with one file missing, a stamp that does not exist), or 2 when a
  directory cannot be read.
- Writes only inside `DIR`: two files per done step, or four with a matte pair, each through
  `writeAtomic`.

## calotype verify

```powershell
calotype verify [--run STAMP] [--logo]
```

Re-hashes the pixels the log calls done: one line per image, starting `match`, `FAIL` or `skip`, then
a summary `3 images, 2 match, 1 FAIL, 0 skip`. `match` is the word for a comparison this verb made
and found true - the bytes on disk are the bytes the record holds - and `ok` is `doctor`'s word about
the machine, so one word in this tree has one meaning. Each image is compared twice - its `sha256`
and byte count against the sidecar beside it, and its `sha256` against the digest the `step.done`
event recorded - and a record that disagrees gets its own line, because a sidecar that moved and a
log that disagrees are two different faults. Then the pixel itself is opened: a frame that holds one
color is a `FAIL` - no prompt asks for a single-color picture, and a keying workflow, a dead card or a
matte over the whole frame is what produces one - and a frame whose size is not the `width` and
`height` its sidecar records is a `FAIL` naming both pairs, because it is not the file the run wrote.

A `skip` is a check that could not be made and not a pass: the log recorded no digest for that step,
so only the sidecar was compared, or the codec could not read the frame and its reason is printed.
A run with no done step prints one `skip` line and exits 0. Nothing is written and no socket is
opened: the verb reads the PNG, the sidecar and the log.

With `--logo` every frame the codec can read is asked the checklist's png questions too - the gate
findings from `src/logo.js` (single ink, edge padding), the collapse test at 16px and 64px, and the
contrast of ink against ground against the WCAG floors - one line per answer, `match` naming what was
measured when it passes and `FAIL` when it does not. A `FAIL` on any logo line is exit 1 like any
other: the flag widens what is checked and changes nothing about how the report reads.

- `--run STAMP` - which run. The default is the newest.
- `--logo` - add the png legs of the checklist - the same rows `src/logo.js` holds and `critic --logo`
  asks the model about from the other side - to each readable frame.
- Exits 0 when every image agrees, 1 when any line is `FAIL` (the edition on disk is not the one
  the log recorded), 3 for a stamp that does not exist, 2 when a file cannot be read.
- Writes nothing.

## calotype matte

```powershell
calotype matte [--run STAMP] --key '#RRGGBB' [--tolerance N]
```

Keys the images the log calls `done` to alpha: each done image is read as a PNG and written beside
the original as `runs/<stamp>/images/<stem>.rgba.png`, with a record in
`runs/<stamp>/images/<stem>.matte.json` holding `version`, `key`, `tolerance`, `step`, `stem`,
`pixelsKeyed`, `pixelsLeftOver`, `bytes` and `sha256`. A pixel whose greatest difference in any one
channel from the key is at most the tolerance gets alpha 0; every other pixel keeps its alpha (255
for an opaque render). The original PNG, its sidecar and the log are never rewritten: `verify`
re-hashes the bytes the run recorded, so the matte is a second file and a second record.

Output is warnings first, then one `matte` line per image naming the `.rgba.png` and its two pixel
counts, then `wrote   runs/<stamp>/images/ - 2 matte pairs, 2 keyed, 6 left over`. A `skip` line is a
frame the codec could not read, and it writes no pair for that image.

- `--run STAMP` - which run. The default is the newest in `runs/`.
- `--key '#RRGGBB'` - the color to key out, required. Anything that is not `#` plus six hex digits is
  a plan error naming the flag.
- `--tolerance N` - the greatest channel difference from the key that still counts as the key, a
  whole number from 0 to 255, default 0. The field `#FA02FA` is 5 from `#FF00FF` and is keyed at 5.
- Exits 0 (a pass, including a frame the codec skipped), 3 (no `--key`, a malformed key, a tolerance
  outside 0..255, no run, a run with nothing done, or a done step whose image or sidecar is gone), or
  2 when a file cannot be read.
- Writes `images/<stem>.rgba.png` and `images/<stem>.matte.json` per done step and nothing else. No
  config, no engine, no clock. `calotype export` copies the pair beside the original image and sidecar
  when a step has it, and refuses a step that holds only one of the two.

## calotype contact

```powershell
calotype contact [--run STAMP] [--size N]
```

Draws the edition the log calls `done` as one page a person can judge: `runs/<stamp>/contact.png` is
a row-major thumbnail grid on a dark ground with an 8px gutter, each done image box-filtered down to
`--size` (clamped to the frame's smaller side when the image is smaller than the edge) and its
four-digit step ordinal burned into a black caption band across the bottom of the cell. The grid uses
`ceil(sqrt(n))` columns. `runs/<stamp>/contact.md` records what the sheet shows: the profile and its
render hash, the template, the grid, the size, the columns and one row per done step in step order
with the image file, the row name and whether the cell was drawn or skipped. The PNGs, their
sidecars, `run.json` and the log are never rewritten.

Output is warnings first, then a `skip` line per frame the codec could not read or scale, then
`sheet   runs/<stamp>/contact.png  2 thumbnails, 2 columns, 160 px` and
`wrote   runs/<stamp>/contact.md`. A frame the codec refuses writes no cell and is listed as `skip` in
`contact.md`; a run whose every frame was skipped writes neither file and exits 0 with a `skip` line
saying there is no sheet.

`contact.png` and `critic.md` read together: when `contact.png` sits beside a review, `critic` prints
`![contact sheet](contact.png)` under its heading, `contact.md` links an existing `critic.md`, and
`contact` inserts the sheet link once into a review that predates the sheet - whichever verb ran last
leaves one link line.

- `--run STAMP` - which run. The default is the newest in `runs/`.
- `--size N` - the thumbnail edge in pixels, a whole number from 32 to 512, default 160. Anything
  else is a plan error naming the flag.
- Exits 0 (a pass, including codec skips), 3 (no run, an unknown stamp, a run with nothing done, a
  missing or malformed `run.json` that names no profile, a `--size` outside 32..512, or a done step
  whose image or sidecar is gone), or 2 when a file cannot be read.
- Writes `contact.png` and `contact.md` beside the log and nothing else; with an existing `critic.md`
  it inserts the sheet link into that page. No config, no engine, no clock.

## calotype assets

```powershell
calotype assets [--run STAMP] [--slot NAME]
```

Turns the edition the log calls `done` into files another project can vendor: every done image is
cropped to the slot's aspect from its center, resampled to the slot's exact pixels, and written under
`runs/<stamp>/assets/<slot>/` with the render's own stem, so `0001__a-cup__s42.png` lands as
`assets/emblem/0001__a-cup__s42.png`. `runs/<stamp>/assets/<slot>/assets.json` records the slot
(`name`, `width`, `height`, `note`) and one entry per written image: the step, the source under
`images/`, the written file under `assets/`, both `sha256` values, the byte count, the two sides, the
crop rectangle and whether it was scaled `same`, `down` or `up`. The PNGs, their sidecars, `run.json`
and the log are never rewritten.

The six slots are the sizes the sibling projects carry: `emblem` 1024x1024 (the square an emblem or
lockup is drawn at, and the default), `icon-512`, `icon-192`, `tray-32`, `banner` 1024x576 and `card`
1200x630. A source wider or taller than the slot loses its edges to the center crop; a source smaller
than the slot is enlarged by a bilinear sample and the `asset` line says `(up)`, so a soft file is
explained by the record rather than blamed on the model. Render at the slot's own size to keep every
pixel: a 1024x1024 grid row writes `--slot emblem` with no resample at all.

Output is warnings first, then a `skip` line per frame the codec could not read, then one `asset` line
per written file - `asset   runs/<stamp>/assets/banner/0001__a-cup__s42.png  1024x576 from 2048x2048 (down)`
- and `wrote   runs/<stamp>/assets/banner/ - 2 images at 1024x576`. A `.jpg` step is a `skip` line,
because the crop reads PNG pixels; the manifest still lands, with the images it did write.

`--key '#RRGGBB'` makes that color transparent before the crop, so an icon or a badge keeps its soft
edges: the alpha is resampled with the color instead of being punched after, and the line gains a
`, N keyed` count - the number of source pixels that matched. `assets.json` records `key` and `tolerance`
for the run and the count on each image. A tolerance with no key is refused, because it would decide
nothing.

`--into DIR` writes the slot straight into the folder the project vendors instead of the run's own
`assets/<slot>/`: the same PNGs and `assets.json` at the top of DIR, with each image's `file` the bare
name and `into` naming the directory, because a file sitting in a project is not described by a path
under someone else's `runs/`. A relative DIR is read from the project root. It has to be a directory
that holds nothing - half an asset folder is not one - and it has to sit outside `runs/`, the tree
this verb reads. Nothing is written under the run in that case.

- `--run STAMP` - which run. The default is the newest in `runs/`.
- `--slot NAME` - one of `emblem`, `icon-512`, `icon-192`, `tray-32`, `banner` or `card`. Anything else
  is a plan error that lists the table. Default `emblem`.
- `--key '#RRGGBB'` - the background color to key out, as `matte` reads it; nothing keyed without it.
- `--tolerance N` - the greatest channel difference that still counts as the key, 0..255, default 0.
- Exits 0 (a pass, including codec skips), 3 (an unknown slot, no run, an unknown stamp, a run with
  nothing done, a malformed `--key` or `--tolerance`, a tolerance with no key, or a done step whose
  image or sidecar is gone, and an `--into` that holds anything, is a file, or resolves inside `runs/`),
  or 2 when a file cannot be read.
- Writes `assets/<slot>/` under the run, or DIR when `--into` names one, and nothing else. No config,
  no engine, no clock.

## calotype eject

```powershell
calotype eject [--wait MS]
```

One request and a settle window: `/system_stats`, then `POST /free`, then `/system_stats` every
250 ms for up to 2000 ms, and the line is the settled difference - `eject   3.4 GiB reclaimed after
0.3s`. The route sets a flag for the worker to act on, so a 200 is the engine accepting the request
and not proof that anything left the card. The readings stop early only once free VRAM has risen
and held for one poll; a card that never rises is polled for the whole window, so
`0.0 GiB reclaimed - the engine took the request and unloaded nothing after 2.0s` is a real answer
only after the wait, and the one to act on before the next run budgets VRAM it does not have.

`--wait MS` sets the settle window: a whole number of milliseconds from 0 up (default 2000), and
`--wait 0` reads once and prints immediately. Anything else is a plan error naming the flag.

`unload_models` is not per-model, so the models the loaded graph names are dropped along with
everything else, which is why this verb opens no profile and no `graphs/` file: a memory verb that
exited 3 on a broken template would be the wrong verb at the moment it is reached for.

- Reads `--wait MS`.
- Exits 0, 3 for a bad `--wait`, or 2 when the engine is not there.
- Writes nothing and opens no run.

## calotype help

```powershell
calotype help
```

The whole surface in one screen: the verbs, the environment variable, what a project holds, and the
five exit codes. `-h`, `--help` and no verb at all are the same page, and it exits 0.

## calotype --version

```powershell
calotype --version
```

The one line a release bumps: the `version` in `package.json`, read at load rather than repeated in
the source. `-v` and `--version=1` answer the same, `--version=no` is a plan error, and
`calotype --version doctor` prints the version without running `doctor`.

