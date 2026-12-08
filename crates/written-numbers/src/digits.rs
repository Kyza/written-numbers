//! Splits a number into three-digit groups and writes the small English
//! words for each group.

use core::fmt;

use crate::EnglishOptions;

const ONES: [&str; 10] = [
	"zero", "one", "two", "three", "four", "five", "six", "seven", "eight",
	"nine",
];
const TEENS: [&str; 10] = [
	"ten",
	"eleven",
	"twelve",
	"thirteen",
	"fourteen",
	"fifteen",
	"sixteen",
	"seventeen",
	"eighteen",
	"nineteen",
];
const TENS: [&str; 10] = [
	"zero", "ten", "twenty", "thirty", "forty", "fifty", "sixty", "seventy",
	"eighty", "ninety",
];

/// Returns the word for a single digit byte.
fn ones_word(digit: u8) -> &'static str {
	ONES[(digit - b'0') as usize]
}

/// Writes the word for a two-digit pair.
fn tens_word(tens: u8, ones: u8, out: &mut impl fmt::Write) -> fmt::Result {
	if tens == b'0' {
		return out.write_str(ones_word(ones));
	}
	if tens == b'1' {
		return out.write_str(TEENS[(ones - b'0') as usize]);
	}

	out.write_str(TENS[(tens - b'0') as usize])?;
	if ones != b'0' {
		out.write_char('-')?;
		out.write_str(ones_word(ones))?;
	}

	Ok(())
}

/// Writes the words for a three-digit group.
///
/// `hundred_and` controls the `and` between the hundreds and the rest, so
/// `105` is `one hundred five` or `one hundred and five`.
pub fn hundreds_word(
	digits: [u8; 3],
	options: &EnglishOptions,
	out: &mut impl fmt::Write,
) -> fmt::Result {
	let [hundreds, tens, ones] = digits;

	if hundreds == b'0' {
		return tens_word(tens, ones, out);
	}

	out.write_str(ones_word(hundreds))?;
	out.write_str(" hundred")?;

	if tens == b'0' && ones == b'0' {
		return Ok(());
	}

	if options.hundred_and {
		out.write_str(" and")?;
	}
	out.write_char(' ')?;
	tens_word(tens, ones, out)
}

/// Writes a three-digit group followed by `thousand`.
pub fn thousands_word(
	digits: [u8; 3],
	options: &EnglishOptions,
	out: &mut impl fmt::Write,
) -> fmt::Result {
	hundreds_word(digits, options, out)?;
	out.write_str(" thousand")
}

/// Writes a three-digit group followed by its illion name.
///
/// `write_illion_name` writes the scale word, such as `million` for the
/// first illion.
pub fn illions_word<W>(
	digits: [u8; 3],
	options: &EnglishOptions,
	write_illion_name: impl FnOnce(&mut W) -> fmt::Result,
	out: &mut W,
) -> fmt::Result
where
	W: fmt::Write,
{
	hundreds_word(digits, options, out)?;
	out.write_char(' ')?;
	write_illion_name(out)
}

/// Writes a whole-number digit string as English words.
///
/// Groups are separated by `", "` when `options.commas` is set, otherwise by
/// a space. `write_illion_name` writes the scale name for an illion index,
/// where million is `1`.
pub fn write_groups<W>(
	whole: &str,
	options: &EnglishOptions,
	mut write_illion_name: impl FnMut(usize, &mut W) -> fmt::Result,
	out: &mut W,
) -> fmt::Result
where
	W: fmt::Write,
{
	let group_count = Chunks::new(whole).count();
	let mut first = true;

	for (index, group) in Chunks::new(whole) {
		if group == [b'0'; 3] && group_count > 1 {
			continue;
		}
		if !first {
			out.write_str(if options.commas { ", " } else { " " })?;
		}

		match index {
			0 => hundreds_word(group, options, out)?,
			1 => thousands_word(group, options, out)?,
			_ => illions_word(
				group,
				options,
				|out| write_illion_name(index - 1, out),
				out,
			)?,
		}
		first = false;
	}

	Ok(())
}

/// Iterates over three-byte groups, most significant first.
///
/// Each item is the group and its index from the right, so the least
/// significant group has index `0`. The leading group is padded with zeros on
/// the left.
pub struct Chunks<'a> {
	digits: &'a [u8],
	next: usize,
	index: usize,
}

impl<'a> Chunks<'a> {
	/// Splits `digits` into three-byte groups.
	pub fn new(digits: &'a str) -> Self {
		let count = digits.len().div_ceil(3);
		Self {
			digits: digits.as_bytes(),
			next: 0,
			index: count.saturating_sub(1),
		}
	}
}

