/*
 * Thrash Archive Tools — worker.js
 * Runs archive operations off the main thread. Loaded as a module worker;
 * imports the shared archive-ops module (vendored libraries stay local).
 */

import * as Ops from './archive-ops.js';

self.ThrashArchiveOps = Ops;

self.onmessage = async (event) => {
  const { id, op, args } = event.data || {};
  try {
    const fn = Ops[op];
    if (typeof fn !== 'function') {
      self.postMessage({ id, ok: false, error: 'Unknown operation: ' + op });
      return;
    }
    const result = await fn(...args);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
