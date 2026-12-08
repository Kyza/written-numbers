# Written Numbers

Convert numbers to their English words: `1337` becomes
`one thousand three hundred thirty-seven`.

The workspace has two crates:

- `written-numbers`: the core library. It is `#![no_std]`, has no
  dependencies and does not allocate. It streams words into any
  `core::fmt::Write` sink.
- `written-numbers-wasm`: the `wasm-bindgen` bridge and the `written-numbers`
  npm package.

## Rust

```rust
use written_numbers::{EnglishOptions, Options, write_words};

let options = Options {
    english: EnglishOptions {
        ordinal: true,
        ..EnglishOptions::default()
    },
    ..Options::default()
};

let mut words = String::new();
write_words("1234", &options, &mut words)?;

assert_eq!(words, "one thousand two hundred thirty-fourth");
```

`String` implements `fmt::Write`, so it works as a sink whenever you can
allocate. Callers without an allocator use the fixed-buffer writer instead:

```rust
use written_numbers::{Options, write_words, writer::SliceWriter};

let mut buffer = [0u8; 64];
let mut writer = SliceWriter::new(&mut buffer);
write_words("1234", &Options::default(), &mut writer)?;

assert_eq!(writer.written(), "one thousand two hundred thirty-four");
```

`SliceWriter` returns `ToWordsError::BufferTooSmall` when the words do not
fit; it never writes a partial word.

## JavaScript / wasm

```js
import init, { toWords, toWordsInto } from "written-numbers";

await init();

toWords({ number: "1234" });
// "one thousand two hundred thirty-four"

toWords({ number: 21, languageOptions: { ordinal: true } });
// "twenty-first"

toWordsInto({ number: "1234", buffer: new Uint8Array(64) });
// "one thousand two hundred thirty-four"
```

`toWordsInto` writes into the `Uint8Array` you pass and grows it only when
the words do not fit. Both wrappers return the error name as a string
(`"NotANumber"` or `"UnimplementedLanguage"`) instead of throwing for a bad
number or language.

## Languages

English (`"en"`) is the only supported language. The language set is a closed
enum, so any other code returns `UnimplementedLanguage`. Latin was removed in
0.2.0.

## Limits

- Input is a plain decimal string: an optional `-`, ASCII digits and at most
  one `.`. Exponent notation, thousands separators, whitespace, underscores
  and non-ASCII digits are rejected with `NotANumber`.
- Decimals are read digit by digit and the place is named (`one point five
  tenth`). Trailing zeros are dropped and nothing is rounded.
- Ordinals change only the final word, and `0` with `ordinal` stays `zero`.
- Illion indices are `usize`, so the largest representable magnitude depends
  on the target's pointer width.
- Output is unbounded in principle; a fixed buffer reports
  `BufferTooSmall` rather than truncating.

## License

MIT.
