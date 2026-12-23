/* Thrash Archive Tools — feature: Archive Viewer */
import { status, progress, download, clearResult, baseName, formatBytes, runOp, friendlyError } from '../core.js';
import { bindPicker, readFileBytes, validateArchiveFile, sanitizeEntryPath, isTextEntry } from '../file-handler.js';

export async function init(panel) {
  let archiveBytes = null;
  let fileName = 'archive';
  let kind = 'zip';
  let entries = [];
  let extracted = null; // name -> Uint8Array
  const tree = panel.querySelector('[data-tree]');
  const meta = panel.querySelector('[data-file-meta]');
  const select = panel.querySelector('#view-action');
  const previewBox = panel.querySelector('[data-preview]');
  const previewTitle = panel.querySelector('#preview-title');
  const previewBody = panel.querySelector('#preview-body');
  const previewUnsupported = panel.querySelector('#preview-unsupported');

  async function loadArchive(bytes, k) {
    archiveBytes = bytes;
    kind = k;
    extracted = null;
    clearResult(panel);
    previewBox.hidden = true;
    status(panel, 'Reading archive…');
    try {
      let work = bytes;
      if (kind === 'tar.gz' || kind === 'tgz') {
        work = await runOp('gzipDecompress', work);
        kind = 'tar';
        archiveBytes = work;
      }
      if (kind === 'gz') {
        // single-file gzip: decompress, one synthetic entry
        const data = await runOp('gzipDecompress', work);
        entries = [{ name: fileName.replace(/\.gz$/i, '') || 'decompressed', size: data.length, compressed: work.byteLength, directory: false, modified: null, kind: 'gz', _data: data }];
        if (meta) meta.textContent = `${fileName} — 1 entry(ies)`;
        render();
        status(panel, 'Ready.', 'ok');
        return;
      }
      let result;
      if (kind === 'zip') result = await runOp('listZip', work);
      else if (kind === 'tar') result = await runOp('listTar', work);
      else if (kind === 'rar') result = await runOp('listRar', work);
      else if (kind === '7z') result = await runOp('list7z', work);
      else throw new Error('Unsupported archive type.');
      entries = result.entries;
      if (meta) meta.textContent = `${fileName} — ${entries.length} entry(ies)`;
      render();
      status(panel, 'Ready.', 'ok');
    } catch (err) {
      archiveBytes = null;
      entries = [];
      extracted = null;
      if (meta) meta.textContent = '';
      tree.textContent = '';
      select.textContent = '';
      status(panel, friendlyError(err), 'error');
    }
  }

  bindPicker(panel, async (files) => {
    const { file, kind: k } = validateArchiveFile(files, ['zip', 'tar', 'tar.gz', 'tgz', 'gz', 'rar', '7z']);
    kind = k;
    fileName = file.name;
    try {
      await loadArchive(await readFileBytes(file), kind);
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    }
  });

  function render() {
    tree.textContent = '';
    select.textContent = '';
    const fileEntries = entries.filter((e) => !e.directory && !e.link);
    entries.forEach((e) => {
      const div = document.createElement('div');
      div.className = 'tree-node' + (e.directory ? ' folder' : ' file');
      div.textContent = (e.directory ? 'Folder: ' : e.link ? 'Link: ' : 'File: ') + e.name;
      if (!e.directory && !e.link) {
        div.style.cursor = 'pointer';
        div.addEventListener('click', () => { select.value = e.name; select.dispatchEvent(new Event('change')); });
      }
      tree.appendChild(div);
    });
    fileEntries.forEach((e) => {
      const o = document.createElement('option');
      o.value = e.name;
      o.textContent = e.name + ' (' + formatBytes(e.size) + ')';
      select.appendChild(o);
    });
    previewBox.hidden = true;
  }

  select.addEventListener('change', () => {
    previewBox.hidden = true;
  });

  async function loadEntryData(name) {
    if (extracted && extracted[name] != null) return extracted[name];
    const wanted = [name];
    let result;
    if (kind === 'zip') result = await runOp('extractZip', archiveBytes, wanted);
    else if (kind === 'tar') result = await runOp('extractTar', archiveBytes, wanted);
    else if (kind === 'rar') result = await runOp('extractRar', archiveBytes, wanted);
    else if (kind === '7z') result = await runOp('extract7z', archiveBytes, wanted);
    else if (kind === 'gz') { result = { [name]: entries[0]._data }; }
    else throw new Error('Cannot extract from this archive type.');
    if (!result || result[name] == null) throw new Error('Could not read this entry: ' + name);
    extracted = result;
    return result[name];
  }

  panel.querySelector('[data-action="preview"]').addEventListener('click', async () => {
    const name = select.value;
    if (!name) { status(panel, 'Select an entry.', 'error'); return; }
    try {
      status(panel, 'Reading entry…');
      const data = await loadEntryData(name);
      previewTitle.textContent = name;
      if (isTextEntry(name) && data.byteLength < 2 * 1024 * 1024) {
        const text = new TextDecoder().decode(data);
        previewBody.textContent = text;
        previewUnsupported.hidden = true;
        previewBody.hidden = false;
      } else {
        previewBody.hidden = true;
        previewUnsupported.hidden = false;
        previewUnsupported.textContent = data.byteLength >= 2 * 1024 * 1024
          ? 'File too large to preview as text.'
          : 'This file type is not previewable as text.';
      }
      previewBox.hidden = false;
      status(panel, 'Preview ready.', 'ok');
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    }
  });

  panel.querySelector('[data-action="download-entry"]').addEventListener('click', async () => {
    const name = select.value;
    if (!name) { status(panel, 'Select an entry.', 'error'); return; }
    try {
      status(panel, 'Reading entry…');
      progress(panel, 'indeterminate');
      const data = await loadEntryData(name);
      progress(panel, null);
      const clean = sanitizeEntryPath(name);
      if (!clean.safe) throw new Error('Unsafe entry path: ' + name);
      download(panel, new Blob([data]), baseName(clean.cleanPath), `${formatBytes(data.length)}`);
      status(panel, 'Entry ready to download.', 'ok');
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });
}
