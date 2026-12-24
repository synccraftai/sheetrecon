'use strict';
// This module runs in the dedicated worker. Never evaluate workbook formulas or hyperlinks.
const cleanStr = (x) => String(x ?? '').replace(/\u0000/g, '');
const empty = (x) => !cleanStr(x).trim();

const field = (h, kind) => {
  const id =
    /(?:订单号|单据号|订单编号|流水号|交易号|凭证号|发票号|参考号|订单id|^(id|ref|key|number|invoice|order|reference|transaction|transactionref)$|(?:order|invoice|txn|transaction|payment|doc|receipt|payout|record|purchase|customer|merchant|reference|sales|voucher|external|booking|bank)(?:code|id|num|no|number|ref|reference)$)/i;
  const date = /(?:日期|时间|入账日|交易日|date|time|posted|^day$|^created$|createdat|settledat)/i;
  const amt =
    /(?:金额|应收|实收|借方|贷方|总计|款项|净额|amount|total|^paid$|^payment$|^value$|^balance$|^net$|^gross$|^debit$|^credit$|price|^settled$|^payout$|^sales$|^charge$|^received$)/i;
  const normalized = cleanStr(h).replace(/[\s_.,()\/\-]/g, '');
  return { id, date, amount: amt }[kind].test(normalized);
};
function decodeCSV(bytes, requested) {
  let enc = requested;
  if (!enc || enc === 'auto') {
    if (bytes[0] === 255 && bytes[1] === 254) enc = 'utf-16le';
    else if (bytes[0] === 254 && bytes[1] === 255) enc = 'utf-16be';
    else if (bytes[1] === 0 && bytes[3] === 0) enc = 'utf-16le';
    else if (bytes[0] === 0 && bytes[2] === 0) enc = 'utf-16be';
    else {
      try {
        return [new TextDecoder('utf-8', { fatal: true }).decode(bytes), 'UTF-8'];
      } catch {}
      // Header hints disambiguate common legacy exports. Never guess from a country or filename.
      const hints = [
        ['gb18030', /订单|交易|金额|日期|编号|流水|收款|支付|发票|对账|参考号/],
        ['big5', /訂單|交易|金額|日期|編號|流水|收款|支付|發票|對帳|參考號/],
        ['shift_jis', /注文|取引|金額|入金|日付|番号|支払|請求|明細/],
        ['windows-1251', /сумма|дата|платёж|оплата|номер/i],
        ['euc-kr', /금액|거래|주문|날짜|번호/],
      ];
      enc = 'windows-1252';
      for (const [codec, expected] of hints) {
        try {
          const decoder = new TextDecoder(codec, { fatal: true });
          const header = decoder.decode(bytes.subarray(0, 16384), { stream: true });
          if (expected.test(header)) {
            enc = codec;
            break;
          }
        } catch {
          /* The next codec may cover this byte sequence. */
        }
      }
    }
  }
  try {
    return [new TextDecoder(enc, { fatal: true }).decode(bytes), enc.toUpperCase()];
  } catch {
    throw Error('Cannot decode CSV. Choose its text encoding in Import settings.');
  }
}
function csvRows(text, forced = 'auto') {
  if (!text.trim() || text.includes('\0')) throw Error('Empty or binary CSV. Check the encoding.');
  const sep = /^sep=(.)\r?\n/i.exec(text);
  if (sep) text = text.slice(sep[0].length);
  function parse(delimiter, limit = Infinity) {
    const rows = [];
    let row = [],
      s = '',
      quoted = false;
    for (let i = 0; i < text.length; i++) {
      let c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') {
          s += '"';
          i++;
        } else if (c === '"') quoted = false;
        else s += c;
      } else if (c === '"' && s === '') quoted = true;
      else if (c === delimiter) {
        row.push(s);
        s = '';
      } else if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(s);
        rows.push(row);
        row = [];
        s = '';
        if (rows.length >= limit) return rows;
      } else s += c;
    }
    if (quoted && limit === Infinity) throw Error('An opening CSV quote has no closing quote.');
    if (s !== '' || row.length) {
      row.push(s);
      rows.push(row);
    }
    return rows;
  }
  function score(d) {
    const sample = parse(d, 32),
      counts = new Map();
    for (const row of sample)
      if (row.length > 1) counts.set(row.length, 1 + (counts.get(row.length) || 0));
    return Math.max(0, ...Array.from(counts, ([k, v]) => v * 10 + Math.min(k, 9)));
  }
  const d =
    forced !== 'auto'
      ? forced
      : sep?.[1] || [',', ';', '\t', '|'].sort((a, b) => score(b) - score(a))[0];
  return parse(d);
}
function workbookRows(sheet, date1904) {
  if (!sheet['!ref']) return [];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  if (range.e.c > 16383 || range.e.r > 1048575) throw Error('Invalid Excel worksheet bounds.');
  // Scan populated cells rather than an entire formatted rectangle.
  const map = new Map();
  for (const key of Object.keys(sheet)) {
    if (key[0] === '!' || !/^[A-Z]+\d+$/.test(key)) continue;
    const cell = sheet[key],
      pos = XLSX.utils.decode_cell(key);
    let v = cell.v;
    if (cell.t === 'e') v = '#ERROR';
    else if (cell.f && v == null) v = '#NO_CACHED_VALUE';
    else if (cell.t === 'n' && XLSX.SSF.is_date(cell.z || '')) {
      const d = XLSX.SSF.parse_date_code(v, { date1904 });
      if (d) v = iso(d.y, d.m, d.d) || '#INVALID_DATE';
    } else if (cell.t === 'n' && /^0{2,}$/.test(cell.z || '') && cell.w) v = cell.w;
    else if (cell.t === 'n' && Number.isInteger(v) && Math.abs(v) > Number.MAX_SAFE_INTEGER)
      v = '#UNSAFE_NUMBER';
    if (empty(v)) continue;
    if (!map.has(pos.r)) map.set(pos.r, []);
    map.get(pos.r)[pos.c] = v;
  }
  return Array.from(map, ([i, cells]) => ({ n: i + 1, cells })).sort((a, b) => a.n - b.n);
}
function detectHeader(rows) {
  let best = -Infinity,
    winner = 0;
  rows.slice(0, 40).forEach(({ cells }, index) => {
    const fields = cells.filter((x) => !empty(x));
    if (fields.length < 2) return;
    let words = 0,
      hits = 0;
    for (const v of fields) {
      if (typeof v === 'string' && /\p{L}/u.test(v) && !/\d{2,}/.test(v)) words++;
      if (['amount', 'date', 'id'].some((k) => field(v, k))) hits++;
    }
    const score =
      hits * 8 +
      (words / fields.length) * 4 +
      Math.min(fields.length, 12) +
      new Set(fields).size / fields.length -
      index * 0.35;
    if (score > best) {
      winner = index;
      best = score;
    }
  });
  return winner;
}
function createTable(file, sheet, rows, encoding, header = 0) {
  rows = rows.filter((r) => r.cells.some((x) => !empty(x)));
  if (rows.length < 2) return null;
  const idx = header ? rows.findIndex((r) => r.n === header) : detectHeader(rows);
  if (idx < 0 || idx === rows.length - 1)
    throw Error('Select a non-empty header row with data below it.');
  const h = rows[idx].cells;
  const width = rows.slice(idx).reduce((m, r) => Math.max(m, r.cells.length), 0);
  if (width < 2) return null;
  const used = new Set();
  const columns = Array.from({ length: width }, (_, i) => {
    const name = cleanStr(h[i]).trim() || 'Column ' + XLSX.utils.encode_col(i);
    let label = name,
      n = 2;
    while (used.has(label.toLowerCase())) label = name + ' (' + n++ + ')';
    used.add(label.toLowerCase());
    const values = rows
      .slice(idx + 1, idx + 65)
      .map((r) => r.cells[i])
      .filter((v) => !empty(v));
    const fraction = (fn) => (values.length ? values.filter(fn).length / values.length : 0);
    const id = field(name, 'id'),
      dt = field(name, 'date'),
      am = field(name, 'amount');
    const decimal = guessDecimal(values);
    const numeric = fraction((v) => amount(v, decimal) !== null);
    const dates = fraction(
      (v) =>
        typeof v === 'string' &&
        /^\d{1,4}[-/.年]\d{1,2}[-/.月]\d{1,4}/.test(v.trim()) &&
        !!parseDate(v, 'auto'),
    );
    const kind = id
      ? 'id'
      : dt || dates > 0.72
        ? 'date'
        : am
          ? 'amount'
          : numeric > 0.72
            ? 'number'
            : 'text';
    return {
      name: label,
      kind,
      example: cleanStr(values[0]).slice(0, 70),
      decimal,
      order:
        kind === 'date' &&
        values.some((v) => /^(?:1[3-9]|2\d|3[01])[./-]\d{1,2}[./-]\d{4}/.test(cleanStr(v)))
          ? 'dmy'
          : 'mdy',
    };
  });
  return {
    file,
    sheet,
    header: rows[idx].n,
    encoding,
    rows,
    idx,
    columns,
    count: rows.length - idx - 1,
  };
}
function parseFile({ name, buffer }, options = {}) {
  let tables = [];
  const bytes = new Uint8Array(buffer);
  if (!bytes.length) throw Error('The file is empty.');
  if (/\.csv$/i.test(name)) {
    const [text, enc] = decodeCSV(bytes, options.encoding);
    const rows = csvRows(text, options.delimiter).map((cells, i) => ({ n: i + 1, cells }));
    tables = [createTable(name, 'CSV', rows, enc)];
  } else if (/\.xlsx?$/i.test(name)) {
    if (
      !((bytes[0] === 80 && bytes[1] === 75) || (bytes[0] === 208 && bytes[1] === 207) || bytes[0] === 9)
    )
      throw Error('Expected a binary XLS or XLSX workbook.');
    const wb = XLSX.read(bytes, {
      type: 'array',
      cellNF: true,
      cellDates: false,
      cellText: true,
      bookVBA: false,
      cellHTML: false,
    });
    const date1904 = !!wb.Workbook?.WBProps?.date1904;
    for (const sheet of wb.SheetNames) {
      const rows = workbookRows(wb.Sheets[sheet], date1904);
      const t = createTable(name, sheet, rows, 'Excel');
      if (t) tables.push(t);
    }
  } else throw Error('Use an XLSX, XLS or CSV file.');
  tables = tables.filter(Boolean);
  if (!tables.length)
    throw Error('No readable table found. Include at least two columns, a header and a data row.');
  return tables;
}
function sampleFinance() {
  const source = [
    ['Northstar Studio • December 2026'],
    ['Order_ID', 'Date', 'Amount', 'Account', 'Memo'],
  ];
  const target = [['Reference', 'Posted Date', 'Net Amount', 'Channel', 'Settlement']];
  const merchants = [
    'Oak & Pine',
    'Juniper Works',
    'Harbor Supply',
    'Meridian Labs',
    'Atlas Goods',
    'Cedar Studio',
  ];
  for (let i = 0; i < 253; i++) {
    const id = 'ORD-' + (10821 + i),
      day = String((i % 22) + 1).padStart(2, '0');
    const amountCents = 12250 + ((i * 3473) % 125000);
    const delta =
      i < 205
        ? 0
        : i < 215
          ? (((i - 205) % 5) + 1) * (i % 2 ? 1 : -1)
          : [1250, -2200, 3750, -8750, 1525][i % 5];
    if (i < 248)
      source.push([id, '2026-12-' + day, amountCents / 100, merchants[i % 6], 'Invoice ' + (701 + i)]);
    if (i < 240 || i >= 248)
      target.push([
        i % 4 === 0 ? '  ' + id.toLowerCase() + ' ' : id,
        '12/' + day + '/2026',
        ((amountCents + (i < 240 ? delta : 0)) / 100).toFixed(2),
        i % 2 ? 'Bank' : 'Card',
        'SET-' + (37120 + i),
      ]);
  }
  for (let j = 0; j < 2; j++) {
    const key = 'ORD-' + (11101 + j);
    const a = [key, '2026-12-19', 325, 'Evergreen Co.', 'Manual entry'];
    const b = [key, '12/19/2026', '325.00', 'Bank', 'SET-5510' + j];
    source.push(a);
    target.push(b);
    if (j === 0) source.push([...a]);
    else target.push([...b]);
  }
  source.push(['ORD-11105', '2026-12-22', 'Pending', 'Lake & Co.', 'Awaiting approval']);
  target.push(['', '12/22/2026', '100.00', 'Card', 'SET-51830']);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(source), 'December');
  return [
    { name: 'Ledger_Dec.xlsx', buffer: XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) },
    {
      name: 'Bank_Dec.csv',
      buffer: new TextEncoder().encode(
        target
          .map((row) => row.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(','))
          .join('\r\n'),
      ).buffer,
    },
  ];
}
