# A logo edition, inline

The recipe in [docs/prompts.md](prompts.md) as two files you can copy: `templates/logo.md` and
`vars/logo.csv` in a project `calotype init` has written. The edition is four rows - one per logo type
the brief is open on, with the reversed pair last - so a first look costs four images, not forty.

## The template

`templates/logo.md`:

```markdown
---
profile: klein-4b-fp8
count: 1
---
{{medium}}: {{subject}}, {{ink}} on a {{background}} background, solid fill, crisp clean edges, generous negative space, even margins framing the mark
```

The body opens with `{{medium}}`, so every row leads with the medium - `flat minimalist vector logo`
and its kin - before the model meets the subject. The execution clauses all name what the frame holds;
the body carries no `no gradient`, because on FLUX.2 that is a request for one. There is no `negative:`
line: the field is inert for this graph, as the prompts page says.

## The grid

`vars/logo.csv`:

```csv
subject,medium,ink,background
a fox head built from three triangles,flat minimalist vector logo,black ink,solid white
"""ATLAS"" set in bold geometric sans-serif letterforms",flat minimalist wordmark logo,black ink,solid white
the letter A built from two mirrored wedges,flat geometric logo mark,black ink,solid white
"a hexagon bolt mark beside the wordmark ""ATLAS"" in bold geometric sans-serif letterforms",flat combination lockup,white ink,solid black
```

## Why these rows

- The first column walks the logo types - symbol, wordmark, lettermark, lockup - which is what the
  edition is deciding between; each row is one concept, not one picture.
- Three rows are `black ink` on `solid white`, because the mark is worked in black first: the colour
  pass belongs to the survivors, and a weak mark stays weak in any hue.
- The last row is the same discipline reversed - `white ink` on `solid black` - so every concept is
  seen once against each background before a human picks.
- One idea per subject: three triangles, two wedges. Detail that a favicon cannot hold is detail the
  grid should not ask for.
- The doubled `""` inside the quoted fields is the CSV subset: `"ATLAS"` is what reaches the prompt,
  quoted exactly and arriving at word five, where FLUX renders it best.

## Reading the edition

```powershell
calotype plan --template logo --vars logo      # the price: rows, seeds, minutes
calotype run --template logo --vars logo --limit 1   # one row before the whole grid is spent
calotype run --template logo --vars logo
calotype critic --run STAMP --logo             # the logo checklist, one sentence per item
calotype verify --run STAMP                    # the bytes against the record
```

The seeds are derived from template, row and profile, so re-running the grid re-asks the same four
questions, and editing a row is how a concept is re-sketched. `critic --logo` answers the picture
questions the checklist in `src/logo.js` names - is the look flat or photographic, is the text the text -
and `verify --logo` answers the pixels: size, nothing blank, one ink, clear edges, the silhouette at
16px and 64px, the contrast against the ground. A concept earns colour only after it survives all four
on screen.
