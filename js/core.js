/*
 * Thrash Archive Tools — core.js
 * Shared UI helpers: status, progress, downloads, error wording,
 * and running archive operations in a Web Worker (with inline fallback).
 */

// Importing the ops module on the main thread exposes globalThis.ThrashArchiveOps,
// which is used as the fallback when the worker is unavailable.
import './archive-ops.js';

const panelOf = (el) => el.closest('.tool');

/* ---------- status / progress ---------- */

export function status(panel, msg, type = '') {
  const el = panel.querySelector('[data-status]');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('error', type === 'error');
  el.classList.toggle('ok', type === 'ok');
}

/**
 * progress(panel, number)       → determinate 0–100
 * progress(panel, 'indeterminate') → animated bar
 * progress(panel, null)         → hide
 */
export function progress(panel, value) {
  const wrap = panel.querySelector('[data-progress]');
  if (!wrap) return;
  if (value === null || value === undefined) {
    wrap.hidden = true;
    wrap.classList.remove('indeterminate');
    wrap.querySelector('.bar').style.width = '0%';
    return;
  }
  wrap.hidden = false;
  if (value === 'indeterminate') {
    wrap.classList.add('indeterminate');
    wrap.querySelector('.bar').style.width = '';
  } else {
    wrap.classList.remove('indeterminate');
    wrap.querySelector('.bar').style.width = Math.max(0, Math.min(100, value)) + '%';
  }
}

/* ---------- downloads ---------- */

const resultUrls = new WeakMap();
const downloadQueue = new WeakMap();
const draining = new WeakSet();

/** Flatten an archive path to a plain file name suitable for the download attribute. */
export function baseName(path) {
  return String(path || 'file').split('/').filter(Boolean).pop() || 'file';
}

