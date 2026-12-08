//! Prints a deterministic TSV snapshot of the number-to-words output.
//!
//! One row per case: `number \t flags \t result`. The corpus is the one
//! frozen in `tests/fixtures/legacy.tsv`, so a diff shows behavior changes.
//! Run with:
//! `cargo run --release -p written-numbers --example snapshot`

use std::io::{self, BufWriter, Write};

use written_numbers::{
	EnglishOptions, Language, Options, ToWordsError, write_words,
};

const SEED: u64 = 0x9E37_79B9_7F4A_7C15;

/// Highest illion exponent generated as `"1"` followed by `i * 3` zeros.
const ILLION_MAX: usize = 10_000;

struct XorShift64 {
	state: u64,
}

impl XorShift64 {
	fn new(seed: u64) -> Self {
		assert!(seed != 0, "xorshift64 seed must be non-zero");
		Self { state: seed }
	}

	fn next_u64(&mut self) -> u64 {
		let mut x = self.state;
		x ^= x << 13;
		x ^= x >> 7;
		x ^= x << 17;
		self.state = x;
		x
	}

	fn next_range(&mut self, max_exclusive: u64) -> u64 {
		self.next_u64() % max_exclusive
	}
}

#[derive(Clone, Copy)]
struct Flags {
	and: bool,
	commas: bool,
	ordinal: bool,
}

const FLAG_COMBOS: [Flags; 8] = [
	Flags {
		and: false,
		commas: false,
		ordinal: false,
	},
	Flags {
		and: true,
		commas: false,
		ordinal: false,
	},
	Flags {
		and: false,
		commas: true,
		ordinal: false,
	},
	Flags {
		and: true,
		commas: true,
		ordinal: false,
	},
	Flags {
		and: false,
		commas: false,
		ordinal: true,
	},
	Flags {
		and: true,
		commas: false,
		ordinal: true,
	},
	Flags {
		and: false,
		commas: true,
		ordinal: true,
	},
	Flags {
		and: true,
		commas: true,
		ordinal: true,
	},
];

fn language_options(flags: Flags) -> EnglishOptions {
	EnglishOptions {
		hundred_and: flags.and,
		commas: flags.commas,
		ordinal: flags.ordinal,
	}
}

fn flags_label(language: &str, flags: Flags) -> String {
	if language == "la" {
		return "la".to_string();
	}

	let mut label = String::from("en");
	if flags.and {
		label.push_str("+and");
	}
	if flags.commas {
		label.push_str("+commas");
	}
	if flags.ordinal {
		label.push_str("+ord");
	}
	label
}

fn assert_single_line(field: &str, what: &str) {
	assert!(
		!field.contains('\t')
			&& !field.contains('\n')
			&& !field.contains('\r'),
		"{what} contains a tab or newline: {field:?}"
	);
}

fn words(number: &str, language: &str, english: &EnglishOptions) -> String {
	let mut out = String::new();
	let Some(language) = Language::from_code(language) else {
		// The legacy entry point validates before it looks up the language.
		return match write_words(number, &Options::default(), &mut out) {
			Err(ToWordsError::NotANumber) => "!NotANumber".to_string(),
			_ => "!UnimplementedLanguage".to_string(),
		};
	};

	let options = Options {
		language,
		english: *english,
	};

	match write_words(number, &options, &mut out) {
		Ok(()) => out,
		Err(ToWordsError::NotANumber) => "!NotANumber".to_string(),
		Err(ToWordsError::UnimplementedLanguage) => {
			"!UnimplementedLanguage".to_string()
		}
		Err(ToWordsError::BufferTooSmall) => "!BufferTooSmall".to_string(),
	}
}

fn write_row(out: &mut impl Write, case: &str, label: &str, result: &str) {
	assert_single_line(case, "case");
	assert_single_line(label, "flags");
	assert_single_line(result, "result");

	writeln!(out, "{case}\t{label}\t{result}").unwrap();
}

