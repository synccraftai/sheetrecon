# Contributing to SheetRecon

Start with a small, reproducible reconciliation problem. For changes to matching semantics or a new dependency, open an issue first so reviewers can agree on the expected result.

## Local development

Fork the project and create a branch from `main`. Run the following commands from the repository root in separate terminals.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

```sh
node qa/engine-check.cjs
```

Use Node.js 24 for the tests. No package installation is required. The app and tests load the same parser, engine and export code. The worker owns imported rows. The UI receives summaries, result pages and requested evidence.

## Pull request checklist

- Use the smallest synthetic fixture that reproduces the issue. Include expected bucket counts and signed deltas. Keep real files, filenames, account details and identifiable screenshots out of issues and commits.
- Put regression cases in `qa/engine-check.cjs`. For a matching change, check both sides of a tolerance boundary, duplicate keys and row conservation. Preserve integer hundredths throughout matching.
- Keep the browser path local. Do not introduce analytics, remote scripts or persistent storage of workbook data. Escape rendered text and preserve spreadsheet input as literal text on export.
- For UI changes, run the sample on desktop and a narrow viewport. Test row inspection, keyboard focus, both downloads and **Start over**. Attach only synthetic screenshots.
- Keep commits focused. Use descriptive names, two-space indentation and single quotes in JavaScript. Do not reformat vendored files. For dependency updates, record the version, source, checksum and license in [the notices](THIRD_PARTY_NOTICES.md).
- Describe the previous behavior, the new behavior and the verification command in the PR. Update documentation and the changelog when behavior changes.

By contributing, you agree to make your contributions available under the repository's [MIT license](LICENSE). For confidential reports follow [SECURITY.md](SECURITY.md).
