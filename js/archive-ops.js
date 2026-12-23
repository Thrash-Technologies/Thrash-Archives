/*
 * Thrash Archive Tools — archive-ops.js
 * Archive parsing shared by extraction, viewing, and inspection.
 * Sets window.ThrashArchiveOps and exports the same ops object so the
 * Web Worker can run them off the main thread.
 *
 * ZIP: JSZip (global, bundled in vendor/).
 * GZIP: fflate (vendored ESM).
 * TAR: lightweight parser for ustar, GNU and PAX archives (no dependency).
 * RAR: unrarit (vendored ESM, lazy import).
 * 7z: 7z-wasm (vendored, large, loaded only on first 7z use).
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

/** Normalise an entry path: forward slashes, no leading "./", no trailing slash. */
function safeName(name) {
  return String(name).replace(/\\/g, '/').replace(/^(?:\.\/+)+/, '').replace(/\/+$/, '');
}

/** Keep every entry: a repeated path becomes "name-2.ext", "name-3.ext", … */
function uniquePath(path, used) {
  let candidate = path;
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  const split = dot > slash + 1 ? dot : path.length;
  for (let n = 2; used.has(candidate); n++) candidate = `${path.slice(0, split)}-${n}${path.slice(split)}`;
  used.add(candidate);
  return candidate;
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
  for (const file of Object.values(zip.files)) {
    // JSZip keeps the sizes from the central directory on the internal data object.
    const { uncompressedSize = 0, compressedSize = 0 } = file._data || {};
    entries.push({
      name: safeName(file.name),
      size: uncompressedSize,
      compressed: compressedSize,
      directory: file.dir === true || file.name.endsWith('/'),
      modified: file.date ? new Date(file.date) : null,
      kind: 'zip'
    });
  }
  entries.sort((a, b) => (a.directory === b.directory ? a.name.localeCompare(b.name) : a.directory ? -1 : 1));
  return { entries };
}

export async function extractZip(bytes, entryNames) {
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const out = {};
  // Look entries up by the same normalised name that listZip reports.
  const byName = new Map(Object.values(zip.files).map((file) => [safeName(file.name), file]));
  const names = entryNames && entryNames.length ? entryNames : [...byName.keys()];
  for (const name of names) {
    const file = byName.get(name);
    if (!file || file.dir) continue;
    out[name] = await file.async('uint8array');
  }
  return out;
}

export async function createZip(fileEntries, level = 6) {
  const JSZip = await ensureJSZip();
  const zip = new JSZip();
  const used = new Set();
  for (const { name, data } of fileEntries) {
    const clean = safeName(name).split('/').filter((part) => part && part !== '.' && part !== '..').join('/');
    zip.file(uniquePath(clean || 'file', used), data);
  }
  const options = level > 0
    ? { compression: 'DEFLATE', compressionOptions: { level: Math.min(9, level) } }
    : { compression: 'STORE' };
  return zip.generateAsync({ type: 'uint8array', ...options });
}

/* ---------- GZIP (fflate) ---------- */

export function gzipCompress(data, level = 6) {
  return fflate.gzipSync(new Uint8Array(data), { level: Math.max(0, Math.min(9, level)) });
}

export function gzipDecompress(data) {
  return fflate.gunzipSync(new Uint8Array(data));
}

/* ---------- TAR (ustar, GNU and PAX) ---------- */

const TAR_BLOCK = 512;

function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('iso-8859-1').decode(bytes); // old archives in a legacy encoding
  }
}

/** Read a NUL-terminated text field. */
function tarText(header, start, length) {
  const field = header.subarray(start, start + length);
  const end = field.indexOf(0);
  return decodeText(end < 0 ? field : field.subarray(0, end));
}

/** Read a numeric field: octal text, or GNU base-256 when the high bit is set. */
function tarNumber(header, start, length) {
  if (header[start] & 0x80) {
    let value = header[start] & 0x7f;
    for (let i = start + 1; i < start + length; i++) value = value * 256 + header[i];
    return value;
  }
  return parseInt(tarText(header, start, length).trim(), 8) || 0;
}

