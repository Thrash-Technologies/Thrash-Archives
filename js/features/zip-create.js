/* Thrash Archive Tools — feature: ZIP Creator */
import { status, progress, download, formatBytes, nowStamp, runOp, friendlyError, rememberOptions } from '../core.js';
import { bindPicker, readFileBytes, relativePath } from '../file-handler.js';

export async function init(panel) {
  const list = panel.querySelector('[data-file-list]');
  const levelSelect = panel.querySelector('#compression-level');
  rememberOptions(panel, 'zip-create');
  let entries = []; // { file, data, name }

  bindPicker(panel, async (files) => {
    status(panel, 'Reading files…');
    progress(panel, 'indeterminate');
    try {
      const added = [];
      for (const file of files) {
        const data = await readFileBytes(file);
        added.push({ file, data: new Uint8Array(data), name: relativePath(file) });
      }
      entries = [...entries, ...added];
      render();
      status(panel, `${entries.length} file(s) ready.`, 'ok');
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  }, { folders: true });

  function render() {
    list.textContent = '';
    entries.forEach((entry, i) => {
      const li = document.createElement('li');
      li.className = '';

      const nameWrap = document.createElement('span');
      nameWrap.className = 'fname';
      li.appendChild(nameWrap);

      const input = document.createElement('input');
      input.type = 'text';
      input.value = entry.name;
      input.className = '';
      input.style = 'width: 210px; font-family: var(--mono); font-size: 0.88rem; background: var(--field); border: 1px solid var(--border); color: var(--text); border-radius: 4px; padding: 3px 6px;';
      input.addEventListener('input', () => { entry.name = input.value; });
      nameWrap.appendChild(input);

      const size = document.createElement('span');
      size.className = 'fsize';
      size.textContent = formatBytes(entry.file.size);
      li.appendChild(size);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-btn';
      btn.textContent = '✕';
      btn.setAttribute('aria-label', `Remove ${entry.file.name}`);
      btn.addEventListener('click', () => { entries.splice(i, 1); render(); });
      li.appendChild(btn);

      list.appendChild(li);
    });
  }

  panel.querySelector('[data-action="create"]').addEventListener('click', async () => {
    if (entries.length === 0) { status(panel, 'Add files first.', 'error'); return; }
    try {
      status(panel, 'Creating ZIP…');
      progress(panel, 'indeterminate');
      const parsed = parseInt(levelSelect.value, 10);
      const level = Number.isNaN(parsed) ? 6 : parsed;
      const fileEntries = entries.map((e) => ({ name: e.name.trim() || e.file.name, data: e.data }));
      const zipBytes = await runOp('createZip', fileEntries, level);
      const blob = new Blob([zipBytes], { type: 'application/zip' });
      const base = `archive-${nowStamp()}`;
      download(panel, blob, `${base}.zip`, `${entries.length} file(s), ${formatBytes(zipBytes.length)}`);
      status(panel, 'ZIP created.', 'ok');
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });
}
