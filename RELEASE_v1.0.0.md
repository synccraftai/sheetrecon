# SheetRecon v1.0.0

The first MIT community release reconciles a ledger against settlements directly in a browser. Load multiple workbooks or CSVs, map the keys, and inspect the evidence behind any mismatch.

## Try the sample

[Open the demo](https://synccraftai.xyz/sheetrecon/) and select **Load Sample Finance Dataset**. Search the mismatch tab for `ORD-11036` to see a +12.50 difference. Change the tolerance from 0.05 to zero to see ten more pairs move into review.

## Included in the community build

- Multi-sheet XLSX, XLS and CSV import, including legacy text encodings and manual format overrides.
- Up to six key fields with optional date, case and whitespace normalization.
- Integer-cent comparisons, explicit duplicate handling and four review buckets.
- Original row evidence, paginated search, full Excel results and a standalone HTML report.

## Run the release locally

Download and extract the source archive. From its root run `python3 -m http.server 8000 --bind 127.0.0.1 --directory web` and open [localhost](http://127.0.0.1:8000/). Test with `node qa/engine-check.cjs` on Node.js 24. The repository includes its runtime assets.

Recalculate formulas before saving source workbooks, convert currencies before comparison and check ambiguous dates. The application uses two-decimal precision. It does not convert currencies. Keep exported reports private.

[Documentation](https://github.com/synccraftai/sheetrecon#readme) · [Report an issue](https://github.com/synccraftai/sheetrecon/issues/new/choose) · [MIT](https://github.com/synccraftai/sheetrecon/blob/main/LICENSE)
