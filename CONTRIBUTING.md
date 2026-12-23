# Contributing to Thrash Archive Tools

Thanks for helping! Bug reports, ideas and pull requests are all welcome. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## Reporting bugs and ideas

Open an [issue](https://github.com/Thrash-Technologies/Thrash-Archives/issues) and include:

- the Thrash Archive Tools version (the release tag, e.g. `v0.1.0+1`),
- the browser and its version, and the operating system,
- what you did, what you expected, and what happened,
- a screenshot or the error text, if there is one.

## Project layout

| Path | Content |
|---|---|
| `index.html`, `css/` | Page and styles |
| `css/shell.css`, `js/shell.js` | Header, tabs, drop zone and shortcuts, the same in every Thrash tool: change them in all of them |
| `js/app.js` | Navigation and lazy loading of tools |
| `js/archive-ops.js`, `js/worker.js` | Reading and writing archives |
| `js/file-handler.js` | File picking, folder drop and path safety |
| `js/features/` | One module per tool |
| `vendor/` | Bundled JSZip, fflate, unrarit and 7z-wasm |
| `sw.js` | Offline cache of the app files; raise its version when a cached file changes |

## Development setup

The site is static and has no build step. Serve the folder over HTTP (modules and WebAssembly do not load from `file://`):

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Guidelines

- Files stay on the user's device. Do not add uploads, analytics or remote scripts; bundle libraries in the repository.
- Plain HTML, CSS and JavaScript, no framework and no build step.
- Never put file names or file content into `innerHTML`; use `textContent`.
- Revoke object URLs when a result is replaced, and show errors in words a user can act on.
- Test with a normal file, a damaged file and several files with the same name, in Chrome and Firefox.

## Pull requests

Every change starts with an issue (bugs included), and every issue and pull request gets labels: a type, a platform/scope and an area.

1. Fork the repository and create a branch from `main` (for example `feat/zip-extract`).
2. Make focused commits with clear messages in the imperative mood ("Add ZIP extract").
3. Bump the version with `scripts/version.py` (`set X.Y.0` for the first PR of a milestone, otherwise `bump build`; `bump patch` for a fix to a released version), run `python3 scripts/version.py check`, test the parts you touched in a browser, and describe how you tested it in the pull request.
4. Open the pull request against `main` with labels, the milestone and `Closes #n`.

## License

By contributing, you agree that your contributions are licensed under the [GNU General Public License v3.0 or later](LICENSE).
