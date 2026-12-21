# Contributing to Thrash Archive Tools

Thanks for helping! Bug reports, ideas and pull requests are all welcome. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## Reporting bugs and ideas

Open an [issue](https://github.com/Thrash-Technologies/Thrash-Archives/issues) and include:

- the Thrash Archive Tools version (the release tag, e.g. `v0.1.0+1`),
- the device: Android version and phone model, or the desktop OS,
- what you did, what you expected, and what happened,
- a screenshot or the error text, if there is one.

## Project layout

<!-- Rewrite for the project. -->

## Development setup

<!-- Rewrite for the project. -->

## Guidelines

<!-- Rewrite for the project. -->

## Pull requests

Every change starts with an issue (bugs included), and every issue and pull request gets labels: a type, a platform/scope and an area.

1. Fork the repository and create a branch from `main` (for example `feat/zip-extract`).
2. Make focused commits with clear messages in the imperative mood ("Add ZIP extract").
3. Bump the version with `scripts/version.py` (`set X.Y.0` for the first PR of a milestone, otherwise `bump build`; `bump patch` for a fix to a released version), run `python3 scripts/version.py check`, build the parts you touched, and describe how you tested it in the pull request.
4. Open the pull request against `main` with labels, the milestone and `Closes #n`.

## License

By contributing, you agree that your contributions are licensed under the [GNU General Public License v3.0 or later](LICENSE).
