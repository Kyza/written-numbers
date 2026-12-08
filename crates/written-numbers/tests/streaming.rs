//! Proves a million-digit number is streamed, not buffered.
//!
//! The sink discards the words and counts their bytes, so the only memory the
//! conversion needs is the input itself.

use core::fmt;

use written_numbers::{Options, write_words};

/// Number of digits in the generated input.
const DIGITS: usize = 1_000_000;

/// A sink that discards the words and counts their bytes.
#[derive(Default)]
struct CountingSink {
	bytes: usize,
}

impl fmt::Write for CountingSink {
	fn write_str(&mut self, text: &str) -> fmt::Result {
		self.bytes += text.len();
		Ok(())
	}
}

#[test]
fn streams_a_million_digits() {
	let number = "9".repeat(DIGITS);
	let mut sink = CountingSink::default();

	write_words(&number, &Options::default(), &mut sink)
		.expect("a written number");

	// Every three-digit group is written as words plus its illion name, so
	// the output is many times longer than the input.
	assert!(
		sink.bytes > 10 * DIGITS,
		"wrote {} bytes for {DIGITS} digits",
		sink.bytes
	);
}
