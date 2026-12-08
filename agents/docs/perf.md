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

## How to re-run

From the workspace root, on the same machine if you want to compare numbers:

```sh
cargo run --release -p written-numbers --example bench_compare
```

The example is the only measurement path: each case warms up once, loops the
public `to_words` entry point, and lets `hotpath` report the percentiles. Do
not add `Instant` timing to the library. Absolute numbers depend on the
machine, so compare runs from the same checkout and hardware.