/** Return a unique, flat file name, appending -2, -3, … when a name is already used. */
export function uniqueName(path, used) {
  const name = baseName(path);
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let n = 2;
  let candidate = `${stem}-${n}${ext}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${stem}-${n}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

function resultParts(panel) {
  return {
    box: panel.querySelector('[data-result]'),
    link: panel.querySelector('[data-download]'),
    all: panel.querySelector('[data-download-all]'),
    count: panel.querySelector('[data-download-count]'),
    list: panel.querySelector('[data-result-list]'),
    info: panel.querySelector('[data-result-info]'),
  };
}

export function download(panel, blob, filename, infoText = '') {
  clearResult(panel);
  const url = URL.createObjectURL(blob);
  resultUrls.set(panel, [url]);
  const { box, link, all, list, info } = resultParts(panel);
  link.href = url;
  link.download = filename;
  link.hidden = false;
  if (all) all.hidden = true;
  if (list) list.hidden = true;
  if (info) info.textContent = infoText;
  box.hidden = false;
  return url;
}

/**
 * Offer several extracted files as individual downloads instead of re-bundling
 * them into a new archive. Each entry gets its own object URL and anchor, and a
 * "Download all" button fires them one at a time.
 */
export function downloadMany(panel, files, infoText = '', { auto = false } = {}) {
  clearResult(panel);
  const { box, link, all, count, list, info } = resultParts(panel);
  if (!list) return download(panel, files[0].blob, files[0].name, infoText);

  const urls = [];
  list.textContent = '';
  files.forEach(({ name, path, blob }) => {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'result-name';
    label.textContent = path || name;
    label.title = path || name;
    const size = document.createElement('span');
    size.className = 'result-size';
    size.textContent = formatBytes(blob.size);
    const a = document.createElement('a');
    a.className = 'btn';
    a.href = url;
    a.download = name;
    a.textContent = 'Download';
    li.append(label, size, a);
    list.appendChild(li);
  });
  resultUrls.set(panel, urls);

  link.hidden = true;
  list.hidden = false;
  if (info) info.textContent = infoText;
  if (count) count.textContent = String(files.length);
  if (all) {
    all.hidden = false;
    all.onclick = () => enqueue(panel, files.map((f) => f.name));
  }
  box.hidden = false;

  if (auto) enqueue(panel, files.map((f) => f.name));
  return urls;
}

/** Fire the rendered per-file anchors one at a time. */
function enqueue(panel, names) {
  const { list } = resultParts(panel);
  if (!list) return;
  if (draining.has(panel)) return; // a click while the queue is running must not duplicate it
  draining.add(panel);
  downloadQueue.set(panel, [...names]);
  drain(panel);
}

function drain(panel) {
  const queue = downloadQueue.get(panel) || [];
  const next = queue.shift();
  if (!next) {
    downloadQueue.delete(panel);
    draining.delete(panel);
    return;
  }
  const { list } = resultParts(panel);
  const anchors = list ? [...list.querySelectorAll('a[download]')] : [];
  const match = anchors.find((a) => a.download === next);
  // The click must stay inside the user gesture on the first file; later files
  // are spaced out so Chrome treats them as separate downloads.
  if (match) match.click();
  setTimeout(() => drain(panel), 300);
}

export function clearResult(panel) {
  const prev = resultUrls.get(panel);
  if (prev) {
    prev.forEach((url) => URL.revokeObjectURL(url));
    resultUrls.delete(panel);
  }
  downloadQueue.delete(panel);
  draining.delete(panel);
  const { box, link, all, list, info } = resultParts(panel);
  if (all) all.onclick = null;
  if (list) {
    list.textContent = '';
    list.hidden = true;
  }
  if (link) link.hidden = false;
  if (info) info.textContent = '';
  if (box) box.hidden = true;
}

export function releaseResult(panel) {
  clearResult(panel);
}

/* ---------- formatting ---------- */

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

export function nowStamp() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/* ---------- errors ---------- */

export function friendlyError(err) {
  const msg = String((err && err.message) || err || 'Unknown error');
  if (/password|encrypted/i.test(msg)) return 'This archive is password-protected. Encrypted archives are not supported.';
  if (/not a (valid )?(zip|tar|rar|7z|gz|gzip)|invalid|bad magic|signature|corrupt|truncat|central directory|unexpected EOF/i.test(msg)) return "This file doesn't appear to be a valid archive.";
  if (/memory|allocation|RangeError|out of memory/i.test(msg)) return 'Ran out of browser memory. Try a smaller archive.';
  if (/worker/i.test(msg)) return 'Processing failed to start. Reload the page and try again.';
  if (/failed to load|library/i.test(msg)) return 'A required library failed to load. Check your connection once, then reload.';
  if (msg.length > 220) return 'Unexpected error while processing the archive.';
  return msg;
}

/* ---------- worker-backed operations ---------- */

let worker = null;
let seq = 0;
const pending = new Map();

function ensureWorker() {
  if (worker) return worker;
  try {
    // Module worker: worker.js uses ESM imports.
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const { id, ok, result, error } = e.data || {};
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      ok ? entry.resolve(result) : entry.reject(new Error(error || 'Operation failed.'));
    };
    worker.onerror = (e) => {
      const err = new Error('Worker failed: ' + (e.message || 'unknown'));
      for (const [, entry] of pending) entry.reject(err);
      pending.clear();
      worker.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

export function runOp(op, ...args) {
  const w = ensureWorker();
  if (w && typeof window.ThrashArchiveOps === 'object' && window.ThrashArchiveOps[op]) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        w.postMessage({ id, op, args });
      } catch (err) {
        pending.delete(id);
        reject(err);
      }
    });
  }
  if (typeof window.ThrashArchiveOps === 'object' && window.ThrashArchiveOps[op]) {
    return Promise.resolve().then(() => window.ThrashArchiveOps[op](...args));
  }
  return Promise.reject(new Error('Operation unavailable.'));
}

/* ---------- scope toggle ("All entries" / "Selected entries") ---------- */

export function bindScope(select, input) {
  const sync = () => {
    input.disabled = select.value !== 'range';
    if (!input.disabled) input.focus();
  };
  select.addEventListener('change', sync);
  sync();
  return sync;
}

export function entrySpec(select, input) {
  return select.value === 'all' ? 'all' : input.value;
}

/* ---------- remembered settings ---------- */

const STORE_PREFIX = 'thrash-archives:';

/**
 * Persist simple option controls (selects, radios, checkboxes) in localStorage
 * and restore them on load. Storage failures are ignored so private mode works.
 */
export function rememberOptions(panel, key) {
  const controls = () => [...panel.querySelectorAll('select[id], input[type="radio"][name], input[type="checkbox"][id]')];
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_PREFIX + key) || '{}') || {}; } catch { saved = {}; }

  controls().forEach((el) => {
    if (el.type === 'radio') {
      const v = saved['radio:' + el.name];
      if (v !== undefined && el.value === v) el.checked = true;
    } else if (el.type === 'checkbox') {
      if (saved['check:' + el.id] !== undefined) el.checked = !!saved['check:' + el.id];
    } else if (saved[el.id] !== undefined && [...el.options].some((o) => o.value === saved[el.id])) {
      el.value = saved[el.id];
    }
  });

  const save = () => {
    const data = {};
    controls().forEach((el) => {
      if (el.type === 'radio') {
        if (el.checked) data['radio:' + el.name] = el.value;
      } else if (el.type === 'checkbox') {
        data['check:' + el.id] = el.checked;
      } else {
        data[el.id] = el.value;
      }
    });
    try { localStorage.setItem(STORE_PREFIX + key, JSON.stringify(data)); } catch { /* storage blocked */ }
  };
  controls().forEach((el) => el.addEventListener('change', save));
}

/** Ctrl/Cmd+Enter runs the primary action of the visible tool. */
export function bindShortcut() {
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return;
    const target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      if (!(target.tagName === 'INPUT' && target.type === 'file')) return;
    }
    const panel = [...document.querySelectorAll('.tool')].find((p) => !p.hidden);
    if (!panel) return;
    const btn = panel.querySelector('.actions .btn.primary');
    if (!btn || btn.disabled) return;
    e.preventDefault();
    btn.click();
  });
}
