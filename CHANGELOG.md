# Changelog

The fold of `git log`: one bullet per commit, under the heading the commit's own type names - `feat`
is Added, `fix` is Fixed, `docs` is Docs, `test` is Tests, and anything else is Changed. Newest
first, one line each, so a reader can hold a bullet against the commit it names.

The line ships in the commit that makes the change. A line written then cites no sha, because the sha
does not exist until the commit does; the fifty lines under `0.1.0` were folded from
`git --no-pager log` on 2026-12-03, after the fact, and each cites the seven characters it was read
from.

`.githooks/pre-commit` refuses a commit that stages no new bullet, and `npm run hooks` arms that gate
in a clone. `test/changelog.test.js` holds the shape and joins the newest dated section to the
`version` in `package.json`, so a bump without a section is a red suite.

Headings are [Keep a Changelog](https://keepachangelog.com/1.1.0/) 1.1.0, and versions are SemVer.

## [Unreleased]

### Fixed

- poll `/system_stats` over a settle window after `eject`'s `/free` instead of reading the card once before the ComfyUI worker acts, because a 3 GiB unload printed `0.0 GiB reclaimed - the engine took the request and unloaded nothing` (#19): `eject` reads the card every 250 ms for up to 2 s, stops early only once free VRAM has risen and held for one interval, and prints the settled difference with the elapsed wait, so `0.0` is reported only after the whole window; the clock is injected so the suite proves delayed rise, early settle and full-window zero without sleeping (`test/control.test.js`: 1 new test, 2 updated - 3 in the eject block).
- keep every critic answer already bought when a later image fails, because the page was written once after the last vision call and one 5xx at minute 22 discarded the whole review: `reviewEdition` wrote `runs/<stamp>/critic.md`'s header before the first call and rewrote the page through `writeAtomic` after each answer, so a failure at exit 2 leaves the sections answered so far, and `test/critic.test.js` proves the header is on disk during the first call and a second-call 500 leaves the first section and the run's full image count.

### Added

- put `--select NAME[,NAME]` and `--from NAME` on `calotype plan`, because the grid could only be priced whole and one named row or a tail of the grid had no price of its own (#9): both flags narrow the rows through `selectRows` before steps are built, the header and `images` line count the selection, steps number from 1 over it while each seed stays the one the whole edition derives, and `calotype help`, `docs/cli.md` and `test/plan.test.js` name the flags, the `--from` intersection and the unknown-name refusal at exit 3.
- read a grid selection once in `selectRows` (`src/vars.js`), naming rows by the first-column slug and starting at a row with `--from` measured from the top of the full grid, because `plan`, `expand` and `run` have to agree on what a selection means before any of them accepts the flags (#9): the reader returns matching rows in grid order and refuses an unknown name, an ambiguous name and an empty result with a plan error naming the flag (`test/vars.test.js`: 3 new tests).
- put `--wait MS` on `calotype eject`, the settle window the verb polls `/system_stats` for after `/free` (default 2000 ms, every 250 ms, `0` reads once), because a card that unloads slowly needs more than the default and a script needs to cap the wait without editing the tool: the flag is declared in `VERB_FLAGS.eject`, named by `calotype help` and `docs/cli.md`, validated as a non-negative whole number of milliseconds with a plan error at exit 3, and covered by `test/args.test.js` and `test/control.test.js` (1 new args test and 4 new control tests - `--wait 0`, `--wait 500` matching the full window's 0.0, and bad or missing values refused before the engine is asked).
- price a silent profile's minutes from the median `step.done` `ms` the project's own run logs already hold, instead of printing `unknown` while the measurement sits on disk, because the estimate an operator sizes a batch by should not live only in a stopwatch and two profile edits (#23): `plan` folds each manifest and log under `runs/` whose profile and graph match the edition, takes the median done step, prints `measured over K done steps in R runs` beside the profile-silent reason, skips a run directory no reader can make a log from, and keeps `expect.secPerImage` in front when the profile sets it (`test/plan.test.js`: 2 new tests - the median across runs ignores another profile, another graph and a failed step, and a profile that says 15s each keeps its own line - 469 in the suite against 467).
- put `--accept-license` on every verb that meets the licence refusal, because the record of an acceptance the operator cannot type is a dead end with a fold behind it: the flag parses on `plan`, `run`, `resume` and `doctor` (and is refused, by name, on the nine verbs that read no licence), `calotype help` names it on each verb's block, `doctor` turns its licence FAIL into an ok line that says which flag moved it, and `docs/cli.md` and `docs/troubleshooting.md` answer the refusal under the exit code that carries it (`test/args.test.js`, `test/cli.test.js`, `test/doctor.test.js`, `test/docs.test.js`: 2 new tests - the dispatcher carries plan's refusal at exit 3 and the dry-run answers it with the flag, and a permitted profile prints the same bill with and without it - 466 in the suite against 464).
- write the `license.ack` the fold already reads into the log where it belongs, because `plan`'s refusal needed an answer the record can repeat: `run({ acceptLicense: true })` appends the acknowledgement as the journal's first event naming the licence it answers, `resume` lifts the refusal from that line in the fold - a run the flag started finishes without the flag - and a resume that meets a licence the log does not name records the flag's answer before its `run.resume` (`test/run.test.js`: 5 new tests - the refusal exits 3 before the engine is asked and leaves no directory, the ack survives the fold round trip, an acked resume needs no flag, a permitted licence records nothing - 464 in the suite against 459).
- refuse a profile whose licence the table does not allow at `plan`, because `license.ack` was a fold type with no writer and a non-commercial profile was fatal in `doctor` while costing nothing in `plan`: `src/plan.js` throws a plan error naming the licence, its note, and the `--accept-license` flag that will answer it when the flag lands, and both lifting answers are options the verb is handed rather than defaults - a per-call `acceptLicense` and a `licenseAck` that only lifts the licence it names (`test/plan.test.js`: 3 new tests - the refusal prints no report lines at exit 3, an ack for another licence answers nothing, and accepting moves no seed - 459 in the suite against 456).
- put `--dry-run` on the surface the operator types, because a verb nobody can name is a verb nobody uses: `run` declares the flag in `VERB_FLAGS`, the dispatcher passes `dryRun` through, `calotype help` and the `calotype run` page say what prints and that nothing is written (`test/args.test.js` and `test/cli.test.js`: the flag parses as a boolean of `run`, and one end-to-end dry run prints the preflight with `runs/` absent - 456 in the suite against 454).
- let the operator read `run`'s own preflight before the card is spent, because a `plan` that reads right and a run that stops on a profile mistake were only discoverable by paying for one: `run({ dryRun: true })` in `src/run.js` answers the stamp it would use, the graph and the weights it names, the card's memory against `expect.vramGb` with `doctor`'s own arithmetic, the step count the flags priced, and the word that nothing was written - before `mkdir`, before the journal, with no submission behind it (`test/run.test.js`: 5 new tests - 454 in the suite against 449 - and the scripted engine counts one `stats` call and zero submits).
- measure the small-size and contrast legs of the logo checklist, because a mark's real test is a favicon and not a 1024px preview: `pngScale` in `src/png.js` shrinks a frame by box means and refuses to enlarge, and `src/logo.js` answers the silhouette question at 16px and 64px and reads the ink against its modal ground with WCAG's own arithmetic - under 3:1 is a FAIL, between the floors passes with the shortfall named - all of it printed by `calotype verify --logo` as one `match` line per measurement, so the pixels the record already vouches for are now also asked what they look like shrunk (`test/logo.test.js` and `test/png.test.js`: 9 new tests - 449 in the suite against 440 before - and the e2e exits 1 on a 2.61:1 grey mark where the same frame at 21.00:1 exits 0).
- grade logo concepts from one checklist instead of prose, because the research split the judgement into gate and score and nothing in the tree held either: `src/logo.js` carries the six gate items and eight score items as named rows with their cheapest judge (`png`, `critic` or `human`), implements the png checks `verify` has not got - single-ink by colour bucket so anti-aliased edges still read flat, and the canvas-edge padding check - and `calotype critic --logo` builds its system message from the `critic` rows and prints the checklist before the first image is sent, so the reviews read under the rubric that produced them (`test/logo.test.js`: 9 pass - the photographic fixture fails single-ink at 50 colour buckets where a flat inset mark passes at 2, and a frame inked to the canvas edge fails the padding check by its own finding).

### Docs

- say in `docs/compat.md`, `docs/user-guide.md` and `docs/install.md` that `eject` polls `/system_stats` over a settle window and takes `--wait MS`, dropping the old caveat that both readings precede the unload and pinning the eject section's settle wording in `test/docs.test.js` (the flag and page are covered in `test/args.test.js`, `test/control.test.js` and `test/docs.test.js`).
- add docs/user-guide.md, the full human guide - concepts, every verb and flag, formats, workflows, limits and a proof appendix - and link it from the README docs table.
- say in `docs/cli.md` and `docs/guide.md` that `plan` measures a silent profile's minutes from the median done step in the project's own run logs, names the corpus on the line, and lets `expect.secPerImage` win when the profile sets it; a new project still reads `unknown` until it has runs (`test/docs.test.js`: 1 new test pins the plan section's measured-minutes wording - 470 in the suite against 469).
- say in `docs/cli.md` and `docs/troubleshooting.md` that `critic` writes its page as answers land, because the header and each section are on disk before a later call can fail and the operator should know the answers bought so far survive exit 2 (the behavior is covered in `test/critic.test.js`, `test/docs.test.js` stays green).
- write the logo recipe into `docs/prompts.md` and land `docs/logo-example.md` beside it with the template and grid inline, because FLUX is photographic by default and a flat mark has to be asked for as one: medium first, one idea per row, black ink before colour, the reversed row last, and the grid as the concept axes.
- add community templates: issue templates (bug report and feature request), SECURITY.md, CONTRIBUTING.md and CODE_OF_CONDUCT.md.

### Changed

- link the v0.1.0 release notes from the README docs table and name the first tag in the status paragraph, so a reader meets the release without opening the changelog first.
- date the `[0.1.0]` changelog section at 2026-12-19 and cut `v0.1.0` as the first release, because the version `package.json` and `calotype --version` have carried since 2026-12-03 had no tag and no notes page to read.

## [0.1.0] - 2026-12-19

First release: tagged `v0.1.0` on 2026-12-19, with the notes published on the GitHub release page.
The bullets below fold the commits that built the tool from 2026-12-03 through this release.

### Added

- open the pixel `verify` has only ever hashed, because an edition can print a `match` for every image over a crimson key field and a frame with nothing drawn in it (#20): `checkStep` reads each frame through `src/png.js`, a frame holding one color is a `FAIL` (`is one color, so nothing was drawn`), and a frame whose size is not the `width` and `height` its sidecar records is a `FAIL` naming both pairs - as is a sidecar that records neither, the way it already fails one that records no `bytes`. A frame the codec cannot read is a `skip` carrying its reason, because a comparison not made is not one that failed, and `worstOf` puts `FAIL` above `skip` so a refusal cannot hide a failure beside it. `test/evidence.test.js` writes real PNGs at the recorded size through `test/png-fixture.js`, so a flat frame, a smaller one and an auth proxy's login page each reach the check they name: 23 pass in that file and 431 in the suite, and the four new tests failed against the previous `src/evidence.js` with `expected: 1` on the exit code.
- read a PNG with the standard library, because `verify` compared a hash and the tree's only contact with the format was the eight bytes `shots.js` checks at the door: `src/png.js` walks the signature, IHDR, the concatenated IDAT, `inflateSync` and the five row filters, and `pngSize`, `pngColors` and `pngRead` answer with the frame's size and one RGB triple per pixel whatever the encoding was. Truecolor, palette and alpha frames are read at 8 bits, alpha dropped; every other frame - a depth it does not read, an interlaced one, a chunk that runs past the end, an IDAT that will not inflate - comes back as `{ ok: false, reason }` and never as a throw, because the verb that cannot read one image prints a `skip` and goes on. `test/png-fixture.js` builds each frame in memory with a CRC32 per chunk, so the suite reads a real PNG with no file on disk and no engine, and a 16x16 frame written by the Windows encoder on 2026-12-17 - `System.Drawing`, which this tree never touches - decoded to its 2 colors with `255,200,40` in the first pixel and `10,60,180` in the last, which is what was painted.
- check the two Ollama models `expand` and `critic` name against the tags the sidecar holds, because `doctor` asked `/api/version` and stopped there: on the machine the first real edition was rendered from it printed `ok ollama 0.40.19 at http://127.0.0.1:11434` while holding neither `qwen3:8b` nor `qwen3-vl:8b`, and the first `expand` would have refused at exit 2 three verbs later. The line is `ollama.models`, read from `GET /api/tags` through the client `src/ollama.js` already had, and it stays a `warn` and never a `FAIL` so a download nobody asked for cannot move the exit code; a held `latest` tag satisfies a wanted tag of the same base name, because `qwen3:latest` and `qwen3:8b` are one set of weights published twice.
- print a `step` line per image while `resume` renders, because `run` printed one from its loop at `src/run.js:577` and `resume` called the same `renderStep` at `:867` and threw its answer away: finishing 180 of 200 images after a kill was a blank screen until the report, and the operator could not tell a card that had stopped from one that was still working. `resume` now reads the same `say` seam `run` does - its warnings drained before the first image, one `step` line per image at the edition's ordinal, the report under a blank line - and a caller that hands in no `say` gets the lines back exactly as before.
- record `--skip N[,N]` in a run's log, because `step.skip` was folded, printed and honored with nothing in the tree that appended one: `0 skipped` was a count no log could move, and a step the operator had decided against came back at every `resume`. The events are appended before the first image, in step order, so the decision reads where it was made; a skip past the edition is exit 3 naming the count, and one that leaves nothing to render is the empty pass `--limit 0` already refuses.
- print a `step` line per image while `run` renders, because a six-image edition printed nothing for 239.6 s and a hung render looked like a working one; the line carries the `ms` the step's own event records, so the screen and `events.jsonl` are one measurement.
- critic reviews a finished edition with the vision model (ac0cd8c)
- expand turns a grid row into a longer sentence (74e53b3)
- one module speaks to the sidecar, and doctor asks it (36c9dd1)
- export copies what the log calls done (b9d4121)
- verify hashes the pixel against the sidecar (d09346b)
- fold a run's log into run.csv, so an edition opens in a spreadsheet (b9e04eb)
- print the GiB /free actually freed, so eject is a measurement and not a success line (79b28b9)
- lint the sentence on the line it sits, so a negation is a warning before it is an image (1b5c372)
- stop on the clock between images, so --max-minutes costs the edition and not the card (5a5c75e)
- pause at an image boundary on SIGINT and abort on the second, so a stop costs the image in flight and not the edition (ac6cea9)
- finish the steps a run log does not call done, so a kill costs the images it lost and not the edition (483b0f7)
- submit the edition a step at a time, so the manifest counts what the log says and not what a counter hoped (bb5589a)
- write the image beside its record, so a kill leaves a record and never an image (1179642)
- load the graph a profile names and fill only what it declares, so a file missing FluxGuidance stops at exit 3 instead of at the engine (438b4f0)
- print the fold as calotype status, so what is left is a question for the log (993d5cb)
- read the log with its holes, so a torn line warns and an edited one is named (b09303d)
- fold the log into one status, so a resume asks the record and not the directory (648e683)
- append one event and flush it, so a kill can tear only the last line (551a32a)
- price an edition from a template and a grid, so plan opens no socket (d6d6c5b)
- name an image NNNN__slug__sSS, so a 60-character Windows name is decided before the render (11ab273)
- derive the seed from the four parts a render reads, so a wording change is a new edition (82ddb92)
- parse a grid as a documented CSV subset, so a short row stops at exit 3 (d5ffdd3)
- parse a template as flat frontmatter and placeholders, so a nested key stops at exit 3 (2beb147)
- scaffold calotype with the ComfyUI client and doctor (0cf6617)

### Changed

- say `match` where `verify` printed `ok`, because `doctor` prints `ok`, `warn` and `FAIL` about the machine and one word with two meanings in one tree is a grep that answers wrong (#20): a pass is a comparison this verb made and found true, so `counts.ok` became `counts.match` and `LEVEL_WIDTH` moved to 6 so the wider word still leaves the gap after it. `src/cli.js:302` reads `code` and not `counts`, so no other verb moved; `docs/cli.md` and the transcript in `docs/guide.md` print the word the verb prints, `doctor`'s `ok` is untouched, and `test/evidence.test.js` asserts that no line of `verify` output says `ok`. `critic` prints its per-image line through the same column, so `read` and `skip` moved with the wider one and `test/critic.test.js` pins the new spacing; the `critic` block in `docs/cli.md` printed `read` four spaces wide while the verb has printed one since `ac0cd8c`, and the page now shows the two the printer emits.
- publish `19 of 20` in `docs/platforms.json` and its count badge, because carving `20-verify` moved the fold and the published pair still said `19 of 19`: `doctor` refused the stale count (`docs/platforms.json:2 publishes 19/19; this tree folds 19/20`) and `rundown badge update` wrote both files, because the count is written by the fold and never by hand. `docs/badges/progress.svg` is the renderer's output for the same pair, and `node scripts/badges.mjs --check` reads `ok 2 badge(s) current`.
- publish the plan's count as a rendered badge, because the README's Status section described the tool and never said how far the plan had got: `docs/platforms.json` is the entry, `scripts/badges.mjs` renders `docs/badges/<id>.svg` from it, `.github/workflows/badges.yml` runs the renderer under `--check` on every pull request, and the count is folded from the segment pages that name `Platform: cli` - 19 of 19 - so a reader sees the number without opening the local show, and `doctor` refuses a published pair the clone no longer folds.
- store `src/state.js`, `docs/guide.md`, `docs/cli.md`, `test/state.test.js` and `test/status.test.js` as LF, because the step that added the `partial` word wrote CRLF over all five and `cfc5a2b` read as a 1250-line rewrite; the tracked tree is LF on disk now, so the next step starts from LF rather than from a working copy git had been carrying as CRLF.
- store `test/graph.test.js`, `test/plan.test.js` and `test/run.test.js` as LF, because the edit that moved seven pins wrote CRLF over all three and `01abdf4` read as a rewrite.
- store `src/doctor.js` and `test/doctor.test.js` with LF, because the edit that changed seven lines wrote CRLF over the whole file and `c661eca` read as a rewrite.
- init names the weights ComfyUI ships (ef4ccba)
- one listing decides both what is printed and what is opened (f0a86da)

### Fixed

- spell it license, artifact, behavior and judgment across 22 tracked files, because the tree held two dialects and the pull request template was about to make it three: `git --no-pager grep -inE '(artefact|colour|behaviou|recognis|summaris|licenc|judgement|honour)'` matched 55 lines - comments and pages, four strings a person reads (`unknown license` and the OpenRAIL note `doctor` prints, and the `profiles/NAME.json  model files, size, steps, license, expected VRAM` line `calotype help` prints), one module-local function at `src/state.js:208`, and the two sentences `expand` and `critic` send the model at `src/expand.js:39` and `src/evidence.js:420` - and it matches none now. `test/profiles.test.js:36` moved with the refusal it asserts; the JSON key stays `license`, which it already was; and the `cancelled` state at `src/run.js:306` is left alone, because a folded log already holds that word and respelling it would strand every log written before this commit.
- stop `init` writing `scheduler: "simple"` into a profile whose own graph declares no scheduler, because `run` names every render key the graph cannot read (`src/run.js:195`): the first image of the first run of a project nobody had edited printed `warn klein-4b-fp8.scheduler is "simple", and graphs/flux2.json declares no scheduler` on every image after it, and the fixture profile at `test/tree.js:46` never carried the key at all. A profile `init` writes is now one its own graph can honor, and `test/init.test.js` holds it there by reading `RENDER_KEYS` against `graphs/flux2.json`.
- report a pause over a log a `--limit` run already closed as `paused` rather than `partial`, because `runStatus` tested `state.run.closed` before `state.run.paused`: a `resume` appends `run.pause` to a log `run.end` closed, the fold then holds both, and the one word a person reads named the ending - hiding the verb, `resume`, that answers the pause. `paused` now outranks the ending, `aborted` and `failed` keep their places above it, and a closed log no stop touched still reads `partial`.
- finish a `run` or a `resume` that was interrupted during its last image instead of appending a `run.pause` to a log whose every step is `done`: both loops asked `control.pending` after every image and the last one included, so the log said `paused`, `stopLine` named a `resume`, and that `resume` was the exit-3 empty pass - a run with no verb that would finish it. A stop with no image left to wait for is discarded, the log ends on `run.end`, and the code is what the counts earned; the `run.pause`/`run.abort` before the last image are unchanged.
- unnest the four `expand` tests a missing `});` had left inside `test/expand.test.js:75`, because Node 22 cancels a subtest its parent never awaited (`test did not finish before its parent and was cancelled`) where Node 24 merely won the race: the three node 22 jobs were red at `8c0990c` on `not ok 181` and its subtests `1`-`4`, and the suite still read 403 pass because the four ran either way.
- re-pin the seeds `plan` prints and `run` submits to the weights `init` now writes, because `14-live/01-names` moved two render keys: the suite reads 389 pass and 0 fail where it read 382 and 7.
- a Ctrl-C during `resume` now finishes the image in flight and pauses instead of killing the verb: the resume owns the same `createControl` `run` does (`signals` is forwarded by `main`), asks it between the steps left, appends `run.pause`/`run.abort` instead of a `run.end` it did not earn, and disposes the listener in its `finally`, so the process still dies on Ctrl-C afterwards. The codes are `run`'s - a pause is 0, an abort is 4 - and a `stop` line names the remainder it was rendering.
- warn against the card's free memory as well as its total, so a profile that outgrows what is left of it is caught before the driver streams the rest from RAM.
- call a `--limit` run `partial` rather than `done`, because `run.end` closes the run and not the edition: `docs/guide.md` printed `status  done` above `2 remaining`, and `docs/cli.md` documented a `status  ended` the fold has no word for.
- name a profile by the file it lives in, so two profiles cannot share one (2809627)
- prove prose inertness with 200 draws, so the resume property is not three examples (e1434ee)
- hash only what a render reads, so a comment does not re-render the edition (1a35a00)
- check the engine url doctor was given, so a LAN address says so (3d3b4b7)
- keep the reason a prompt was refused, so a bad graph names its node (1ab0bac)
- fold a history entry to its state, so a failed render is not a finished one (119b7c9)
- map the exit code from the error type, so a crash is not a bad project (292a2a8)
- name the error a plan error, so the layer is in the type and not in TypeError (3c6cf98)
- read the version from package.json, and run the test files only (2672f3c)
- refuse a flag the verb does not read, and name the one it meant (80f9caf)
- read --live=true as a boolean, so the probe is not skipped (a8f03d5)

### Docs

- give `verify`'s two new failures and its codec skip a row in `docs/troubleshooting.md`, because the exit-1 table listed five lines of that verb and the page has to carry every line a person can meet: `is one color, so nothing was drawn`, `is 6x6, and its sidecar records 8x8`, `records no width and height, so the size of the frame was not compared`, and the `skip` that prints `could not be read: <reason>`. The rows for the digest failures already printed `FAIL  ` with two spaces, which is what the wider level column now emits; until this commit the verb printed one.
- ask for `Behavior` in the pull request template, because the section a reviewer reads was the last page in the tree spelling it the other way after `12852e7`: `.github/PULL_REQUEST_TEMPLATE.md` says `## Behavior` and `Owed: Behavior - <what was not exercised, and how a person would>`, and the bullet below that names the eight headings names the same word, so a branch that owes a section owes it under one name rather than two.
- add a pull request template with the eight sections a reviewer reads: `.github/PULL_REQUEST_TEMPLATE.md` is the body GitHub offers on a new pull request, because the body a person approves said a heading and one bullet while the step pages behind the branch carried the reason, the exits and the paths - the eight headings are `What`, `Why`, `Steps`, `Verification`, `Behavior`, `Docs`, `Refs` and `Ruling`, each with a comment saying what belongs in it under it, and the two lines a merge must not carry - `Owed:` and a `Ruling:` question - are named where the author will see them, so a branch that has not proved a section says so instead of writing prose that reads like evidence.
- keep a changelog, one line per commit, so the history reads without git (backfilled from the fifty commits that built `0.1.0`).
- run the master checkout from the extraction root (cc5043e)
- the guide quotes the run, not the code (bd49759)
- the install block names a command the tree can run (48727ee)
- the three verbs reach the pages and the help (1ad9e52)
- put the resume bullet back in its own section, so the page ends on --version (c1d14c8)
- name every flag the grammar reads in the help, so the surface is documented where it is met (ebaeb8c)
- say what each verb does rather than what it does not, so the README is the claim it can keep (df972c1)
- answer each failure under the exit code that sent you there, so the sentence is searchable (02f9aee)
- document every verb on one page, so a verb is done when a stranger can read what it exits (6326084)
- keep the plan out of the repository (c183d20)
- land the plan, the evidence it rests on, and the install page (353a187)

### Tests

- assert the layout in segments, so the suite is green on a filesystem that is not this one (eaa29f7)
- close the docs test where it ends, so its sections are tests and not cancelled subtests (97c12e0)
