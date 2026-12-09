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

export function download(panel, blob, filename, infoText = '') {
  clearResult(panel);
  const url = URL.createObjectURL(blob);
  resultUrls.set(panel, url);
  const box = panel.querySelector('[data-result]');
  const link = panel.querySelector('[data-download]');
  const info = panel.querySelector('[data-result-info]');
  link.href = url;
  link.download = filename;
  if (info) info.textContent = infoText;
  box.hidden = false;
  return url;
}

export function clearResult(panel) {
  const prev = resultUrls.get(panel);
  if (prev) {
    URL.revokeObjectURL(prev);
    resultUrls.delete(panel);
  }
  const box = panel.querySelector('[data-result]');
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
  if (/password|encrypted/i.test(msg)) return 'This archive is password-protected. Encryption is not supported in v1.0.';
  if (/not a (valid )?(zip|tar|rar|7z|gz|gzip)|invalid|bad magic|signature|corrupt|truncat/i.test(msg)) return "This file doesn't appear to be a valid archive.";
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
