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

# SIMD and parallelization evaluation

- Date: 2026-12-08
- Command: `cargo run --release -p written-numbers --example bench_phases`
  (a temporary example, removed after measuring)
- CPU: Intel Core i7-8086K
- Inputs: the same release profile as the baseline, 3000-digit values
  (`"123"` repeated 1000 times) unless noted.

`hotpath` measured each phase separately, then the per-call cost was the
reported total divided by the fixed iteration count.

| Phase                                  | Iterations | Per call |
| -------------------------------------- | ---------: | -------: |
| `write_words`, 3000 digits             |        100 |  120.8 µs |
| `write_words`, invalid 3000 digits     |        100 |   1.16 µs |
| `Chunks` count + iterate, 3000 digits   |        100 |   16.7 µs |
| `write_words` into a discarding sink    |        100 |   46.1 µs |
| `write_words`, `1` + 3000 zero digits   |        100 |   19.4 µs |
| `write_illion_name(999)`               |    100 000 |   55.3 ns |
| `write_words`, 300 digits              |      1 000 |  10.65 µs |

The `Chunks` row does two passes, `count()` and then the loop, because
`write_groups` does exactly that. The discarding sink accepts the same writes
as `String` but copies nothing, so it separates word generation from output
copying. The zero-group input keeps the same chunking and validation work while
skipping nearly all of the words; its 19.4 µs matches the 1.16 µs validation
plus 16.7 µs chunking plus one illion name (55 ns).

Against the 120.8 µs long-input call:

- Validation and normalization are about 1%. The byte loop is already a
  simple linear scan.
- Chunk splitting and copying are about 14%. Each group is a three-byte
  `copy_from_slice` from a strided position, not a contiguous block.
- Output writing is about 62% (120.8 − 46.1 µs). That copy already goes
  through `memcpy` in `String` and `SliceWriter`, which the platform's libc or
  wasm runtime vectorizes where it can.
- Illion naming is negligible even at the largest index measured.

## SIMD

No case gives SIMD a measured win worth the cost. Validation is ~1%. Chunking
is ~14%, but three-byte groups do not map to a vector operation without a
shuffle-heavy rewrite, and the core must stay portable with no target
features. The largest share, output copying, is already a `memcpy` that the
toolchain can vectorize. On wasm, SIMD also requires `simd128`, and typical
inputs are short: the 3-digit case is dominated by fixed per-call overhead, not
scanning. Speculative SIMD code was not added.

## Parallelism

Chunks are independent, but the writer is sequential and the core is `no_std`.
Naming chunks in parallel would mean buffering each chunk's words (an
allocation the core path forbids) and then writing them in order. With output
copying already the largest share and chunking only ~14%, the realistic upside
is small. Wasm threads additionally need shared memory, and the binding is a
single call. A native batch API over many numbers would be the only realistic
host, and that is outside the single-number contract of the core. No parallel
code was added.
