# troubleshooting

Find the code the shell returned, then the sentence the tool printed, then the fix. The sentences
below are the ones this build can actually emit; each row names the wording you would recognize and
what it means, so a search for half a line lands here.

The code decides who fixes it. 3 is a file in your project, 2 is the machine, 1 is a check that found
something (or a bug in this tool), and 4 is a stop you asked for. `docs/cli.md` has the table.

## exit 3 - the plan is wrong

| Says | Why | Fix |
|---|---|---|
| `--live=yes is not a boolean` | a boolean flag takes `=true`, `=false`, `=1` or `=0`, and nothing else | write `--live`, or `--live=false` to say no |
| `--life is not a flag of doctor - did you mean --live?` | a slipped finger, named by the nearest flag the grammar has | read the suggestion: `doctor --live` |
| `--live is a flag of doctor, not of eject` | every verb reads only the flags it declares, so a flag of another verb is refused by name | move the flag to that verb |
| `--all-profiles and --profile NAME cannot both be given - pick one` | `--all-profiles` checks every profile in `profiles/` and `--profile NAME` picks one, so the two flags contradict | pass one: `doctor --all-profiles` or `doctor --profile NAME` |
| ``no profiles in profiles/ - run `calotype init` `` | `doctor --all-profiles` found no `profiles/*.json` files to check | run `calotype init`, or add a profile under `profiles/` |
| `calotype.json is not JSON` | the project file has to be one JSON object, and `doctor` reads it before anything else | fix the file, or delete it and run `calotype init` |
| `no profile "heavy" (have: klein-4b-fp8)` | the name is the file's stem, and `profiles/heavy.json` is not there | create the profile, or name one of the ones listed |
| `profile klein-4b-fp8: names no graph - add "graph": "flux2"` | a profile has to name the graph file `run` fills, and `graph` reads the same pointer | add `"graph": "<family>"` to the profile |
| `no graph "flux9" (have: flux2)` | the profile's `graph` names a file `graphs/` does not hold | name a graph in the list, or create `graphs/<name>.json` |
| `graphs/flux2.json is not JSON: ...` | the graph file is not one JSON object, so `graph` and `run` cannot read the node chain | fix the JSON, or restore the shipped graph with `calotype init --force` |
| `graphs/flux2.json: requires FluxGuidance, and no node in this graph is a FluxGuidance` | the graph claims a class_type its nodes do not carry, so the family cannot render without it | restore the node, or remove the claim from `requires` |
| `profile klein-4b-fp8: needs model` | a ComfyUI profile without `model`, `width`, `height`, `steps` and `license` cannot describe a render; a duck profile may omit `model` and `steps`, because the request sends neither | add the key, name the duck engine for a profile that has no weight file, or see `init` for a complete one |
| `unknown license "mit"` | four licenses are known, and each says whether commercial output is allowed | one of apache-2.0, openrail++-m, kommunity-1.0, non-commercial; a hosted service records `terms { text, url }` and leaves `license` out |
| `profile dev: terms must hold an object with text and url` | `terms` is the sentence a person reads and where it was published, not a licence name | write `"terms": { "text": "...", "url": "https://..." }`, or record a `license` from the table |
| `profile dev: terms needs text` | a URL alone is not a record of what was read | add the sentence, as written |
| `profile dev: terms needs url` | a sentence with no source cannot be checked by the next reader | add the page the terms are published on |
| `profile dev: terms.url "not a url" is not an absolute URL` | the URL is copied and opened; a relative one has no page | paste the absolute `https://` address |
| `profile klein-4b-fp8: seedPolicy "random" is not supported - only "derived" is` | `seedPolicy` is hashed into the seed and only the derived policy exists, so any other value would be silently inert | remove the key, or set `"seedPolicy": "derived"` |
| `not licensed for commercial output` | a profile whose license the table does not allow is refused before a price prints or an image exists, not warned about | read the terms, then pass `--accept-license` - `plan` prices it, `run` records the acceptance in the log as `license.ack`, and a resume of that run needs no flag |
| `templates/ holds a, b - name one with --template NAME` | with no flag the project has to be unambiguous, and two templates is a question | name the one you mean |
| `--template is given 2 times and --vars 3 times - repeated pairs need the same count on both sides, or a single value broadcast across the other side` | repeated `--template`/`--vars` flags pair by position, and two lists longer than one have to match | repeat the pair, or give one value on the shorter side so it broadcasts |
| `templates/lockup.md names profile other and templates/emblem.md names klein-4b-fp8 - one edition has one profile` | an edition renders one profile, and every template pair has to name it | point the pairs at one profile, or price a separate edition |
| `asks for {{surface}}, and vars/example.csv names: product` | every placeholder is a column of the grid | add the column, or fix the spelling in the template |
| `vars/example.csv and vars/looks.csv both name column "surface"` | a placeholder takes one value, and both grids declare that column name | rename the column in one grid |
| `templates/smoke.md: cross "missing" - no vars "missing"` | the template's `cross:` key names a grid under `vars/` that does not exist | write the grid, name one of the grids the sentence lists, or remove the `cross:` line |
| `templates/smoke.md: cross "looks" picks the same grid as --vars` | a cross grid multiplies two different tables, and the primary flag named the same file | name another primary grid with `--vars`, or point `cross:` at the second table |
| `count is "0", and a count says how many images each row renders` | `count:` is a whole number from 1 up; zero would be an edition that exits 0 having rendered nothing | write `count: 1`, or remove the line |
| `lint "lenght" is not a finding code` | a template's `lint:` frontmatter accepts finding codes or `length=<N>` to widen the long band, and any other entry is a typo | use one of the lint codes, or `length=140` to widen the long band above 80 |
| `--limit is "0"` | a limit renders a prefix: a whole number from 1 up, or no flag at all | drop the flag, or use `--limit 1` |
| `--max-minutes is "0"` | a budget is whole minutes from 1 up | `--max-minutes 30`, or no flag |
| `--skip is "abc"` | a skip names ordinals: whole numbers from 1 up, separated by commas, or no flag at all | `--skip 2`, `--skip 2,4`, or drop the flag |
| `--skip 9 names step 9, and 2 steps is the whole edition` | a skip names a step the edition holds, whether `run` records the decision in its log or `critic` leaves the ordinal out of its review | name an ordinal the edition has |
| `--skip 1,2 leaves 0 of 2 steps to render` | a run that renders nothing is the empty pass this project does not print, and a `resume` of it would have nothing to finish | skip fewer steps, or none at all |
| `--skip 1,2 leaves 0 done steps to review` | the selection left no done image to send to the vision model, so `critic` refuses it before any call | widen the selection, raise `--limit`, or skip fewer ordinals |
| `--select "nope" names no row in vars/example.csv` | a selector speaks the first column's row name, and no row in the grid carries that name | name one of the rows the sentence lists |
| `--select "a mug" names 2 rows in vars/twice.csv (lines 2, 3)` | two rows share the first column's value, so the name does not pick one row | rename one of the rows, or select another |
| `--select a cream knit sweater with --from a stoneware mug leaves 0 rows of vars/example.csv` | `--from` starts at its row from the top of the full grid, and the selection has no row at or after it | widen the selection, or move `--from` earlier |
| `runs/<stamp>/run.json is missing` | a run writes its manifest before its first image, so a directory without one is not a run | name a real run, or delete the directory |
| `changed since runs/<stamp>/run.json was written` | a template pair's template or grid, its cross grid, a template's `render:` preset, the profile's render keys or the graph moved, and a resume finishes the edition the log began | revert the edit, or start a new run |
| `vars/looks.csv changed since runs/<stamp>/run.json was written` | the cross grid a template's `cross:` names is part of the edition, so a resume refuses an edit to it the way it refuses an edited template or primary grid | revert the edit, or start a new run |
| `calls 2 of 3 steps done and 0 skipped - there is nothing to resume` | the edition is finished, and a verb that renders nothing is the empty pass this project does not print | nothing to do |
| `no runs in runs/` | no run has been written, so there is no log to report on | `calotype run`, then `calotype status` |
| `no run "2026-12-02" (have: none in runs/)` | a stamp is the whole directory name, in UTC | copy one from the list the refusal prints |
| `--run takes a stamp, not a path: "../elsewhere"` | a stamp is one directory name, and `..` in a flag is how a verb reads a directory nobody in this project wrote | name the directory, not a path to it |
| `export needs --out DIR: the directory an edition is copied into` | an edition is copied where someone says, and there is no default target | `calotype export --out editions/smoke` |
| `editions/smoke already holds 3 files - an edition is never merged into half of one` | two editions in one directory is neither edition, and a stale one would look finished | empty the directory, or name a new one |
| `editions/smoke is a file, and export copies into a directory` | `--out` named a path that exists and is not a directory | name a directory, or delete the file |
| `runs/<stamp>/images resolves inside runs/, where the run's own files live - export copies an edition out, so name a target outside runs/` | `--out` aimed the copy inside `runs/`, the tree the run's log and images are read from: `--out runs/<stamp>/images` would copy an edition onto itself | name a directory outside `runs/`, such as `editions/smoke` |
| `runs/<stamp>/images/0002__...png is missing, and the log calls step 0002 done - export copies a whole edition or none of it` | the log says the step happened and the file is not on disk, so the edition is a hole | restore the file, or export a run that is whole |
| `no step in runs/<stamp>/ is done, and there is nothing to export yet` | no image in that run is one the log calls done | finish it with `calotype resume`, then export |
| `no runs in runs/ - a run writes one under its stamp, and there is nothing to export yet` | the project holds no run at all, in the wording `export` and `verify` give the refusal | `calotype run`, then the verb again |
| `--out takes a file, not a directory: drafts` | `expand` writes one page, and `--out` names that page; a directory would be renamed over rather than filled | name a file: `--out drafts/smoke.md` |
| `calotype.json names no ollama.textModel` | `expand` has to ask a model for the longer sentence, and the project file emptied the key | set `ollama.textModel`, or delete the line and take the default `qwen3:8b` |
| `calotype.json names no ollama.visionModel` | `critic` has to ask a model to read an image back, and the project file emptied the key | set `ollama.visionModel`, or delete the line and take the default `qwen3-vl:8b` |
| `runs/<stamp>/images/0002__...png is missing, and the log calls step 0002 done - critic reviews the edition the record describes, or none of it` | the log says the step happened and the file is not on disk, so there is no image to show the model | restore the file, or review a run that is whole |
| `runs/<stamp>/images/0002__....json records no prompt, so there is nothing to read the image against` | the sidecar is there and says nothing about the sentence its image came from | render the step again, or fix the sidecar from the log |
| `no runs in runs/ - a run writes one under its stamp, and there is nothing to review yet` | the project holds no run, in the wording `critic` gives the refusal `export` and `verify` also give | `calotype run`, then `calotype critic` |
| `matte needs --key '#RRGGBB': the color to key out` | `matte` keys one color transparent and no `--key` was given | pass `--key '#FF00FF'` |
| `--key "magenta" is not a #RRGGBB color (for example #FF00FF)` | the key is a hex color, not a name | quote `--key '#FF00FF'` |
| `--tolerance "256" is not a whole number from 0 to 255` | tolerance is the greatest per-channel difference from the key, and a channel holds 0..255 | pass `--tolerance 5`, or drop it for the exact key |
| `no step in runs/<stamp>/ is done, and there is nothing to matte yet` | the run has no done image to key | finish it with `calotype resume`, or name another run |
| `runs/<stamp>/images/0002__...json is missing, and the log calls step 0002 done - matte keys the edition the record describes, or none of it` | the log says the step happened and its file is not on disk, so `matte` refuses before writing any pair | restore the file, or key a run that is whole |
| `runs/<stamp>/images/0002__....rgba.png is missing, and its matte record is on disk - export copies a whole matte pair or none of it` | a matte pair is one record and one image, and export refuses half of one | rerun `calotype matte`, or remove the leftover half |
| `--size "16" is not a whole number from 32 to 512` | the thumbnail edge is a whole number from 32 to 512, default 160 | pass `--size 160`, or drop the flag |
| `no step in runs/<stamp>/ is done, and there is nothing to contact yet` | the run has no done image to draw | finish it with `calotype resume`, or name another run |
| `runs/<stamp>/run.json is missing - contact records the profile the edition was made from, and a run writes its manifest before its first image` | the manifest the sheet reads for the profile, template and grid is not on disk | restore the manifest, or contact a run that is whole |
| `runs/<stamp>/run.json names no profile, so the sheet has nothing to say about how the edition was made` | the manifest holds no `profile.name`, so `contact.md` cannot name the edition it drew | restore the manifest, or contact another run |
| `runs/<stamp>/images/0002__...png is missing, and the log calls step 0002 done - contact draws the edition the record describes, or none of it` | the log says the step happened and its file is not on disk, so `contact` refuses before writing any sheet | restore the file, or contact a run that is whole |
| `"badge" is not a slot - the slots are emblem, icon-512, icon-192, tray-32, banner, card, and emblem is the default` | `assets --slot` names one of the sizes the sibling projects vendor, and the table is closed so two spellings can never mean one file | name one of the six |
| `no step in runs/<stamp>/ is done, and there is nothing to write yet` | `assets` writes what the log calls done, and the log has no done step | `calotype run`, then `calotype assets --slot banner` |
| `runs/<stamp>/images/0002__...png is missing, and the log calls step 0002 done - assets writes the edition the record describes, or none of it` | a done step's image or sidecar is gone, so an asset would describe a render nothing on disk can explain | restore the file, or write assets from a run that is whole |
| `assets has no --key to apply --tolerance to - name the color, or drop the tolerance` | `--tolerance` says how near the key a pixel may be, and with no key it decides nothing | add `--key '#RRGGBB'`, or drop the tolerance |
| `templates/card.md: render: feed - "feed" is not a slot - the slots are emblem, icon-512, icon-192, tray-32, banner, card, and emblem is the default` | a template's `render:` names one of the sizes the sibling projects vendor, and the table is closed | name one of the six, or remove the line |
| `render: card names a size, and the duck service returns the size it chooses - drop the line, or render at a ComfyUI profile` | a duck render asks a service for a picture and the service decides the pixels it returns, so a preset would be a claim about a size nobody promised | drop `render:` on a duck profile, or render the edition on a ComfyUI profile that fills the size into the graph |
| `templates/plain.md: render: nothing and templates/card.md: render: card - one edition renders at one size` | repeated `--template`/`--vars` pairs form one edition with one manifest, one log and one size | give both pairs the same `render:` line, or price them as two editions |
| `editions/card already holds 3 files - an asset folder is never merged into half of one` | `assets --into` writes a whole slot, and a folder holding anything else is neither the old set nor the new one | empty the folder, or name a new one |
| `editions/card is a file, and assets writes into a directory` | `--into` named a path that exists and is not a directory | name a directory, or delete the file |
| `runs/2026-12-30T14-00-00-000Z/out resolves inside runs/, where the run's own files live - assets writes a slot out, so name a target outside runs/` | `--into` aimed the write inside `runs/`, the tree the verb reads and the log describes | name a directory outside `runs/`, such as `editions/card` |
| `calotype.json engine.provider is "replicate" - name comfyui or duck` | `engine.provider` selects the image engine, and only `comfyui` and `duck` exist | set `"provider": "comfyui"` or `"duck"`, or remove the key for ComfyUI (see `install.md`) |
| `calotype.json duck.url is empty - point it at the duck-ai-api server, like http://127.0.0.1:4141` | the duck engine is selected and its URL key was emptied | set `duck.url`, or delete the line and take the default `http://127.0.0.1:4141` |
| `calotype.json duck.model is empty - name the image model, like gpt-4o-mini` | the duck engine is selected and its model key was emptied | set `duck.model`, or delete the line and take the default `gpt-4o-mini` |

