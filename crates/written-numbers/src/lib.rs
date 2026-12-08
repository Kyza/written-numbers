//! Converts numbers to words without allocating.
//!
//! The English path streams into a [`core::fmt::Write`] sink. The `legacy`
//! feature enables the std-backed implementation used by the wasm bridge.

#![no_std]

use core::fmt::{self, Write};

// The legacy English and Latin modules still use std collections and regex.
// They are gated behind `legacy` until the no_std rewrite replaces them.
#[cfg(any(test, feature = "legacy"))]
extern crate std;

#[cfg(feature = "legacy")]
use serde::{Deserialize, Serialize};

#[cfg(feature = "legacy")]
use std::{
	collections::HashMap,
	string::{String, ToString},
};

pub mod digits;
#[cfg(feature = "legacy")]
pub mod english;
pub mod illion;
#[cfg(feature = "legacy")]
pub mod latin;
pub mod ordinal;
#[cfg(feature = "legacy")]
pub mod util;
pub mod writer;

/// A language supported by the core.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Language {
	/// English words.
	English,
}

impl Language {
	/// Looks up a language by its two-letter code.
	///
	/// Returns `None` for codes the core does not implement.
	pub fn from_code(code: &str) -> Option<Self> {
		match code {
			"en" => Some(Self::English),
			_ => None,
		}
	}
}

#[cfg(feature = "legacy")]
pub type LanguageOptions = HashMap<String, String>;
#[cfg(feature = "legacy")]
pub type ToWordsReturn = Result<String, ToWordsError>;
#[cfg(feature = "legacy")]
pub type LanguagesMap =
	HashMap<String, fn(&str, &LanguageOptions) -> ToWordsReturn>;

/// Options for English output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct EnglishOptions {
	/// Whether to say `and` between hundreds and the rest of a group.
	pub hundred_and: bool,
	/// Whether to separate groups with commas.
	pub commas: bool,
	/// Whether to write the last word as an ordinal.
	pub ordinal: bool,
}

/// A validated number split into its sign, whole digits and fraction digits.
///
/// Leading zeros are stripped from the whole part (an all-zero whole part
/// becomes `"0"`) and trailing zeros from the fraction, so `"000.500"`
/// normalizes to a whole part of `"0"` and a fraction of `"5"`. An absent or
/// all-zero fraction is empty.
struct Normalized<'a> {
	negative: bool,
	whole: &'a str,
	fraction: &'a str,
}

/// Whether `number` matches `-?((digits\.?)|(\.digits)|(digits\.digits))`.
fn is_number(number: &str) -> bool {
	let bytes = number.strip_prefix('-').unwrap_or(number).as_bytes();

	let Some((&first, rest)) = bytes.split_first() else {
		return false;
	};

	if first == b'.' {
		return !rest.is_empty() && rest.iter().all(u8::is_ascii_digit);
	}
	if !first.is_ascii_digit() {
		return false;
	}

	let mut dot_seen = false;
	for &byte in rest {
		match byte {
			b'0'..=b'9' => {}
			b'.' if !dot_seen => dot_seen = true,
			_ => return false,
		}
	}

	true
}

/// Validates and normalizes `number`, returning `None` when it is not one.
fn normalize(number: &str) -> Option<Normalized<'_>> {
	if !is_number(number) {
		return None;
	}

	let (negative, unsigned) = match number.strip_prefix('-') {
		Some(unsigned) => (true, unsigned),
		None => (false, number),
	};
	let (whole, fraction) =
		unsigned.split_once('.').unwrap_or((unsigned, ""));
	let whole = match whole.trim_start_matches('0') {
		"" => "0",
		whole => whole,
	};

	Some(Normalized {
		negative,
		whole,
		fraction: fraction.trim_end_matches('0'),
	})
}

#[cfg(feature = "legacy")]
#[derive(Serialize, Deserialize)]
pub struct ToWordsOptions {
	pub language: String,
}

/// An error from converting a number to words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "legacy", derive(Serialize, Deserialize))]
pub enum ToWordsError {
	/// The input is not a valid number.
	NotANumber,
	/// The requested language has no implementation.
	UnimplementedLanguage,
	/// The output sink cannot hold the words.
	BufferTooSmall,
}

impl core::fmt::Display for ToWordsError {
	fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
		match self {
			Self::NotANumber => f.write_str("not a number"),
			Self::UnimplementedLanguage => {
				f.write_str("unimplemented language")
			}
			Self::BufferTooSmall => f.write_str("buffer too small"),
		}
	}
}

impl core::error::Error for ToWordsError {}

/// Maps a sink failure to the only error the streaming path reports for it.
fn buffer_too_small(_: fmt::Error) -> ToWordsError {
	ToWordsError::BufferTooSmall
}

