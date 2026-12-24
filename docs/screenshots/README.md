# Screenshots

Terminal captures of the `calotype` CLI's real output, rendered as SVG from the exact stdout
of commands run against a freshly initialized project. Captured 2026-12-23 against version 0.1.0.

| File | Command | What it shows |
|---|---|---|
| `help.svg` | `calotype help` | every verb and flag on one screen, and the about line |
| `plan.svg` | `calotype plan` | the shipped template and grid priced into seeds, files and disk |
| `graph.svg` | `calotype graph` | the nodes and placeholder sources the profile resolves |
| `status.svg` | `calotype status` | a finished run folded from its append-only log |
| `demo.svg` | `calotype plan`, `graph`, `status` and `help` in turn | the animated terminal walkthrough that loops over all four commands |

## How they were captured

`scripts/screenshots.mjs` builds a throwaway project with `calotype init`, writes one fixed
journaled run, runs the real CLI entry point in-process with a fixed clock, and renders each
output as a monospace terminal window. The captured text is verbatim and ASCII.

Regenerate them after a verb or printed line changes:

```powershell
node scripts/screenshots.mjs
node scripts/screenshots.mjs --check
```

`--check` exits 1 when a committed capture differs from a fresh run, and
`test/screenshots.test.js` performs the same comparison inside the suite.

## Animated walkthrough

`demo.svg` loops over the same project's `plan`, `graph`, `status` and `help` frames, four
seconds each, rendered by `scripts/demo.mjs` from the shared screenshot fixture. It is one
standalone ASCII SVG with no script, so it animates wherever an image renders.

Regenerate it after a verb or printed line changes:

```powershell
node scripts/demo.mjs
node scripts/demo.mjs --check
```

`--check` exits 1 when the committed demo differs from a fresh capture, and
`test/demo.test.js` performs the same comparison inside the suite.
