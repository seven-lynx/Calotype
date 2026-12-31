# Security

## Reporting a vulnerability

Do not open a public issue for a security finding. Use GitHub's
private vulnerability reporting on this repository:
https://github.com/seven-lynx/calotype/security/advisories/new

Include the version (`calotype --version`), the command that reproduced it, and
what the output exposed. The report stays private to the maintainers until a fix
is released.

## Supported versions

Security fixes go to the current release line; older lines receive them at the
maintainer's discretion.

## Withdrawing a release

A release is withdrawn when it ships a broken command or a security defect and a fix
cannot land the same day. History is not rewritten:

1. Edit the GitHub release page: mark it as a pre-release, open its notes with
   `WITHDRAWN`, and name the version to avoid and the version that replaces it.
2. Leave the tag in place - a rewritten tag makes a clone and the release page disagree -
   and delete the release's downloadable assets so nobody picks up the bad archive:
   `gh release delete-asset vX.Y.Z calotype-vX.Y.Z.zip`, and the same for
   `SHA256SUMS.txt`, `THIRD_PARTY_NOTICES.md` and `LICENSE`.
3. Stop the workflow putting those assets back. `.github/workflows/release.yml` runs on
   every `v*` tag and uploads with `gh release upload "$GITHUB_REF_NAME" dist/* --clobber`,
   so a deleted asset returns the next time that tag is pushed again. Before the tag is
   pushed again, delete the workflow run's tag source or disable the workflow with
   `gh workflow disable release`; enable it again when the replacement tag is cut, because
   every later release takes its assets from it.
4. Open a private advisory through the route above when the cause is a security finding.
5. Add a `### Security` or `### Fixed` bullet to `CHANGELOG.md` naming the withdrawal, and
   cut the next version with the fix.
6. Tell operators to check `calotype --version`, pin the last good tag with
   `git checkout vX.Y.Z`, and reinstall from that checkout until the fix is published.

Upgrading in place is not a withdrawal path for a first version; the same six steps apply
from v0.1.0 onward.
