import { icons } from './assets/icons.js';
const $ = (s) => document.querySelector(s),
  $$ = (s) => Array.from(document.querySelectorAll(s));
const e = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[n] || icons.CircleHelp}</svg>`;
const icon = (n) => `<i data-i="${n}">${svg(n)}</i>`;
$$('[data-i]').forEach((el) => (el.innerHTML = svg(el.dataset.i)));
const fmt = (n) => n.toLocaleString('en-US');
const byId = (id) => tables.find((t) => t.id === id);
const title = (t) => t.file + (t.sheet === 'CSV' ? '' : ' / ' + t.sheet);
const opt = (v, text, selected, disabled = false) =>
  `<option value="${e(v)}" ${selected ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${e(text)}</option>`;
const button = (action, text, ic = '', cls = 'btn') =>
  `<button class="${cls}" data-action="${action}" type="button">${ic ? icon(ic) : ''}${text}</button>`;
const modal = $('#modal'),
  body = $('#modal-body');
let tables = [],
  rule,
  summary,
  sample = false,
  draft,
  mode = '',
  active = '',
  page = 1,
  limit = 10,
  sort = '',
  order = 1,
  serial = 0,
  pageSeq = 0,
  worker,
  ready = true;
let encoding = 'auto',
  delimiter = 'auto',
  toastTimer,
  searchTimer;
const pending = new Map();
const categories = {
  matched: ['Matched', 'CircleCheck', 'var(--mint)', { exact: 'Exact', tolerance: 'Within tolerance' }],
  mismatch: [
    'Amount mismatch',
    'CircleAlert',
    'var(--orange)',
    { higher: 'Target higher', lower: 'Target lower' },
  ],
  missing: [
    'Missing',
    'CircleDashed',
    'var(--blue)',
    { noTarget: 'Missing in target', noSource: 'Missing in source' },
  ],
  duplicates: [
    'Duplicates & anomalies',
    'Copy',
    'var(--purple)',
    { duplicate: 'Duplicate key', invalid: 'Invalid data' },
  ],
};
const statusLabels = Object.assign({}, ...Object.values(categories).map((v) => v[3]));
function toast(message, error = false) {
  clearTimeout(toastTimer);
  const node = $('#notice');
  node.textContent = message;
  node.className = error ? 'err' : '';
  node.hidden = false;
  toastTimer = setTimeout(() => (node.hidden = true), error ? 8500 : 3300);
}
function fail(error) {
  const text = error?.message || String(error),
    box = $('#error');
  if (modal.open && box) {
    box.textContent = text;
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest' });
    return;
  }
  toast(text, true);
}
function show(kind, name, content, wide = false) {
  mode = kind;
  $('#modal-title').textContent = name;
  modal.className = wide ? 'wide' : '';
  body.innerHTML = content + '<p id="error" class="error" role="alert" hidden></p>';
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function close() {
  modal.close();
  mode = '';
}
modal.addEventListener('click', (ev) => {
  if (ev.target === modal) {
    const b = modal.getBoundingClientRect();
    if (ev.clientX < b.left || ev.clientX > b.right || ev.clientY < b.top || ev.clientY > b.bottom)
      close();
  }
});
async function busy(label, task) {
  const overlay = $('#busy');
  overlay.querySelector('b').textContent = label;
  overlay.hidden = false;
  try {
    return await task();
  } finally {
    overlay.hidden = true;
  }
}
function rpc(method, data = {}, transfer = []) {
  if (!ready) return Promise.reject(Error('Open this app via localhost or HTTPS and reload.'));
  return new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, method, data }, transfer);
  });
}
function init() {
  try {
    worker = new Worker('./worker.js');
    worker.onmessage = (ev) => {
      const { id, result, error } = ev.data,
        reply = pending.get(id);
      if (!reply) return;
      pending.delete(id);
      error ? reply.reject(Error(error)) : reply.resolve(result);
    };
    worker.onerror = () => {
      ready = false;
      for (const req of pending.values())
        req.reject(Error('Worker failed. Reload using localhost or HTTPS.'));
      pending.clear();
    };
  } catch (err) {
    ready = false;
    fail('Open SheetRecon through localhost or HTTPS to start the local engine.');
  }
}
function templateRule(s = [], t = []) {
  const base = (ids) => ({ ids, amount: '', order: 'auto', decimal: 'auto' });
  const r = {
    s: base(s),
    t: base(t),
    keys: [],
    spaces: true,
    caseFold: true,
    dates: true,
    tolerance: 5,
    currency: 'USD',
  };
  if (!s.length || !t.length) return r;
  const available = (k) => {
    const cols = byId(r[k].ids[0]).columns;
    const amt = cols.find((c) => c.kind === 'amount') || cols.find((c) => c.kind === 'number');
    r[k].amount = amt?.name || '';
    return cols.filter((c) => c !== amt);
  };
  const a = available('s'),
    b = available('t');
  const main = (arr) => arr.find((c) => c.kind === 'id') || arr.find((c) => c.kind !== 'date') || arr[0];
  const first = main(a),
    other = b.find((c) => c.name.toLowerCase() === first?.name.toLowerCase()) || main(b);
  if (first && other)
    r.keys.push({ s: first.name, t: other.name, date: first.kind === 'date' && other.kind === 'date' });
  const da = a.find((c) => c.kind === 'date' && c !== first),
    db = b.find((c) => c.kind === 'date' && c !== other);
  if (da && db) r.keys.push({ s: da.name, t: db.name, date: true });
  return r;
}
function role(t) {
  for (const text of [t.sheet, t.file]) {
    if (
      /bank|statement|stripe|target|settle|paypal|payment|payout|invoice|银行|流水|收款|支付|目标/i.test(
        text,
      )
    )
      return 't';
    if (/ledger|erp|source|books|账簿|总账|主表/i.test(text)) return 's';
  }
  return '';
}
function assign(added, side, replace) {
  const pair = {
    s: replace ? [] : rule?.s.ids.slice() || [],
    t: replace ? [] : rule?.t.ids.slice() || [],
  };
  const ids = [...added];
  if (side) pair[side] = [ids.shift()];
  for (const k of ['s', 't'])
    if (!pair[k].length) {
      const i = ids.findIndex((id) => role(byId(id)) === k);
      if (i >= 0) pair[k] = ids.splice(i, 1);
    }
  if (ids.length && !pair.s.length) pair.s = [ids.shift()];
  if (ids.length && !pair.t.length) pair.t = [ids.shift()];
  rule = templateRule(pair.s, pair.t);
}
async function load(files = [], asSample = false, side = '') {
  if (!asSample && !files.length) return;
  const replace = asSample || sample || !tables.length;
  await busy(asSample ? 'Preparing sample books…' : 'Reading your files locally…', async () => {
    const batch = await Promise.all(
      files.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() })),
    );
    const r = await rpc(
      'import',
      { files: batch, sample: asSample, replace, options: { encoding, delimiter } },
      batch.map((f) => f.buffer),
    );
    tables = r.tables;
    sample = asSample;
    summary = null;
    assign(r.added, side, replace);
    $('#landing').hidden = true;
    $('#workspace').hidden = false;
    $('#mode').textContent = sample ? 'Sample data' : 'Local files';
    renderSources();
    window.scrollTo(0, 0);
    if (rule.s.ids.length && rule.t.ids.length) {
      if (!asSample && (tables.length > 2 || !rule.s.amount || !rule.t.amount)) {
        editRules();
        return;
      }
      await reconcile(rule, false);
    }
  });
}
function renderSources() {
  const both = rule.s.ids.length && rule.t.ids.length;
  const card = (k) => {
    const side = rule[k],
      t = byId(side.ids[0]),
      label = k === 's' ? 'Source' : 'Target';
    const n = side.ids.reduce((v, id) => v + byId(id).count, 0);
    const text = t
      ? t.file + (side.ids.length > 1 ? ' +' + (side.ids.length - 1) : '')
      : 'Add ' + label.toLowerCase();
    return `<button class="source-file ${k === 't' ? 'target' : ''}" data-action="${both ? 'rules' : 'pick-' + k}" title="${e(t ? title(t) : label)}"><span class="file-ico">${icon(k === 's' ? 'FileSpreadsheet' : 'Rows3')}</span><span><b>${e(text)}</b><small>${label} · ${t ? fmt(n) + ' rows' : 'Choose a file'}</small></span></button>`;
  };
  $('#sources').innerHTML =
    card('s') +
    '<span class="divider"></span>' +
    card('t') +
    (both
      ? `<button id="open-rules" data-action="rules"><span class="row">${icon('SlidersHorizontal')} Match rules</span><small>${rule.keys.length} key${rule.keys.length === 1 ? '' : 's'} · ±${(rule.tolerance / 100).toFixed(2)} ${rule.currency}</small></button>`
      : '') +
    `<div class="row source-actions"><button class="icon-btn" data-action="pick" aria-label="Add files" title="Add files">${icon('FolderPlus')}</button>${both ? button('run', 'Run reconciliation', 'RefreshCw', 'btn small') : button('options', 'Import settings', 'Settings2', 'btn small')}</div>`;
  $('#waiting').hidden = !!summary;
  $('#results').hidden = !summary;
  $('#export').disabled = !summary;
  if (!summary)
    $('#waiting').innerHTML =
      `<div class="panel empty">${icon(both ? 'SlidersHorizontal' : 'FolderOpen')}<h2>${both ? 'Review the field mapping' : 'Add the other side'}</h2><p>${both ? 'Select sheets, match keys and amount columns to run this comparison.' : 'Add a second table to compare. You can also drop a workbook or CSV here.'}</p>${button(both ? 'rules' : 'pick', both ? 'Configure rules' : 'Add files', both ? 'SlidersHorizontal' : 'Plus', 'btn main centered')}</div>`;
}
async function reconcile(next, retain = true) {
  const previous = active;
  summary = null;
  $('#export').disabled = true;
  try {
    summary = await rpc('compare', next);
    rule = next;
  } catch (err) {
    renderSources();
    throw err;
  }
  renderSources();
  const c = summary.counts,
    z = summary.sizes;
  const metrics = [
    ['Rows reviewed', fmt(c.input), fmt(c.total) + ' audit entries', 'Layers', 'var(--blue)'],
    [
      'Exact rate',
      c.pairs ? ((100 * c.exact) / c.pairs).toFixed(2) + '%' : 'N/A',
      fmt(c.exact) + ' of ' + fmt(c.pairs) + ' pairs',
      'CircleCheck',
      'var(--mint)',
    ],
    [
      'Total discrepancy',
      money(c.difference),
      fmt(z.mismatch) + ' outside tolerance',
      'CircleDollarSign',
      'var(--orange)',
    ],
    [
      'Missing',
      fmt(z.missing),
      c.noTarget + ' in target · ' + c.noSource + ' in source',
      'Files',
      'var(--blue)',
    ],
    ['Run time', c.ms.toFixed(1) + ' ms', 'Local computation', 'Timer', 'var(--purple)'],
  ];
  $('#metrics').innerHTML = metrics
    .map(
      ([k, v, d, i, col], j) =>
        `<div class="metric" style="--tint:${col};${[1, 2].includes(j) ? '--accent:' + col : ''}"><span class="metric-top">${icon(i)}${k}</span><strong>${v}</strong><small>${d}</small></div>`,
    )
    .join('');
  $('#tabs').innerHTML = Object.entries(categories)
    .map(
      ([tab, [label, ico, color]]) =>
        `<button class="tab" data-tab="${tab}" style="--tint:${color}">${icon(ico)}${label}<span>${fmt(z[tab])}</span></button>`,
    )
    .join('');
  await chooseTab(
    retain && previous
      ? previous
      : ['mismatch', 'missing', 'duplicates', 'matched'].find((x) => z[x]) || 'matched',
  );
}
function money(v) {
  if (v == null) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: rule.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(v / 100);
}
async function chooseTab(tab) {
  active = tab;
  page = 1;
  sort = '';
  order = 1;
  $('#search').value = '';
  for (const b of $$('.tab')) {
    b.classList.toggle('chosen', b.dataset.tab === tab);
    b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
  }
  $('#filter').innerHTML =
    opt('', 'All statuses') +
    Object.entries(categories[tab][3])
      .map(([k, v]) => opt(k, v))
      .join('');
  $('#tip').textContent =
    tab === 'duplicates'
      ? 'Unpaired rows · Select a row for details'
      : 'Delta = target − source · ' + rule.currency;
  await refresh();
}
function badge(r) {
  return `<span class="status" style="--tint:${categories[Object.keys(categories).find((k) => categories[k][3][r.status])][2]}">${statusLabels[r.status]}</span>`;
}
async function refresh() {
  if (!summary) return;
  const version = ++pageSeq;
  const res = await rpc('page', {
    tab: active,
    query: $('#search').value,
    status: $('#filter').value,
    sort,
    order,
    page,
    limit,
  });
  if (version !== pageSeq || !summary) return;
  page = res.page;
  const headers = [
    ['key', 'Match key'],
    ['s', 'Source'],
    ['t', 'Target'],
    ['diff', 'Delta'],
    ['status', 'Status'],
  ];
  const head = headers
    .map(
      ([k, v], i) =>
        `<th class="${i >= 1 && i <= 3 ? 'amt' : ''}"><button data-sort="${k}">${v}${icon(sort === k ? (order === 1 ? 'ChevronUp' : 'ChevronDown') : 'ArrowUpDown')}</button></th>`,
    )
    .join('');
  const lines = res.rows
    .map(
      (r) => `<tr data-row="${r.id}" tabindex="0" aria-label="Inspect ${e(r.key)}">
 <td>${e(r.key)}${active === 'duplicates' ? `<small>${r.from} · ${e(r.note)}</small>` : ''}</td>
 <td class="amt" data-label="Source">${money(r.s)}</td><td class="amt" data-label="Target">${money(r.t)}</td>
 <td class="amt delta ${r.diff == null ? '' : r.diff < 0 ? 'neg' : r.diff > 0 ? 'pos' : 'zero'}" data-label="Delta">${r.diff > 0 ? '+' : ''}${money(r.diff)}</td>
 <td>${badge(r)}</td><td>${icon('ChevronRight')}</td></tr>`,
    )
    .join('');
  $('#table').innerHTML = lines
    ? `<table><thead><tr>${head}<th aria-label="Details"></th></tr></thead><tbody>${lines}</tbody></table>`
    : `<div class="empty">${icon('ScanSearch')}<h3>${summary.sizes[active] ? 'No results for these filters' : 'No entries in this view'}</h3><p>${summary.sizes[active] ? 'Try another search or clear the status filter.' : 'Select a different category to review the other entries.'}</p>${summary.sizes[active] ? button('filters', 'Clear filters', '', 'btn centered') : ''}</div>`;
  $('#pager').innerHTML =
    `<span>${res.total ? fmt((page - 1) * limit + 1) + '–' + fmt(Math.min(page * limit, res.total)) : '0'} of ${fmt(res.total)} entries</span>
 <select id="limit" aria-label="Rows per page">${[10, 25, 50, 100].map((n) => opt(n, n + ' / page', n === limit)).join('')}</select>
 <div class="row"><button class="icon-btn" data-action="prev" aria-label="Previous page" ${page === 1 ? 'disabled' : ''}>${icon('ChevronLeft')}</button><span>${page} / ${res.last}</span><button class="icon-btn" data-action="next" aria-label="Next page" ${page >= res.last ? 'disabled' : ''}>${icon('ChevronRight')}</button></div>`;
}
async function inspect(id) {
  const r = await rpc('inspect', { id });
  function details(a, name) {
    return `<div><h3>${name}</h3>${a ? `<p class="origin">${e(a.location)}</p><dl>${a.fields.map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${e(v) || '—'}</dd></div>`).join('')}</dl>` : '<p>No paired record</p>'}</div>`;
  }
  show(
    'inspect',
    'Entry details',
    `<div class="record-title">${badge(r)}<b>${e(r.key)}</b></div><p>${e(r.note || 'Source ' + money(r.s) + ' · Target ' + money(r.t) + ' · Delta ' + money(r.diff))}</p><div class="two records">${details(r.source, 'Source')}${details(r.target, 'Target')}</div>`,
    true,
  );
}
const sides = ['s', 't'];
const sideName = (k) => (k === 's' ? 'Source' : 'Target');
function editRules() {
  draft = structuredClone(rule);
  renderRules();
}
const makeSelect = (attrs, opts) => `<select ${attrs}>${opts}</select>`;
const opts = (pairs, selected) => pairs.map(([k, v]) => opt(k, v, k === selected)).join('');
const choice = (label, control) => `<label class="field"><span>${label}</span>${control}</label>`;
function renderRules() {
  const tab = (k) => byId(draft[k].ids[0]);
  const colNames = (k) => tab(k).columns;
  const col = (k, name, attr) =>
    makeSelect(
      attr,
      opt('', 'Choose column', !name) +
        colNames(k)
          .map((c) => opt(c.name, c.name + ' · ' + c.kind, c.name === name))
          .join(''),
    );
  const sourceControls = (k) => {
    const t = tab(k),
      colDef = colNames(k);
    const compatible = tables.filter(
      (u) =>
        u.id !== t.id &&
        !draft[k === 's' ? 't' : 's'].ids.includes(u.id) &&
        colDef.every((c) => u.columns.some((d) => d.name === c.name)),
    );
    return `<div class="mapping-group">
   ${choice(sideName(k) + ' sheet', makeSelect(`data-sheet="${k}" id="sheet-${k}"`, tables.map((t2) => opt(t2.id, title(t2), t2.id === t.id)).join('')))}
   <div class="sheet-detail">${fmt(t.count)} rows · ${t.columns.length} columns · ${e(t.encoding)}</div>
   ${choice('Header row', makeSelect(`data-header="${k}"`, t.samples.map((x) => opt(x.n, x.n + ' · ' + x.text, x.n === t.header)).join('') + (t.samples.some((x) => x.n === t.header) ? '' : opt(t.header, t.header, true))))}
   ${compatible.length ? `<details class="attach" ${draft[k].ids.length > 1 ? 'open' : ''}><summary>Append compatible sheets (${compatible.length})</summary>${compatible.map((c) => `<label class="check"><input type="checkbox" data-extra="${k}" value="${c.id}" ${draft[k].ids.includes(c.id) ? 'checked' : ''}>${e(title(c))} · ${c.count}</label>`).join('')}</details>` : ''}
   </div>`;
  };
  const row = (
    key,
    i,
  ) => `<div class="mapping-row">${sides.map((k) => col(k, key[k], `data-map="${k}" data-idx="${i}" aria-label="${sideName(k)} key ${i + 1}"`)).join('')}
 <label class="check"><input type="checkbox" data-date="${i}" ${key.date ? 'checked' : ''}>Date</label>
 <button class="icon-btn" aria-label="Remove key ${i + 1}" data-remove="${i}" ${draft.keys.length < 2 ? 'disabled' : ''}>${icon('Minus')}</button></div>`;
  const examples = (k) =>
    draft.keys.map((pair) => colNames(k).find((c) => c.name === pair[k])?.example || '—').join(' + ');
  const format = (k) => {
    const d = colNames(k).find((c) => c.kind === 'date')?.order || 'mdy';
    const dec = colNames(k).find((c) => c.name === draft[k].amount)?.decimal || 'dot';
    return `<div>${choice(
      sideName(k) + ' date order',
      makeSelect(
        `data-order="${k}"`,
        opts(
          [
            ['auto', 'Auto (' + d.toUpperCase() + ')'],
            ['mdy', 'Month / day / year'],
            ['dmy', 'Day / month / year'],
          ],
          draft[k].order,
        ),
      ),
    )}
   ${choice(
     sideName(k) + ' decimal mark',
     makeSelect(
       `data-decimal="${k}"`,
       opts(
         [
           ['auto', 'Auto (' + dec + ')'],
           ['dot', 'Dot · 1,234.56'],
           ['comma', 'Comma · 1.234,56'],
         ],
         draft[k].decimal,
       ),
     ),
   )}</div>`;
  };
  show(
    'rules',
    'Match rules',
    `<div class="between"><p>${tables.length} tables available. Each sheet can appear on one side only.</p>${button('swap', 'Swap sides', 'ArrowLeftRight', 'quiet')}</div>
 <div class="two">${sides.map(sourceControls).join('')}</div>
 <div class="rule-block"><div class="between"><h3>Match keys</h3>${draft.keys.length < 6 ? button('add-key', 'Add key', 'Plus', 'quiet') : ''}</div>
 <div class="mapping-row labels"><span>Source column</span><span>Target column</span></div>
 ${draft.keys.map(row).join('')}
 <div class="hint">First key preview &nbsp; ${e(examples('s'))} &nbsp;↔&nbsp; ${e(examples('t'))}</div></div>
 <div class="rule-block"><h3>Amounts</h3><div class="amount-map">
 ${sides.map((k) => choice(sideName(k) + ' amount', col(k, draft[k].amount, `data-amount="${k}"`))).join('')}
 ${choice('Tolerance ±', '<input id="tolerance" type="number" min="0" step="0.01" value="' + (draft.tolerance / 100).toFixed(2) + '">')}
 ${choice('Currency', makeSelect('id="currency"', ['USD', 'EUR', 'GBP', 'CNY', 'CAD', 'AUD', 'HKD', 'INR'].map((x) => opt(x, x, draft.currency === x)).join('')))}</div>
 <div class="hint">One currency per run. No conversion. Amounts are rounded to cents before comparison.</div></div>
 <div class="rule-block clean"><h3>Clean before matching</h3><div class="checks">${[
   ['caseFold', 'Ignore case'],
   ['spaces', 'Trim & collapse spaces'],
   ['dates', 'Normalize dates'],
 ]
   .map(
     ([k, label]) =>
       `<label class="check"><input type="checkbox" id="${k}" ${draft[k] ? 'checked' : ''}>${label}</label>`,
   )
   .join('')}</div>
 <details><summary>Number and date formats</summary><div class="two">${sides.map(format).join('')}</div><p class="hint">ISO dates are read year first. Ambiguous slash dates default to month first unless day-first values are detected. Mark date keys above.</p></details></div>
 <div class="dialog-foot">${button('add-more', 'Import more', 'FolderPlus', 'quiet')}${button('apply', 'Run reconciliation', 'RefreshCw', 'btn main')}</div>`,
    true,
  );
}
function readDraft() {
  for (const k of sides) {
    draft[k].ids = [
      $('[data-sheet="' + k + '"]').value,
      ...$$('[data-extra="' + k + '"]:checked').map((n) => n.value),
    ];
    for (const field of ['amount', 'order', 'decimal'])
      draft[k][field] = $('[data-' + field + '="' + k + '"]').value;
  }
  draft.keys = $$('[data-date]').map((el, i) => ({
    s: $('[data-map="s"][data-idx="' + i + '"]').value,
    t: $('[data-map="t"][data-idx="' + i + '"]').value,
    date: el.checked,
  }));
  for (const k of ['spaces', 'caseFold', 'dates']) draft[k] = $('#' + k).checked;
  draft.currency = $('#currency').value;
  const tol = $('#tolerance');
  if (!tol.value || !tol.validity.valid || !Number.isSafeInteger(Math.round(tol.valueAsNumber * 100)))
    throw Error('Enter a non-negative tolerance with up to two decimal places.');
  draft.tolerance = Math.round(tol.valueAsNumber * 100);
}
function refreshMapping() {
  const next = templateRule(draft.s.ids, draft.t.ids);
  draft.keys = next.keys;
  for (const k of sides) draft[k].amount = next[k].amount;
  renderRules();
}
async function updateMapping(el) {
  const before = structuredClone(draft);
  readDraft();
  const key = el.dataset.sheet;
  if (key) {
    const other = key === 's' ? 't' : 's';
    if (draft[other].ids.includes(el.value)) draft[other].ids = [before[key].ids[0]];
    draft[key].ids = [el.value];
    refreshMapping();
  } else if (el.dataset.extra) {
    if (draft.s.ids.some((id) => draft.t.ids.includes(id))) {
      el.checked = false;
      readDraft();
      throw Error('This sheet is already selected on the other side.');
    }
    renderRules();
  } else if (el.dataset.header) {
    const id = draft[el.dataset.header].ids[0];
    try {
      tables = await rpc('headers', { headers: { [id]: +el.value } });
    } catch (err) {
      el.value = byId(id).header;
      throw err;
    }
    summary = null;
    for (const k of sides) draft[k].ids = draft[k].ids.slice(0, 1);
    rule = templateRule(draft.s.ids, draft.t.ids);
    renderSources();
    refreshMapping();
  } else if (el.dataset.map) {
    const p = draft.keys[+el.dataset.idx];
    p.date = sides.some(
      (k) => byId(draft[k].ids[0]).columns.find((c) => c.name === p[k])?.kind === 'date',
    );
    renderRules();
  } else if (el.dataset.amount) renderRules();
}
function options() {
  show(
    'options',
    'Import settings',
    `<p>Applies to the next CSV import. Excel files use their workbook metadata.</p>
 ${choice(
   'Text encoding',
   makeSelect(
     'id="encoding"',
     opts(
       [
         ['auto', 'Auto-detect'],
         ['utf-8', 'UTF-8'],
         ['utf-16le', 'UTF-16 LE'],
         ['utf-16be', 'UTF-16 BE'],
         ['windows-1252', 'Windows-1252'],
         ['gb18030', 'GB18030 / GBK'],
         ['big5', 'Big5'],
         ['shift_jis', 'Shift JIS'],
         ['windows-1251', 'Windows-1251'],
         ['euc-kr', 'EUC-KR'],
       ],
       encoding,
     ),
   ),
 )}
 ${choice(
   'Column separator',
   makeSelect(
     'id="delimiter"',
     opts(
       [
         ['auto', 'Auto-detect'],
         [',', 'Comma'],
         [';', 'Semicolon'],
         ['\t', 'Tab'],
         ['|', 'Pipe'],
       ],
       delimiter,
     ),
   ),
 )}
 <div class="dialog-foot">${button('save-options', 'Save settings', 'Check', 'btn main')}</div>`,
  );
}
function showExport() {
  const option = (k, title, desc, ic) =>
    `<button class="export-option" data-action="${k}"><span class="option-icon">${icon(ic)}</span><span><b>${title}</b><small>${desc}</small></span>${icon('FileDown')}</button>`;
  show(
    'export',
    'Export report',
    `<p>Export this reconciliation across all views. Search and filters do not change the report.</p>
 ${option('save-xlsx', 'Excel results', 'All ' + fmt(summary.counts.total) + ' entries · One filterable sheet', 'FileSpreadsheet')}
 ${option('save-html', 'Standalone HTML', 'All ' + fmt(summary.counts.total) + ' entries and summary · Offline report', 'FileText')}

 <p class="hint">Reports contain financial data and source references. Keep the downloaded files private.</p>`,
  );
}
async function save(format) {
  close();
  const buf = await busy('Building your report…', () => rpc('export', { format }));
  const html = format === 'html',
    name =
      'SheetRecon-' +
      { xlsx: 'Results', html: 'Report' }[format] +
      '-' +
      summary.created.slice(0, 10) +
      (html ? '.html' : '.xlsx');
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob([buf], {
      type: html
        ? 'text/html;charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  toast('Report generated · ' + name);
}
function info(kind) {
  const items = {
    help: [
      'How it works',
      [
        [
          '1 · Bring both sides',
          'Select multiple XLSX, XLS or CSV files, or drop a workbook containing two or more sheets. When adding multiple files, review which side each sheet belongs to. Append compatible sheets in Match rules.',
        ],
        [
          '2 · Verify your rules',
          'Check detected headers and amount columns. Choose one to six keys. Every field in a composite key must agree. A different date produces a missing entry when date is a key. Use a single currency and confirm date order and decimal marks.',
        ],
        [
          '3 · Audit the outcome',
          'Delta is target minus source. Exact rate divides zero-delta pairs by all valid pairs. The discrepancy total adds absolute amounts outside tolerance. All rows in a duplicate group remain unpaired, including the opposite entry.',
        ],
        [
          '4 · Inspect and export',
          'Select a row to inspect original fields. Export all audit entries to one filterable Excel sheet or an offline HTML report.',
        ],
      ],
    ],
    privacy: [
      'Local data & privacy',
      [
        [
          'Local processing',
          'Files are read in browser memory. This app does not upload financial records, use analytics or persist workbook rows in browser storage. Start over or close the tab to release the active data.',
        ],
        [
          'Site delivery',
          'The host serves static files and may process standard request details such as IP addresses. The site does not send your reconciliation data to the host.',
        ],
        [
          'Exports',
          'Downloads contain real records, filenames and row references. Delete reports you no longer need.',
        ],
      ],
    ],
    terms: [
      'Terms of use',
      [
        [
          'Your records',
          'Use data you are authorized to process. Review detected formats, mapped fields, and exceptions before relying on results. This tool does not provide accounting advice or execute payments.',
        ],
        [
          'Calculations',
          'Amounts are rounded to two decimal places, with ties rounded away from zero. No currency conversion is performed. Uncached workbook formulas cannot be evaluated here. Recalculate and save in Excel before importing.',
        ],
        [
          'Access',
          'The MIT edition requires no account. Browser memory and worksheet limits still apply.',
        ],
      ],
    ],
  };
  const [name, pairs] = items[kind];
  show(
    kind,
    name,
    pairs.map(([a, b]) => `<section class="explain"><h3>${a}</h3><p>${b}</p></section>`).join(''),
  );
}
function pick(which = '') {
  const f = $('#files');
  f.value = '';
  f.dataset.side = which;
  f.click();
}
async function action(name) {
  switch (name) {
    case 'close':
      return close();
    case 'help':
    case 'privacy':
    case 'terms':
      return info(name);
    case 'sample':
      return load([], true);
    case 'options':
      return options();
    case 'save-options':
      encoding = $('#encoding').value;
      delimiter = $('#delimiter').value;
      close();
      return;
    case 'pick':
    case 'pick-s':
    case 'pick-t':
      return pick(name.split('-')[1]);
    case 'add-more':
      close();
      return pick();
    case 'rules':
      return editRules();
    case 'swap':
      readDraft();
      [draft.s, draft.t] = [draft.t, draft.s];
      for (const k of draft.keys) [k.s, k.t] = [k.t, k.s];
      return renderRules();
    case 'add-key':
      readDraft();
      draft.keys.push({ s: '', t: '', date: false });
      return renderRules();
    case 'apply': {
      readDraft();
      for (const k of sides) {
        const fields = [...draft.keys.map((x) => x[k]), draft[k].amount];
        if (fields.some((v) => !v) || new Set(fields).size !== fields.length)
          throw Error('Select different key and amount columns on each side.');
      }
      close();
      await busy('Reconciling…', () => reconcile(draft, false));
      return;
    }
    case 'run':
      if (!summary) return editRules();
      await busy('Reconciling…', () => reconcile(rule));
      toast('Reconciliation updated.');
      return;
    case 'filters':
      return chooseTab(active);
    case 'prev':
    case 'next':
      page += name === 'next' ? 1 : -1;
      await refresh();
      $('#tabs').scrollIntoView({ block: 'nearest' });
      return;
    case 'export':
      showExport();
      return;
    case 'save-xlsx':
    case 'save-html':
      return save(name.slice(5));
    case 'reset':
      return show(
        'reset',
        'Clear this workspace?',
        `<p>Remove all imported files and results from this tab. Reports you already downloaded will stay on your device.</p><div class="dialog-foot">${button('close', 'Cancel')}${button('confirm-reset', 'Clear workspace', 'Trash2', 'btn danger')}</div>`,
      );
    case 'confirm-reset': {
      close();
      await rpc('clear');
      tables = [];
      summary = null;
      rule = draft = null;
      sample = false;
      active = '';
      pageSeq++;
      clearTimeout(searchTimer);
      for (const sel of [
        '#mode',
        '#sources',
        '#metrics',
        '#tabs',
        '#table',
        '#pager',
        '#waiting',
        '#modal-body',
      ])
        $(sel).replaceChildren();
      $('#files').value = '';
      $('#search').value = '';
      $('#workspace').hidden = true;
      $('#landing').hidden = false;
      $('#notice').hidden = true;
      window.scrollTo(0, 0);
      return;
    }
  }
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button,[data-row]');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.action) action(d.action).catch(fail);
  else if (d.tab) chooseTab(d.tab).catch(fail);
  else if (d.row != null) inspect(+d.row).catch(fail);
  else if (d.sort) {
    order = sort === d.sort ? -order : 1;
    sort = d.sort;
    page = 1;
    refresh().catch(fail);
  } else if (d.side) pick(d.side);
  else if (d.remove != null) {
    try {
      readDraft();
      draft.keys.splice(+d.remove, 1);
      renderRules();
    } catch (err) {
      fail(err);
    }
  }
});
document.addEventListener('keydown', (ev) => {
  if (ev.target.matches('tr[data-row]') && ['Enter', ' '].includes(ev.key)) {
    ev.preventDefault();
    ev.target.click();
  }
});
document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.id === 'files') {
    const files = [...el.files];
    el.value = '';
    load(files, false, el.dataset.side).catch(fail);
  }

  if (el.id === 'limit' || el.id === 'filter') {
    if (el.id === 'limit') limit = +el.value;
    page = 1;
    refresh().catch(fail);
  }
  if (el.matches('[data-map],[data-extra],[data-amount],[data-header],[data-sheet]'))
    updateMapping(el).catch(fail);
});
$('#search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  page = 1;
  searchTimer = setTimeout(() => refresh().catch(fail), 90);
});
let leaveTimer;
function endDrag() {
  clearTimeout(leaveTimer);
  $('#drag').hidden = true;
  for (const b of $$('.drop')) b.classList.remove('over');
}
document.addEventListener('dragover', (ev) => {
  if (!ev.dataTransfer.types.includes('Files')) return;
  ev.preventDefault();
  if (modal.open || !$('#busy').hidden) return;
  const zone = ev.target.closest('.drop');
  endDrag();
  if (zone) zone.classList.add('over');
  else $('#drag').hidden = false;
  leaveTimer = setTimeout(endDrag, 260);
});
document.addEventListener('drop', (ev) => {
  ev.preventDefault();
  endDrag();
  if (modal.open || !$('#busy').hidden) return;
  const fs = [...ev.dataTransfer.files];
  load(fs, false, fs.length === 1 ? ev.target.closest('.drop')?.dataset.side : '').catch(fail);
});
$('#notice').addEventListener('click', () => ($('#notice').hidden = true));
init();
