/* Thrash Archive Tools — feature: TAR Extractor */
import { status, progress, download, downloadMany, uniqueName, formatBytes, runOp, friendlyError, rememberOptions } from '../core.js';
import { bindPicker, readFileBytes, validateArchiveFile, sanitizeEntryPath, detectKind } from '../file-handler.js';

export async function init(panel) {
  let archiveBytes = null;
  let fileName = 'archive.tar';
  let kind = 'tar';
  const selected = new Set();
  const tree = panel.querySelector('[data-tree]');
  const meta = panel.querySelector('[data-file-meta]');
  const modeSelect = panel.querySelector('#tar-mode');
  rememberOptions(panel, 'tar-extract');

  let entriesCache = [];

  async function loadArchive(bytes) {
    archiveBytes = bytes;
    status(panel, 'Reading archive…');
    try {
      if (kind === 'tar.gz' || kind === 'tgz') {
        const decompressed = await runOp('gzipDecompress', archiveBytes);
        archiveBytes = decompressed;
      }
      const { entries } = await runOp('listTar', archiveBytes);
      entriesCache = entries;
      meta.textContent = `${fileName} — ${entries.length} entry(ies)`;
      renderTree(entries);
      status(panel, 'Ready.', 'ok');
    } catch (err) {
      archiveBytes = null;
      entriesCache = [];
      meta.textContent = '';
      status(panel, friendlyError(err), 'error');
    }
  }

  bindPicker(panel, async (files) => {
    const { file, kind: k } = validateArchiveFile(files, ['tar', 'tar.gz', 'tgz']);
    kind = k;
    fileName = file.name;
    try {
      await loadArchive(await readFileBytes(file));
    } catch (err) {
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
      } else if (e.link) {
        div.textContent = 'Link: ' + e.name;
      } else {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'entry-checkbox';
        cb.value = e.name;
        cb.addEventListener('change', () => { if (cb.checked) selected.add(e.name); else selected.delete(e.name); });
        div.appendChild(cb);
        const name = document.createElement('span'); name.textContent = e.name; div.appendChild(name);
        const size = document.createElement('span'); size.className = 'fsize'; size.textContent = formatBytes(e.size); div.appendChild(size);
        const t = document.createElement('span'); t.className = 'kind'; t.textContent = e.type || 'tar'; div.appendChild(t);
      }
      tree.appendChild(div);
    });
  }

  panel.querySelector('[data-action="extract"]').addEventListener('click', async () => {
    if (!archiveBytes) { status(panel, 'Choose a TAR file first.', 'error'); return; }
    try {
      let wanted = null;
      if (modeSelect.value === 'selected') {
        wanted = [...selected];
        if (!wanted.length) throw new Error('Select at least one entry.');
      } else {
        wanted = entriesCache.filter((e) => !e.directory && !e.link).map((e) => e.name);
      }
      const bad = wanted.filter((n) => !sanitizeEntryPath(n).safe);
      if (bad.length) throw new Error('Unsafe entry path: ' + bad[0]);

      status(panel, `Extracting ${wanted.length} file(s)…`);
      progress(panel, 'indeterminate');
      const extracted = await runOp('extractTar', archiveBytes, wanted);
      progress(panel, null);

      const single = wanted.length === 1;
      if (single) {
        const [name] = wanted;
        const data = extracted[name];
        if (!data) throw new Error('Entry not found: ' + name);
        const clean = sanitizeEntryPath(name);
        if (!clean.safe) throw new Error('Unsafe entry path: ' + name);
        download(panel, new Blob([data]), clean.cleanPath, `${formatBytes(data.length)}`);
        status(panel, 'Extracted.', 'ok');
      } else {
        // One file per entry — never re-bundle what was just unpacked.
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
