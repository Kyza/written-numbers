//! The wasm bridge for the written-numbers core.

use std::{collections::HashMap, string::String};

use serde::Deserialize;
use wasm_bindgen::prelude::*;
use zerocopy::{FromBytes, Immutable, KnownLayout};

use written_numbers::{
	EnglishOptions, Language, Options, ToWordsError, write_words,
	writer::SliceWriter,
};

/// The four-byte options header read by [`to_words_into`].
///
/// A flag byte is on when it is non-zero. Language `0` is English; any other
/// value is an unimplemented language.
#[derive(FromBytes, Immutable, KnownLayout)]
#[repr(C)]
struct OptionsHeader {
	hundred_and: u8,
	commas: u8,
	ordinal: u8,
	language: u8,
}

/// `to_words_into` could not fit the words in the output buffer.
const BUFFER_TOO_SMALL: i32 = -1;
/// `to_words_into` was given a number that does not parse.
const NOT_A_NUMBER: i32 = -2;
/// `to_words_into` was asked for a language the core does not implement.
const UNIMPLEMENTED_LANGUAGE: i32 = -3;
/// `to_words_into` was not given exactly an [`OptionsHeader`].
const BAD_OPTIONS: i32 = -4;
/// `to_words_into` wrote more bytes than an `i32` can report.
const OUTPUT_TOO_LONG: i32 = -5;

#[derive(Deserialize)]
struct ToWordsOptions {
	language: String,
}

type LanguageOptions = HashMap<String, String>;

/// Converts a number to words and returns either the words or an error name.
#[wasm_bindgen]
pub fn to_words(
	number: &str,
	options: JsValue,
	language_options: JsValue,
) -> JsValue {
	let options: ToWordsOptions =
		serde_wasm_bindgen::from_value(options).unwrap();
	let language_options: LanguageOptions =
		serde_wasm_bindgen::from_value(language_options).unwrap();

	let english = EnglishOptions {
		hundred_and: is_true(&language_options, "hundred_and"),
		commas: is_true(&language_options, "commas"),
		ordinal: is_true(&language_options, "ordinal"),
	};
	let language = Language::from_code(&options.language);
	let options = Options {
		language: language.unwrap_or_default(),
		english,
	};

	let mut words = String::new();
	let result = write_words(number, &options, &mut words);

	// Parity: the number is validated before the language is looked up,
	// so an unknown language only wins for a valid number.
	if language.is_none() {
		return match result {
			Err(ToWordsError::NotANumber) => JsValue::from_str("NotANumber"),
			_ => JsValue::from_str("UnimplementedLanguage"),
		};
	}

	match result {
		Ok(()) => JsValue::from_str(&words),
		Err(error) => JsValue::from_str(error_name(error)),
	}
}

/// Writes the words for `number` into `out` and returns the bytes written.
///
/// `options` must be exactly a four-byte [`OptionsHeader`]. Returns `-1` when
/// `out` is too small, `-2` for an invalid number, `-3` for an unimplemented
/// language, `-4` when `options` is not a header and `-5` when the words are
/// longer than an `i32` can report.
#[wasm_bindgen]
pub fn to_words_into(number: &str, options: &[u8], out: &mut [u8]) -> i32 {
	let Ok(header) = OptionsHeader::read_from_bytes(options) else {
		return BAD_OPTIONS;
	};
	let language = match header.language {
		0 => Language::English,
		_ => return UNIMPLEMENTED_LANGUAGE,
	};
	let options = Options {
		language,
		english: EnglishOptions {
			hundred_and: header.hundred_and != 0,
			commas: header.commas != 0,
			ordinal: header.ordinal != 0,
		},
	};

	let mut writer = SliceWriter::new(out);
	match write_words(number, &options, &mut writer) {
		Ok(()) => {
			i32::try_from(writer.written().len()).unwrap_or(OUTPUT_TOO_LONG)
		}
		Err(ToWordsError::BufferTooSmall) => BUFFER_TOO_SMALL,
		Err(ToWordsError::NotANumber) => NOT_A_NUMBER,
		Err(ToWordsError::UnimplementedLanguage) => UNIMPLEMENTED_LANGUAGE,
	}
}

/// Whether the language options set `key` to `"true"`.
fn is_true(options: &LanguageOptions, key: &str) -> bool {
	options.get(key).is_some_and(|value| value == "true")
}

/// The error name the JS wrapper expects for `error`.
fn error_name(error: ToWordsError) -> &'static str {
	match error {
		ToWordsError::NotANumber => "NotANumber",
		ToWordsError::UnimplementedLanguage => "UnimplementedLanguage",
		ToWordsError::BufferTooSmall => "BufferTooSmall",
	}
}

#[cfg(test)]
mod tests {
	use super::{
		BAD_OPTIONS, BUFFER_TOO_SMALL, NOT_A_NUMBER, UNIMPLEMENTED_LANGUAGE,
		to_words_into,
	};
	use written_numbers::{EnglishOptions, Options, write_words};

	fn header(
		hundred_and: u8,
		commas: u8,
		ordinal: u8,
		language: u8,
	) -> [u8; 4] {
		[hundred_and, commas, ordinal, language]
	}

	fn core_words(number: &str, english: EnglishOptions) -> String {
		let options = Options {
			english,
			..Options::default()
		};
		let mut out = String::new();
		write_words(number, &options, &mut out).expect("a written number");
		out
	}

	#[test]
	fn writes_the_same_words_as_the_core() {
		let cases = [
			("0", EnglishOptions::default()),
			("42", EnglishOptions::default()),
			("1234", EnglishOptions::default()),
			(
				"1234",
				EnglishOptions {
					hundred_and: true,
					..EnglishOptions::default()
				},
			),
			(
				"1234567",
				EnglishOptions {
					commas: true,
					..EnglishOptions::default()
				},
			),
			(
				"21",
				EnglishOptions {
					ordinal: true,
					..EnglishOptions::default()
				},
			),
			("1.5", EnglishOptions::default()),
		];

		for (number, english) in cases {
			let expected = core_words(number, english);
			let mut buffer = [0u8; 128];
			let written = to_words_into(
				number,
				&header(
					english.hundred_and.into(),
					english.commas.into(),
					english.ordinal.into(),
					0,
				),
				&mut buffer,
			);

			assert_eq!(written, expected.len() as i32, "{number}");
			assert_eq!(
				&buffer[..written as usize],
				expected.as_bytes(),
				"{number}"
			);
		}
	}

	#[test]
	fn reports_the_error_codes() {
		let english = header(0, 0, 0, 0);
		let mut buffer = [0u8; 64];

		assert_eq!(to_words_into("abc", &english, &mut buffer), NOT_A_NUMBER);
		assert_eq!(
			to_words_into("42", &header(0, 0, 0, 1), &mut buffer),
			UNIMPLEMENTED_LANGUAGE
		);
		assert_eq!(to_words_into("42", &[0, 0, 0], &mut buffer), BAD_OPTIONS);
		assert_eq!(
			to_words_into("42", &[0, 0, 0, 0, 0], &mut buffer),
			BAD_OPTIONS
		);
		assert_eq!(
			to_words_into("42", &english, &mut [0u8; 1]),
			BUFFER_TOO_SMALL
		);
	}
}
