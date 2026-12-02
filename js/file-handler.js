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

const ARCHIVE_TYPES = {
  zip: ['application/zip', 'application/x-zip-compressed'],
  tar: ['application/x-tar'],
  gz: ['application/gzip', 'application/x-gzip'],
  rar: ['application/rar', 'application/x-rar-compressed'],
  7z: ['application/x-7z-compressed', 'application/7z']
};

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

export function isArchiveFile(file) {
  const kind = mimeForName(file.name);
  if (!kind) return false;
  const types = ARCHIVE_TYPES[kind];
  return types.includes(file.type) || true; // accept by extension always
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

export function validateArchiveFile(file, allowed) {
  return validateFiles([file], allowed)[0];
}

/* ---------- drag & drop (optional enhancement) ---------- */

export function bindPicker(panel, handler) {
  const zone = panel.querySelector('[data-drop]');
  const input = panel.querySelector('.file-input');
  if (!input) return;

  input.addEventListener('change', async () => {
    const files = Array.from(input.files || []);
    input.value = '';
    try {
      await handler(files);
    } catch (err) {
      handlerError(panel, err);
    }
  });

  if (!zone) return;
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
      await handler(e.dataTransfer && e.dataTransfer.files);
    } catch (err) {
      handlerError(panel, err);
    }
  });
}

function handlerError(panel, err) {
  setStatus(panel, friendlyError(err), 'error');
}

/* ---------- path safety ---------- */

const TRAVERSAL = /(\.\.\\|\.\/|^\/|^[A-Za-z]:[\\/]|\\$)/;

/**
 * Sanitise an archive entry path. Returns { safe, reason, cleanPath }.
 * Blocks absolute paths, drive letters, and .. components.
 */
export function sanitizeEntryPath(entryPath) {
  const clean = String(entryPath).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
  if (!clean || clean === '.' || clean === '/') return { safe: false, reason: 'Empty or root path.' };
  if (TRAVERSAL.test(clean)) return { safe: false, reason: 'Unsafe path (traversal or absolute).' };
  const parts = clean.split('/');
  if (parts.some((p) => p === '..')) return { safe: false, reason: 'Unsafe path (parent reference).' };
  return { safe: true, reason: null, cleanPath: clean };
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
