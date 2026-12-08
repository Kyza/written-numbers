//! English ordinal suffixes.

use core::fmt;

/// The most bytes [`OrdinalWriter`] keeps from the final word.
///
/// Only the end of the last word matters, so a longer word is written out
/// early and its last bytes stay buffered.
const TAIL_CAPACITY: usize = 256;

/// The suffixes that become a different ordinal word.
///
/// The order matches the legacy checks, where the first match wins.
const REPLACEMENTS: [(&str, &str); 7] = [
	("one", "first"),
	("two", "second"),
	("three", "third"),
	("five", "fifth"),
	("eight", "eighth"),
	("nine", "ninth"),
	("twelve", "twelfth"),
];

/// Writes the ordinal form of `word`.
///
/// The stem before the matched suffix is kept, so `twenty-one` becomes
/// `twenty-first` and `three` becomes `third`.
fn write_ordinal_word(word: &str, out: &mut impl fmt::Write) -> fmt::Result {
	for (suffix, replacement) in REPLACEMENTS {
		if let Some(stem) = word.strip_suffix(suffix) {
			out.write_str(stem)?;
			return out.write_str(replacement);
		}
	}

	if let Some(stem) = word.strip_suffix('y') {
		out.write_str(stem)?;
		return out.write_str("ieth");
	}

	out.write_str(word)?;
	out.write_str("th")
}

/// Writes words while buffering the last one, then turns it ordinal.
///
/// Only the final word changes: the legacy suffix rules match the end of the
/// string and never span a space. Every word before the last is written as
/// soon as it is complete.
pub(crate) struct OrdinalWriter<W> {
	out: W,
	tail: [u8; TAIL_CAPACITY],
	tail_len: usize,
}

impl<W: fmt::Write> OrdinalWriter<W> {
	/// Creates a writer that turns the last word written to `out` ordinal.
	pub(crate) fn new(out: W) -> Self {
		Self {
			out,
			tail: [0; TAIL_CAPACITY],
			tail_len: 0,
		}
	}

	/// Writes the buffered final word as an ordinal.
	pub(crate) fn finish(self) -> fmt::Result {
		let Self {
			mut out,
			tail,
			tail_len,
		} = self;
		let word = core::str::from_utf8(&tail[..tail_len])
			.expect("OrdinalWriter only buffers UTF-8");
		write_ordinal_word(word, &mut out)
	}

	/// Writes the buffered word unchanged and starts a new one.
	fn flush_word(&mut self) -> fmt::Result {
		let Self {
			out,
			tail,
			tail_len,
		} = self;
		let word = core::str::from_utf8(&tail[..*tail_len])
			.expect("OrdinalWriter only buffers UTF-8");
		out.write_str(word)?;
		*tail_len = 0;
		Ok(())
	}

	/// Appends `text` to the buffered word, keeping only its last bytes.
	fn append(&mut self, text: &str) -> fmt::Result {
		if self.tail_len + text.len() > TAIL_CAPACITY {
			self.flush_word()?;
		}

		if text.len() > TAIL_CAPACITY {
			// Keep the end of the text: the ordinal suffix lives there.
			let mut start = text.len() - TAIL_CAPACITY;
			while !text.is_char_boundary(start) {
				start += 1;
			}
			self.out.write_str(&text[..start])?;

			let kept = &text[start..];
			self.tail[..kept.len()].copy_from_slice(kept.as_bytes());
			self.tail_len = kept.len();
			return Ok(());
		}

		self.tail[self.tail_len..self.tail_len + text.len()]
			.copy_from_slice(text.as_bytes());
		self.tail_len += text.len();

		Ok(())
	}
}

impl<W: fmt::Write> fmt::Write for OrdinalWriter<W> {
	fn write_str(&mut self, text: &str) -> fmt::Result {
		let mut rest = text;
		while let Some(space) = rest.find(' ') {
			self.append(&rest[..space])?;
			self.flush_word()?;
			self.out.write_char(' ')?;
			rest = &rest[space + 1..];
		}

		self.append(rest)
	}
}

#[cfg(test)]
mod tests {
	use std::{format, string::String};

	use core::fmt::Write;

	use super::OrdinalWriter;

	fn ordinal(words: &str) -> String {
		let mut out = String::new();
		let mut writer = OrdinalWriter::new(&mut out);
		writer.write_str(words).unwrap();
		writer.finish().unwrap();
		out
	}

	#[test]
	fn replaces_the_special_suffixes() {
		assert_eq!(ordinal("one"), "first");
		assert_eq!(ordinal("two"), "second");
		assert_eq!(ordinal("three"), "third");
		assert_eq!(ordinal("five"), "fifth");
		assert_eq!(ordinal("eight"), "eighth");
		assert_eq!(ordinal("nine"), "ninth");
		assert_eq!(ordinal("twelve"), "twelfth");
	}

	#[test]
	fn handles_tens_and_the_default_suffix() {
		assert_eq!(ordinal("twenty"), "twentieth");
		assert_eq!(ordinal("forty"), "fortieth");
		assert_eq!(ordinal("zero"), "zeroth");
		assert_eq!(ordinal("hundred"), "hundredth");
	}

	#[test]
	fn changes_only_the_final_word() {
		assert_eq!(
			ordinal("one hundred twenty-one"),
			"one hundred twenty-first"
		);
		assert_eq!(ordinal("one thousand"), "one thousandth");
		assert_eq!(
			ordinal("one thousand, two hundred thirty-four"),
			"one thousand, two hundred thirty-fourth"
		);
		assert_eq!(ordinal("negative zero"), "negative zeroth");
	}

	#[test]
	fn keeps_the_end_of_a_long_word() {
		let words = format!("{}twelve", "a".repeat(300));
		let expected = format!("{}twelfth", "a".repeat(300));

		assert_eq!(ordinal(&words), expected);
	}
}
