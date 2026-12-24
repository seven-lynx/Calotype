# guide

One edition, on the machine `docs/research.md:82-90` describes, with the commands in the order a
first run reaches for them and the output each one printed. `docs/cli.md` is the reference - what a
verb writes, what it exits with; this page is the walk, so every block below is output rather than a
shape, and a reader can hold their own screen beside it.

The project is a scratch directory (`%TEMP%\calotype-live-03` on this machine). Its edits are the
two `docs/install.md` asks for - `engine.home` in `calotype.json`, and the three weight files in
the profile's `model`, `textEncoder`, `vae` and `files` - and four rows added to `vars/example.csv`
beside the shipped two: a brass desk lamp, a stoneware mug, a folded wool blanket and a glass bud
vase. `calotype init` wrote everything else and ended on `next    calotype doctor`.

The transcript below is the 2026-12-03 run of that project. It predates the weight-name correction
and the seed re-derivation, so a fresh `calotype plan` prints the shipped two rows with today's
seeds; the seeds, times and hashes quoted here are the ones that run wrote.

## 1. What is missing, before a socket is opened

```powershell
calotype doctor
```

```
ok   project    C:\Users\Seito\AppData\Local\Temp\calotype-live-03\calotype.json
ok   profile    klein-4b-fp8 - 1024x1024, 4 steps, klein-4b-fp8.json
ok   license    apache-2.0 - unrestricted commercial use
ok   weights    3 files present under C:\AI\ComfyUI_windows_portable\ComfyUI
ok   engine.url http://127.0.0.1:8188
skip engine     not probed (pass --live)
skip ollama     not probed (pass --live)
ok   disk       142.6 GiB free

summary  6 ok, 0 warn, 0 FAIL, 2 skip
```

`skip` is a result and not a pass. The config was read, and the engine behind it was not asked
anything, so those two lines say what this run decided about them: nothing. The `weights` line is the
one that can catch a wrong file name, and it is why `docs/install.md` has you record the three paths
in the profile - a profile carrying no `files` prints `skip` here on a machine holding no weights at
all.

## 2. The same check with the services probed

```powershell
calotype doctor --live
```

```
ok   project    C:\Users\Seito\AppData\Local\Temp\calotype-live-03\calotype.json
ok   profile    klein-4b-fp8 - 1024x1024, 4 steps, klein-4b-fp8.json
ok   license    apache-2.0 - unrestricted commercial use
ok   weights    3 files present under C:\AI\ComfyUI_windows_portable\ComfyUI
ok   engine.url http://127.0.0.1:8188
ok   engine     0.47.0 at http://127.0.0.1:8188
ok   vram       8.0 GiB total, 6.9 GiB free
ok   ollama     0.40.19 at http://127.0.0.1:11434
ok   disk       142.6 GiB free

summary  9 ok, 0 warn, 0 FAIL, 0 skip
```

The version on the `engine` line is the one `docs/compat.md` pins, and it is also what every run's
`run.json` records: an edition is reproducible against an engine version, not against "ComfyUI".
`ollama` is the optional sidecar - `expand` and `critic` are the only verbs that ask it anything - so
a machine without it prints a `warn` here and still exits 0, because a run does not touch it.

`doctor` exits 0 when nothing is missing, 2 when the machine is the problem (engine down, a card
smaller than the profile's `expect.vramGb`, under 5 GiB free), and 3 when the project is (no profile,
a `calotype.json` that is not JSON, a weight file the profile names that is not there).

## 3. What the edition would be, before anything is spent

```powershell
calotype plan
```

```
warn  templates/smoke.md:5: "no text overlays" names what is not there, and FLUX.2 has no negative prompt - say what fills the frame instead

plan    templates/smoke.md x vars/example.csv at klein-4b-fp8 - 1024x1024, 4 steps, 6 rows

step  seed              file
0001  752788257012442   0001__a-matte-black-coffee-tumbler__s752788257012442.png
0002  2303586621784840  0002__a-cream-knit-sweater__s2303586621784840.png
0003  2182805695116415  0003__a-brass-desk-lamp__s2182805695116415.png
0004  4358086521649419  0004__a-stoneware-mug__s4358086521649419.png
0005  1063235343342648  0005__a-folded-wool-blanket__s1063235343342648.png
0006  4491376680165620  0006__a-glass-bud-vase__s4491376680165620.png

images  6
minutes unknown - the profile does not say expect.secPerImage
disk    24.0 MiB - 6 images at 4 bytes per pixel of 1024x1024: the raw size, not a measurement
```

