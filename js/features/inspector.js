/* Thrash Archive Tools — feature: Archive Content Inspector */
import { status, progress, formatBytes, runOp, friendlyError } from '../core.js';
import { bindPicker, readFileBytes, validateArchiveFile, extractionSizeWarning } from '../file-handler.js';

export async function init(panel) {
  const summary = panel.querySelector('[data-summary]');
  const cards = {
    count: summary.querySelector('[data-i="count"]'),
    files: summary.querySelector('[data-i="files"]'),
    uncompressed: summary.querySelector('[data-i="uncompressed"]'),
    compressed: summary.querySelector('[data-i="compressed"]'),
    ratio: summary.querySelector('[data-i="ratio"]'),
    savings: summary.querySelector('[data-i="savings"]')
  };
  const extBody = panel.querySelector('[data-ext-table] tbody');
  const largeBody = panel.querySelector('[data-large-table] tbody');
  const warnField = panel.querySelector('[data-warning-field]');
  const warnMsg = panel.querySelector('[data-warning-msg]');
  const meta = panel.querySelector('[data-file-meta]');

  bindPicker(panel, async (files) => {
    const { file, kind: k } = validateArchiveFile(files, ['zip', 'tar', 'tar.gz', 'gz', 'rar', '7z']);
    reset();
    status(panel, 'Inspecting archive…');
    progress(panel, 'indeterminate');
    try {
      let bytes = await readFileBytes(file);
      let work = bytes;
      let kind = k;
      let entries = [];
      let compressedTotal = null;
      if (kind === 'gz') {
        work = await runOp('gzipDecompress', work);
        entries = [{ name: file.name.replace(/\.gz$/i, '') || 'decompressed', size: work.byteLength, compressed: bytes.byteLength, directory: false, modified: null, kind: 'gz' }];
      } else {
        if (kind === 'tar.gz' || kind === 'tgz') {
          work = await runOp('gzipDecompress', work);
          kind = 'tar';
          compressedTotal = bytes.byteLength; // the whole tar is one gzip stream
        }
        if (kind === 'zip') ({ entries } = await runOp('listZip', work));
        else if (kind === 'tar') ({ entries } = await runOp('listTar', work));
        else if (kind === 'rar') ({ entries } = await runOp('listRar', work));
        else if (kind === '7z') ({ entries } = await runOp('list7z', work));
        else throw new Error('Unsupported archive type.');
      }

      if (compressedTotal !== null) entries = entries.map((e) => ({ ...e, compressed: null }));
      const inf = await runOp('inspectArchive', kind, entries, compressedTotal);
      meta.textContent = `${file.name} — ${inf.entryCount} entry(ies)`;
      renderSummary(inf);
      renderExtensions(inf.extensions);
      renderLargest(inf.largest);
      renderWarning(inf);
      status(panel, 'Inspected.', 'ok');
    } catch (err) {
      status(panel, friendlyError(err), 'error');
    } finally {
      progress(panel, null);
    }
  });

  /** Clear the previous report so a failed read never shows another archive's numbers. */
  function reset() {
    meta.textContent = '';
    Object.values(cards).forEach((card) => { card.textContent = '-'; });
    extBody.textContent = '';
    largeBody.textContent = '';
    warnField.hidden = true;
  }

  function renderSummary(inf) {
    cards.count.textContent = inf.entryCount;
    cards.files.textContent = `${inf.fileCount} / ${inf.folderCount}`;
    cards.uncompressed.textContent = formatBytes(inf.uncompressed);
    cards.compressed.textContent = inf.compressed ? formatBytes(inf.compressed) : '—';
    cards.ratio.textContent = inf.ratio === '∞' ? '∞' : inf.ratio + ':1';
    cards.savings.textContent = inf.savingsPercent + '%';
    summary.hidden = false;
  }

  function renderExtensions(extCounts) {
    extBody.textContent = '';
    Object.entries(extCounts).sort((a, b) => b[1] - a[1]).forEach(([ext, count]) => {
      const tr = document.createElement('tr');
      const td1 = document.createElement('td'); td1.textContent = ext;
      const td2 = document.createElement('td'); td2.textContent = count;
      tr.appendChild(td1); tr.appendChild(td2);
      extBody.appendChild(tr);
    });
  }

  function renderLargest(largest) {
    largeBody.textContent = '';
    largest.forEach((e) => {
      const tr = document.createElement('tr');
      ['name', 'size', 'compressed'].forEach((key) => {
        const td = document.createElement('td');
        td.textContent = key === 'name' ? e.name : (e[key] != null ? formatBytes(e[key]) : '—');
        tr.appendChild(td);
      });
      largeBody.appendChild(tr);
    });
  }

  function renderWarning(inf) {
    warnField.hidden = true;
    if (!inf.compressed) return;
    const warn = extractionSizeWarning(inf.uncompressed, inf.compressed);
    if (warn.warn) {
      warnField.hidden = false;
      warnMsg.textContent = warn.reason;
    }
  }
}
