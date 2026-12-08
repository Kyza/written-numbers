# Changelog

## 0.2.0

### Changed

- The core crate is `#![no_std]` and has zero dependencies.
- `write_words` streams into a caller-supplied `core::fmt::Write` instead of
  returning an allocated `String`. `SliceWriter` provides a fixed-buffer sink
  for callers without an allocator.
- Languages are a closed enum instead of a `LanguagesMap` of function
  pointers. English is the only variant.
- Latin was removed; a `la` language code now returns
  `UnimplementedLanguage`.

### Added

- `to_words_into`, a zero-copy wasm entry point that writes into a
  `Uint8Array`, with the `toWordsInto` TypeScript wrapper that grows the
  buffer and retries.
- A parity test against the frozen 0.1.3 fixture, a reviewed
  known-differences list and a zero-allocation test.

### Fixed

- English now spells `nineteen` correctly; the legacy tables wrote
  `ninteen`.

### Performance

- The wasm binary is 88,020 bytes, down from 771,851 bytes in
  `written-numbers@1.0.12` (88.6% smaller).
- The rewrite is about an order of magnitude faster than 0.1.3 on the
  benchmark cases; see `agents/docs/perf.md`.
