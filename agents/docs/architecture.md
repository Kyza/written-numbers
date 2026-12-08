# Architecture

`written-numbers` turns a number string into words. The English path is the
only implemented one; Latin has vocabulary but its entry point currently
returns `UnimplementedLanguage`.

## Stages

| Stage | Owner today | What happens |
| --- | --- | --- |
| Input validation | `crates/written-numbers/src/lib.rs` | `IS_NUMBER_REGEX` accepts an optional `-`, then digits, `.digits`, `digits.` or `digits.digits`. Anything else is `ToWordsError::NotANumber`. |
| Normalization | `crates/written-numbers/src/lib.rs` | Leading zeros and the sign are stripped, `.5` becomes `0.5`, an empty body becomes `0`, the sign is put back, and trailing decimal zeros (and a trailing `.`) are removed. |
| 3-digit chunks | `crates/written-numbers/src/util.rs` | `chunk_number` walks the string right to left, reverses each group and pads the most significant group to three digits. |
| English words | `crates/written-numbers/src/english.rs` | `hundreds_word`, `thousands_word` and `illions_word` name each chunk; `illion_name` builds the illion stem from Latin roots. |
| Ordinals | `crates/written-numbers/src/english.rs` | `to_ordinal` rewrites the last word of the finished string. |
| Joining | `crates/written-numbers/src/english.rs` | Chunks are joined with a space or `, `, prefixed with `negative` when needed, and decimals are appended after `point`. |

## Public types

All of these live in `crates/written-numbers/src/lib.rs`.

- `ToWordsOptions { language: String }` selects the language.
- `LanguageOptions` is a `HashMap<String, String>` of per-call switches:
  `hundred_and`, `commas`, `ordinal`, and Latin `form`/`gender`.
- `LanguagesMap` maps a language code to a `fn(&str, &LanguageOptions) -> ToWordsReturn`. `to_words` inserts `english::to_words` under `en` and `latin::to_words` under `la` when they are missing.
- `ToWordsError` is `NotANumber` or `UnimplementedLanguage`.
- `to_words(number, options, language_options, languages) -> Result<String, ToWordsError>` is the entry point.

## English flow

`english::to_words` handles `"0"` and `"-0"` directly, splits the sign, whole
part and decimals, then chunks the whole part. Walking the chunks from most
significant to least, index `0` is the hundreds group, index `1` is thousands,
and the rest are illions. Empty chunks are skipped but still advance the
illion index. Decimal digits are converted recursively with `ordinal` forced
off, and the decimal place (`10^n`) is converted with `ordinal` forced on.

Illion naming is separate from the chunk words: `illion_part_numbers` chunks
the illion exponent, `illion_parts` maps each digit to a Latin root,
`combine_illion_parts` joins the roots with `lli` and picks the `s`/`x`/`m`/`n`
combiner from regexes, and `illion_name` appends `llion`.

`util::map_has_value` compares a map value with an expected value. Callers
currently build the key and expected value `String`s themselves.

## Target shape

The `no_std` rewrite keeps these stages but changes the boundary: validation,
normalization and chunking feed a writer instead of a `String`, and the
English vocabulary writes directly into `core::fmt::Write`. The 3-digit chunks
become a stream rather than `Vec<Vec<char>>`, and the language set is a closed
enum rather than `LanguagesMap`. See [no-std.md](no-std.md).

## Wasm

`crates/written-numbers-wasm/src/lib.rs` is the only std crate. It converts
`JsValue` options with `serde-wasm-bindgen` and calls the core entry point.
`crates/written-numbers-wasm/src/index.ts` is the TypeScript wrapper. See
[wasm.md](wasm.md).
