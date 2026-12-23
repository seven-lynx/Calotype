# Launch plan

calotype v0.1.0 is tagged and its release page carries the archive, checksums, notices and licence.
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
> Install with `npm install --global .` from the release archive or a checkout. The release page
> attaches `calotype-vX.Y.Z.zip`, `SHA256SUMS.txt`, `THIRD_PARTY_NOTICES.md` and `LICENSE`; verify
> the download with `sha256sum -c` or `Get-FileHash` before unzipping. The archive is unsigned, so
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

- the tag `v0.1.0` points at a green tree, and `.github/workflows/release.yml` attached the four
  assets to the release page;
- `node scripts/install-check.mjs` exits 0, proving install -> first run -> uninstall from a packed
  tarball;
- `npm test` and `node src/cli.js guard` are green at the tagged commit;
- the announcement above is posted only after the release page shows the assets;
- the social card is `docs/branding/social-card.png` (1200x630), so the link preview is populated.

## First-days support

- Bugs, install failures and questions go to the GitHub issue tracker:
  https://github.com/seven-lynx/calotype/issues
- Security findings go through SECURITY.md's private route, not a public issue:
  https://github.com/seven-lynx/calotype/security/advisories/new
- Issues opened in the first seven days are read the same day and answered within one working day;
  a report that needs a fix is named in a `v0.1.x` entry in CHANGELOG.md.
- A bad release is withdrawn by the five steps in SECURITY.md's "Withdrawing a release" section,
  without rewriting its tag.