Two things to read twice. The seeds and the file names are printed here and are the ones the run
writes: they are derived from the template, the resolved row and the profile's hash, so the same grid
renders the same edition next month. And `minutes unknown` is the honest answer on a new project -
this profile carries `expect.secPerImage: null`, so `plan` will not invent a number. Once the project
has runs, `plan` measures instead: it takes the median done step from the logs of runs for the same
profile and graph and names that corpus on the `minutes` line. `docs/compat.md` has the published
times on one card.

The `warn` is the lint in `src/prompt.js` reading the template's last clause: `no text overlays`
names what is not there, and FLUX.2 has no negative prompt to put it in. `docs/prompts.md` says what
to write instead. A warning moves no exit code, here or at any verb, because none of it is a fact
about a picture.

### Two grids: subjects times compositions

An edition of K compositions over N subjects does not need K*N duplicated rows. A template's
`cross:` frontmatter key names a second grid in `vars/`, and every selected row of the primary grid
is multiplied by every row of that grid in primary-then-cross order. The two tables stay two files:

```csv
product,surface
a matte black coffee tumbler,a weathered oak desk
a cream knit sweater,raw linen
```

```csv
composition,light
studio,soft box light
window,overcast window light
```

```markdown
---
profile: klein-4b-fp8
cross: looks
---
{{product}} on {{surface}}, {{light}}
```

On the same scratch project, those three files are `templates/edition.md`, `vars/subjects.csv` and
`vars/looks.csv`; the plan that reads them is:

```powershell
calotype plan --template edition --vars subjects
```

```
plan    templates/edition.md x vars/subjects.csv x vars/looks.csv at klein-4b-fp8 - 1024x1024, 4 steps, 4 rows

step  seed              file
0001  2519296008380298  0001__a-matte-black-coffee-tumbler-x-stud__s2519296008380298.png
0002  2966744854232458  0002__a-matte-black-coffee-tumbler-x-wind__s2966744854232458.png
0003  1678377726715134  0003__a-cream-knit-sweater-x-studio__s1678377726715134.png
0004  502105070581183   0004__a-cream-knit-sweater-x-window__s502105070581183.png

images  4
minutes unknown - the profile does not say expect.secPerImage
disk    16.0 MiB - 4 images at 4 bytes per pixel of 1024x1024: the raw size, not a measurement
```

The row names carry `<primary> x <cross>`, so the sidecar, the contact sheet and `--select` all
speak one name; `--select` and `--from` choose the primary rows before the product. A column both
grids declare is refused rather than one grid winning silently.

## 4. Four images, and then the rest

```powershell
calotype run --limit 4
```

```
warn  templates/smoke.md:5: "no text overlays" names what is not there, and FLUX.2 has no negative prompt - say what fills the frame instead

step  0001  done  104.3 s
step  0002  done  45.1 s
step  0003  done  45.1 s
step  0004  done  45.1 s

run     2026-12-03T23-23-46-263Z
status  partial
counts  6 planned, 4 done, 0 failed, 0 skipped, 2 remaining

step  status     file
0001  done       0001__a-matte-black-coffee-tumbler__s752788257012442.png
0002  done       0002__a-cream-knit-sweater__s2303586621784840.png
0003  done       0003__a-brass-desk-lamp__s2182805695116415.png
0004  done       0004__a-stoneware-mug__s4358086521649419.png
0005  pending
0006  pending
```

