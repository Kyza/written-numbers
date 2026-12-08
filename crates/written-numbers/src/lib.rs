//! Converts numbers to words without allocating.
//!
//! The English path streams into a [`core::fmt::Write`] sink. The `legacy`
//! feature enables the std-backed implementation used by the wasm bridge.

#![no_std]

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
}

impl core::fmt::Display for ToWordsError {
	fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
		match self {
			Self::NotANumber => f.write_str("not a number"),
			Self::UnimplementedLanguage => {
				f.write_str("unimplemented language")
			}
		}
	}
}

impl core::error::Error for ToWordsError {}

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
	use super::{is_number, normalize};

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
}
