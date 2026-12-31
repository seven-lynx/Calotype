# Launch plan

calotype v0.1.0 is tagged and its release page carries the release notes. The tag predates
`.github/workflows/release.yml`, so v0.1.0 attaches no archive, checksums, notices or licence; a
later `v*` tag cut from this tree gets those four assets from the workflow.
This page holds the announcement copy, the checklist to run before posting it, and who answers
reports in the first days after launch.

## Announcement draft

> calotype v0.1.0 is out: batch-render local image models from prompt templates.
>
> One template and a small variable grid become an edition of images, rendered in order on your own
> GPU through ComfyUI, logged as it goes, and reproducible from the log afterwards. A seed is
> derived from the template, the resolved variables and the profile, so the same grid renders the
> same edition later. No telemetry, no account, no service in the middle: every command reads and
> writes files in the working tree and talks only to the loopback services you configure.
>
> Install with `npm install --global .` from a checkout of the `v0.1.0` tag. The v0.1.0 release page
> carries the notes only because the tag predates the release workflow; later releases attach
> `calotype-vX.Y.Z.zip`, `SHA256SUMS.txt`, `THIRD_PARTY_NOTICES.md` and `LICENSE`, and a download
> is verified with `sha256sum -c` or `Get-FileHash` before unzipping. The archive is unsigned, so
> the checksum is the integrity check. Run `calotype init`, then `calotype doctor`, then
> `calotype run`; `docs/guide.md` shows one edition end to end with the output each command printed.
>
> The engine and the weights are manual: docs/install.md walks ComfyUI, the three FLUX.2 weight
> files, the optional duck-ai-api engine and Ollama as a sidecar for `expand` and `critic`.
>
> calotype is MIT-licensed. Model weights carry their own licences and `doctor` prints the selected
> profile's licence every time it runs.
>
> Release: https://github.com/seven-lynx/calotype/releases/tag/v0.1.0
> Source: https://github.com/seven-lynx/calotype
> Bugs and questions: https://github.com/seven-lynx/calotype/issues

## Launch checklist

- the tag `v0.1.0` points at a green tree; its release page predates `.github/workflows/release.yml`
  and carries the notes only, while every later `v*` tag gets the four assets from the workflow;
- `node scripts/release-assets.mjs --out $env:TEMP\dist` builds those four and
  `node scripts/release-assets.mjs --check --out $env:TEMP\dist` reads them back, exiting 0 with
  `ok 3 asset(s) match SHA256SUMS.txt` and `ok calotype-v0.1.0.zip entries match their crc` - so the
  sentence above about what a tag carries is a thing this tree proves, not a promise about a workflow;
- `node scripts/install-check.mjs` exits 0, proving install -> first run -> uninstall from a packed
  tarball;
- `npm test` and `node src/cli.js guard` are green at the tagged commit;
- `node scripts/demo.mjs --check` exits 0, so the animated terminal demo in
  `docs/screenshots/demo.svg` still matches what the current CLI prints;
- the announcement above is posted only after the release page shows its notes, and no sentence
  claims assets the v0.1.0 page does not carry;
- the social card is `docs/branding/social-card.png` (1200x630), so the link preview is populated.

## First-days support

- Bugs, install failures and questions go to the GitHub issue tracker:
  https://github.com/seven-lynx/calotype/issues
- Security findings go through SECURITY.md's private route, not a public issue:
  https://github.com/seven-lynx/calotype/security/advisories/new
- Issues opened in the first seven days are read the same day and answered within one working day;
  a report that needs a fix is named in a `v0.1.x` entry in CHANGELOG.md.
- A bad release is withdrawn by the six steps in SECURITY.md's "Withdrawing a release" section,
  without rewriting its tag.
