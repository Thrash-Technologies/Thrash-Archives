/*
 * Thrash Archive Tools — app.js
 * Navigation, lazy loading of feature modules, service worker registration.
 * Feature code and vendor libraries are fetched only when first needed.
 */

import { friendlyError, status, bindShortcut } from './core.js';

const FEATURE_MODULES = new Set([
  'zip-extract', 'zip-create', 'tar-extract', 'gzip-compress', 'viewer', 'inspector'
]);

const DEFAULT_FEATURE = 'zip-extract';
const ready = new Map(); // feature name -> promise of its loaded and initialised module

/** Load and initialise a feature once. A failed attempt is forgotten so it can be retried. */
function loadFeature(name) {
  if (!ready.has(name)) {
    const attempt = (async () => {
      const mod = await import(`./features/${name}.js`);
      const panel = document.getElementById('tool-' + name);
      await mod.init(panel);
      panel.dataset.ready = '1';
    })();
    attempt.catch(() => ready.delete(name));
    ready.set(name, attempt);
  }
  return ready.get(name);
}

/** True when a panel exists for this name (hashes such as #main are not tools). */
function isTool(name) {
  return Boolean(name) && document.getElementById('tool-' + name) !== null;
}

function show(name) {
  document.querySelectorAll('.tool').forEach((sec) => {
    sec.hidden = sec.dataset.feature !== name;
  });
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    if (btn.dataset.nav === name) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  if (location.hash.slice(1) !== name) {
    try { history.replaceState(null, '', '#' + name); } catch { /* file:// or restricted context */ }
  }
  const sec = document.getElementById('tool-' + name);
  const h1 = sec && sec.querySelector('h1');
  if (h1) {
    h1.setAttribute('tabindex', '-1');
    try { h1.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
}

async function open(name) {
  show(name);
  if (!FEATURE_MODULES.has(name)) return;
  try {
    await loadFeature(name);
  } catch (err) {
    const panel = document.getElementById('tool-' + name);
    if (panel) status(panel, friendlyError(err), 'error');
    console.error('Failed to load feature', name, err);
  }
}

function wireNav() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => open(btn.dataset.nav));
  });
  window.addEventListener('hashchange', () => {
    const name = location.hash.slice(1);
    if (isTool(name)) open(name);
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch((err) => {
    console.warn('Service worker registration failed (offline support unavailable):', err);
  });
}

wireNav();
bindShortcut();
const initial = location.hash.slice(1);
open(isTool(initial) ? initial : DEFAULT_FEATURE);
registerServiceWorker();
