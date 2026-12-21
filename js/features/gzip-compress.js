/* Thrash Archive Tools — feature: GZIP Compressor */
import { status, progress, download, downloadMany, formatBytes, nowStamp, runOp, friendlyError, rememberOptions } from '../core.js';
import { bindPicker, readFileBytes } from '../file-handler.js';

export async function init(panel) {
  let queue = []; // { file, bytes }
  const meta = panel.querySelector('[data-file-meta]');
  const list = panel.querySelector('[data-file-list]');
  const levelSelect = panel.querySelector('#gz-level');
  rememberOptions(panel, 'gzip-compress');

  function renderQueue() {
    if (!list) return;
    list.textContent = '';
    queue.forEach((item) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'fname';
      name.textContent = item.file.name;
      name.title = item.file.name;
      const size = document.createElement('span');
      size.className = 'fsize';
      size.textContent = formatBytes(item.file.size);
      li.append(name, size);
      list.appendChild(li);
    });
  }

  bindPicker(panel, async (files) => {
    queue = [];
    renderQueue();
    let failed = 0;
    status(panel, 'Reading file(s)…');
    progress(panel, 'indeterminate');
    try {
      for (const file of files) {
        status(panel, `Reading ${file.name}…`);
        try {
          const bytes = await readFileBytes(file);
          queue.push({ file, bytes });
        } catch {
          failed++;
        }
      }
      renderQueue();
      const total = queue.reduce((sum, item) => sum + item.file.size, 0);
      meta.textContent = queue.length
        ? `${queue.length} file(s) — ${formatBytes(total)}${failed ? `, ${failed} unreadable` : ''}`
        : '';
      if (!queue.length) throw new Error('No files could be read.');
      status(panel, failed ? `${queue.length} file(s) ready, ${failed} skipped.` : 'Ready.', 'ok');
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });

  panel.querySelector('[data-action="compress"]').addEventListener('click', async () => {
    if (!queue.length) { status(panel, 'Choose a file first.', 'error'); return; }
    const level = parseInt(levelSelect.value, 10) || 6;
    const results = [];
    const failed = [];
    try {
      status(panel, 'Compressing…');
      progress(panel, 'indeterminate');
      for (let i = 0; i < queue.length; i++) {
        const { file, bytes } = queue[i];
        status(panel, `Compressing ${file.name} (${i + 1} of ${queue.length})…`);
        try {
          const compressed = await runOp('gzipCompress', bytes, level);
          const base = file.name.replace(/\.gz$/i, '') || 'archive';
          results.push({
            name: `${base}.gz`,
            path: `${base}.gz — ${formatBytes(bytes.byteLength)} → ${formatBytes(compressed.length)}`,
            blob: new Blob([compressed], { type: 'application/gzip' }),
          });
        } catch (err) {
          failed.push(`${file.name}: ${friendlyError(err)}`);
        }
      }
      progress(panel, null);

      if (!results.length) throw new Error(failed[0] || 'No files were compressed.');
      if (results.length === 1) {
        const [only] = results;
        download(panel, only.blob, only.name, only.path.split(' — ')[1] || formatBytes(only.blob.size));
      } else {
        const total = results.reduce((sum, r) => sum + r.blob.size, 0);
        downloadMany(panel, results, `${results.length} file(s), ${formatBytes(total)}`);
      }
      if (failed.length) {
        status(panel, `Compressed ${results.length} file(s); ${failed.length} failed (${failed[0]}).`, 'error');
      } else {
        status(panel, results.length > 1 ? 'Compressed.' : 'Compressed.', 'ok');
      }
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });
}