function tarChecksumOk(header) {
  let sum = 0;
  for (let i = 0; i < TAR_BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : header[i];
  return sum === tarNumber(header, 148, 8);
}

/** Parse PAX records: "<length> <key>=<value>\n", where length counts bytes. */
function parsePax(block) {
  const out = {};
  let pos = 0;
  while (pos < block.length) {
    const space = block.indexOf(32, pos);
    if (space < 0) break;
    const length = parseInt(decodeText(block.subarray(pos, space)), 10);
    if (!(length > 0)) break;
    const record = decodeText(block.subarray(space + 1, pos + length - 1));
    const eq = record.indexOf('=');
    if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
    pos += length;
  }
  return out;
}

function readTarEntries(bytes) {
  const data = new Uint8Array(bytes);
  const entries = [];
  const globalPax = {};
  let pax = {};
  let longName = null;
  let pos = 0;

  while (pos + TAR_BLOCK <= data.length) {
    const header = data.subarray(pos, pos + TAR_BLOCK);
    if (header.every((b) => b === 0)) break; // end-of-archive marker
    if (!tarChecksumOk(header)) throw new Error('Corrupt TAR archive (bad header checksum).');

    const type = header[156] ? String.fromCharCode(header[156]) : '0';
    const start = pos + TAR_BLOCK;
    const attrs = { ...globalPax, ...pax };
    const isMeta = 'xgLK'.includes(type);
    let size = !isMeta && attrs.size !== undefined ? Number(attrs.size) : tarNumber(header, 124, 12);
    // Links, devices, folders and pipes carry no data, whatever their size field says.
    if ('123456'.includes(type)) size = 0;
    if (start + size > data.length) throw new Error('Truncated TAR archive.');
    pos = start + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;

    if (isMeta) {
      const block = data.subarray(start, start + size);
      if (type === 'x') pax = parsePax(block);
      else if (type === 'g') Object.assign(globalPax, parsePax(block));
      else if (type === 'L') longName = tarText(block, 0, block.length);
      continue; // 'K' (long link target) is not needed: links are never extracted
    }

    let rawName = tarText(header, 0, 100);
    // Only POSIX ustar has a path prefix; GNU archives use those bytes for other data.
    if (tarText(header, 257, 6) === 'ustar') {
      const prefix = tarText(header, 345, 155);
      if (prefix) rawName = `${prefix}/${rawName}`;
    }
    rawName = attrs.path || longName || rawName;
    const mtime = attrs.mtime !== undefined ? Number(attrs.mtime) : tarNumber(header, 136, 12);
    pax = {};
    longName = null;

    const name = safeName(rawName);
    if (!name || name === '.') continue; // the archive root itself

    const regular = type === '0' || type === '7';
    const directory = type === '5' || (regular && rawName.endsWith('/'));
    entries.push({
      name,
      size,
      compressed: size,
      directory,
      modified: mtime ? new Date(mtime * 1000) : null,
      kind: 'tar',
      type,
      ...(directory || regular ? { _offset: start, _length: size } : { link: true })
    });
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

const SEVEN_ARCHIVE = '/archive.7z';
// A placeholder password: encrypted archives then fail cleanly instead of asking on stdin.
const SEVEN_NO_PROMPT = '-p-';

/**
 * Run one 7-Zip command. The CLI terminates the Emscripten runtime after each
 * callMain(), so every operation gets a fresh module instance.
 */
async function runSevenZip(bytes, args, prepare) {
  const mod = await import('../vendor/7z/7zz.es6.js');
  const SevenZip = mod.default || mod;
  const lines = [];
  const collect = (text) => lines.push(String(text));
  const sz = await SevenZip({ print: collect, printErr: collect, noExitRuntime: true });
  sz.FS.writeFile(SEVEN_ARCHIVE, new Uint8Array(bytes));
  if (prepare) prepare(sz);
  let crashed = false;
  try {
    sz.callMain(args);
  } catch (err) {
    // A normal exit also throws (ExitStatus) and leaves its messages in the output.
    // A bare number is an uncaught C++ exception, which is how this build
    // reacts to encrypted data.
    crashed = typeof err === 'number';
  }
  return { sz, output: lines.join('\n'), crashed };
}

function throwSevenError(output, crashed) {
  if (crashed || /password|encrypted/i.test(output)) throw new Error('Password-protected 7z archive.');
  if (/memory/i.test(output)) throw new Error('Out of memory while reading the 7z archive.');
  throw new Error('Not a valid 7z archive.');
}

function parseSevenSlt(output) {
  // Everything before the dashed line describes the archive, not its entries.
  const listing = String(output).split(/^-{10,}\s*$/m)[1] || '';
  const blocks = listing.split(/\n\s*\n/);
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
  const { output, crashed } = await runSevenZip(bytes, ['l', '-slt', SEVEN_NO_PROMPT, '--', SEVEN_ARCHIVE]);
  if (crashed || !/^-{10,}\s*$/m.test(output)) throwSevenError(output, crashed);
  const entries = parseSevenSlt(output);
  entries.sort((a, b) => (a.directory === b.directory ? a.name.localeCompare(b.name) : a.directory ? -1 : 1));
  return { entries };
}

export async function extract7z(bytes, entryNames) {
  const outDir = '/out';
  const wanted = entryNames && entryNames.length ? new Set(entryNames) : null;
  // "-spd" turns off wildcards, so names containing * or ? match literally.
  const args = ['x', `-o${outDir}`, '-y', SEVEN_NO_PROMPT, '-spd', '--', SEVEN_ARCHIVE, ...(wanted || [])];
  const { sz, output, crashed } = await runSevenZip(bytes, args, (m) => m.FS.mkdir(outDir));
  const out = {};
  const walk = (dir) => {
    for (const f of sz.FS.readdir(dir)) {
      if (f === '.' || f === '..') continue;
      const p = dir + '/' + f;
      // This Emscripten build has no isDir helper, so check the POSIX mode bits.
      const type = sz.FS.lstat(p).mode & 0o170000;
      if (type === 0o040000) walk(p);
      else if (type === 0o100000) {
        const name = p.slice(outDir.length + 1);
        if (!wanted || wanted.has(name)) out[name] = new Uint8Array(sz.FS.readFile(p));
      }
    }
  };
  walk(outDir);
  if (crashed || /^ERRORS?:/m.test(output)) throwSevenError(output, crashed);
  return out;
}

/* ---------- inspector ---------- */

/** compressedTotal overrides the per-entry sum for formats compressed as one stream (tar.gz). */
export function inspectArchive(kind, entries, compressedTotal = null) {
  let compressed = 0, uncompressed = 0;
  let dirs = 0, files = 0;
  const extCounts = {};
  const largest = [];

  for (const e of entries) {
    uncompressed += e.size;
    if (e.compressed != null) compressed += e.compressed;
    if (e.directory) dirs++; else files++;
    if (!e.directory) {
      const base = e.name.split('/').pop();
      const ext = base.lastIndexOf('.') > 0 ? base.split('.').pop().toLowerCase() : 'no extension';
      extCounts[ext] = (extCounts[ext] || 0) + 1;
      largest.push({ name: e.name, size: e.size, compressed: e.compressed, ext });
    }
  }

  if (compressedTotal !== null) compressed = compressedTotal;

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

