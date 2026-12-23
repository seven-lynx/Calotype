# Contributing

Before a change:

- run `npm test`, the suite the CI matrix runs;
- run `node src/cli.js help` to see the commands the tree ships, and read
  `docs/cli.md` for their flags and exit codes;
- commit with a Conventional Commits message and add the matching bullet under
  `## [Unreleased]` in `CHANGELOG.md`;
- fill the pull request template.

A change that moves a document also moves the doc it makes stale, in the same
commit. `docs/cli.md` is the surface, `docs/user-guide.md` the full guide, and
`docs/troubleshooting.md` the failure rows.
