'use strict';
// All arithmetic is in integer hundredths. Convert to numeric cells only when writing a workbook.
function guessDecimal(values) {
  let comma = 0,
    dot = 0;
  for (let value of values) {
    const s = String(value).replace(/[^\d,.]/g, '');
    if (/,\d{1,2}$/.test(s) || (s.includes('.') && s.lastIndexOf(',') > s.lastIndexOf('.'))) comma++;
    if (/\.\d{1,2}$/.test(s) || (s.includes(',') && s.lastIndexOf('.') > s.lastIndexOf(','))) dot++;
  }
  return comma > dot ? 'comma' : 'dot';
}
function amount(value, style = 'dot') {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  let s = String(value)
    .normalize('NFKC')
    .trim()
    .replace(/\u2212/g, '-');
  if (typeof value === 'number' && /e/i.test(s)) s = value.toFixed(10);
  if (/^\(.*\)$/.test(s)) s = '-' + s.slice(1, -1).trim();
  s = s
    .replace(/^([+\-]?)\s*(?:USD|CAD|GBP|EUR|CNY|RMB|AUD|HKD|JPY|INR|[$€£¥₹])\s*/i, '$1')
    .replace(/\s*(?:USD|CAD|GBP|EUR|CNY|RMB|AUD|HKD|JPY|INR|[$€£¥₹])$/i, '')
    .trim();
  const sign = s[0] === '-' ? -1 : 1;
  s = s.replace(/^[+\-]/, '');
  if (typeof value !== 'number' && style === 'comma')
    s = s.replace(/[.,]/g, (c) => (c === ',' ? '.' : ','));
  s = s.replace(/[\u00a0\u202f '’]/g, ',');
  if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/.test(s)) return null;
  let [whole, part = ''] = s.replaceAll(',', '').split('.');
  const cents =
    Number(whole || 0) * 100 + Number((part + '00').slice(0, 2)) + (Number(part[2]) >= 5 ? 1 : 0);
  return Number.isSafeInteger(cents) && cents <= 999999999999999 ? sign * cents : null;
}
function iso(y, m, d) {
  const t = new Date(Date.UTC(+y, +m - 1, +d));
  return y >= 1000 && y <= 9999 && t.getUTCMonth() === +m - 1 && t.getUTCDate() === +d
    ? t.toISOString().slice(0, 10)
    : null;
}
function parseDate(value, order) {
  const s = String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/日$/, '');
  let m = /^(\d{4})[-/.年]?(\d\d?)[-/.月]?(\d\d?)(?:[T ]\d{1,2}:\d{2}.*)?$/.exec(s);
  if (m) return iso(m[1], m[2], m[3]);
  m = /^(\d\d?)[./-](\d\d?)[./-](\d{4})(?:[T ]\d{1,2}:\d{2}.*)?$/.exec(s);
  if (m)
    return order === 'dmy' || (order === 'auto' && +m[1] > 12)
      ? iso(m[3], m[2], m[1])
      : iso(m[3], m[1], m[2]);
  if (/^\d{4,5}(?:\.\d+)?$/.test(s)) {
    const t = XLSX.SSF.parse_date_code(+s);
    return t && iso(t.y, t.m, t.d);
  }
  m = /^(\d\d?)[ -]([a-z]{3,9})[ -](\d{4})$/i.exec(s);
  if (m)
    return iso(
      m[3],
      ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
        m[2].toLowerCase().slice(0, 3),
      ) + 1,
      m[1],
    );
  return null;
}
const messages = {
  exact: 'Exact',
  tolerance: 'Within tolerance',
  higher: 'Target higher',
  lower: 'Target lower',
  noTarget: 'Missing in target',
  noSource: 'Missing in source',
  duplicate: 'Duplicate key',
  invalid: 'Invalid data',
};
const names = {
  matched: 'Matched',
  mismatch: 'Discrepancies',
  missing: 'Missing',
  duplicates: 'Duplicates',
};
const tabTypes = {
  matched: ['exact', 'tolerance'],
  mismatch: ['higher', 'lower'],
  missing: ['noTarget', 'noSource'],
  duplicates: ['duplicate', 'invalid'],
};
const indexTables = new Map();
function validateRule(rule) {
  if (!rule?.keys?.length || rule.keys.length > 6) throw Error('Choose at least one matching key.');
  const ids = new Set();
  for (let side of ['s', 't']) {
    const list = rule[side].ids;
    if (!list?.length) throw Error('Choose a source and a target table.');
    const selected = rule.keys.map((k) => k[side]).concat([rule[side].amount]);
    if (selected.some((v) => !v) || new Set(selected).size !== selected.length)
      throw Error('Choose different key and amount columns on each side.');
    for (const id of list) {
      if (ids.has(id)) throw Error('Each sheet can only be used once.');
      const table = indexTables.get(id);
      if (!table || !selected.every((k) => table.columns.some((c) => c.name === k)))
        throw Error('A selected sheet is missing a mapped column.');
      ids.add(id);
    }
  }
  if (!Number.isSafeInteger(rule.tolerance) || rule.tolerance < 0)
    throw Error('Enter a non-negative tolerance with up to two decimal places.');
}
function compare(rule) {
  validateRule(rule);
  const start = performance.now(),
    groups = new Map(),
    invalid = [];
  const counts = {
    s: 0,
    t: 0,
    exact: 0,
    tolerance: 0,
    higher: 0,
    lower: 0,
    noSource: 0,
    noTarget: 0,
    duplicate: 0,
    invalid: 0,
    difference: 0,
    signed: 0,
  };
  const categories = { matched: [], mismatch: [], missing: [], duplicates: [] },
    all = [];
  for (const side of ['s', 't']) {
    const config = rule[side];
    for (const id of config.ids) {
      const table = indexTables.get(id);
      const cols = table.columns;
      const ac = cols.findIndex((c) => c.name === config.amount);
      const decimal = config.decimal === 'auto' ? cols[ac].decimal : config.decimal;
      const keys = rule.keys.map((pair) => ({
        idx: cols.findIndex((c) => c.name === pair[side]),
        date: pair.date,
      }));
      for (let i = table.idx + 1; i < table.rows.length; i++) {
        const raw = table.rows[i],
          cells = raw.cells;
        const issues = [];
        const parts = keys.map(({ idx, date }) => {
          let x = cleanStr(cells[idx]);
          if (empty(x) || /^#(?:NO_CACHED_VALUE|ERROR|INVALID_DATE|UNSAFE_NUMBER)$/.test(x)) {
            issues.push('Missing or invalid ' + cols[idx].name);
            return '';
          }
          if (date && rule.dates) {
            const parsed = parseDate(x, config.order === 'auto' ? cols[idx].order : config.order);
            if (!parsed) issues.push('Invalid date in ' + cols[idx].name);
            return parsed || x;
          }
          if (rule.spaces) x = x.trim().replace(/\s+/gu, ' ');
          return rule.caseFold ? x.toUpperCase() : x;
        });
        const broken = issues.length > 0;
        const value = amount(cells[ac], decimal);
        if (value === null) issues.push('Invalid amount in ' + config.amount);
        const rec = {
          id,
          i,
          row: raw.n,
          value,
          side,
          parts,
          problem: issues.join(' · '),
          original: cleanStr(cells[ac]),
        };
        counts[side]++;
        if (broken) {
          invalid.push(rec);
          continue;
        }
        const token = JSON.stringify(parts);
        if (!groups.has(token)) groups.set(token, { s: [], t: [] });
        groups.get(token)[side].push(rec);
      }
    }
  }
  function add(tab, status, s, t, note = '') {
    const diff = s && t ? t.value - s.value : null;
    const r = {
      id: all.length,
      status,
      tab,
      key: (s || t).parts.map((k) => k || '—').join(' · '),
      s,
      t,
      diff,
      note,
    };
    if (tab === 'mismatch') {
      counts.difference += Math.abs(diff);
      counts.signed += diff;
      if (!Number.isSafeInteger(counts.difference) || counts.difference > 999999999999999)
        throw Error('Discrepancy total exceeds supported cent precision. Split this batch.');
    }
    counts[status]++;
    categories[tab].push(r);
    all.push(r);
  }
  const single = (r, status, msg) =>
    add('duplicates', status, r.side === 's' ? r : null, r.side === 't' ? r : null, msg);
  for (const { s, t } of groups.values()) {
    const a = s[0],
      b = t[0],
      members = [...s, ...t];
    if (s.length > 1 || t.length > 1) {
      for (const r of members)
        single(
          r,
          'duplicate',
          [s.length + ' source / ' + t.length + ' target', r.problem].filter(Boolean).join(' · '),
        );
    } else if (members.some((r) => r.problem)) {
      for (const r of members) single(r, 'invalid', r.problem || 'Invalid amount on the other side');
    } else if (!b) add('missing', 'noTarget', a, null);
    else if (!a) add('missing', 'noSource', null, b);
    else {
      const delta = b.value - a.value;
      if (!Number.isSafeInteger(delta)) throw Error('Amount outside supported range.');
      if (Math.abs(delta) <= rule.tolerance) add('matched', delta === 0 ? 'exact' : 'tolerance', a, b);
      else add('mismatch', delta > 0 ? 'higher' : 'lower', a, b);
    }
  }
  for (const r of invalid) single(r, 'invalid', r.problem);
  const sizes = Object.fromEntries(Object.entries(categories).map(([k, arr]) => [k, arr.length]));
  counts.pairs = sizes.matched + sizes.mismatch;
  counts.input = counts.s + counts.t;
  counts.total = all.length;
  if (counts.input !== counts.total + counts.pairs) throw Error('Row conservation check failed.');
  counts.ms = +(performance.now() - start).toFixed(1);
  return { rule, counts, sizes, categories, all, created: new Date().toISOString() };
}
function locationName(rec) {
  if (!rec) return '';
  const table = indexTables.get(rec.id);
  return table.file + ' / ' + table.sheet + ' · ' + rec.row;
}
function inspectRecord(rec) {
  if (!rec) return null;
  const t = indexTables.get(rec.id);
  return {
    location: locationName(rec),
    fields: t.columns.map((c, j) => [c.name, cleanStr(t.rows[rec.i].cells[j])]),
  };
}
function summaryRow(r) {
  return {
    id: r.id,
    status: r.status,
    key: r.key,
    note: r.note,
    s: r.s?.value ?? null,
    t: r.t?.value ?? null,
    diff: r.diff,
    from: r.s && r.t ? 'Both' : r.s ? 'Source' : 'Target',
  };
}
function listResults(audit, { tab, query, status, sort, order, page, limit }) {
  let arr = audit.categories[tab];
  const search = query.trim().toLowerCase();
  if (search || status) {
    arr = arr.filter((r) => {
      if (status && status !== r.status) return false;
      if (!search) return true;
      return [
        r.key,
        r.note,
        messages[r.status],
        r.s?.original,
        r.t?.original,
        locationName(r.s),
        locationName(r.t),
        r.diff == null ? '' : (r.diff / 100).toFixed(2),
        ...[r.s, r.t].flatMap((x) => (x ? indexTables.get(x.id).rows[x.i].cells : [])),
      ]
        .join(' ')
        .toLowerCase()
        .includes(search);
    });
  }
  if (sort) {
    const pick = (r) => (sort === 's' || sort === 't' ? r[sort]?.value : r[sort]);
    arr = arr.slice().sort((x, y) => {
      const a = pick(x),
        b = pick(y);
      if (a == null || b == null) return a == null && b == null ? 0 : a == null ? 1 : -1;
      return order * (typeof a === 'string' ? a.localeCompare(b) : a - b);
    });
  }
  const last = Math.max(1, Math.ceil(arr.length / limit));
  page = Math.min(Math.max(1, page), last);
  return {
    page,
    last,
    total: arr.length,
    rows: arr.slice((page - 1) * limit, page * limit).map(summaryRow),
  };
}