/// Writes the English words for `number` into `out`.
///
/// # Errors
///
/// Returns [`ToWordsError::NotANumber`] when `number` is not a number and
/// [`ToWordsError::BufferTooSmall`] when `out` cannot hold the words.
pub fn write_words(
	number: &str,
	options: &EnglishOptions,
	out: &mut impl fmt::Write,
) -> Result<(), ToWordsError> {
	let normalized = normalize(number).ok_or(ToWordsError::NotANumber)?;

	// Legacy converts a normalized zero before it looks at the ordinal
	// option, so `0` with `ordinal` stays `zero` instead of `zeroth`.
	if normalized.whole == "0" && normalized.fraction.is_empty() {
		if normalized.negative {
			out.write_str("negative ").map_err(buffer_too_small)?;
		}
		return out.write_str("zero").map_err(buffer_too_small);
	}

	if normalized.negative {
		out.write_str("negative ").map_err(buffer_too_small)?;
	}

	if options.ordinal {
		let mut ordinal = ordinal::OrdinalWriter::new(&mut *out);
		write_whole(normalized.whole, options, &mut ordinal)?;
		ordinal.finish().map_err(buffer_too_small)?;
	} else {
		write_whole(normalized.whole, options, out)?;
	}

	if !normalized.fraction.is_empty() {
		out.write_str(" point ").map_err(buffer_too_small)?;

		let fraction_options = EnglishOptions {
			ordinal: false,
			..*options
		};
		write_words(normalized.fraction, &fraction_options, out)?;

		out.write_char(' ').map_err(buffer_too_small)?;
		write_decimal_place(normalized.fraction.len(), out)
			.map_err(buffer_too_small)?;
	}

	Ok(())
}

/// Writes the whole part of a number as English words.
fn write_whole(
	whole: &str,
	options: &EnglishOptions,
	out: &mut impl fmt::Write,
) -> Result<(), ToWordsError> {
	digits::write_groups(
		whole,
		options,
		|illion, out| illion::write_illion_name(illion, out),
		out,
	)
	.map_err(buffer_too_small)
}

/// Writes the ordinal name of the decimal place for `digits` fraction digits.
///
/// Legacy forms `10^digits`, converts it and strips a leading `one `, so the
/// leading word is written already stripped here.
fn write_decimal_place(
	digits: usize,
	out: &mut impl fmt::Write,
) -> fmt::Result {
	let group = digits / 3;
	let mut ordinal = ordinal::OrdinalWriter::new(out);

	match digits % 3 {
		0 => write_scale(group, &mut ordinal)?,
		1 => {
			ordinal.write_str("ten")?;
			if group > 0 {
				ordinal.write_char(' ')?;
				write_scale(group, &mut ordinal)?;
			}
		}
		_ => {
			ordinal.write_str("hundred")?;
			if group > 0 {
				ordinal.write_char(' ')?;
				write_scale(group, &mut ordinal)?;
			}
		}
	}

	ordinal.finish()
}

/// Writes the scale word for a three-digit group index.
///
/// A group index of `1` is thousands; `2` and up are illions, where million
/// is index `2`.
fn write_scale(group: usize, out: &mut impl fmt::Write) -> fmt::Result {
	match group {
		1 => out.write_str("thousand"),
		_ => illion::write_illion_name(group - 1, out),
	}
}

#[cfg(feature = "legacy")]
fn add_default_languages(languages: &mut LanguagesMap) {
	if !languages.contains_key("en") {
		languages.insert("en".to_string(), english::to_words);
	}
	if !languages.contains_key("la") {
		languages.insert("la".to_string(), latin::to_words);
	}
}

#[cfg(feature = "legacy")]
pub fn to_words(
	number: &str,
	options: &ToWordsOptions,
	language_options: &LanguageOptions,
	languages: &mut LanguagesMap,
) -> Result<String, ToWordsError> {
	let Some(normalized) = normalize(number) else {
		return Err(ToWordsError::NotANumber);
	};

	add_default_languages(languages);

	let mut parsed_number = String::new();
	if normalized.negative {
		parsed_number.push('-');
	}
	parsed_number.push_str(normalized.whole);
	if !normalized.fraction.is_empty() {
		parsed_number.push('.');
		parsed_number.push_str(normalized.fraction);
	}

	match languages.get(&options.language) {
		Some(language) => (language)(&parsed_number, language_options),
		None => Err(ToWordsError::UnimplementedLanguage),
	}
}

#[cfg(test)]
mod tests {
	use std::string::String;

	use super::{EnglishOptions, is_number, normalize, write_words};

	fn words(number: &str, options: EnglishOptions) -> String {
		let mut out = String::new();
		write_words(number, &options, &mut out).expect("a written number");
		out
	}

	fn ordinal(number: &str) -> String {
		words(
			number,
			EnglishOptions {
				ordinal: true,
				..EnglishOptions::default()
			},
		)
	}

