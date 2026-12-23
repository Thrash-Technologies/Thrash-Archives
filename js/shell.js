/*
 * Shared behaviour of the Thrash Technologies file tools. The same file is
 * used in every tool, so change it in all of them.
 *
 *  - Files dropped anywhere on the page go to the drop zone of the open tool.
 *    Without this the browser would leave the app and open the file.
 *  - Ctrl/Cmd+V adds copied files or a screenshot.
 *  - Ctrl/Cmd+O opens the file picker.
 *
 * Copyright (C) 2026 Muhammad Zaini. SPDX-License-Identifier: GPL-3.0-or-later
 */
(() => {
  'use strict';

  const shown = (el) => !!el && el.getClientRects().length > 0;
  let ownDrag = false; // something on the page itself is being dragged

  // The zone of the open tool. Some tools hide it once a file is loaded; it still accepts a new one.
  function currentZone() {
    const zones = [...document.querySelectorAll('.th-drop')];
    return zones.find(shown) || zones.find((z) => shown(z.parentElement));
  }

  let giving = false;
  function give(zone, dataTransfer) {
    if (!zone || giving) return;
    giving = true;
    try {
      zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    } finally {
      giving = false;
    }
  }

  const isFileDrag = (e) => !ownDrag && !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  function unmark() {
    document.querySelectorAll('.th-target').forEach((z) => z.classList.remove('th-target'));
  }

  document.addEventListener('dragstart', () => { ownDrag = true; });
  document.addEventListener('dragend', () => { ownDrag = false; });
  window.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    currentZone()?.classList.add('th-target');
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) unmark(); });
  window.addEventListener('drop', (e) => {
    unmark();
    if (!isFileDrag(e) || e.defaultPrevented) return; // the zone itself took the files
    e.preventDefault();
    give(currentZone(), e.dataTransfer);
  });

  window.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    const zone = currentZone();
    if (!files.length || !zone || e.defaultPrevented) return;
    const inText = e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]');
    if (inText && e.clipboardData.types.includes('text/plain')) return;
    e.preventDefault();
    const transfer = new DataTransfer();
    files.forEach((f) => transfer.items.add(f));
    give(zone, transfer);
  });

  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'o') return;
    const input = currentZone()?.querySelector('input[type="file"]');
    if (!input) return;
    e.preventDefault();
    input.click();
  });

  if (/Mac|iPhone|iPad/.test(navigator.platform)) {
    document.querySelectorAll('.th-keys').forEach((el) => {
      el.innerHTML = el.innerHTML.replaceAll('Ctrl', 'Cmd');
    });
  }
})();
