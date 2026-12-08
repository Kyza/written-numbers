//! The wasm bridge for the written-numbers core.

use std::{collections::HashMap, string::String};

use serde::Deserialize;
use wasm_bindgen::prelude::*;

use written_numbers::{
	EnglishOptions, Language, Options, ToWordsError, write_words,
};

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
