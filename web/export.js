'use strict';
const moneyValue = (x) => (x == null ? null : x / 100);
const labels = [
  'Status',
  'Key',
  'Source',
  'Target',
  'Delta',
  'Abs. delta',
  'Source file / sheet / row',
  'Target file / sheet / row',
  'Raw source amount',
  'Raw target amount',
  'Review note',
];
function lineData(r) {
  return [
    messages[r.status],
    r.key,
    moneyValue(r.s?.value),
    moneyValue(r.t?.value),
    moneyValue(r.diff),
    r.diff == null ? null : Math.abs(r.diff) / 100,
    locationName(r.s),
    locationName(r.t),
    r.s?.original ?? '',
    r.t?.original ?? '',
    r.note,
  ];
}
function ruleNote(a) {
  const r = a.rule;
  return (
    r.keys.map((x) => x.s + ' ↔ ' + x.t + (x.date && r.dates ? ' [date]' : '')).join(' + ') +
    '   |   ' +
    r.s.amount +
    ' ↔ ' +
    r.t.amount +
    '   |   ±' +
    (r.tolerance / 100).toFixed(2) +
    ' ' +
    r.currency +
    '   |   Case folding ' +
    (r.caseFold ? 'on' : 'off') +
    ' · Trim spaces ' +
    (r.spaces ? 'on' : 'off') +
    ' · Normalize dates ' +
    (r.dates ? 'on' : 'off')
  );
}
function filesNote(a, side) {
  return a.rule[side].ids
    .map((id) => {
      const t = indexTables.get(id);
      return t.file + ' / ' + t.sheet + ' (header ' + t.header + ', ' + t.count + ' rows)';
    })
    .join(' · ');
}
// Flat, portable results. Source text is never a workbook formula or a hyperlink.
function workbook(audit) {
  if (audit.all.length > 1048575) throw Error('Too many rows for one Excel sheet. Split this batch.');
  const rows = [labels];
  for (const tab of ['mismatch', 'missing', 'duplicates', 'matched']) {
    for (const item of audit.categories[tab]) {
      const values = lineData(item);
      if (values.some((v) => typeof v === 'string' && v.length > 32767)) {
        throw Error('Excel cell length exceeded. Use the HTML report or shorten long fields.');
      }
      rows.push(values);
    }
  }
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [23, 40, 16, 16, 16, 16, 43, 43, 23, 23, 50].map((wch) => ({ wch }));
  sheet['!autofilter'] = { ref: sheet['!ref'] };
  for (let n = 2; n <= rows.length; n++) {
    for (const col of 'CDEF') {
      const cell = sheet[col + n];
      if (cell && cell.t === 'n') cell.z = '#,##0.00;[Red](#,##0.00);0.00';
    }
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Results');
  return XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true });
}
function escapeReport(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function htmlReport(a) {
  const c = a.counts,
    z = a.sizes,
    fmt = (v) => (v / 100).toFixed(2);
  const blocks = Object.keys(names)
    .map((tab) => {
      const rows = a.categories[tab].map((r) => {
        const cells = lineData(r).map(
          (value, i) =>
            '<td>' +
            escapeReport(value == null ? '—' : i >= 2 && i <= 5 ? value.toFixed(2) : value) +
            '</td>',
        );
        return '<tr>' + cells.join('') + '</tr>';
      });
      return (
        '<section id="' +
        tab +
        '"><h2>' +
        names[tab] +
        ' · ' +
        z[tab] +
        '</h2><div class="scroll"><table><thead><tr>' +
        labels.map((l) => '<th>' + l + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows.join('') +
        '</tbody></table></div></section>'
      );
    })
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Reconciliation audit · SyncCraft SheetRecon</title>
 <style>*{box-sizing:border-box}body{font:15px/1.5 system-ui;color:#152848;margin:auto;padding:3vw;max-width:1600px}header{background:#0b1b34;color:#e4efff;padding:24px;border-radius:15px}header b{color:#69f5d7}p{overflow-wrap:anywhere}.totals{display:flex;gap:20px;flex-wrap:wrap;margin:24px 0}.totals div{background:#e8f2fa;flex:1;min-width:140px;padding:16px;border-radius:10px}.totals b{display:block;font-size:22px}table{border-collapse:collapse;width:100%;font-size:13px}td,th{text-align:left;padding:8px 10px;border:1px solid #ccdae8;min-width:105px;overflow-wrap:anywhere}td:nth-child(n+3):nth-child(-n+6){text-align:right}th{background:#1c4164;color:white}tr:nth-child(even){background:#eff5fb}#mismatch td:nth-child(5){color:#a03518;font-weight:bold}.scroll{overflow:auto}section{margin:32px 0}@media print{@page{size:landscape}body{padding:0}header,th{color:#111}td,th{min-width:auto;font-size:8pt;padding:3px}.scroll{overflow:visible}table{table-layout:fixed}tr{break-inside:avoid}}</style></head>
 <body><header><b>SyncCraft SheetRecon</b><h1>Reconciliation audit</h1>${a.created} · ${escapeReport(a.rule.currency)} · All results</header>
 <div class="totals">${[
   ['Input rows', c.input],
   ['Exact pairs', c.exact],
   ['Within tolerance', c.tolerance],
   ['Exact rate', c.pairs ? ((100 * c.exact) / c.pairs).toFixed(2) + '%' : 'N/A'],
   ['Absolute discrepancy', fmt(c.difference)],
   ['Net discrepancy', fmt(c.signed)],
 ]
   .map(([k, v]) => '<div>' + k + '<b>' + v + '</b></div>')
   .join('')}</div>
 <p><strong>Source</strong> · ${escapeReport(filesNote(a, 's'))}</p><p><strong>Target</strong> · ${escapeReport(filesNote(a, 't'))}</p>
 <p>${escapeReport(ruleNote(a))}</p><p>Exact rate uses valid pairs only. Delta = target − source. Totals include amounts outside tolerance only. Duplicate groups and invalid rows remain unpaired. Currency is a label, with no conversion.</p>${blocks}</body></html>`;
}
