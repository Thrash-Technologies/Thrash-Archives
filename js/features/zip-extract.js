/* Thrash Archive Tools — feature: ZIP Extractor (single or batch) */
import { status, progress, download, downloadMany, uniqueName, baseName, formatBytes, runOp, friendlyError, rememberOptions } from '../core.js';
import { bindPicker, readFileBytes, validateFiles, sanitizeEntryPath } from '../file-handler.js';

export async function init(panel) {
  let archives = []; // { file, bytes, entries }
  const selected = new Set();
  const tree = panel.querySelector('[data-tree]');
  const meta = panel.querySelector('[data-file-meta]');
  const modeSelect = panel.querySelector('#extract-mode');
  rememberOptions(panel, 'zip-extract');

  function updateMode() {
    if (archives.length > 1) {
      modeSelect.value = 'all';
      modeSelect.disabled = true;
    } else {
      modeSelect.disabled = false;
    }
  }

  async function loadArchives(files) {
    archives = [];
    selected.clear();
    tree.textContent = '';
    meta.textContent = '';
    const skipped = [];
    const valid = [];
    for (const file of files) {
      try {
        valid.push(validateFiles([file], ['zip'])[0].file);
      } catch {
        skipped.push(file.name);
      }
    }
    if (!valid.length) throw new Error('No ZIP files selected.');
    status(panel, 'Reading archive(s)…');
    progress(panel, 'indeterminate');
    try {
      const failed = [];
      for (const file of valid) {
        status(panel, `Reading ${file.name}…`);
        try {
          const bytes = await readFileBytes(file);
          const { entries } = await runOp('listZip', bytes);
          archives.push({ file, bytes, entries });
        } catch (err) {
          failed.push(`${file.name}: ${friendlyError(err)}`);
        }
      }
      if (!archives.length) throw new Error(failed[0] || 'No archives could be read.');
      updateMode();
      if (archives.length === 1) {
        const { file, entries } = archives[0];
        meta.textContent = `${file.name} — ${entries.length} entry(ies)`;
        renderTree(entries);
      } else {
        meta.textContent = `${archives.length} ZIP archives selected`;
        renderArchiveList();
      }
      const notes = [];
      if (skipped.length) notes.push(`${skipped.length} unsupported`);
      if (failed.length) notes.push(`${failed.length} unreadable`);
      status(panel, notes.length ? `Ready — ${notes.join(', ')} file(s) skipped.` : 'Ready.', notes.length ? 'error' : 'ok');
    } finally {
      progress(panel, null);
    }
  }

  bindPicker(panel, async (files) => {
    await loadArchives(files);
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
        kind.textContent = 'zip';
        div.appendChild(kind);
      }
      tree.appendChild(div);
    });
  }

  function renderArchiveList() {
    tree.textContent = '';
    archives.forEach(({ file, entries }) => {
      const div = document.createElement('div');
      div.className = 'tree-node file';
      const name = document.createElement('span');
      name.textContent = file.name;
      const count = document.createElement('span');
      count.className = 'fsize';
      count.textContent = `${entries.length} entry(ies)`;
      div.append(name, count);
      tree.appendChild(div);
    });
  }

  function archiveBase(file) {
    return file.name.replace(/\.zip$/i, '') || 'archive';
  }

  async function extractBatch() {
    const files = [];
    const used = new Set();
    const failed = [];
    try {
      for (let i = 0; i < archives.length; i++) {
        const { file, bytes, entries } = archives[i];
        status(panel, `Extracting ${file.name} (${i + 1} of ${archives.length})…`);
        progress(panel, (i / archives.length) * 100);
        try {
          const wanted = [...new Set(entries.filter((e) => !e.directory).map((e) => e.name))];
          if (!wanted.length) {
            failed.push(`${file.name}: no files`);
            continue;
          }
          const extracted = await runOp('extractZip', bytes, wanted);
          const base = archiveBase(file);
          for (const name of wanted) {
            const data = extracted[name];
            if (!data) continue;
            const clean = sanitizeEntryPath(name);
            if (!clean.safe) continue;
            files.push({
              name: uniqueName(clean.cleanPath, used),
              path: `${base}/${clean.cleanPath}`,
              blob: new Blob([data]),
            });
          }
        } catch (err) {
          failed.push(`${file.name}: ${friendlyError(err)}`);
        }
      }
      progress(panel, 100);
      if (!files.length) throw new Error(failed[0] || 'No files were extracted.');
      const total = files.reduce((sum, f) => sum + f.blob.size, 0);
      downloadMany(panel, files, `${files.length} file(s) from ${archives.length} archive(s), ${formatBytes(total)}`);
      if (failed.length) {
        status(panel, `Extracted ${files.length} file(s); ${failed.length} archive(s) failed (${failed[0]}).`, 'error');
      } else {
        status(panel, `Extracted ${files.length} file(s) from ${archives.length} archive(s) — download them one by one.`, 'ok');
      }
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  }

  panel.querySelector('[data-action="extract"]').addEventListener('click', async () => {
    if (!archives.length) { status(panel, 'Choose a ZIP file first.', 'error'); return; }
    if (archives.length > 1) {
      await extractBatch();
      return;
    }

    const { bytes: archiveBytes } = archives[0];
    try {
      const { entries } = await runOp('listZip', archiveBytes);
      const fileEntries = entries.filter((e) => !e.directory);
      if (fileEntries.length === 0) throw new Error('No extractable files in archive.');
      const mode = modeSelect.value;
      let wanted = null;
      let skippedUnsafe = 0;
      if (mode === 'selected') {
        wanted = [...selected];
        if (!wanted.length) throw new Error('Select at least one entry.');
        const bad = wanted.filter((n) => !sanitizeEntryPath(n).safe);
        if (bad.length) throw new Error('Unsafe entry path: ' + bad[0]);
      } else {
        const names = [...new Set(fileEntries.map((e) => e.name))];
        wanted = names.filter((n) => sanitizeEntryPath(n).safe);
        skippedUnsafe = names.length - wanted.length;
        if (!wanted.length) throw new Error('Every entry in this archive has an unsafe path.');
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
        download(panel, blob, baseName(clean.cleanPath), `${formatBytes(data.length)}`);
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
          files.push({
            name: uniqueName(clean.cleanPath, used),
            path: clean.cleanPath,
            blob: new Blob([data]),
          });
        }
        if (!files.length) throw new Error('No files were extracted.');
        const total = files.reduce((sum, f) => sum + f.blob.size, 0);
        downloadMany(panel, files, `${files.length} file(s), ${formatBytes(total)}`);
        const note = skippedUnsafe ? ` ${skippedUnsafe} entry(ies) with an unsafe path were skipped.` : '';
        status(panel, `Extracted ${files.length} file(s) — download them one by one.${note}`, skippedUnsafe ? 'error' : 'ok');
      }
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });
}