## exit 2 - the machine

| Says | Why | Fix |
|---|---|---|
| `engine unreachable at http://127.0.0.1:8188/system_stats: fetch failed` | ComfyUI is not listening: it is a service this tool talks to and never starts | run `run_nvidia_gpu.bat`, then `doctor --live` (see `install.md`) |
| `engine unreachable at ...: no answer within 8000 ms` | the port is bound and the process is not answering yet | a cold portable install takes minutes; wait and retry |
| `engine answered 400 at /prompt: KSampler (node 3) - ...` | the graph asked for a node or an input this installation has not got, and the engine named the node | fix that node in `graphs/<family>.json`, or install what it names |
| `engine did not finish within 1800 s` | a step outlived the 30-minute deadline, and the steps the log calls done stay done | `calotype resume` finishes the rest |
| `duck unreachable at http://127.0.0.1:4141/health: fetch failed - duck-ai-api is a separate server; start it (npx duck-ai-api@latest), then retry` | the duck-ai-api server is not listening: `doctor --live` and `eject` probe its `/health`, and `run` and `resume` post to it | start it (`npx duck-ai-api@latest`) or point `duck.url` at the server you run (see `install.md`) |
| `duck answered 502 at /v1/images/generations: upstream_error: ...` | the wrapper is up and the upstream request failed; a 502 while `b64_json` was requested often means upstream only produced an image URL | read the wrapper's message, retry once, or let `calotype resume` reconcile the shot |
| `duck answered /v1/images/generations with something that is not JSON` | the URL answers something that is not the OpenAI-shaped JSON route | point `duck.url` at the duck-ai-api server, not another service on that port |
| `duck answered /v1/images/generations with 123 bytes that are not a PNG or JPEG` | the route answered, and the bytes are neither format this tree writes | read the body printed with the refusal, fix the wrapper or model, then rerun `calotype resume` |
| `derived: {"source":"jpeg","output":"jpg","reason":"progressive JPEG (SOF2) is not decoded here"}` in a sidecar | the answer was a JPEG this build has no decoder for, so the image was kept exactly as it arrived | open the `.jpg` as it is, or have the route answer baseline JPEG or PNG; the file is the service's bytes, not a converted one |
| `duck answered /v1/images/generations with no image data` | the JSON answer carried neither `b64_json` nor a `url` in `data[0]` | check `duck.model` and the wrapper's log, then `calotype resume` |
| `runs/<stamp> cannot be created` | the directory cannot be written: permissions, a read-only drive, no space | fix the path or the drive |
| `runs/<stamp>/images/0002__...png cannot be read: EACCES: permission denied` | the file is there and the machine will not hand it over, so `verify` reports the machine rather than a bad image | fix the permission or the drive, then run it again |
| `not a verb: runn` | the first word is not a verb | `calotype help` |
| `ollama unreachable at http://127.0.0.1:11434/api/chat: fetch failed` | Ollama is not running, and `expand` and `critic` are the verbs that need it - `doctor --live` only probes it; a critic run that fails mid-review keeps the sections already answered in `runs/<stamp>/critic.md` | start Ollama, then `ollama pull` the model the verb names (see `install.md`), then rerun the verb |
| `ollama answered 500 at /api/chat` | the sidecar is up and refused; the body usually says `model not found`, and a critic run that fails mid-review keeps the sections already answered in `runs/<stamp>/critic.md` | `ollama pull` the model `ollama.textModel` or `ollama.visionModel` names, or point the key at one you have, then rerun the verb - the page is rewritten from the first image |
| `ollama answered the row at vars/example.csv:2 (oak desk) with an empty sentence` | the model answered with whitespace, and a heading with nothing under it is not a prompt | run it again, or name a larger `ollama.textModel` |
| `ollama answered the image at runs/<stamp>/images/0002__...png with an empty review` | the model answered with whitespace, and a heading with nothing under it is not a review; sections already answered stay in `runs/<stamp>/critic.md` | run it again, or pull the vision model: `ollama pull qwen3-vl:8b` |

