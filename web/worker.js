'use strict';
importScripts('./vendor/xlsx.full.min.js', './parse.js', './engine.js', './export.js');
let audit = null,
  next = 1;
const describe = () =>
  Array.from(indexTables.values(), (t) => ({
    id: t.id,
    file: t.file,
    sheet: t.sheet,
    count: t.count,
    encoding: t.encoding,
    header: t.header,
    columns: t.columns,
    samples: t.rows.slice(0, 50).map((r) => ({
      n: r.n,
      text: r.cells
        .slice(0, 5)
        .map((x) => cleanStr(x).slice(0, 35))
        .join(' | '),
    })),
  }));
function importBatch(data) {
  const additions = [],
    errors = [];
  const files = data.sample ? sampleFinance() : data.files;
  for (const file of files) {
    try {
      for (const t of parseFile(file, data.options)) additions.push(t);
    } catch (e) {
      errors.push(file.name + ' · ' + e.message);
    }
  }
  if (errors.length) throw Error('Import canceled. ' + errors.join(' / '));
  if (!additions.length) throw Error('Select at least one workbook or CSV.');
  if (data.replace || data.sample) indexTables.clear();
  for (const table of additions) {
    table.id = 'f' + next++;
    indexTables.set(table.id, table);
  }
  audit = null;
  return { tables: describe(), added: additions.map((t) => t.id) };
}
async function dispatch(method, d) {
  switch (method) {
    case 'import':
      return importBatch(d);
    case 'clear':
      indexTables.clear();
      audit = null;
      return true;
    case 'headers': {
      const changed = [];
      for (const [id, header] of Object.entries(d.headers)) {
        const t = indexTables.get(id);
        if (!t) throw Error('The selected sheet is no longer available.');
        const tab = createTable(t.file, t.sheet, t.rows, t.encoding, header);
        if (!tab) throw Error('Choose a table with at least two columns.');
        tab.id = id;
        changed.push(tab);
      }
      for (const t of changed) indexTables.set(t.id, t);
      audit = null;
      return describe();
    }
    case 'compare': {
      audit = null;
      audit = compare(d);
      return { counts: audit.counts, sizes: audit.sizes, created: audit.created };
    }
    case 'page':
      return listResults(audit, d);
    case 'inspect': {
      const r = audit.all[d.id];
      return { ...summaryRow(r), source: inspectRecord(r.s), target: inspectRecord(r.t) };
    }
    case 'export': {
      if (!audit) throw Error('Run a reconciliation first.');
      const a = audit;
      if (d.format === 'html') return new TextEncoder().encode(htmlReport(a)).buffer;
      if (d.format === 'xlsx') return workbook(a);
      throw Error('Unsupported format.');
    }
    default:
      throw Error('Unknown operation.');
  }
}
self.onmessage = async (e) => {
  const { id, method, data } = e.data;
  try {
    const result = await dispatch(method, data);
    self.postMessage({ id, result }, result instanceof ArrayBuffer ? [result] : []);
  } catch (error) {
    self.postMessage({ id, error: error.message || 'Unable to complete this operation.' });
  }
};
