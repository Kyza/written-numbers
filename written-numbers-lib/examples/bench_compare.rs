//! Measures the legacy engine with hotpath so the rewrite has a baseline.
//!
//! Run with:
//! `cargo run --release -p written-numbers --example bench_compare`

use std::hint::black_box;

use written_numbers::{
	to_words, LanguageOptions, LanguagesMap, ToWordsOptions,
};

/// Runs one case: warm up once, then loop the same public entry point.
fn bench(number: &str, ordinal: bool, iterations: usize) {
	let options = ToWordsOptions {
		language: "en".to_string(),
	};
	let mut language_options = LanguageOptions::new();
	if ordinal {
		language_options.insert("ordinal".to_string(), "true".to_string());
	}
	let mut languages = LanguagesMap::new();

	black_box(
		to_words(
			black_box(number),
			&options,
			&language_options,
			&mut languages,
		)
		.unwrap_or_else(|_| panic!("benchmark input is not a number")),
	);

	for _ in 0..iterations {
		black_box(
			to_words(
				black_box(number),
				&options,
				&language_options,
				&mut languages,
			)
			.unwrap_or_else(|_| panic!("benchmark input is not a number")),
		);
	}
}

#[hotpath::measure]
fn bench_3_digit() {
	bench("123", false, 10_000);
}

#[hotpath::measure]
fn bench_30_digit() {
	bench("123456789012345678901234567890", false, 1_000);
}

#[hotpath::measure]
fn bench_300_digit() {
	bench(&"123".repeat(100), false, 100);
}

#[hotpath::measure]
fn bench_3000_digit() {
	bench(&"123".repeat(1_000), false, 10);
}

#[hotpath::measure]
fn bench_decimal() {
	bench("123456.789", false, 1_000);
}

#[hotpath::measure]
fn bench_ordinal() {
	bench("123456", true, 1_000);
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