	fn parts(number: &str) -> (bool, &str, &str) {
		let normalized = normalize(number).expect("valid number");
		(normalized.negative, normalized.whole, normalized.fraction)
	}

	#[test]
	fn accepts_the_number_grammar() {
		for number in ["0", "12", "1.", ".1", "1.2", "-0", "-.5", "00012"] {
			assert!(is_number(number), "{number}");
		}
	}

	#[test]
	fn rejects_everything_else() {
		for number in ["-", "", " 1", "1..2", "--1", ".", "1.2.3", "1a"] {
			assert!(!is_number(number), "{number}");
		}
	}

	#[test]
	fn strips_leading_zeros() {
		assert_eq!(parts("00012"), (false, "12", ""));
		assert_eq!(parts("000.5"), (false, "0", "5"));
		assert_eq!(parts("0"), (false, "0", ""));
	}

	#[test]
	fn trims_trailing_fractional_zeros() {
		assert_eq!(parts("0.000"), (false, "0", ""));
		assert_eq!(parts("1.20"), (false, "1", "2"));
		assert_eq!(parts("1.01"), (false, "1", "01"));
	}

	#[test]
	fn keeps_the_sign_and_dot_quirks() {
		assert_eq!(parts("-0"), (true, "0", ""));
		assert_eq!(parts("-.5"), (true, "0", "5"));
		assert_eq!(parts("1."), (false, "1", ""));
		assert_eq!(parts(".1"), (false, "0", "1"));
	}

	#[test]
	fn rejects_invalid_numbers() {
		for number in ["-", "", " 1", "1..2", "--1"] {
			assert!(normalize(number).is_none(), "{number}");
		}
	}

	#[test]
	fn writes_whole_numbers() {
		let plain = EnglishOptions::default();

		assert_eq!(words("0", plain), "zero");
		assert_eq!(words("-0", plain), "negative zero");
		assert_eq!(
			words("1234", plain),
			"one thousand two hundred thirty-four"
		);
		assert_eq!(words("1000000", plain), "one million");
	}

	#[test]
	fn writes_decimals_with_the_place_ordinal() {
		let plain = EnglishOptions::default();

		assert_eq!(words("1.5", plain), "one point five tenth");
		assert_eq!(words("0.25", plain), "zero point twenty-five hundredth");
		assert_eq!(words("1.005", plain), "one point five thousandth");
		assert_eq!(
			words("489.9094", plain),
			"four hundred eighty-nine point nine thousand ninety-four ten thousandth"
		);
		assert_eq!(words("1.10", plain), "one point one tenth");
		assert_eq!(words("1.", plain), "one");
	}

	#[test]
	fn ordinals_change_only_the_final_word() {
		assert_eq!(ordinal("1"), "first");
		assert_eq!(ordinal("12"), "twelfth");
		assert_eq!(ordinal("21"), "twenty-first");
		assert_eq!(ordinal("100"), "one hundredth");
		assert_eq!(ordinal("112"), "one hundred twelfth");
		assert_eq!(ordinal("1000"), "one thousandth");
		assert_eq!(ordinal("1.5"), "first point five tenth");
	}

	#[test]
	fn keeps_the_legacy_zero_quirk() {
		// Legacy returns before it applies the ordinal option to a zero.
		assert_eq!(ordinal("0"), "zero");
		assert_eq!(ordinal("-0"), "negative zero");
		assert_eq!(ordinal("0.25"), "zeroth point twenty-five hundredth");
	}

	#[test]
	fn matches_the_legacy_fixture_for_ordinals_and_decimals() {
		let fixture = std::fs::read_to_string(concat!(
			env!("CARGO_MANIFEST_DIR"),
			"/tests/fixtures/legacy.tsv"
		))
		.expect("the legacy fixture is readable");

		let mut checked = 0;
		for line in fixture.lines() {
			let mut columns = line.split('\t');
			let (Some(number), Some(flags), Some(expected)) =
				(columns.next(), columns.next(), columns.next())
			else {
				continue;
			};
			if !flags.starts_with("en") || number.starts_with("illion:") {
				continue;
			}
			if expected.starts_with('!') {
				continue;
			}

			let ordinal = flags.contains("+ord");
			if !ordinal && !number.contains('.') {
				continue;
			}
			// The legacy teens table misspells nineteen; the rewrite fixes it.
			if expected.contains("nintee") {
				continue;
			}

			let options = EnglishOptions {
				hundred_and: flags.contains("+and"),
				commas: flags.contains("+commas"),
				ordinal,
			};
			assert_eq!(words(number, options), expected, "{number} {flags}");
			checked += 1;
		}

		assert_eq!(checked, 12139, "every selected fixture row was checked");
	}
}
