# Calotype Brand Guidelines

**Concept**: A darkroom negative-to-positive contact frame—a single copper-amber master negative plate on the left with an inverted diamond aperture, stepping into a two-by-two salted-paper edition grid with corner registration ticks on the right. Named for William Henry Fox Talbot's 1841 calotype process: the prompt template is the negative, the CSV grid is the contact frame, and each rendered image is a deterministic print in the edition.

## Palette

| Token | Hex | Role | Contrast / Notes |
| --- | --- | --- | --- |
| `--ink-plate` | `#181310` | Ferric Charcoal — icon tile background, primary wordmark on light surfaces | 15.2:1 against `#F6EFE2` (WCAG AAA) |
| `--paper-print` | `#F6EFE2` | Salted Paper Ivory — positive contact sheet surface, negative aperture cutout | Primary light surface |
| `--accent-amber` | `#D97724` | Bichromate Copper — master template negative plate, primary brand accent | 4.8:1 against `#181310` |
| `--tone-sepia` | `#8C583A` | Talbot Sepia — 2x2 positive edition cells, registration crop marks, subtitle | 4.9:1 against `#F6EFE2` (WCAG AA) |
| `--silver-halide` | `#C4B5A2` | Silver Halide Warm Grey — secondary dividers and metadata | Muted neutral |

## Typography

- **Wordmark**: `IBM Plex Sans SemiBold` (fallback `Segoe UI Semibold`, `Inter SemiBold`), set lowercase (`calotype`) with `-0.02em` tracking.
- **Edition & CLI Metadata**: `IBM Plex Mono Medium` (fallback `Cascadia Mono`, `Consolas`) for seed hashes, run stamps (`runs/<stamp>`), and lockup subtitles.

## Clear Space & Sizing

- Maintain clear space around the icon tile of at least `1/8` of the mark's width (`64px` on the `512px` master canvas).
- Use `favicon.svg` at `16px-24px` (registration ticks omitted so the 2x2 grid and diamond aperture remain crisp at `16x16`).
- Use `mark.svg` from `24px` to `512px`.

## Do / Don't

- **Do** keep the left-to-right negative-to-positive split intact: left copper-amber `#D97724` negative plate, right `#F6EFE2` positive contact frame.
- **Do** use `mark-mono.svg` (`currentColor`) for single-ink stamps, terminal documentation headers, or high-contrast theme overrides.
- **Don't** replace the contact-sheet geometry with a circular camera lens or shutter ring (which belongs to `ShotKit`).
- **Don't** apply photographic gradients, drop shadows, or 3D bevels to the plates.

## Canonical Assets

- [`mark.svg`](mark.svg) — Primary vector mark (`512x512` viewBox, transparent outside tile)
- [`mark-mono.svg`](mark-mono.svg) — Single-ink (`currentColor`) vector mark
- [`logo.svg`](logo.svg) — Horizontal mark + wordmark lockup (`680x160` viewBox)
- [`favicon.svg`](favicon.svg) — Small-size `32x32` icon optimized for `16px` legibility
- [`icon-512.png`](icon-512.png) — `512x512` PNG product icon
- [`social-card.png`](social-card.png) — `1200x630` PNG link preview card
