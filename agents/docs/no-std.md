# no_std core

## Current state

The core in `crates/written-numbers/` is `#![no_std]` and dependency-free. It
owns number parsing, validation, normalization, chunking, English vocabulary
and illion naming. It knows nothing about wasm or JavaScript. The frozen
fixture in `tests/fixtures/legacy.tsv` pins the English output of 0.1.3, and
the parity test compares against it.

## Contract

The entry point streams words into a caller-supplied writer:

```rust
pub fn write_words(
    number: &str,
    options: &Options,
    out: &mut impl core::fmt::Write,
) -> Result<(), ToWordsError>
```

The core never builds an intermediate `String`, `Vec` or `format!` value. It
writes each word, separator and suffix into `out`. `crates/written-numbers/tests/zero_alloc.rs`
enforces this with a counting global allocator.

## Sinks

Any `core::fmt::Write` works as the output:

- `String` implements `fmt::Write`, so callers that can allocate (tests, the
  wasm wrapper, examples) pass a `String`.
- `SliceWriter` (in `writer.rs`) wraps a fixed `&mut [u8]` and implements
  `fmt::Write` for callers without an allocator. It returns `fmt::Error` when
  the buffer is full; `write_words` maps that to
  `ToWordsError::BufferTooSmall` and the caller decides whether to grow or
  report the truncation.

## Crate split

- `written-numbers` (core): `no_std`, no dependencies, no allocation.
- `written-numbers-wasm`: the only std crate. It owns `wasm-bindgen`, JS value
  conversion and buffer plumbing.

Anything that needs std (JS bindings, tests, examples, benchmarks) lives in
the wasm crate, an example, an integration test or a dev-dependency.

## Languages

Language support is a closed enum (`Language::English`). There is no plugin
registry and no function-pointer map; adding a language means adding an enum
variant and its implementation. `LanguagesMap` was legacy and has been
removed.