## exit 1 - a check found something

| Says | Why | Fix |
|---|---|---|
| `FAIL  0002  KSampler: ...` beside `counts  2 planned, 1 done, 1 failed` | the engine refused one image and the edition carried on: the step is a hole in the counts, not a reason to stop | read the reason, fix it, `calotype resume` |
| `FAIL  <message>` followed by a stack | a bug in this tool rather than in your project, which is why it does not exit 3 | copy the stack into an issue; the project is fine |
| `warn  runs/<stamp>/events.jsonl:12 is not a whole line` | a kill landed mid-write; the half-written line is dropped and everything before it stands | nothing: the run is what the rest of the log says |
| `warn  runs/<stamp>/events.jsonl:9 is not an event - the log was edited` | a line that is not this tool's, in the middle of the log | the events around it are still true; stop editing the log |
| `warn  seq 7 comes after seq 9: the log was edited` | `seq` increases by one per event, and a log that goes backwards was edited | the fold reports it instead of guessing; work from the evidence you have |
| `FAIL  runs/<stamp>/images/0002__...png  is missing, and the log calls step 0002 done` | the log says the image was written and the file is gone: a hole in the edition, and `verify` says so rather than skipping it | restore the file, or render the run again |
| `FAIL  runs/<stamp>/images/0002__...png  sha256 1a2b3c4d5e6f is not the 9f8e7d6c5b4a its sidecar records` | the PNG changed after the run wrote it, or the record beside it did | a re-encode is not a render: find what rewrote the file before trusting it |
| `FAIL  runs/<stamp>/images/0002__...png  sha256 1a2b3c4d5e6f is not the 9f8e7d6c5b4a the log recorded` | the sidecar agrees and the log does not, so the record of the run itself moved | the log is the record; one digest apart is a file that changed after the run |
| `FAIL  runs/<stamp>/images/0002__...png  412334 bytes on disk, and its sidecar records 412330` | the byte count is a second, independent check of the same file | the same fix as the digest: something rewrote it |
| `FAIL  runs/<stamp>/images/0002__...png  is one color, so nothing was drawn` | the hash is right and the picture holds one color - a keying workflow, a dead card, a matte over the whole frame - which no digest can see | read the prompt and the workflow; `critic` on that image usually names what is missing |
| `FAIL  runs/<stamp>/images/0002__...png  is 1024x1024, and its sidecar records 512x512` | the frame is not the size the run recorded, so it is not the file the run wrote whatever its hash says | a resized copy is not a render: put back the file the run wrote, or render the step again |
| `FAIL  runs/<stamp>/images/0002__....json  records no width and height, so the size of the frame was not compared` | a sidecar written without the two fields a renderer's own report fills in | render the step again: the record is written beside the image it describes |
| `skip  runs/<stamp>/images/0002__...png  could not be read: the file holds no IDAT, so there are no pixels to read` | the file is not a PNG this reader opens - an auth proxy's login page saved under a `.png` name, or a download cut short | replace the file or render the step again; a skip never moves the code |
| `FAIL  runs/<stamp>/images/0002__....json  records no sha256, so there is nothing to compare the pixels with` | a sidecar this tool did not write, or one that was edited | rewrite the sidecar by rendering the step again, and keep the file you have |
| `skip  runs/<stamp>/images/0002__...png  the log recorded no sha256 for step 0002, so only the sidecar was compared` | a `step.done` from before the digest was recorded has nothing to compare against, and a skip is not a pass | nothing: the sidecar check still held, and a skip never moves the code |

