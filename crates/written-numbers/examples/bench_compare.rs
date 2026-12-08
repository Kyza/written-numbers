//! Measures the streaming engine with hotpath.
//!
//! Run with:
//! `cargo run --release -p written-numbers --example bench_compare`

use std::hint::black_box;

use written_numbers::{EnglishOptions, Options, write_words};

/// Runs one case: warm up once, then loop the same public entry point.
fn bench(number: &str, english: EnglishOptions, iterations: usize) {
	let options = Options {
		english,
		..Options::default()
	};
	let mut out = String::new();

	let mut run = || {
		out.clear();
		write_words(black_box(number), &options, &mut out)
			.unwrap_or_else(|_| panic!("benchmark input is not a number"));
		black_box(&out);
	};

	run();
	for _ in 0..iterations {
		run();
	}
}

#[hotpath::measure]
fn bench_3_digit() {
	bench("123", EnglishOptions::default(), 10_000);
}

#[hotpath::measure]
fn bench_30_digit() {
	bench(
		"123456789012345678901234567890",
		EnglishOptions::default(),
		1_000,
	);
}

#[hotpath::measure]
fn bench_300_digit() {
	bench(&"123".repeat(100), EnglishOptions::default(), 100);
}

#[hotpath::measure]
fn bench_3000_digit() {
	bench(&"123".repeat(1_000), EnglishOptions::default(), 10);
}

#[hotpath::measure]
fn bench_decimal() {
	bench("123456.789", EnglishOptions::default(), 1_000);
}

#[hotpath::measure]
fn bench_ordinal() {
	bench(
		"123456",
		EnglishOptions {
			ordinal: true,
			..EnglishOptions::default()
		},
		1_000,
	);
}

#[hotpath::main(percentiles = [50, 95])]
fn main() {
	bench_3_digit();
	bench_30_digit();
	bench_300_digit();
	bench_3000_digit();
	bench_decimal();
	bench_ordinal();
}
