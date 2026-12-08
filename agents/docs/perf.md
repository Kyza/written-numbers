# Legacy performance baseline

- Date: 2026-12-08
- Baseline commit: `3740adf3942b60494f6be2a584c62294862f290b`
- Command: `cargo run --release -p written-numbers --example bench_compare`

The numbers come from `hotpath` (`#[hotpath::main(percentiles = [50, 95])]`
and `#[hotpath::measure]`), not from a hand-rolled timer. Each case loops the
public `to_words` entry point a fixed number of times after one warm-up call,
with inputs and outputs passed through `std::hint::black_box`. The percentiles
are for the whole measured case (all iterations), converted from the
millisecond report to microseconds.

| Case              | Input                                       | Iterations | P50 (µs) | P95 (µs) |
| ----------------- | ------------------------------------------- | ---------: | -------: | -------: |
| `bench_3_digit`   | `123`                                       |     10 000 |   14 390 |   14 390 |
| `bench_30_digit`  | `123456789012345678901234567890`             |      1 000 |   19 190 |   19 190 |
| `bench_300_digit` | `123` repeated 100 times                    |        100 |   24 670 |   24 670 |
| `bench_3000_digit`| `123` repeated 1 000 times                  |         10 |   28 640 |   28 640 |
| `bench_decimal`   | `123456.789`                                |      1 000 |    5 500 |    5 500 |
| `bench_ordinal`   | `123456`, `ordinal: true`                   |      1 000 |    2 670 |    2 670 |

`main` itself is also measured by hotpath (95.09 ms P50/P95 total); it is the
sum of the cases above.

# Rewrite measurement

- Date: 2026-12-08
- Measured commit: `ba05a64`
- Command: `cargo run --release -p written-numbers --example bench_compare`
- CPU: Intel Core i7-8086K

The example kept the baseline cases, inputs and iteration counts, so the two
runs are directly comparable. The rewrite calls `write_words` into a reused
`String` instead of the legacy `to_words`; everything else in the harness is
unchanged.

| Case               | Input                           | Iterations | Baseline P50/P95 (µs) | Rewrite P50/P95 (µs) | Speedup |
| ------------------ | ------------------------------- | ---------: | --------------------: | -------------------: | ------: |
| `bench_3_digit`    | `123`                           |     10 000 |                14 390 |               747.01 |   19.3x |
| `bench_30_digit`   | `123456789012345678901234567890` |      1 000 |                19 190 |               748.03 |   25.7x |
| `bench_300_digit`  | `123` repeated 100 times        |        100 |                24 670 |                1 040 |   23.7x |
| `bench_3000_digit` | `123` repeated 1 000 times      |         10 |                28 640 |                1 210 |   23.7x |
| `bench_decimal`    | `123456.789`                    |      1 000 |                 5 500 |               313.09 |   17.6x |
| `bench_ordinal`    | `123456`, `ordinal: true`       |      1 000 |                 2 670 |               654.34 |    4.1x |

`main` dropped from 95.09 ms to 4.71 ms P50/P95 total.

## Interpretation

- Every case is roughly an order of magnitude or more faster. The largest
  gains are on long inputs (30 to 3000 digits, about 24x), where the legacy
  engine re-scanned and rebuilt the number many times.
- Validation no longer runs a regex per call, and options are plain fields
  instead of `HashMap<String, String>` lookups that allocated on every chunk.
- The legacy chunker materialized `Vec<Vec<char>>` and intermediate
  `String`s; the rewrite streams three-digit chunks into the caller's writer,
  so per-chunk cost is mostly vocabulary lookup.
- Ordinals gain least (4.1x): after the words are written, the final word is
  still rewritten in place, and that post-pass is a fixed share of a short
  output.

## How to re-run

From the workspace root, on the same machine if you want to compare numbers:

```sh
cargo run --release -p written-numbers --example bench_compare
```

The example is the only measurement path: each case warms up once, loops the
public entry point, and lets `hotpath` report the percentiles. Do
not add `Instant` timing to the library. Absolute numbers depend on the
machine, so compare runs from the same checkout and hardware.
