# Security and privacy

## Report a vulnerability privately

Use [GitHub private vulnerability reporting](https://github.com/synccraftai/sheetrecon/security/advisories/new) if it is enabled. Otherwise, email **hello@synccraftai.xyz** with the subject **SheetRecon security report**. Do not post confidential details in a public issue.

Include the version or commit, browser, operating system, observed behavior and potential impact. Provide minimal synthetic reproduction steps. Never attach bank statements, customer records, private URLs, access tokens, authentication data or unredacted screenshots. Please coordinate disclosure with the maintainer.

The maintenance target for this release is the latest 1.x version and the main branch. Check the [changelog](CHANGELOG.md) for published fixes.

## Data boundary

SheetRecon processes files entirely in the browser. The main page loads static assets and a dedicated worker. The worker parses local files, groups rows and builds exports in memory. The application does not send workbook content to a backend, run analytics or persist rows to browser storage.

- Serve only `web/` from a trusted origin. The host may record ordinary asset requests. For sensitive use, review the source, serve locally on loopback and disconnect after the application loads.
- Keep the [response headers](web/_headers) when deploying. Hosts that do not understand this file need equivalent HTTP headers for the document and worker scripts. In particular, keep `connect-src 'none'` and restrict scripts and workers to the same origin.
- A browser extension, compromised host or shared computer can expose data. Use a trusted browser profile. Avoid unknown or unusually large workbooks. Parsing and export can exhaust available memory.
- Reconciliation uses saved cell values. It does not execute workbook macros, follow embedded links or recalculate formulas. Check source dates, currencies, identifiers and formula caches before relying on a result.
- Treat exported files as confidential. They can contain account references, data from both sides and original file or sheet names. **Start over** clears the current run. It cannot delete downloads, browser history or system backups.
