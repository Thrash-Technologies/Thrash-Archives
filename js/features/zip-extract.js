/* Thrash Archive Tools — feature: ZIP Extractor */
import { status, progress, download, downloadMany, uniqueName, formatBytes, runOp, friendlyError, rememberOptions } from '../core.js';
import { bindPicker, readFileBytes, validateArchiveFile, sanitizeEntryPath } from '../file-handler.js';

export async function init(panel) {
  let archiveBytes = null;
  let fileName = 'archive.zip';
  const selected = new Set();
  const tree = panel.querySelector('[data-tree]');
  const meta = panel.querySelector('[data-file-meta]');
  const modeSelect = panel.querySelector('#extract-mode');
  rememberOptions(panel, 'zip-extract');

  bindPicker(panel, async (files) => {
    const { file } = validateArchiveFile(files, ['zip']);
    status(panel, 'Reading archive…');
    try {
      archiveBytes = await readFileBytes(file);
      fileName = file.name;
      const { entries } = await runOp('listZip', archiveBytes);
      meta.textContent = `${fileName} — ${entries.length} entry(ies)`;
      renderTree(entries);
      status(panel, 'Ready.', 'ok');
    } catch (err) {
      archiveBytes = null;
      meta.textContent = '';
      status(panel, friendlyError(err), 'error');
    }
  });

  function renderTree(entries) {
    tree.textContent = '';
    selected.clear();
    entries.forEach((e) => {
      const div = document.createElement('div');
      div.className = 'tree-node' + (e.directory ? ' folder' : ' file');
      if (e.directory) {
        div.textContent = 'Folder: ' + e.name;
      } else {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'entry-checkbox';
        cb.value = e.name;
        cb.addEventListener('change', () => {
          if (cb.checked) selected.add(e.name); else selected.delete(e.name);
        });
        div.appendChild(cb);
        const name = document.createElement('span');
        name.textContent = e.name;
        div.appendChild(name);
        const size = document.createElement('span');
        size.className = 'fsize';
        size.textContent = formatBytes(e.size);
        div.appendChild(size);
        const kind = document.createElement('span');
        kind.className = 'kind';
        kind.textContent = e.encrypted ? 'enc' : 'zip';
        div.appendChild(kind);
      }
      tree.appendChild(div);
    });
  }

  function namesToExtract() {
    if (modeSelect.value === 'all') {
      // caller re-derives from entries to avoid stale selection
      return null; // signal "all"
    }
    return selected.size ? [...selected] : null;
  }

  panel.querySelector('[data-action="extract"]').addEventListener('click', async () => {
    if (!archiveBytes) { status(panel, 'Choose a ZIP file first.', 'error'); return; }
    try {
      const { entries } = await runOp('listZip', archiveBytes);
      const fileEntries = entries.filter((e) => !e.directory);
      if (fileEntries.length === 0) throw new Error('No extractable files in archive.');
      const mode = modeSelect.value;
      let wanted = null;
      if (mode === 'selected') {
        wanted = [...selected];
        if (!wanted.length) throw new Error('Select at least one entry.');
        const bad = wanted.filter((n) => !sanitizeEntryPath(n).safe);
        if (bad.length) throw new Error('Unsafe entry path: ' + bad[0]);
      } else {
        wanted = fileEntries.map((e) => e.name);
      }
      status(panel, `Extracting ${wanted.length} file(s)…`);
      progress(panel, 'indeterminate');
      const extracted = await runOp('extractZip', archiveBytes, wanted);
      progress(panel, null);

      const single = wanted.length === 1;
      if (single) {
        const [name] = wanted;
        const data = extracted[name];
        if (!data) throw new Error('Entry not found: ' + name);
        const clean = sanitizeEntryPath(name);
        if (!clean.safe) throw new Error('Unsafe entry path: ' + name);
        const blob = new Blob([data]);
        download(panel, blob, clean.cleanPath, `${formatBytes(data.length)}`);
        status(panel, 'Extracted.', 'ok');
      } else {
        // Deliver every entry as its own file. Re-zipping an archive the user
        // just extracted would only recreate what they already had.
        const files = [];
        const used = new Set();
        for (const name of wanted) {
          const data = extracted[name];
          if (!data) continue;
          const clean = sanitizeEntryPath(name);
          if (!clean.safe) continue;
          files.push({
            name: uniqueName(clean.cleanPath, used),
            path: clean.cleanPath,
            blob: new Blob([data]),
          });
        }
        if (!files.length) throw new Error('No files were extracted.');
        const total = files.reduce((sum, f) => sum + f.blob.size, 0);
        downloadMany(panel, files, `${files.length} file(s), ${formatBytes(total)}`);
        status(panel, `Extracted ${files.length} file(s) — download them one by one.`, 'ok');
      }
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });
}
