# SheetRecon

[![SheetRecon matches 501 sample rows by order ID and date, flags 25 amount mismatches and shows the Pro workbook.](./docs/media/sheetrecon-demo.gif)](https://synccraftai.xyz/sheetrecon/)

The MIT edition exports all audit entries to one Excel sheet or a standalone HTML report. The five-sheet workbook shown at the end is a Pro feature.


[![CI](https://github.com/synccraftai/sheetrecon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/synccraftai/sheetrecon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-16765f.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/Live_Demo-SheetRecon-18498b.svg)](https://synccraftai.xyz/sheetrecon/)

**Reconcile Excel and CSV files entirely in your browser.** Match orders to settlements, find missing payments and follow each discrepancy back to the original file, sheet and row. No spreadsheet uploads, accounts or API keys.

[Try the sample](https://synccraftai.xyz/sheetrecon/) · [Run locally](#run-locally) · [How matching works](#how-matching-works) · [Contribute](CONTRIBUTING.md)

![SheetRecon shows 25 amount mismatches, 13 missing entries and 8 duplicate or invalid rows in a synthetic settlement audit.](docs/screenshots/preview_recon.png)

*The hosted preview above uses synthetic data. Its plan controls are specific to that build. The [MIT edition](docs/screenshots/community.png) includes all audit rows in both exports.*

## Run locally

From the repository root, start a static server with Python 3. Open [127.0.0.1:8000](http://127.0.0.1:8000/) in a current browser. On Windows, `py -3` can replace `python3`.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

Serve only `web/`. Keep private files outside that directory. Opening the page with `file://` can block the worker. There is no build step, package install or runtime CDN.

**Run the tests** with Node.js 24 in a second terminal. The suite uses the checked-in worker code and generates all fixtures in memory.

```sh
node qa/engine-check.cjs
```

## A 60-second walkthrough

1. Choose **Load Sample Finance Dataset**. SheetRecon creates a synthetic Excel ledger and a CSV bank statement with 501 input rows.
2. Open **Match rules**. The source uses `Order_ID + Date` and the target uses `Reference + Posted Date`. The initial tolerance is 0.05.
3. In **Amount mismatch**, search for `ORD-11036`. The ledger shows 1,339.45 and the statement shows 1,351.95. Select the row to inspect the evidence for the +12.50 delta.
4. Set tolerance to zero and rerun. Ten near matches move into the mismatch bucket. Export a filterable **Excel results** sheet or a standalone **HTML** report. Both include the entire run, even while a search is active.

| Tolerance | Exact | Within tolerance | Mismatched | Missing | Duplicate or invalid | Absolute discrepancy |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.05 | 205 | 10 | 25 | 13 | 8 | 873.75 |
| 0.00 | 205 | 0 | 35 | 13 | 8 | 874.05 |

Why 261 audit entries from 501 rows? Each of 240 valid pairs consumes two input rows. The remaining 21 appear individually. The engine checks `input rows = audit entries + valid pairs` on every run.

## How matching works

| Stage | What happens |
| --- | --- |
| [Import](web/parse.js) | Read XLSX, XLS or CSV in memory. Detect UTF-16 byte order, try strict UTF-8, then use header hints for legacy encodings with a Windows-1252 fallback. Review the detected delimiter, header, date order and decimal convention. |
| [Map](web/app.js) | Append compatible sheets on each side. Choose one to six pairs of key columns and one amount column per side. Move between raw fields and normalized keys without editing the original files. |
| [Compare](web/engine.js) | Normalize dates, case and whitespace as configured. Serialize each key tuple as a JSON array and group it in a map. A repeated key on either side keeps the entire group unpaired. |
| [Inspect](web/worker.js) | A dedicated worker retains the tables and returns paginated rows, counts and source evidence. Filtering changes the view only. |
| [Export](web/export.js) | Download one XLSX sheet with numeric amounts, literal text and filters, or an escaped HTML report with totals and all four buckets. |

### Reading the four buckets

- **Matched** includes exact pairs and pairs within the inclusive tolerance.
- **Amount mismatch** contains unique pairs outside tolerance. Delta is target minus source. Absolute discrepancy sums the magnitudes of these deltas. Net discrepancy preserves their signs.
- **Missing** identifies valid keys found on only one side.
- **Duplicates & anomalies** keeps repeated keys, invalid dates, unusable amounts and missing key fields visible for review. The engine never picks an arbitrary winner.

**Precision.** Each amount rounds to integer hundredths, with ties away from zero. Comparisons use integer arithmetic. Use one currency per run and convert any foreign amounts upstream. A small tolerance can absorb rounding differences from a prior FX conversion. The currency selector only labels amounts. It does not fetch rates.

**Limits.** Recalculate source formulas and save the workbook before import. The parser reads cached values and does not execute macros. Keep long identifiers and leading zeros as text. Review ambiguous dates and legacy encodings manually. Browser memory limits vary. The XLSX output allows 1,048,575 data rows plus the header. Split large batches along complete key groups.

## Privacy and deployment

Processing is 100% client-side. Once loaded, the app can reconcile and export with the network disconnected. Scripts, icons, fonts and the spreadsheet library are served locally. The app has no analytics, workbook upload endpoint or persistent record store. A web host can still see normal requests for static assets. Reports contain sensitive source references. See [SECURITY.md](SECURITY.md) for hosting headers and private disclosure.

## Open-core roadmap

The community edition remains available under MIT, including the matching engine, local UI, full single-sheet Excel output and HTML reports. Community priorities include more synthetic locale fixtures, clearer mapping diagnostics and accessibility improvements. Separately maintained enterprise work may include custom validation rules, integration support and tailored reporting. Running this repository requires no commercial service.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Changelog](CHANGELOG.md) · [Release notes](RELEASE_v1.0.0.md)
