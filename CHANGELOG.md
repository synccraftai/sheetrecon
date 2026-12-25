# Changelog

## [Unreleased] — v1.1.0 roadmap

Planned, tracked in open issues; not yet released.

- Settlement-lag fuzzy date matching: optionally match ledger and payment rows whose dates differ by up to ±N days ([#1](https://github.com/synccraftai/sheetrecon/issues/1)).
- Multi-currency FX tolerance rules: match amounts across currencies within a configurable exchange-rate tolerance ([#2](https://github.com/synccraftai/sheetrecon/issues/2)).

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose changes and [SECURITY.md](SECURITY.md) for the privacy model and vulnerability reporting.

## [1.0.0] — 2026-12-24

First community release of SheetRecon.

### Added

- Local XLSX, XLS and CSV import with worksheet selection, header correction, delimiter overrides and legacy encoding support.
- Multi-sheet comparisons with up to six key fields, optional date and whitespace normalization, and an inclusive amount tolerance.
- Four review buckets, separate signed and absolute discrepancy totals, and a row conservation check.
- Searchable evidence with source file, sheet, row and original field values.
- Full single-sheet XLSX and standalone HTML reports, independent of active filters.
- A synthetic 501-row dataset and eleven offline Node.js regression tests.

[1.0.0]: https://github.com/synccraftai/sheetrecon/releases/tag/v1.0.0
