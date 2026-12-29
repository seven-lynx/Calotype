# Writing a template

A template is the negative: one sentence, a handful of decisions, and the grid that fills it. This
file is how to write that sentence. It is convention and not grammar - the shape of a template is
`src/template.js`, which refuses a nested key or an unclosed placeholder and names the line.

Everything below is read off Black Forest Labs' prompting guide on 2026-12-03, and the sources are
listed at the end with the day they were read. It is guidance about pictures, so this tool warns and
never refuses: `plan` prices an edition from files, and no verb here can see the image.

## Put first what the picture hinges on

FLUX weights earlier words more than later ones. The first clause is the one that survives a long
prompt, so it is the clause to spend on the thing that matters.

The order BFL recommends:

1. **Image type and medium** - `high-angle black and white photograph, grainy 35mm film`
2. **Subject** - `a brushed steel kettle`, and what it is doing
3. **Setting** - `on a slate counter in a narrow kitchen`
4. **Light** - source, direction, quality, color: `soft overcast light from a tall window`
5. **Framing and detail** - `50mm, shallow focus, steam catching the light`

That order is a habit and not a rule. A 21:9 landscape earning its width is a reason to open with the
frame; a character study is a reason to open with the face.

## Length

| Band | Words | For |
|---|---|---|
| short | 10-30 | testing a style before a grid is committed to it |
| medium | 30-80 | most editions |
| long | 80+ | several subjects, a specific layout, text in the image |

Length is not quality. A prompt that is long because it is padded renders the padding. Add a clause
when it changes what a camera would do, and stop there.

## Say what is in the frame

FLUX.2 has no negative prompt: the model is not told what to avoid, so `no clouds` is read as
`clouds`. An edition excludes by describing the frame instead.

| Instead of | Write |
|---|---|
| `no people` | `empty, deserted, solitary` |
| `without glasses` | describe the bare face and stop mentioning glasses |
| `no clutter` | `a clean surface, one object, open space` |
| `not blurry` | `tack sharp, visible grain, deep focus` |
| `no text` | `unmarked, blank, clean` |
| `not dark` | `high-key, sunlit, even illumination` |
| `no harsh shadows` | `soft diffused light, gradual falloff` |
| `not smiling` | `a level, closed expression` |

Monochrome is naturally a subtraction - `black and white, grayscale, monochrome` - and that is the
one place a treatment is named by what it removes. Everywhere else, describe what fills the space the
excluded thing was leaving empty.

The `negative:` line in a template's frontmatter is **not** the tool for this. `graphs/flux2.json`
declares no `negative` placeholder and pins its `CFGGuider` at `cfg: 1`, and BFL's answer for FLUX.2
is that the field does not exist upstream: a `negative:` line moves no seed and reaches no node, so
describe what fills the frame instead.

## Text to render

1. Quote it exactly: `"OPEN"`.
2. Say where it sits: `on the door above the handle`.
3. Name the type: `bold industrial sans-serif letterforms`.

Front-load it. FLUX renders quoted text best when the words to render arrive early rather than at the
end of a long scene, so text that arrives at word fourteen is text the model may not render at all.

Rendered text is the fragile part: a small checkpoint can spell a quoted wordmark wrong and still
produce a clean frame, and `calotype verify` hashes bytes without reading letters. `calotype critic`
asks the vision model to quote every visible word back exactly as it is spelled and to say where its
letters differ from the words the prompt quoted, so a misspelling is at least written down.

A single quoted word longer than eight characters is where a small checkpoint starts dropping
letters: measured on one edition, `Nightshade` rendered as `Nightstade` and the letter-spaced form
as `Nightsshade`, while the hyphenated `N-I-G-H-T-S-H-A-D-E` came back correct first time. For a
wordmark that long, spell it letter by letter with hyphens and render that. `calotype plan` prints
one `text` line per quoted run with its character count, whether it is `hyphen-spaced`, and the
word it starts at, and the lint warns `text-shaped` when the hyphenation is missing.

## Focus

Decide what the picture is for and order around it:

- **character** - subject and their state first, then the room, then the lens
- **context** - place and weather first, then whoever is in it
- **style** - the aesthetic first, then the subject, then the execution
- **technical** - subject, background, then light and lens as a specification

## What the lint checks, and what it will never check

`calotype plan` and `calotype run` print a `warn` line, naming the file and the line, for a body that:

- names something by its absence - `no`, `without`, `avoid`, `exclude`, `not` (FLUX.2 only)
- carries a quality tag that names nothing in the frame - `masterpiece`, `8k`, `highly detailed`
- leans on an adjective no camera can act on - `beautiful`, `stunning`, `amazing`
- opens a style with `in the style of`, which names an artist where a style belongs
- runs under ten words, or past eighty (FLUX.2 only)
- quotes text to render after the twelfth word
- quotes a single word longer than eight characters without hyphenation - `Nightshade`

The two `FLUX.2 only` rules are not applied when `calotype.json` selects the duck engine: that
route read negation and ran 150-227 word prompts in 10-15 s on 2026-12-27, so a duck plan does not
warn about a phrase to avoid or a length FLUX was measured on. The other five describe a prompt
rather than a model and print for both.

A negation inside quotation marks is text to render and not an instruction, so a `"NO PARKING"` sign
is not warned about. The word range is measured on the filled prompts rather than the body, so a
placeholder counts as whatever its row says and a grid whose rows differ in length still reports one
range for the whole template.

