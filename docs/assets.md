# art assets for the other projects

calotype renders an edition; `assets` cuts each done image to the size one of the other projects
vendors, and writes a manifest that ties the file back to the render. A template's `render:` names the
slot, so the edition is drawn at that slot's own size and the cut never enlarges anything; `--into`
writes the result straight into the project folder. This page is the recipe: the slot table, a
template, the commands, and what the tool will not do.

The sizes are the ones the sibling trees already carry, read in their checkouts on 2026-12-30:
Videodyne's `art-source/networks/calotype/banner/` holds 1024x576 frames, skipparr's
`docs/branding/icon-512.png` and `social-card.png` are 512x512 and 1200x630, and its tray icon is 32x32.

## The slots

| Slot | Pixels | Renders at | What vendors it |
|---|---|---|---|
| `emblem` | 1024x1024 | 1024x1024 | the square an emblem or lockup is drawn at; the default |
| `icon-512` | 512x512 | 512x512 | an app icon and a PWA 512 |
| `icon-192` | 192x192 | 192x192 | a PWA 192, the size a launcher rounds |
| `tray-32` | 32x32 | 32x32 | a tray icon and a favicon |
| `banner` | 1024x576 | 1024x576 | a Videodyne network banner, 16:9 |
| `card` | 1200x630 | 1200x640 | a link card or social card |

A name outside the table is a plan error that lists all six: two spellings for one file is how a
project ends up with a 1024x576 picture in a 1200x630 slot.

The render size is the slot's own pixels rounded up to the 16 a FLUX latent grid divides, and `card` is
the one that moves: 630 is not a multiple of 16, so a card is drawn at 1200x640 and the 1200x630 slot is
a ten-pixel center crop of it with no resample at all. That is the point of rendering at a preset: the
file you vendor is never a blurred enlargement.

## A template

```markdown
---
profile: klein-4b-fp8
render: card
---
a single brass signal ring over deep navy, thick even strokes, flat mid-century vector shapes,
centered, filling the frame
```

The body says what fills the frame, not what to leave out: FLUX.2 has no negative prompt and reads a
negation as an instruction to include the thing. `docs/prompts.md` has the grammar. `render:` takes any
of the six names; a duck profile refuses it, because that service returns the size it chooses.

## Cut the assets

```powershell
calotype plan --template card
calotype run --template card
calotype assets --slot card --into editions/card
```

`plan` prices the edition at 1200x640 and `run` draws it there. On a two-row edition the `assets` call
printed (2026-12-30):

```text
asset   editions/card/0001__signal-ring__s2878451642818454.png  1200x630 from 1536x1024 (down)
asset   editions/card/0002__level-bars__s2589455081698540.png  1200x630 from 1536x1024 (down)
wrote   editions/card/ - 2 images at 1200x630
```

and `editions/card/assets.json` recorded `version`, the slot, `into: "editions/card"`, and one entry per
image: the step, the source under `images/`, the bare file name, both `sha256` values, the byte count,
the crop rectangle and `scaled`. The first card was 107845 bytes. Without `--into`, the same slot lands
under `runs/<stamp>/assets/card/`, with the file path spelled under `assets/`.

A badge or an icon with no ground wants the background keyed out before the crop, so the soft edge
keeps its gradient instead of wearing a fringe of the old color:

```powershell
calotype assets --slot icon-512 --key '#0B1B2B'
```

That writes the same slot with the keyed pixels transparent, records `key` and `tolerance` in
`assets.json` and the keyed count on each image, and adds the count to the `asset` line.

## What lands where

Copy the folder the project wants out of the run, or point the project's own tooling at it:

- Videodyne reads `art-source/networks/<network>/` - the banner is the `banner` slot, the emblem and
  lockup are `emblem`, and a keyed badge is `assets/icon-512/` with `--key` on the ground color.
- skipparr reads `app/assets/icon.png` and `docs/branding/` - `icon-512` and `card`.

The manifest is the provenance: a file in another tree still names the run, the step and the seed it
came from, so a defect is one `calotype verify` away from the render that made it.

## Limits

- PNG only. No SVG is written and no JPEG is encoded; a card is larger than the JPEG the same frame
  would make, and a project that needs one converts it in its own build.
- No text burned into the pixels. A model draws letters it cannot spell; put type on the page in the
  project that owns the brand, where it can be corrected.
- No upload. `assets` writes under `runs/<stamp>/assets/`, or into the empty folder `--into` names, and
  nowhere else; it never commits, so the copy into another tree is your step, and `export` is the verb
  that copies a whole edition out.
- A `.jpg` step is a `skip` line, because the crop reads PNG pixels; the manifest still lands with the
  images it did write.
- A source smaller than the slot is enlarged, and the line says so with `(up)`. `render:` is how you
  avoid it: the edition is drawn at the slot's own size, so every file that ships is a shrink or a crop.
