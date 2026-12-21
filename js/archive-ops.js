/*
 * Thrash Archive Tools — archive-ops.js
 * Archive parsing shared by extraction, viewing, and inspection.
 * Sets window.ThrashArchiveOps and exports the same ops object so the
 * Web Worker can run them off the main thread.
 *
 * ZIP: JSZip (global, bundled in vendor/).
 * GZIP: fflate (vendored ESM).
 * TAR: lightweight USTAR parser (no dependency).
 * RAR: unrarit (vendored ESM, lazy import).
 * 7z: 7z-wasm (lazy CDN load — large, only on first 7z use).
 */

import * as fflate from '../vendor/fflate.esm.js';
// JSZip ships as a UMD bundle; importing it registers the global used below.
import '../vendor/jszip.min.js';

/* ---------- helpers ---------- */

const TEXT_EXTS = new Set([
  'txt','md','markdown','html','htm','css','js','mjs','cjs','json','xml','yaml','yml',
  'ini','toml','csv','tsv','log','py','rb','sh','bat','cmd','ps1','java','c','h','cpp',
  'hpp','cs','go','rs','swift','kt','sql','graphql','svg','toml','editorconfig','gitignore'
]);

export function isTextEntry(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return TEXT_EXTS.has(ext);
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '?';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

function safeName(name) {
  return String(name).replace(/\\/g, '/').replace(/\/+$/, '');
}

/* ---------- ZIP (JSZip) ---------- */

async function ensureJSZip() {
  if (globalThis.JSZip) return globalThis.JSZip;
  throw new Error('JSZip library not loaded.');
}

export async function listZip(bytes) {
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const entries = [];
  for (const [name, file] of Object.entries(zip.files)) {
    entries.push({
      name: safeName(file.name),
      size: file.uncompressedSize,
      compressed: file.compressedSize,
      directory: file.dir === true || file.name.endsWith('/'),
      modified: file.date ? new Date(file.date) : null,
      kind: 'zip',
      encrypted: file.options && file.options.encrypted ? true : undefined
    });
  }
  entries.sort((a, b) => (a.directory === b.directory ? a.name.localeCompare(b.name) : a.directory ? -1 : 1));
  return { entries };
}

export async function extractZip(bytes, entryNames) {
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const out = {};
  const names = entryNames && entryNames.length ? entryNames : Object.keys(zip.files);
  for (const name of names) {
    const file = zip.files[name];
    if (!file || file.dir) continue;
    out[name] = await file.async('uint8array');
  }
  return out;
}

export async function createZip(fileEntries, level = 6) {
  const JSZip = await ensureJSZip();
  const zip = new JSZip();
  for (const { name, data } of fileEntries) {
    const clean = safeName(name);
    if (clean.endsWith('/')) {
      zip.folder(clean.slice(0, -1), { createFolders: true });
    } else {
      zip.file(clean, data, { compression: level > 0 ? 'DEFLATE' : 'STORE', level: Math.max(0, Math.min(9, level)) });
    }
  }
  return zip.generateAsync({ type: 'uint8array', compression: level > 0 ? 'DEFLATE' : 'STORE' });
}

/* ---------- GZIP (fflate) ---------- */

export function gzipCompress(data, level = 6) {
  return fflate.gzipSync(new Uint8Array(data), { level: Math.max(0, Math.min(9, level)) });
}

export function gzipDecompress(data) {
  return fflate.gunzipSync(new Uint8Array(data));
}

/* ---------- TAR (lightweight USTAR parser) ---------- */

function octalBytesToNumber(buf, start, end) {
  let s = '';
  for (let i = start; i < end; i++) {
    const c = buf[i];
    if (c === 0 || c === 32 || c === 0) continue;
    s += String.fromCharCode(c);
  }
  s = s.trim();
  if (!s) return 0;
  // GNU tar base-256: high bit set on first byte
  if (s.length && (s.charCodeAt(0) & 0x80)) {
    let val = 0;
    for (let i = 0; i < s.length; i++) val = (val * 256) + (s.charCodeAt(i) & 0xff);
    return val;
  }
  return parseInt(s, 8) || 0;
}

function readTarEntries(bytes) {
  const data = new Uint8Array(bytes);
  const len = data.length;
  let pos = 0;
  const entries = [];
  let pendingLongName = null;

  while (pos + 512 <= len) {
    const header = data.subarray(pos, pos + 512);
    // End-of-archive: two consecutive zero blocks
    let allZero = true;
    for (let i = 0; i < 512; i++) { if (header[i] !== 0) { allZero = false; break; } }
    if (allZero) {
      pos += 512;
      // check next block also zero -> stop
      let nextZero = true;
      if (pos + 512 <= len) {
        const nxt = data.subarray(pos, pos + 512);
        for (let i = 0; i < 512; i++) { if (nxt[i] !== 0) { nextZero = false; break; } }
      }
      if (nextZero) break;
      continue;
    }

    const nameField = String.fromCharCode.apply(null, Array.from(header.subarray(0, 100))).split('\0')[0];
    const size = octalBytesToNumber(header, 124, 136);
    const typeflag = String.fromCharCode(header[156] || 0);
    const prefix = String.fromCharCode.apply(null, Array.from(header.subarray(345, 500))).split('\0')[0];

    let fullName = nameField;
    if (prefix && prefix.trim()) fullName = prefix + '/' + nameField;
    fullName = safeName(fullName);

    const isDir = typeflag === '5' || typeflag === '' && nameField.endsWith('/') || fullName.endsWith('/');

    // GNU long name (type 'L'): next block holds the real name
    if (typeflag === 'L') {
      pendingLongName = null;
      const nameBlock = data.subarray(pos + 512, pos + 512 + size);
      const nm = new TextDecoder().decode(nameBlock).split('\0')[0];
      pendingLongName = safeName(nm);
      pos += 512;
      // round size up to 512
      const pad = Math.ceil(size / 512) * 512;
      pos += pad;
      continue;
    }
    if (pendingLongName) { fullName = pendingLongName; pendingLongName = null; }

    if (!isDir && typeflag !== '0' && typeflag !== '\0') {
      // skip non-regular entries (symlinks, etc.) but record them
      entries.push({ name: fullName, size, compressed: size, directory: false, modified: null, kind: 'tar', type: typeflag, link: true });
      const pad = Math.ceil(size / 512) * 512;
      pos += 512 + pad;
      continue;
    }

    const contentStart = pos + 512;
    const content = data.subarray(contentStart, contentStart + size);
    entries.push({
      name: fullName,
      size,
      compressed: size,
      directory: isDir,
      modified: null,
      kind: 'tar',
      type: typeflag,
      _offset: contentStart,
      _length: size
    });
    const pad = Math.ceil(size / 512) * 512;
    pos = contentStart + pad;
  }
  return entries;
}

export function listTar(bytes) {
  const entries = readTarEntries(bytes);
  entries.sort((a, b) => (a.directory === b.directory ? a.name.localeCompare(b.name) : a.directory ? -1 : 1));
  return { entries };
}

export function extractTar(bytes, entryNames) {
  const data = new Uint8Array(bytes);
  const all = readTarEntries(bytes);
  const out = {};
  const wanted = entryNames && entryNames.length ? new Set(entryNames) : null;
  for (const e of all) {
    if (e.directory || e.link) continue;
    if (wanted && !wanted.has(e.name)) continue;
    out[e.name] = data.subarray(e._offset, e._offset + e._length).slice();
  }
  return out;
}

/* ---------- RAR (unrarit, lazy) ---------- */

let rarMod = null;
async function ensureRar() {
  if (rarMod) return rarMod;
  rarMod = await import('../vendor/unrarit.module.js');
  return rarMod;
}

export async function listRar(bytes) {
  const mod = await ensureRar();
  const { rar, entries } = await mod.unrar(new Uint8Array(bytes));
  const out = [];
  for (const name of Object.keys(entries)) {
    const e = entries[name];
    out.push({
      name: safeName(e.nameBytes ? new TextDecoder().decode(e.nameBytes) : e.name),
      size: e.size,
      compressed: e.compressedSize,
      directory: e.isDirectory === true,
      modified: e.lastModDate || null,
      kind: 'rar',
      encrypted: e.encrypted === true
    });
  }
  out.sort((a, b) => (a.directory === b.directory ? a.name.localeCompare(b.name) : a.directory ? -1 : 1));
  return { entries: out };
}

export async function extractRar(bytes, entryNames) {
  const mod = await ensureRar();
  const { entries } = await mod.unrar(new Uint8Array(bytes));
  const out = {};
  const wanted = entryNames && entryNames.length ? new Set(entryNames) : null;
  for (const name of Object.keys(entries)) {
    const e = entries[name];
    const nm = safeName(e.nameBytes ? new TextDecoder().decode(e.nameBytes) : e.name);
    if (e.isDirectory) continue;
    if (wanted && !wanted.has(nm)) continue;
    out[nm] = await e.arrayBuffer().then((ab) => new Uint8Array(ab));
  }
  return out;
}

/* ---------- 7z (7z-wasm, vendored locally) ---------- */

const sevenOutput = [];

// The 7-Zip CLI terminates the Emscripten runtime after each callMain(), so a
// fresh module instance is created per operation.
async function createSevenZip() {
  const mod = await import('../vendor/7z/7zz.es6.js');
  const SevenZip = mod.default || mod;
  return SevenZip({
    print: (text) => sevenOutput.push(String(text)),
    printErr: (text) => sevenOutput.push(String(text)),
    noExitRuntime: true
  });
}

function sevenListFromLS(lsOutput) {
  const lines = String(lsOutput).split(/\r?\n/);
  const entries = [];
  for (const line of lines) {
    const m = line.match(/^Path = (.+)$/);
    if (m) entries.push(safeName(m[1].trim()));
  }
  return entries;
}

function parseSevenSlt(output) {
  const blocks = String(output).split(/\n\s*\n/);
  const entries = [];
  for (const block of blocks) {
    const pathM = block.match(/^Path = (.+)$/m);
    const sizeM = block.match(/^Size = (\d+)/m);
    const packedM = block.match(/^Packed Size = (\d+)/m);
    const attrM = block.match(/^Attributes = (\w+)/m);
    if (!pathM) continue;
    const name = safeName(pathM[1].trim());
    if (!name) continue;
    const attributes = attrM ? attrM[1] : '';
    entries.push({
      name,
      size: parseInt(sizeM ? sizeM[1] : '0', 10) || 0,
      compressed: parseInt(packedM ? packedM[1] : '0', 10) || 0,
      directory: attributes.includes('D'),
      modified: null,
      kind: '7z'
    });
  }
  return entries;
}

export async function list7z(bytes) {
  const sz = await createSevenZip();
  const archiveName = '/archive.7z';
  sz.FS.writeFile(archiveName, new Uint8Array(bytes));
  sevenOutput.length = 0;
  try { sz.callMain(['l', '-slt', '--', archiveName]); } catch {}
  const entries = parseSevenSlt(sevenOutput.join('\n'))
    .filter((e) => e.name !== 'archive.7z' && !e.name.startsWith('/'));
  entries.sort((a, b) => (a.directory === b.directory ? a.name.localeCompare(b.name) : a.directory ? -1 : 1));
  return { entries };
}

export async function extract7z(bytes, entryNames) {
  const sz = await createSevenZip();
  const archiveName = '/archive.7z';
  sz.FS.writeFile(archiveName, new Uint8Array(bytes));
  const outDir = '/out';
  try { sz.FS.rmtree(outDir); } catch { /* ignore */ }
  try { sz.FS.mkdir(outDir); } catch { /* ignore */ }
  const args = ['x', archiveName, `-o${outDir}`, '-y'];
  if (entryNames && entryNames.length) args.push(...entryNames);
  try { sz.callMain(args); } catch {}
  const out = {};
  const walk = (dir) => {
    try {
      for (const f of sz.FS.readdir(dir)) {
        if (f === '.' || f === '..') continue;
        const p = dir + '/' + f;
        try {
          const st = sz.FS.stat(p);
          // This Emscripten build exposes a plain stat object (no isDirectory
          // helper), so check the POSIX mode bits instead.
          const isDir = typeof st.mode === 'number'
            ? (st.mode & 0o170000) === 0o040000
            : (typeof sz.FS.isDir === 'function' ? sz.FS.isDir(p) : false);
          if (isDir) { walk(p); continue; }
          out[p.slice(outDir.length + 1)] = new Uint8Array(sz.FS.readFile(p));
        } catch {}
      }
    } catch {}
  };
  walk(outDir);
  if (entryNames && entryNames.length) {
    const filtered = {};
    for (const n of entryNames) {
      const match = Object.keys(out).find((k) => k.endsWith(n));
      if (match) filtered[n] = out[match];
    }
    return filtered;
  }
  return out;
}

/* ---------- inspector ---------- */

export function inspectArchive(bytes, kind, entries) {
  let compressed = 0, uncompressed = 0;
  let dirs = 0, files = 0;
  const extCounts = {};
  const largest = [];

  for (const e of entries) {
    uncompressed += e.size;
    if (e.compressed != null) compressed += e.compressed;
    if (e.directory) dirs++; else files++;
    if (!e.directory) {
      const ext = (e.name.split('.').pop() || 'no-extension').toLowerCase();
      extCounts[ext] = (extCounts[ext] || 0) + 1;
      largest.push({ name: e.name, size: e.size, compressed: e.compressed, ext });
    }
  }

  largest.sort((a, b) => b.size - a.size);
  const top10 = largest.slice(0, 10);

  const ratio = compressed > 0 ? (uncompressed / compressed).toFixed(2) : '∞';
  const savings = compressed > 0 && uncompressed > 0 ? ((1 - compressed / uncompressed) * 100).toFixed(1) : 0;

  return {
    kind,
    entryCount: entries.length,
    fileCount: files,
    folderCount: dirs,
    uncompressed,
    compressed,
    ratio,
    savingsPercent: savings,
    extensions: extCounts,
    largest: top10
  };
}

globalThis.ThrashArchiveOps = {
  listZip, extractZip, createZip,
  gzipCompress, gzipDecompress,
  listTar, extractTar,
  listRar, extractRar,
  list7z, extract7z,
  inspectArchive,
  formatBytes
};