impl Iterator for Chunks<'_> {
	type Item = (usize, [u8; 3]);

	fn next(&mut self) -> Option<Self::Item> {
		let remaining = self.digits.len() - self.next;
		if remaining == 0 {
			return None;
		}

		let take = match remaining % 3 {
			0 => 3,
			take => take,
		};
		let mut group = [b'0'; 3];
		group[3 - take..]
			.copy_from_slice(&self.digits[self.next..self.next + take]);

		self.next += take;
		let index = self.index;
		self.index = self.index.saturating_sub(1);

		Some((index, group))
	}
}

#[cfg(test)]
mod tests {
	use std::{string::String, vec, vec::Vec};

	use core::fmt::Write;

	use super::{
		Chunks, hundreds_word, illions_word, thousands_word, write_groups,
	};
	use crate::EnglishOptions;

	fn groups(number: &str) -> Vec<(usize, [u8; 3])> {
		Chunks::new(number).collect()
	}

	fn words(
		options: EnglishOptions,
		write: impl FnOnce(&EnglishOptions, &mut String) -> core::fmt::Result,
	) -> String {
		let mut out = String::new();
		write(&options, &mut out).unwrap();
		out
	}

	fn number(number: &str, options: EnglishOptions) -> String {
		let mut out = String::new();
		write_groups(
			number,
			&options,
			|illion, out| {
				out.write_str(match illion {
					1 => "million",
					2 => "billion",
					_ => "illion",
				})
			},
			&mut out,
		)
		.unwrap();
		out
	}

	#[test]
	fn chunks_short_numbers() {
		assert_eq!(groups("1"), vec![(0, *b"001")]);
		assert_eq!(groups("12"), vec![(0, *b"012")]);
		assert_eq!(groups("123"), vec![(0, *b"123")]);
	}

	#[test]
	fn chunks_longer_numbers() {
		assert_eq!(groups("1234"), vec![(1, *b"001"), (0, *b"234")]);
		assert_eq!(
			groups("1000000"),
			vec![(2, *b"001"), (1, *b"000"), (0, *b"000")]
		);
		assert_eq!(groups("000"), vec![(0, *b"000")]);
	}

	#[test]
	fn writes_whole_numbers() {
		let plain = EnglishOptions::default();

		assert_eq!(number("1", plain), "one");
		assert_eq!(number("12", plain), "twelve");
		assert_eq!(number("123", plain), "one hundred twenty-three");
		assert_eq!(
			number("1234", plain),
			"one thousand two hundred thirty-four"
		);
		assert_eq!(number("1000000", plain), "one million");
		assert_eq!(number("000", plain), "zero");
	}

	#[test]
	fn keeps_the_hundred_and_and_comma_options() {
		let and = EnglishOptions {
			hundred_and: true,
			commas: false,
			ordinal: false,
		};
		let commas = EnglishOptions {
			hundred_and: false,
			commas: true,
			ordinal: false,
		};

		assert_eq!(number("105", and), "one hundred and five");
		assert_eq!(
			number("1234", commas),
			"one thousand, two hundred thirty-four"
		);
	}

	#[test]
	fn writes_hundreds() {
		let plain = EnglishOptions {
			hundred_and: false,
			commas: false,
			ordinal: false,
		};
		let and = EnglishOptions {
			hundred_and: true,
			commas: false,
			ordinal: false,
		};

		assert_eq!(
			words(plain, |options, out| hundreds_word(*b"123", options, out)),
			"one hundred twenty-three"
		);
		assert_eq!(
			words(and, |options, out| hundreds_word(*b"105", options, out)),
			"one hundred and five"
		);
		assert_eq!(
			words(plain, |options, out| hundreds_word(*b"012", options, out)),
			"twelve"
		);
		assert_eq!(
			words(plain, |options, out| hundreds_word(*b"000", options, out)),
			"zero"
		);
	}

	#[test]
	fn writes_thousands() {
		let options = EnglishOptions {
			hundred_and: false,
			commas: false,
			ordinal: false,
		};

		assert_eq!(
			words(options, |options, out| thousands_word(
				*b"001", options, out
			)),
			"one thousand"
		);
	}

	#[test]
	fn writes_illions() {
		let options = EnglishOptions {
			hundred_and: false,
			commas: false,
			ordinal: false,
		};

		assert_eq!(
			words(options, |options, out| illions_word(
				*b"001",
				options,
				|out| out.write_str("million"),
				out
			)),
			"one million"
		);
	}
}
