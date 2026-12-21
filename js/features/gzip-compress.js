/* Thrash Archive Tools — feature: GZIP Compressor */
import { status, progress, download, formatBytes, nowStamp, runOp, friendlyError } from '../core.js';
import { bindPicker, readFileBytes } from '../file-handler.js';

export async function init(panel) {
  let sourceBytes = null;
  let fileName = 'file.gz';
  const meta = panel.querySelector('[data-file-meta]');
  const levelSelect = panel.querySelector('#gz-level');

  bindPicker(panel, async (files) => {
    const file = files[0];
    status(panel, 'Reading file…');
    try {
      sourceBytes = await readFileBytes(file);
      fileName = file.name;
      meta.textContent = `${file.name} — ${formatBytes(file.size)}`;
      status(panel, 'Ready.', 'ok');
    } catch (err) {
      sourceBytes = null;
      meta.textContent = '';
      status(panel, friendlyError(err), 'error');
    }
  });

  panel.querySelector('[data-action="compress"]').addEventListener('click', async () => {
    if (!sourceBytes) { status(panel, 'Choose a file first.', 'error'); return; }
    try {
      const level = parseInt(levelSelect.value, 10) || 6;
      status(panel, 'Compressing…');
      progress(panel, 'indeterminate');
      const compressed = await runOp('gzipCompress', sourceBytes, level);
      progress(panel, null);
      const base = fileName.replace(/\.gz$/i, '') || 'archive';
      download(panel, new Blob([compressed], { type: 'application/gzip' }),
        `${base}.gz`,
        `original ${formatBytes(sourceBytes.byteLength)} → compressed ${formatBytes(compressed.length)}`);
      status(panel, 'Compressed.', 'ok');
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });
}