That took 239.6 s of wall clock for four images on this card, and the screen said so as it went: a
`step` line as each image lands, carrying the `ms` the log records for that step - 104.3 s for the
first, which pays for loading the text encoder, and about 45 s for each one after it. The number on
the line and the number in `events.jsonl` are one reading of the clock, so a run that has not said
`0005` yet is a run whose fifth image has not landed. What it prints at the end is the report
`calotype status` prints - not a summary of it, the same lines. `pending` is the fold's word for a
step the log has not called done, and `partial` is the word for a run that ended over an edition it
did not finish: `--limit` rendered the four above and left two to `resume`, so `done` would have been
the count's contradiction rather than a summary of it.

`--limit` is how a first edition is tried before a whole grid is spent, and the log is the record of
those four. The other two are `resume`'s:

A single row is addressed by its name in the grid's first column: `calotype run --select "a stoneware
mug"` renders that row alone, and `--from "a cream knit sweater"` starts at that row and runs to the
end. `--from` counts from the top of the full grid, not from the selection beside it, so the two
flags intersect; `plan` and `expand` take the same pair through the same reader. The selector is
recorded in `run.json`, so a `resume` finishes the rows the run chose.

```powershell
calotype resume
```

```
run     2026-12-03T23-23-46-263Z
status  done
counts  6 planned, 6 done, 0 failed, 0 skipped, 0 remaining

step  status     file
0001  done       0001__a-matte-black-coffee-tumbler__s752788257012442.png
0002  done       0002__a-cream-knit-sweater__s2303586621784840.png
0003  done       0003__a-brass-desk-lamp__s2182805695116415.png
0004  done       0004__a-stoneware-mug__s4358086521649419.png
0005  done       0005__a-folded-wool-blanket__s1063235343342648.png
0006  done       0006__a-glass-bud-vase__s4491376680165620.png
```

`resume` renders the steps the log does not call done, at the seeds the grid and `run.json` already
fixed, so it writes into the same directory and never a second one - and it re-reads the template,
the grid, the profile and the graph, refusing if any of those four hashes has moved since the
manifest was written. It prints one `step` line per image it renders, carrying the `ms` the log
recorded, then the report shown above; `docs/cli.md`'s `calotype resume` section shows the shape.
The transcript above predates that line and shows the report alone.

Ctrl-C during `run` pauses instead of killing: the image in flight is finished, the log ends on
`run.pause`, and the same `resume` finishes the edition - unless the image in flight was the last one,
because an edition that is rendered is not paused and its log ends on `run.end`. A file named `.pause`
in the run's own directory does the same from outside the process.

## 5. The spreadsheet, the copy, and the check

```powershell
calotype run.csv
```

```
wrote   runs/2026-12-03T23-23-46-263Z/run.csv - 6 steps
```

One row per planned step, written beside the log it was folded from, so the spreadsheet and
`calotype status` cannot disagree about step 4. The rows come from the record and never from a
listing of `images/`: a run whose images were deleted writes the same table, and a step that failed
keeps the seed its `step.start` named.

```powershell
calotype export --out editions/smoke
```

```
wrote   editions/smoke - 12 files from 6 of 6 steps
```

Twelve files: the six PNGs and the six sidecars carrying their prompts, copied flat - no `images/`
under `editions/smoke`, because the recipient wants the pictures and the sentences rather than this
project's layout. The target has to be empty or absent, and the verb refuses rather than merging two
half editions into one directory. Each PNG also carries its seed, profile and prompt in a `calotype`
`tEXt` chunk (or `iTXt` when the prompt is not Latin-1) inside its own bytes, so a picture sent alone
still says how it was made; the sidecar's
`bytes` and `sha256` are of the embedded PNG, and `verify` re-hashes that file.

```powershell
calotype verify
```

