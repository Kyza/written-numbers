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
use pomsky_macro::pomsky;
#[cfg(feature = "legacy")]
use serde::{Deserialize, Serialize};

#[cfg(feature = "legacy")]
use std::{
	collections::HashMap,
	format,
	string::{String, ToString},
};

#[cfg(feature = "legacy")]
use lazy_static::lazy_static;
#[cfg(feature = "legacy")]
use regex::Regex;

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

#[cfg(feature = "legacy")]
lazy_static! {
	static ref IS_NUMBER_REGEX: Regex = Regex::new(
		pomsky! { ^ "-"? (([d]+ "."?) | ("." [d]+) | ([d]+ "." [d]+)) $ }
	)
	.unwrap();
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
	if !IS_NUMBER_REGEX.is_match(number) {
		return Err(ToWordsError::NotANumber);
	}

	add_default_languages(languages);

	let mut parsed_number = number
		.trim_start_matches('-')
		.trim_start_matches('0')
		.to_string();
	if parsed_number.starts_with('.') {
		parsed_number = format!("0{}", parsed_number);
	}
	if parsed_number.len() == 0 {
		parsed_number = "0".to_string();
	}
	if number.starts_with('-') {
		parsed_number = format!("-{}", parsed_number);
	}
	if parsed_number.contains('.') {
		parsed_number = parsed_number.trim_end_matches('0').to_string();
		if parsed_number.ends_with('.') {
			parsed_number.pop();
		}
	}

	match languages.get(&options.language) {
		Some(language) => (language)(&parsed_number, language_options),
		None => Err(ToWordsError::UnimplementedLanguage),
	}
}