## exit 4 - a stop you asked for

| Says | Why | Fix |
|---|---|---|
| `stop  paused on SIGINT after 2 of 6 images` | one Ctrl-C finishes the image in flight and appends `run.pause`; `resume` answers the same signal the same way, and its count is the images that verb rendered | `calotype resume` renders the rest |
| `stop  paused on the .pause file in the run's directory` | something outside the process asked for the same stop, from a host that cannot send it a signal | `calotype resume` renders the rest |
| `stop  the 30-minute budget ran out after 4 of 6 images` | `--max-minutes` was read at an image boundary, and the log stayed whole | `calotype resume` renders the rest |
| `stop  aborted on SIGINT after 4 of 6 images` | a second Ctrl-C means stop now - in `run` or in `resume` - and the log is whole all the same | `calotype resume` renders the rest |
| `stop  the 1-minute budget ran out after 2 steps` beside `elapsed 1.0 min` | `calotype status` reads the stop's reason and budget minutes from the log's `run.pause` and the elapsed minutes from the timestamps of the segment that stopped; a resume that answers the stop prints neither | `calotype resume` renders the rest |

The one stop this table cannot list is the one that prints no `stop` line at all, because it exits 0: a
Ctrl-C that lands while the last image of a `run`, or the last remaining one of a `resume`, is
rendering is not a stop. The edition is rendered, so the log ends on `run.end` and the code is what the
counts earned - a `run.pause` there would name a `resume` that can only be the empty pass.

## What to read next

- `docs/cli.md` - what each verb prints, writes and exits with.
- `docs/install.md` - ComfyUI, the weights, the optional duck-ai-api engine and the eject proof, which is where exit 2 usually ends.
- `docs/prompts.md` - the `warn` lines a `plan` prints about the sentence.

