'use strict';
// Execute the same classic scripts as the browser worker, using local files only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = path.resolve(__dirname, '../web');
const XLSX = require(path.join(web, 'vendor/xlsx.full.min.js'));
function engine() {
  const context = vm.createContext({
    performance,
    TextEncoder,
    TextDecoder,
    ArrayBuffer,
    Uint8Array,
    XLSX,
    self: {},
  });
  const load = (file) =>
    vm.runInContext(fs.readFileSync(path.join(web, file), 'utf8'), context, { filename: file });
  context.importScripts = (...files) => {
    for (const file of files) {
      if (file === './vendor/xlsx.full.min.js') continue;
      assert.ok(/^\.\/(engine|parse|export)\.js$/.test(file));
      load(file);
    }
  };
  load('worker.js');
  return context;
}
const csv = (name, s) => ({ name: name + '.csv', buffer: new TextEncoder().encode(s).buffer });
const settings = (s, t) => ({
  s: { ids: [s], amount: 'Amount', decimal: 'auto', order: 'auto' },
  t: { ids: [t], amount: 'Amount', decimal: 'auto', order: 'auto' },
  keys: [{ s: 'ID', t: 'ID', date: false }],
  caseFold: true,
  spaces: true,
  dates: true,
  tolerance: 5,
  currency: 'USD',
});
async function fixture() {
  const c = engine();
  const {
    added: [s, t],
  } = await c.dispatch('import', { sample: true });
  const rule = settings(s, t);
  rule.t.amount = 'Net Amount';
  rule.keys = [
    { s: 'Order_ID', t: 'Reference', date: false },
    { s: 'Date', t: 'Posted Date', date: true },
  ];
  return { c, rule };
}
test('501 input rows produce 261 audit entries with no lost rows', async () => {
  const { c, rule } = await fixture();
  const { counts: k, sizes } = await c.dispatch('compare', rule);
  assert.deepEqual({ ...sizes }, { matched: 215, mismatch: 25, missing: 13, duplicates: 8 });
  assert.deepEqual(
    [k.input, k.total, k.pairs, k.exact, k.tolerance, k.duplicate, k.invalid],
    [501, 261, 240, 205, 10, 6, 2],
  );
  assert.equal(k.difference, 87375);
  assert.equal(k.input, k.total + k.pairs);
  const zero = await c.dispatch('compare', { ...rule, tolerance: 0 });
  assert.equal(zero.sizes.mismatch, 35);
  assert.equal(zero.counts.difference, 87405);
});
test('amounts are rounded in hundredths and unsafe inputs refused', () => {
  const { amount } = engine();
  for (const [x, n] of [
    ['(1,211.255)', -121126],
    ['1.005', 101],
    ['-0.005', -1],
    ['$0', 0],
    ['1.004', 100],
    ['123,45,67', null],
    ['', null],
    ['abc', null],
    [Infinity, null],
    ['99999999999999', null],
  ])
    assert.equal(amount(x), n);
  assert.equal(amount('12.345,67', 'comma'), 1234567);
});
test('day order, leap years and invalid dates', () => {
  const { parseDate } = engine();
  assert.equal(parseDate('2026-02-29', 'auto'), null);
  assert.equal(parseDate('29/02/2024', 'auto'), '2024-02-29');
  assert.equal(parseDate('05/04/2026', 'mdy'), '2026-05-04');
  assert.equal(parseDate('05/04/2026', 'dmy'), '2026-04-05');
  assert.equal(parseDate('2026年12月05日', 'auto'), '2026-12-05');
});
test('UTF-16 byte order, GBK, Big5, Shift JIS and Windows-1252', () => {
  const { decodeCSV } = engine();
  for (const [bytes, want] of [
    [[255, 254, 65, 0], 'A'],
    [[254, 255, 0, 65], 'A'],
    [[189, 240, 182, 238], '金额'],
    [[170, 247, 195, 66], '金額'],
    [[139, 224, 138, 122], '金額'],
    [[99, 97, 102, 233], 'café'],
  ]) {
    assert.equal(decodeCSV(Uint8Array.from(bytes), 'auto')[0], want);
  }
});
test('CSV quoting, multiline cells, sep directive and invalid files', () => {
  const { csvRows, parseFile } = engine();
  assert.equal(csvRows('Col1,Col2\n"aa,bb","hi"" x"')[1][1], 'hi" x');
  assert.equal(csvRows('sep=;\r\nid;note\r\n1;"first\nsecond"')[1][1], 'first\nsecond');
  assert.throws(() => csvRows('id,name\n1,"open'), /closing quote/);
  assert.throws(() => parseFile(csv('empty', '')), /empty/i);
  assert.throws(() => parseFile({ ...csv('wrong', 'not a workbook'), name: 'a.xlsx' }), /binary/);
});
test('inclusive tolerance and signed vs absolute discrepancies', async () => {
  const c = engine();
  const {
    added: [s, t],
  } = await c.dispatch('import', {
    files: [
      csv('a', 'ID,Amount\na,1\nb,1\nc,1\nd,1'),
      csv('b', 'ID,Amount\nA,1.05\nb,0.95\nc,1.06\nd,0.92'),
    ],
  });
  const { counts: k } = await c.dispatch('compare', settings(s, t));
  assert.deepEqual([k.tolerance, k.higher, k.lower, k.difference, k.signed], [2, 1, 1, 14, -2]);
});
test('ambiguous keys quarantine the entire group, including the unique opposite row', async () => {
  const c = engine();
  const {
    added: [s, t],
  } = await c.dispatch('import', {
    files: [csv('a', 'ID,Amount\na,1\nA,1\nb,invalid\n,8\nc,0'), csv('b', 'ID,Amount\n a ,1\nb,5\nd,2')],
  });
  const { counts: k } = await c.dispatch('compare', settings(s, t));
  assert.deepEqual([k.duplicate, k.invalid, k.noSource, k.noTarget, k.pairs], [3, 3, 1, 1, 0]);
});
test('compound keys preserve boundaries and append two sheets on one side', async () => {
  const c = engine(),
    wb = XLSX.utils.book_new();
  for (const [name, row] of [
    ['East', ['a|b', 'c', 10]],
    ['West', ['a', 'b|c', 20]],
  ]) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['ID', 'Part', 'Amount'], row]), name);
  }
  const {
    added: [x, y, t],
  } = await c.dispatch('import', {
    files: [
      { name: 'ledger.xlsx', buffer: XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) },
      csv('bank', 'ID,Part,Amount\na|b,c,10\na,b|c,20'),
    ],
  });
  const rule = settings(x, t);
  rule.s.ids.push(y);
  rule.keys.push({ s: 'Part', t: 'Part' });
  assert.equal((await c.dispatch('compare', rule)).counts.exact, 2);
  await assert.rejects(c.dispatch('compare', { ...rule, tolerance: -1 }), /tolerance/);
  await assert.rejects(
    c.dispatch('compare', { ...rule, s: { ...rule.s, ids: [t] } }),
    /only be used once/,
  );
});
test('search and row inspection retain source evidence without changing exports', async () => {
  const { c, rule } = await fixture();
  await c.dispatch('compare', rule);
  const page = await c.dispatch('page', {
    tab: 'mismatch',
    status: '',
    query: 'ord-11036',
    limit: 10,
    page: 1,
  });
  assert.equal(page.total, 1);
  const row = await c.dispatch('inspect', { id: page.rows[0].id });
  assert.equal(row.diff, 1250);
  assert.match(row.source.location, /Ledger_Dec\.xlsx/);
  assert.match(row.target.location, /Bank_Dec\.csv/);
  const report = new TextDecoder().decode(await c.dispatch('export', { format: 'html' }));
  assert.match(report, /873\.75/);
  assert.match(report, /ORD-11037/);
  const data = await c.dispatch('export', { format: 'xlsx' });
  const book = XLSX.read(new Uint8Array(data), { type: 'array' });
  const sheet = book.Sheets.Results;
  assert.equal(sheet['!ref'], 'A1:K262');
  assert.equal(sheet.E2.v, 12.5);
  assert.equal(sheet.E2.t, 'n');
  assert.equal(sheet['!autofilter'].ref, 'A1:K262');
  await c.dispatch('clear');
  await assert.rejects(c.dispatch('export', { format: 'html' }), /first/);
});
test('HTML escapes input and workbook text remains literal', async () => {
  const c = engine();
  const {
    added: [s, t],
  } = await c.dispatch('import', {
    files: [csv('one', 'ID,Amount\n=2+3,1\n<mark>,1'), csv('two', 'ID,Amount\n=2+3,9\n<mark>,1')],
  });
  await c.dispatch('compare', settings(s, t));
  const html = new TextDecoder().decode(await c.dispatch('export', { format: 'html' }));
  assert.match(html, /&lt;MARK&gt;/);
  assert.doesNotMatch(html, /<mark>/i);
  const data = await c.dispatch('export', { format: 'xlsx' });
  const cell = XLSX.read(new Uint8Array(data), { type: 'array' }).Sheets.Results.B2;
  assert.equal(cell.t, 's');
  assert.equal(cell.v, '=2+3');
  assert.equal(cell.f, undefined);
});
test('a failed multi-file import leaves the active batch intact', async () => {
  const { c, rule } = await fixture();
  await assert.rejects(
    c.dispatch('import', { replace: true, files: [csv('valid', 'ID,Amount\n3,1'), csv('invalid', '')] }),
    /canceled/,
  );
  assert.equal((await c.dispatch('compare', rule)).counts.input, 501);
});