```
match runs/2026-12-03T23-23-46-263Z/images/0001__a-matte-black-coffee-tumbler__s752788257012442.png  1624819 bytes, sha256 5ce3b2073950
match runs/2026-12-03T23-23-46-263Z/images/0002__a-cream-knit-sweater__s2303586621784840.png  1673894 bytes, sha256 66e60062e436
match runs/2026-12-03T23-23-46-263Z/images/0003__a-brass-desk-lamp__s2182805695116415.png  1721792 bytes, sha256 f89941639dc1
match runs/2026-12-03T23-23-46-263Z/images/0004__a-stoneware-mug__s4358086521649419.png  1634310 bytes, sha256 da34354c9d77
match runs/2026-12-03T23-23-46-263Z/images/0005__a-folded-wool-blanket__s1063235343342648.png  1606973 bytes, sha256 46445470e764
match runs/2026-12-03T23-23-46-263Z/images/0006__a-glass-bud-vase__s4491376680165620.png  1696115 bytes, sha256 24bcf2361920
summary 6 images, 6 match, 0 FAIL, 0 skip
```

Every image is compared twice - its digest and byte count against the sidecar beside it, and its
digest against the one the `step.done` event recorded - and then opened: a frame that holds one color,
or one whose size is not the `width` and `height` the sidecar records, exits 1 too. So `verify`
answers whether the edition on the disk is the edition the log describes, which is a different
question from whether the pictures are any good - with the one exception a hash cannot see, a frame
that came back with nothing drawn in it.

```powershell
calotype matte --key '#FF00FF' --tolerance 5
```

Each done image gets `<stem>.rgba.png` and `<stem>.matte.json` beside its sidecar: pixels within
five of the key in any one channel become transparent, the rest keep their opacity, and the record
says how many of each in `pixelsKeyed` and `pixelsLeftOver`. The original PNG and its sidecar are
never rewritten, so `verify` keeps answering for the bytes the run wrote; `export` copies the matte
pair beside the original image and sidecar when a step has been keyed.

```powershell
calotype contact --run 2026-12-03T23-23-46-263Z --size 160
```

`contact` folds the same log into `runs/<stamp>/contact.png`, a thumbnail grid of the done images
with each four-digit step ordinal burned into its cell, and `runs/<stamp>/contact.md` recording the
profile, template, grid, size, columns and step order. `critic.md` carries
`![contact sheet](contact.png)` under its heading when the sheet exists, so the review and the sheet
read together.

## 6. What a run leaves in `runs/<stamp>/`

```
run.json      the four inputs with their hashes, the engine version, the weight files
events.jsonl  appended as it went: a line per step.start, step.submit and step.done
run.csv       folded out of the log above, by `calotype run.csv`
contact.png   the done images as one thumbnail grid with step ordinals, by `calotype contact`
contact.md    the profile, inputs and step order the sheet records
images/       0001__a-matte-black-coffee-tumbler__s752788257012442.png with its .json beside it
              and, once `calotype matte` keyed it, .rgba.png and .matte.json beside that
```

`events.jsonl` is the record everything else is derived from, one JSON object per line, and the line
carrying the measurement is:

```
{"v":1,"ts":"2026-12-03T18:25:25.493-05:00","seq":4,"type":"step.done","step":1,"seed":752788257012442,"ms":52999,"image":"0001__a-matte-black-coffee-tumbler__s752788257012442.png","sha256":"5ce3b2073950dcb3acb1a1bb1f7949534df9e45adc9652047483265d039fc53d"}
```

The six `ms` values of this edition are 52999, 50503, 45668, 43710, 46915 and 46280 - the numbers
`docs/compat.md` records, read out of the log instead of off a stopwatch beside the screen. The image
is written before the event that claims it, so a kill can leave a step the fold calls in flight and
never an image the log has not heard of.

## 7. When a command stops with a code

| Code | Then |
|---|---|
| 0 | done. `run` also exits 0 when it paused, and `resume` finishes it |
| 1 | a check found something: a step failed and the edition has a hole, or `verify` found a digest that disagrees. The `FAIL` line names the step |
| 2 | the machine: the engine is not there, the card is too small, the disk is full. `doctor --live` is the command that tells those apart |
| 3 | the project: a file, a flag or a license is wrong, and nothing was spent finding out |
| 4 | a stop you asked for - a budget ran out, or the run was aborted - and the log is whole, so `calotype resume` finishes it |

`docs/troubleshooting.md` is the same five codes as sentences: find the code the shell returned, then
the line you were shown, then the fix.
