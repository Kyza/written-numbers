//! Fuzzes the public API with deterministic random input.
//!
//! The corpus comes from an xorshift64, so a failure is reproducible from the
//! printed case index and input. The tests assert that no input panics and
//! that the slice writer only reports a full buffer; they do not assert what
//! the words are.

use std::panic::{AssertUnwindSafe, catch_unwind};

use written_numbers::{
	EnglishOptions, Options, ToWordsError, write_words, writer::SliceWriter,
};

/// Number of generated strings in the wide-alphabet corpus.
const CASES: usize = 100_000;

/// Number of writes into a randomly sized [`SliceWriter`].
const SLICE_CASES: usize = 10_000;

/// Seed of the deterministic corpus.
const SEED: u64 = 0xC0DE_5EED_D15C_A11E;

/// Characters that stress validation, signs, separators and UTF-8 handling.
const ALPHABET: &[&str] = &[
	"0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "-", "+", ".", " ",
	",", "a", "Z", "é", "日", "🦀",
];

/// The subset that can form an accepted number, including invalid shapes.
const NUMBER_ALPHABET: &[&str] =
	&["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "-", "."];

/// A small xorshift64 generator; the tests need determinism, not statistics.
struct XorShift64 {
	state: u64,
}

impl XorShift64 {
	fn new(seed: u64) -> Self {
		Self { state: seed }
	}

	fn next(&mut self) -> u64 {
		let mut value = self.state;
		value ^= value << 13;
		value ^= value >> 7;
		value ^= value << 17;
		self.state = value;
		value
	}

	fn below(&mut self, bound: usize) -> usize {
		(self.next() % bound as u64) as usize
	}
}

/// Builds one corpus input.
///
/// A quarter of the cases use the number alphabet so the accepted path, and
/// not only validation, is exercised.
fn random_input(rng: &mut XorShift64) -> String {
	let alphabet = if rng.below(4) == 0 {
		NUMBER_ALPHABET
	} else {
		ALPHABET
	};

	let mut input = String::new();
	for _ in 0..rng.below(33) {
		input.push_str(alphabet[rng.below(alphabet.len())]);
	}
	input
}

/// Builds a syntactically valid number so only the buffer can fail.
fn valid_number(rng: &mut XorShift64) -> String {
	let mut number = String::new();

	if rng.below(2) == 0 {
		number.push('-');
	}
	for _ in 0..rng.below(40) + 1 {
		number.push(char::from(b'0' + rng.below(10) as u8));
	}
	if rng.below(2) == 0 {
		number.push('.');
		for _ in 0..rng.below(20) {
			number.push(char::from(b'0' + rng.below(10) as u8));
		}
	}

	number
}

/// Returns one of the eight English option combinations.
fn random_english(rng: &mut XorShift64) -> EnglishOptions {
	EnglishOptions {
		hundred_and: rng.below(2) == 0,
		commas: rng.below(2) == 0,
		ordinal: rng.below(2) == 0,
	}
}

#[test]
fn write_words_never_panics() {
	let mut rng = XorShift64::new(SEED);
	let mut out = String::new();

	for case in 0..CASES {
		let number = random_input(&mut rng);

		for bits in 0..8 {
			let options = Options {
				english: EnglishOptions {
					hundred_and: bits & 1 != 0,
					commas: bits & 2 != 0,
					ordinal: bits & 4 != 0,
				},
				..Options::default()
			};

			out.clear();
			let result = catch_unwind(AssertUnwindSafe(|| {
				write_words(&number, &options, &mut out)
			}));

			match result {
				Ok(Ok(()))
				| Ok(Err(
					ToWordsError::NotANumber
					| ToWordsError::UnimplementedLanguage
					| ToWordsError::BufferTooSmall,
				)) => {}
				Err(_) => {
					panic!("write_words panicked on case {case}: {number:?}")
				}
			}
		}
	}
}

#[test]
fn slice_writer_never_panics() {
	let mut rng = XorShift64::new(SEED ^ 0xA5A5_A5A5_A5A5_A5A5);
	let mut buffer = Vec::new();

	for case in 0..SLICE_CASES {
		let number = valid_number(&mut rng);
		let options = Options {
			english: random_english(&mut rng),
			..Options::default()
		};
		let buffer_len = rng.below(4096);

		buffer.clear();
		buffer.resize(buffer_len, 0);
		let mut writer = SliceWriter::new(&mut buffer);
		let result = catch_unwind(AssertUnwindSafe(|| {
			write_words(&number, &options, &mut writer)
		}));

		match result {
			Ok(Ok(())) | Ok(Err(ToWordsError::BufferTooSmall)) => {}
			Ok(Err(error)) => {
				panic!("unexpected {error:?} for {number:?}")
			}
			Err(_) => panic!(
				"write_words panicked on case {case}: {number:?} into \
				 {buffer_len} bytes"
			),
		}

		// Validates that everything written is UTF-8.
		let _ = writer.written();
	}
}
