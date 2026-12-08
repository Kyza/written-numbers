//! Converts one number to words from the command line.

use clap::Parser;
use peak_alloc::PeakAlloc;
use rand::prelude::*;

use written_numbers::{
	EnglishOptions, Language, Options, ToWordsError, write_words,
};

#[derive(Parser, Debug)]
#[command(author, version, about, long_about = None)]
struct Args {
	#[arg(short, long, default_value_t = {"random".to_string()})]
	number: String,

	#[arg(short, long, default_value_t = {"en".to_string()})]
	language: String,

	#[arg(short = 'a', long, default_value_t = false)]
	hundred_and: bool,

	#[arg(short, long, default_value_t = true)]
	commas: bool,

	#[arg(short, long, default_value_t = false)]
	ordinal: bool,

	#[arg(short = 'm', long, default_value_t = 'a')]
	match_case: char,

	#[arg(long, default_value_t = false)]
	memory: bool,
}

#[global_allocator]
static PEAK_ALLOC: PeakAlloc = PeakAlloc;

/// Capitalizes the first character of `text`.
fn capitalize(text: &str) -> String {
	let mut chars = text.chars();
	match chars.next() {
		Some(first) => first.to_uppercase().chain(chars).collect(),
		None => String::new(),
	}
}

fn main() {
	let args = Args::parse();

	let mut number = args.number;

	if number == "random" {
		let mut rng = rand::thread_rng();
		number = rng.gen_range(1..999).to_string();
		let mut zero_count = rng.gen_range(2..999997);
		while zero_count > 0 {
			number.push_str("000");
			zero_count -= 1;
		}
	}

	let english = EnglishOptions {
		hundred_and: args.hundred_and,
		commas: args.commas,
		ordinal: args.ordinal,
	};
	let language = Language::from_code(&args.language);
	let options = Options {
		language: language.unwrap_or_default(),
		english,
	};

	let mut words = String::new();
	let result = write_words(&number, &options, &mut words);

	// Legacy validates the number before it looks up the language, so an
	// invalid number wins over an unknown language code.
	let result = match (language, result) {
		(None, Err(ToWordsError::NotANumber)) => {
			Err(ToWordsError::NotANumber)
		}
		(None, _) => Err(ToWordsError::UnimplementedLanguage),
		(Some(_), result) => result,
	};

	match result {
		Ok(()) => {
			if args.match_case.is_uppercase() {
				println!("{}", capitalize(&words));
			} else {
				println!("{words}");
			}
		}
		Err(err) => match err {
			ToWordsError::NotANumber => {
				println!("\"{number}\" is not a valid number.");
			}
			ToWordsError::UnimplementedLanguage => {
				println!(
					"The language \"{}\" hasn't been implemented yet.",
					args.language
				);
			}
			ToWordsError::BufferTooSmall => {
				println!("The output buffer was too small.");
			}
		},
	}

	if args.memory {
		let peak_mem = PEAK_ALLOC.peak_usage_as_mb();
		println!("Peak memory: {peak_mem} MB");
	}
}
