<div align="left">

# Thrash Archive Tools

**Browser-based ZIP, TAR, GZIP, RAR and 7z utilities — every operation runs on your device. No uploads, no accounts, no server.**

</div>

[![GitHub_Pages](https://img.shields.io/badge/GitHub_Pages-fed001?style=for-the-badge&logo=githubpages&logoColor=1a1a00)](https://pages.github.com/)
[![JavaScript](https://img.shields.io/badge/JavaScript-2d2d2d?style=for-the-badge&logo=javascript&logoColor=fed001)](https://developer.mozilla.org/docs/Web/JavaScript)
[![GPL-3.0](https://img.shields.io/badge/GPL--3.0-fed001?style=for-the-badge&logo=gnu&logoColor=1a1a00)](LICENSE)

## Preview

<p align="center">
  <img src="assets/preview-extract.png" width="48%" alt="ZIP extractor interface preview">
  <img src="assets/preview-inspector.png" width="48%" alt="Archive content inspector interface preview">
</p>

> Illustrative interface previews with sample archive data. Everything stays in your browser.

## Features

- **ZIP Extractor & Creator** — open one or many ZIPs and build new ones, rename entries, set compression level. Batch extraction combines the files of every archive into one result list; each entry downloads on its own — a multi-file archive is never re-bundled into a new ZIP.
- **TAR Extractor** — open one or many `.tar`, `.tar.gz` or `.tgz` archives, extract selected or all files, each downloaded as its own file.
- **GZIP Compressor** — compress one or more files to `.gz`, choose level, see before/after sizes, and download each result or all together.
- **Folders** — add or drop whole folders in the ZIP creator; the folder structure is kept.
- **Archive Viewer & Inspector** — preview text, navigate folders, counts, sizes, ratio, largest entries, safety warnings.
- **RAR & 7z Extractors** — extraction and inspection via WASM engines bundled in `vendor/` and loaded on demand; these formats are read-only.

> Local-first: files are read with the browser File API and processed in page memory — nothing is uploaded, ever.

## GitHub Pages ready

Static site, no build step. Every archive engine (JSZip, fflate, unrarit, 7z-wasm) is bundled in `vendor/`, so listing, extracting and creating archives runs fully in the visitor's browser with no CDN and no uploads.

## Installation

Requires any static file server — no build step, no package manager.

```bash
# 1. clone the repository
git clone https://github.com/Thrash-Technologies/Thrash-Archive.git
cd Thrash-Archive

# 2. serve the folder
python3 -m http.server 8080
```

Open <http://localhost:8080> and pick a tool from the nav bar.

> `npx serve`, nginx, and GitHub Pages work identically. Opening `index.html` via `file://` covers basic tools; service workers and workers require a real server.

## Usage

Choose a tool, load an archive (or files), adjust options, press the action button, download the result. Drag-and-drop works everywhere but stays optional — every file picker uses the standard browser dialog.

Options are remembered in local storage for your next visit. Drop files anywhere on the page or paste them.

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Choose files |
| `Ctrl+V` | Paste copied files or a screenshot |
| `Ctrl+Enter` | Run the active tool, also while typing in a field |

On macOS use `Cmd` instead of `Ctrl`.

## Project structure

```
thrash-archive/
├── index.html                # app shell — nav plus one panel per tool
├── manifest.json             # PWA manifest
├── sw.js                     # service worker — app assets only, never user files
├── LICENSE                   # GPL-3.0
├── css/
│   ├── style.css             # dark & gold theme
│   └── shell.css             # header, tabs and drop zone shared by all Thrash tools
├── js/
│   ├── app.js                # navigation, lazy feature loading
│   ├── shell.js              # page-wide drop, paste and shortcuts, shared
│   ├── core.js               # status, progress, download, error helpers, worker bridge
│   ├── file-handler.js       # picking, drag-drop, validation, path safety
│   ├── archive-ops.js        # shared archive parsing (ZIP, TAR, GZIP, RAR, 7z)
│   ├── worker.js             # runs operations off the main thread
│   └── features/             # one module per tool, imported on first use
├── assets/                   # icon and preview images
└── vendor/                   # bundled JSZip, fflate, unrarit, 7z-wasm — no CDNs at all
```

> Dependencies load dynamically but stay local: JSZip, fflate, unrarit and the 7z WASM engine are all bundled in `vendor/`; nothing is fetched from a CDN.

## Supported formats

| Format | Create | Extract | Inspect |
|--------|--------|---------|---------|
| ZIP | Yes | Yes | Yes |
| TAR / TAR.GZ / TGZ | No | Yes | Yes |
| GZIP (.gz) | Yes | Yes | Yes |
| RAR | No | Yes | Yes |
| 7z | No | Yes | Yes |

RAR and 7z support is extraction and inspection only. Password-protected archives are not supported; the app says so when it meets one. Symlinks and hardlinks inside TAR archives are listed as links and are not extracted as files.

## Browser support

Current versions of Chrome, Edge, Firefox, and Safari. Mobile browsers work where device capabilities permit; very large archives may be limited by device memory.

## License

[GPL-3.0](LICENSE) — Thrash Technologies.

## Privacy

- Files are read with the browser's File APIs and processed in page memory or a Web Worker.
- Nothing is uploaded — there is no backend to upload to.
- No analytics, no cookies, no third-party scripts.
- Object URLs and buffers are released after use; archives are not persisted.
- Extracted files are never executed.
- Archive paths are validated before extraction to prevent path traversal.
- If a future feature ever required an external service, it would be disclosed here and in the in-app About section first.

## Connect

[![Thrash_Tech](https://img.shields.io/badge/Thrash_Tech-fed001?style=for-the-badge&logoColor=1a1a00)](https://github.com/Thrash-Technologies)
[![GitHub](https://img.shields.io/badge/GitHub-2d2d2d?style=for-the-badge&logo=github&logoColor=fed001)](https://github.com/Thrash-Technologies)
