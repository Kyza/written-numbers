# Architecture

`written-numbers` turns a number string into words. English is the only
implemented language; the language set is a closed enum.

## Stages

| Stage | Owner | What happens |
| --- | --- | --- |
| Input validation | `crates/written-numbers/src/lib.rs` | `is_number` accepts an optional `-`, then digits, `.digits`, `digits.` or `digits.digits` with at most one dot. Anything else is `ToWordsError::NotANumber`. |
| Normalization | `crates/written-numbers/src/lib.rs` | `normalize` splits the sign, strips leading zeros from the whole part (all-zero becomes `"0"`) and trailing zeros from the fraction. |
| 3-digit chunks | `crates/written-numbers/src/digits.rs` | `Chunks` yields `(index, [u8; 3])` most significant first, padding the leading group. `write_groups` skips empty non-leading groups and names each one. |
| English words | `crates/written-numbers/src/digits.rs` | `hundreds_word`, `thousands_word` and `illions_word` write each group from the `ONES`, `TEENS` and `TENS` tables. |
| Illion names | `crates/written-numbers/src/illion.rs` | `write_illion_name` chunks the illion index, maps each group to Latin roots and combiner letters, and appends `llion`. |
| Ordinals | `crates/written-numbers/src/ordinal.rs` | `OrdinalWriter` buffers the final word and rewrites it with the suffix rules as it finishes. |
| Joining | `crates/written-numbers/src/lib.rs` | `write_english` writes the sign, the whole part, and then `point` plus the decimal words and place ordinal. |

## Public types

All of these live in `crates/written-numbers/src/lib.rs`.

- `Language`: a closed enum with `English` only. `Language::from_code`
  maps `"en"` and rejects everything else.
- `EnglishOptions { hundred_and, commas, ordinal }` are the per-call
  switches.
- `Options { language, english }` bundles the language and its options.
- `ToWordsError` is `NotANumber`, `UnimplementedLanguage` or
  `BufferTooSmall`.
- `write_words(number, options, out) -> Result<(), ToWordsError>` is the
  entry point; `out` is any `core::fmt::Write`.

## English flow

`write_english` normalizes the input, then handles the normalized zero
directly: legacy returns before applying the ordinal option, so `0` with
`ordinal` stays `zero` instead of `zeroth`. A negative number is prefixed with
`negative`.

The whole part goes through `digits::write_groups`. Walking chunks from most
significant to least, index `0` is the hundreds group, index `1` is thousands
and the rest are illions, where million is index `1` passed to
`write_illion_name`. Groups are joined by a space or `, ` when `commas` is
set. An ordinal run wraps the writer in `OrdinalWriter`, which turns only the
last word ordinal.

Decimal digits are converted recursively with `ordinal` forced off, then the
place (`10^n`) is written with `ordinal` forced on by `write_decimal_place`.

## Design

Validation, normalization and chunking feed a writer instead of a `String`,
the chunks are a stream rather than `Vec<Vec<char>>`, and the language set is
a closed enum rather than a `HashMap` of function pointers. See
[no-std.md](no-std.md).

## Wasm

`crates/written-numbers-wasm/src/lib.rs` is the only std crate. It converts
`JsValue` options with `serde-wasm-bindgen`, and `to_words_into` reads a
four-byte header with `zerocopy` and writes through `SliceWriter`.
`crates/written-numbers-wasm/src/index.ts` is the TypeScript wrapper. See
[wasm.md](wasm.md).
