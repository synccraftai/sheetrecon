---
name: Bug report
about: Reproduce a parsing, reconciliation, export or interface error
title: "[Bug] "
labels: bug
---

Please use invented data only. For security issues follow SECURITY.md instead.

## What happened?

Describe the expected result and the actual result, including bucket counts and the sign of any delta.

## Reproduction

1. Specify the input format, selected sheets, header row and encoding.
2. Provide a few synthetic source and target rows as plain text.
3. List key columns, amount columns, tolerance, date order and decimal convention.
4. Explain which action triggers the problem.

## Environment

- SheetRecon version or commit
- Browser and operating system
- Local or hosted build
- Does the built-in sample reproduce the problem?
