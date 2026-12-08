//! Enforces parity between the rewrite and the frozen 0.1.3 fixture.
//!
//! Every row of `legacy.tsv` is converted through the current API. A row that
//! differs from the legacy output must be listed in `known-differences.tsv`,
//! and every listed row must still differ.

use std::collections::BTreeMap;

use written_numbers::{
	EnglishOptions, Language, Options, ToWordsError, write_words,
};

/// One reviewed difference from the legacy output.
///
/// The fixture repeats a few rows, so one listed row can be seen more than
/// once; `seen` only records that it appeared at all.
struct KnownDifference {
	reason: String,
	seen: bool,
}

/// The result of converting one fixture row, rendered like the fixture.
enum Outcome {
	Words(String),
	Error(ToWordsError),
}

impl Outcome {
	/// Renders the outcome as the fixture does: words or `!VariantName`.
	fn label(&self) -> String {
		match self {
			Self::Words(words) => words.clone(),
			Self::Error(error) => {
				let name = match error {
					ToWordsError::NotANumber => "NotANumber",
					ToWordsError::UnimplementedLanguage => {
						"UnimplementedLanguage"
					}
					ToWordsError::BufferTooSmall => "BufferTooSmall",
				};
				format!("!{name}")
			}
		}
	}
}

/// Reads the frozen fixture.
fn read_fixture() -> String {
	std::fs::read_to_string(concat!(
		env!("CARGO_MANIFEST_DIR"),
		"/tests/fixtures/legacy.tsv"
	))
	.expect("the legacy fixture is readable")
}

/// The exact fields that identify a reviewed difference.
type DifferenceKey = (String, String, String, String);

/// Reads the reviewed allow-list, keyed by the complete differing row.
fn read_known_differences() -> BTreeMap<DifferenceKey, KnownDifference> {
	let source = std::fs::read_to_string(concat!(
		env!("CARGO_MANIFEST_DIR"),
		"/tests/fixtures/known-differences.tsv"
	))
	.expect("the known-differences fixture is readable");

	let mut known: BTreeMap<DifferenceKey, KnownDifference> = BTreeMap::new();
	for (index, line) in source.lines().enumerate() {
		if line.is_empty()
			|| line.starts_with('#')
			|| line.starts_with("number\t")
		{
			continue;
		}

		let mut columns = line.split('\t');
		let (
			Some(number),
			Some(flags),
			Some(legacy),
			Some(new),
			Some(reason),
		) = (
			columns.next(),
			columns.next(),
			columns.next(),
			columns.next(),
			columns.next(),
		)
		else {
			panic!(
				"known-differences.tsv:{}: expected five columns",
				index + 1
			);
		};
		assert!(
			columns.next().is_none(),
			"known-differences.tsv:{}: extra columns",
			index + 1
		);

		let key = (
			number.to_owned(),
			flags.to_owned(),
			legacy.to_owned(),
			new.to_owned(),
		);
		known.entry(key).or_insert_with(|| KnownDifference {
			reason: reason.to_owned(),
			seen: false,
		});
	}

	known
}

/// Expands an `illion:<i>` token into `1` followed by `i * 3` zeros.
fn expand(number: &str) -> String {
	let Some(index) = number.strip_prefix("illion:") else {
		return number.to_owned();
	};
	let index: usize = index.parse().expect("an illion index");

	let mut expanded = String::with_capacity(1 + index * 3);
	expanded.push('1');
	expanded.extend(std::iter::repeat_n('0', index * 3));
	expanded
}

/// Converts one fixture row with the options its flags encode.
fn convert(number: &str, flags: &str) -> Outcome {
	let (code, english) = if flags == "la" {
		("la", EnglishOptions::default())
	} else {
		(
			"en",
			EnglishOptions {
				hundred_and: flags.contains("+and"),
				commas: flags.contains("+commas"),
				ordinal: flags.contains("+ord"),
			},
		)
	};

	// The caller maps an unknown code to the language error; the fixture
	// records Latin that way now that the language is gone.
	let Some(language) = Language::from_code(code) else {
		return Outcome::Error(ToWordsError::UnimplementedLanguage);
	};

	let options = Options { language, english };
	let mut out = String::new();
	match write_words(number, &options, &mut out) {
		Ok(()) => Outcome::Words(out),
		Err(error) => Outcome::Error(error),
	}
}

#[test]
fn matches_the_legacy_fixture() {
	let fixture = read_fixture();
	let mut known = read_known_differences();

	let mut cases = 0;
	let mut matched = 0;
	let mut known_differences = 0;
	let mut failures = Vec::new();

	for (index, line) in fixture.lines().enumerate() {
		if line.is_empty() {
			continue;
		}

		let mut columns = line.split('\t');
		let (Some(number), Some(flags), Some(legacy)) =
			(columns.next(), columns.next(), columns.next())
		else {
			failures.push(format!("legacy.tsv:{}: malformed row", index + 1));
			continue;
		};
		if columns.next().is_some() {
			failures.push(format!("legacy.tsv:{}: extra columns", index + 1));
			continue;
		}
		cases += 1;

		let new = convert(&expand(number), flags).label();
		if new == legacy {
			matched += 1;
			continue;
		}

		let key = (
			number.to_owned(),
			flags.to_owned(),
			legacy.to_owned(),
			new.to_owned(),
		);
		match known.get_mut(&key) {
			None => failures.push(format!(
				"unlisted difference: {number}\t{flags}\t{legacy}\t{new}"
			)),
			Some(difference) => {
				difference.seen = true;
				known_differences += 1;
			}
		}
	}

	for ((number, flags, legacy, new), difference) in known {
		if difference.seen {
			continue;
		}
		failures.push(format!(
			"known difference no longer differs: {number}\t{flags}\t\
			 {legacy}\t{new}\t{}",
			difference.reason
		));
	}

	println!(
		"cases: {cases}, matched: {matched}, known differences: \
		 {known_differences}, failures: {}",
		failures.len()
	);
	assert!(failures.is_empty(), "{}", failures.join("\n"));
}