fn emit(
	out: &mut impl Write,
	number: &str,
	language: &str,
	flags: Flags,
	options: &EnglishOptions,
) {
	let result = words(number, language, options);
	write_row(out, number, &flags_label(language, flags), &result);
}

fn random_integer(rng: &mut XorShift64, digits: usize) -> String {
	let mut number = String::with_capacity(digits);
	number.push(char::from(b'1' + rng.next_range(9) as u8));
	for _ in 1..digits {
		number.push(char::from(b'0' + rng.next_range(10) as u8));
	}
	number
}

fn random_fractional_with_trailing_zeros(rng: &mut XorShift64) -> String {
	let whole = rng.next_range(1_000);
	let fraction_digits = 1 + rng.next_range(5) as usize;
	let trailing_zeros = 1 + rng.next_range(3) as usize;

	let mut number = format!("{whole}.");
	for _ in 0..fraction_digits {
		number.push(char::from(b'0' + rng.next_range(10) as u8));
	}
	for _ in 0..trailing_zeros {
		number.push('0');
	}
	number
}

fn main() {
	let stdout = io::stdout();
	let mut out = BufWriter::new(stdout.lock());

	let default_options = EnglishOptions::default();

	// Every small integer with default options.
	for number in 0..=100_000usize {
		emit(
			&mut out,
			&number.to_string(),
			"en",
			FLAG_COMBOS[0],
			&default_options,
		);
	}

	// Illion naming. The fixture stores `illion:<i>` for the input "1"
	// followed by i * 3 zeros; the parity harness expands the token.
	for i in 1..=ILLION_MAX {
		let number = format!("1{}", "0".repeat(i * 3));
		let result = words(&number, "en", &default_options);
		write_row(&mut out, &format!("illion:{i}"), "en", &result);
	}

	// Random integers: 2 000 of 1-100 digits and 500 of 101-400 digits.
	let mut rng = XorShift64::new(SEED);
	for _ in 0..2_000 {
		let digits = 1 + rng.next_range(100) as usize;
		let number = random_integer(&mut rng, digits);
		emit(&mut out, &number, "en", FLAG_COMBOS[0], &default_options);
	}
	for _ in 0..500 {
		let digits = 101 + rng.next_range(300) as usize;
		let number = random_integer(&mut rng, digits);
		emit(&mut out, &number, "en", FLAG_COMBOS[0], &default_options);
	}

	// Decimals, including 200 random ones with trailing zeros.
	let special_decimals =
		["1.5", "0.25", ".5", "1.", "1.10", "0.000", "-0.5"];
	for number in special_decimals {
		emit(&mut out, number, "en", FLAG_COMBOS[0], &default_options);
	}
	for _ in 0..200 {
		let number = random_fractional_with_trailing_zeros(&mut rng);
		emit(&mut out, &number, "en", FLAG_COMBOS[0], &default_options);
	}

	// Negatives and leading-zero forms.
	for number in ["-0", "-1", "00012", "000.5"] {
		emit(&mut out, number, "en", FLAG_COMBOS[0], &default_options);
	}

	// Invalid inputs.
	for number in ["", "-", ".", "abc", "1..2", "--1", "1,000", " 1"] {
		emit(&mut out, number, "en", FLAG_COMBOS[0], &default_options);
	}

	// Option matrix on 0..=2 999 and on the special decimals. The brief's
	// 0..=4 999 made the fixture 10.58 MB, over its 10 MB cap, so the range
	// is trimmed here and the reason is recorded in the fixtures README.
	for number in 0..=2_999usize {
		let number = number.to_string();
		for flags in FLAG_COMBOS {
			let options = language_options(flags);
			emit(&mut out, &number, "en", flags, &options);
		}
	}
	for number in special_decimals {
		for flags in FLAG_COMBOS {
			let options = language_options(flags);
			emit(&mut out, number, "en", flags, &options);
		}
	}

	// Latin records the legacy unimplemented-language error.
	for number in 0..100usize {
		emit(
			&mut out,
			&number.to_string(),
			"la",
			FLAG_COMBOS[0],
			&default_options,
		);
	}

	out.flush().unwrap();
}