A template can acknowledge a finding in its frontmatter with a `lint:` line, so the decision lives in
the file that needs it instead of being scrolled past on every plan. `lint: length=140` widens the
long band to 140 words; a bare code such as `lint: length` or `lint: text-shaped` accepts that
finding code, and an accepted finding still prints once as `accepted  file:line: ...` so the record
shows it was a choice. The value is comma-separated, as in `lint: length=140, text-shaped`, and an
unknown code or a length that does not widen the 80-word band is a plan error at exit 3.

What the lint cannot do is tell you whether the picture is good. It reads words, and a plan is a
price rather than a review. Render the grid; the log and the images are the review.

## Frontmatter

A template opens with flat `key: value` lines: `profile:` names the render profile, `count:` how
many images each row renders, `lint:` acknowledges a finding, `cross: NAME` names a second grid under `vars/` whose
rows multiply the primary grid's selected rows so subjects and compositions stay two files, and
`references: PATH[,PATH]` names reference image files under the project root that a graph with a
`references` block chains into its conditioning (up to 10 on the shipped flux2 graph; a graph
without support refuses the template at exit 3).

Reference images are the cheap consistency step on FLUX.2 klein 4B, which is Apache-2.0 and
advertises multi-reference editing without training. FLUX.2 dev and FLUX.1 dev variants are
non-commercial: keep commercial reference work on the klein model.

## Logos

FLUX is photographic by default: a bare subject noun comes back as a picture of the thing - scene, lens
blur, a light source with an opinion. A logo is the opposite object: flat, geometric, high-contrast, and
meant to survive at favicon size. The gap is the whole brief, so the medium is what you ask for first.
The recipe is the same word order as above, read sideways:

1. **Medium** - `flat minimalist vector logo` or `flat geometric logo mark`, as the first words, because
   they decide what kind of picture the model paints before it meets the subject.
2. **Subject** - one idea: the symbol, the monogram, the wordmark. A mark that needs two ideas is two
   marks; fine detail will not survive the size the mark is actually seen at.
3. **Execution** - `solid fill, crisp clean edges, single colour on a plain white background, generous
   negative space, even margins framing the mark`. Every clause names something the frame holds - the
   negation rule bites hardest here, because the tempting words are `no gradient, no shading, no drop
   shadow`, and each one asks FLUX.2 for exactly the thing it names.

The rest of the strategy fits on this page:

- **Work in black first.** The grid's ink column is `black ink` before anything is coloured, because no
  amount of colour rescues a weak mark - the black-only render is the one-colour test.
- **Then the reversed row.** The same mark as `white ink` on a `solid black` background; a mark that
  only works one way is half a mark.
- **Wordmark text**: quoted exactly, front-loaded, face named - `"ATLAS" set in bold geometric
  sans-serif letterforms` - the same three rules as the text section above, and the reason the quoted
  field sits early in the row rather than late.
- **Style references are descriptors**: `mid-century geometric`, `Swiss International Typographic
  Style`, `flat corporate identity` - never `in the style of`, which the lint already names.
- **The grid is the concept axes.** One column per axis the brief is open on: the subject column walks
  the logo types (symbol, wordmark, lettermark, lockup), the ink and background columns walk light and
  dark. The seed is derived from template, row and profile, so the same row is the same concept in
  next week's re-run and a changed row is a new one - editing the grid is sketching.

[docs/logo-example.md](logo-example.md) is this recipe as a copyable template and grid. The questions the
edition is read back against live in one place: `src/logo.js` holds the gate and score checklist, and
`calotype critic --logo` builds its review prompt from those rows rather than from a second copy.

## Where this comes from

Retrieved 2026-12-03. Re-check before quoting: BFL rewords its guide, and a four-step distilled model
is not the one the guide was written against.

| Source | Used for |
|---|---|
| https://docs.bfl.ai/guides/prompting_guide_flux2 | structure, word order, length bands, "no negative prompts" |
| https://docs.bfl.ml/guides/prompting_guide_t2i_negative | negation, and the replacement strategy |
| https://help.bfl.ai/articles/7734566352-does-flux-2-support-negative-prompting | the flat answer for FLUX.2 |
| https://docs.bfl.ai/guides/prompting_unified_building | the five-part order, quality tags |
| https://docs.bfl.ai/guides/prompting_unified_basics | text to render, front-loading it |
| https://docs.bfl.ai/guides/prompting_unified_reference | camera, lighting, style and composition vocabulary |
| https://docs.bfl.ai/guides/prompting_unified_reference | camera, lighting, style and composition vocabulary |
| https://docs.bfl.ai/guides/usecases_t2i_json_prompting | JSON prompts, if a template ever needs one |

The Logos section reads the same word-order rule onto a flat subject, from practitioner sources retrieved
2026-12-21: [Logo Design Love](https://www.logodesignlove.com/logo-design-tips) (work in black first, the
one-inch rule), [HubSpot](https://blog.hubspot.com/marketing/logo-design-tips) (one memorable idea),
[Shopify](https://www.shopify.com/blog/logo-design) (the logo-type taxonomy the subject column walks), and
[WebAIM](https://webaim.org/articles/contrast/) (the contrast thresholds the checks measure against).

A JSON prompt is a string in the `prompt` field, so a template body that is a JSON object with
`{{placeholders}}` inside its string values would render today without a parser change. Nothing in
this repository tests that yet, and no measurement says it helps a 4B model at four steps.
