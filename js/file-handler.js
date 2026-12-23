/*
 * Thrash Archive Tools — file-handler.js
 * File picking, drag-and-drop (optional), validation, and archive
 * detection by extension + header magic bytes.
 */

import { friendlyError, status as setStatus, formatBytes } from './core.js';

/* ---------- reading ---------- */

export function readFileBytes(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsArrayBuffer(file);
  });
}

function mimeForName(name) {
  const lower = (name || '').toLowerCase();
  if (lower.endsWith('.zip')) return 'zip';
  if (lower.endsWith('.tar')) return 'tar';
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz';
  if (lower.endsWith('.gz')) return 'gz';
  if (lower.endsWith('.rar')) return 'rar';
  if (lower.endsWith('.7z')) return '7z';
  return null;
}

/** Detect archive kind by extension (honours compound .tar.gz / .tgz). */
export function detectKind(file) {
  return mimeForName(file.name);
}

/** Reject empty selections and files with unsupported extensions. */
export function validateFiles(files, allowed) {
  if (!files || !files.length) throw new Error('No files selected.');
  const out = [];
  for (const file of files) {
    if (!file.size) throw new Error(`"${file.name}" is empty.`);
    const kind = detectKind(file);
    if (!kind || (allowed && !allowed.includes(kind))) {
      throw new Error(`"${file.name}" is not a supported archive type.`);
    }
    out.push({ file, kind });
  }
  return out;
}

/**
 * Validate a single archive. Accepts either a File or a list of Files
 * (the picker handlers receive an array) and returns { file, kind }.
 */
export function validateArchiveFile(fileOrFiles, allowed) {
  const files = fileOrFiles instanceof File ? [fileOrFiles] : Array.from(fileOrFiles || []);
  if (files.length > 1) {
    throw new Error('Please select a single archive file.');
  }
  return validateFiles(files, allowed)[0];
}

/* ---------- drag & drop (optional enhancement) ---------- */

/** Path of a picked file relative to the folder it came from, or just its name. */
export function relativePath(file) {
  return droppedPaths.get(file) || file.webkitRelativePath || file.name;
}

const droppedPaths = new WeakMap();

/** Collect every file below the dropped items, walking into folders. */
async function filesFromDrop(dataTransfer) {
  const items = Array.from(dataTransfer.items || []);
  // Both calls must happen before the first await: the item list is cleared afterwards.
  const roots = items.map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null)).filter(Boolean);
  const plain = Array.from(dataTransfer.files || []);
  if (!roots.some((entry) => entry.isDirectory)) return plain;

  const out = [];
  const walk = async (entry) => {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      droppedPaths.set(file, entry.fullPath.replace(/^\//, ''));
      out.push(file);
      return;
    }
    const reader = entry.createReader();
    for (;;) { // readEntries returns the folder in batches until it is empty
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await walk(child);
    }
  };
  for (const root of roots) await walk(root);
  return out;
}

/** Wire the file input(s) and drop zone. With folders: true, dropped folders are expanded. */
export function bindPicker(panel, handler, { folders = false } = {}) {
  const zone = panel.querySelector('[data-drop]');
  const inputs = panel.querySelectorAll('.file-input');
  if (!inputs.length) return;

  inputs.forEach((input) => input.addEventListener('change', async () => {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    try {
      await handler(files);
    } catch (err) {
      handlerError(panel, err);
    }
  }));

  if (!zone) return;
  zone.addEventListener('click', (e) => { // a click beside the button also opens the picker
    if (!e.target.closest('label, input')) inputs[0].click();
  });
  let depth = 0;
  zone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    depth++;
    zone.classList.add('dragover');
  });
  zone.addEventListener('dragleave', () => {
    if (--depth <= 0) {
      depth = 0;
      zone.classList.remove('dragover');
    }
  });
  zone.addEventListener('dragover', (e) => e.preventDefault());
  zone.addEventListener('drop', async (e) => {
    e.preventDefault();
    depth = 0;
    zone.classList.remove('dragover');
    try {
      const files = folders ? await filesFromDrop(e.dataTransfer) : Array.from(e.dataTransfer.files);
      if (files.length) await handler(files);
    } catch (err) {
      handlerError(panel, err);
    }
  });
}

function handlerError(panel, err) {
  setStatus(panel, friendlyError(err), 'error');
}

/** Heuristic: can this archive entry be shown as plain text? */
const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'json5', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf',
  'csv', 'tsv', 'log', 'txt', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'html', 'htm', 'css', 'scss', 'less',
  'xml', 'svg', 'py', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'php',
  'sql', 'gitignore', 'dockerignore', 'editorconfig', 'env', 'lock'
]);

export function isTextEntry(name) {
  const clean = String(name || '').split('/').pop() || '';
  const ext = clean.includes('.') ? clean.split('.').pop().toLowerCase() : clean.toLowerCase();
  if (!ext) return false;
  if (TEXT_EXTENSIONS.has(ext)) return true;
  return ['gitignore', 'dockerignore', 'makefile', 'license', 'readme'].includes(ext);
}

/* ---------- path safety ---------- */

/**
 * Sanitise an archive entry path. Returns { safe, reason, cleanPath }.
 * Blocks absolute paths, drive letters, and .. components. "." components
 * (as in "./file.txt", which tar writes for "tar -cf x.tar .") are harmless
 * and are dropped.
 */
export function sanitizeEntryPath(entryPath) {
  const path = String(entryPath).replace(/\\/g, '/');
  if (path.startsWith('/') || /^[A-Za-z]:(\/|$)/.test(path)) return { safe: false, reason: 'Unsafe path (absolute).' };
  const parts = path.split('/').filter((p) => p && p !== '.');
  if (!parts.length) return { safe: false, reason: 'Empty or root path.' };
  if (parts.includes('..')) return { safe: false, reason: 'Unsafe path (parent reference).' };
  return { safe: true, reason: null, cleanPath: parts.join('/') };
}

/** Warn when total uncompressed size is suspiciously large (zip bomb). */
export function extractionSizeWarning(uncompressed, compressed) {
  const ratio = compressed > 0 ? uncompressed / compressed : 0;
  if (uncompressed > 500 * 1024 * 1024) {
    return { warn: true, reason: `Archive expands to ${formatBytes(uncompressed)} — very large extraction.` };
  }
  if (ratio > 100 && compressed > 0) {
    return { warn: true, reason: `Compression ratio ~1:${Math.round(ratio)} — possible archive bomb.` };
  }
  return { warn: false, reason: null };
}
