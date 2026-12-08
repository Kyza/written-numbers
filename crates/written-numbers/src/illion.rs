//! Names for the illion scale in English.

use core::fmt;

/// The Latin roots for the ones position of an illion group, by digit.
const ONES_PARTS: [&str; 10] = [
	"", "un", "duo", "tre", "quattuor", "quin", "se", "septe", "octo", "nove",
];

/// The Latin roots for the tens position of an illion group, by digit.
const TENS_PARTS: [&str; 10] = [
	"",
	"dec",
	"vigint",
	"trigint",
	"quadragint",
	"quinquagint",
	"sexagint",
	"septuagint",
	"octogint",
	"nonagint",
];

/// The Latin roots for the hundreds position of an illion group, by digit.
const HUNDREDS_PARTS: [&str; 10] = [
	"",
	"centi",
	"ducenti",
	"trecenti",
	"quadringenti",
	"quingenti",
	"sescenti",
	"septingenti",
	"octingenti",
	"nongenti",
];

/// The short roots used when a group is a single ones digit, by digit.
///
/// These turn `1` into `mi` (million) and `2` into `bi` (billion).
const ONES_ILLIONS: [&str; 10] = [
	"", "mi", "bi", "tri", "quadri", "quinti", "sexti", "septi", "octi",
	"noni",
];

/// Iterates over the three-digit groups of an illion index, most significant
/// first.
///
/// The leading group is padded with zeros, so `1000` yields `001` then `000`.
struct IllionChunks {
	remaining: usize,
	divisor: usize,
}

impl IllionChunks {
	/// Splits `illion` into three-digit groups.
	fn new(illion: usize) -> Self {
		let mut divisor = 1;
		while divisor <= illion / 1000 {
			divisor *= 1000;
		}

		Self {
			remaining: illion,
			divisor,
		}
	}
}

impl Iterator for IllionChunks {
	type Item = [u8; 3];

	fn next(&mut self) -> Option<Self::Item> {
		if self.divisor == 0 {
			return None;
		}

		let value = self.remaining / self.divisor;
		self.remaining %= self.divisor;
		let group = [
			(value / 100) as u8,
			(value / 10 % 10) as u8,
			(value % 10) as u8,
		];
		self.divisor = if self.divisor == 1 {
			0
		} else {
			self.divisor / 1000
		};

		Some(group)
	}
}

/// Whether the group takes an `s` before `llion`.
///
/// Legacy pattern:
/// `(((["1" "3"-"5" "8"] "0") | ["2"-"5" "8"]) "3" $) |
///  (((["3"-"5"] "0") | ["2"-"5"]) "6" $)`
fn takes_s(hundreds: u8, tens: u8, ones: u8) -> bool {
	(ones == 3
		&& ((matches!(hundreds, 1 | 3 | 4 | 5 | 8) && tens == 0)
			|| matches!(tens, 2..=5 | 8)))
		|| (ones == 6
			&& ((matches!(hundreds, 3..=5) && tens == 0)
				|| matches!(tens, 2..=5)))
}

/// Whether the group takes an `x` before `llion`.
///
/// Legacy pattern: `((["1" "8"] "0") | "8") "6" $`
fn takes_x(hundreds: u8, tens: u8, ones: u8) -> bool {
	ones == 6 && ((matches!(hundreds, 1 | 8) && tens == 0) || tens == 8)
}

/// Whether the group takes an `m` before `llion`.
///
/// Legacy pattern: `("80" | ["2" "8"]) ["7" "9"] $`
fn takes_m(hundreds: u8, tens: u8, ones: u8) -> bool {
	matches!(ones, 7 | 9)
		&& ((hundreds == 8 && tens == 0) || matches!(tens, 2 | 8))
}

/// Whether the group takes an `n` before `llion`.
///
/// Legacy pattern: `((["1"-"7"] "0") | ("1" | ["3"-"7"])) ["7" "9"] $`
fn takes_n(hundreds: u8, tens: u8, ones: u8) -> bool {
	matches!(ones, 7 | 9)
		&& ((matches!(hundreds, 1..=7) && tens == 0)
			|| tens == 1
			|| matches!(tens, 3..=7))
}

/// Writes the combining letters that follow the ones root of a group.
fn write_combiner(
	[hundreds, tens, ones]: [u8; 3],
	out: &mut impl fmt::Write,
) -> fmt::Result {
	if takes_s(hundreds, tens, ones) {
		out.write_char('s')?;
	}
	if takes_x(hundreds, tens, ones) {
		out.write_char('x')?;
	}
	if takes_m(hundreds, tens, ones) {
		out.write_char('m')?;
	}
	if takes_n(hundreds, tens, ones) {
		out.write_char('n')?;
	}

	Ok(())
}

/// Writes the Latin root of one three-digit illion group.
fn write_illion_group(
	[hundreds, tens, ones]: [u8; 3],
	out: &mut impl fmt::Write,
) -> fmt::Result {
	if hundreds == 0 && tens == 0 && ones == 0 {
		return out.write_str("ni");
	}

	if hundreds == 0 && tens == 0 {
		return out.write_str(ONES_ILLIONS[ones as usize]);
	}

	if ones != 0 {
		out.write_str(ONES_PARTS[ones as usize])?;
		write_combiner([hundreds, tens, ones], out)?;
	}
	if tens != 0 {
		out.write_str(TENS_PARTS[tens as usize])?;
		out.write_char(match tens {
			// Deci and viginti always end in `i`.
			1 | 2 => 'i',
			_ if hundreds != 0 => 'a',
			_ => 'i',
		})?;
	}
	if hundreds != 0 {
		out.write_str(HUNDREDS_PARTS[hundreds as usize])?;
	}

	Ok(())
}

/// Writes the English name for an illion index.
///
/// Million is `1`, billion is `2`, and so on.
pub fn write_illion_name(
	illion: usize,
	out: &mut impl fmt::Write,
) -> fmt::Result {
	let mut first = true;
	for group in IllionChunks::new(illion) {
		if !first {
			out.write_str("lli")?;
		}
		write_illion_group(group, out)?;
		first = false;
	}

	out.write_str("llion")
}

#[cfg(test)]
mod tests {
	use std::string::String;

	use super::write_illion_name;

	fn name(illion: usize) -> String {
		let mut out = String::new();
		write_illion_name(illion, &mut out).unwrap();
		out
	}

	#[test]
	fn names_the_small_illions() {
		assert_eq!(name(1), "million");
		assert_eq!(name(2), "billion");
		assert_eq!(name(9), "nonillion");
		assert_eq!(name(10), "decillion");
		assert_eq!(name(100), "centillion");
		assert_eq!(name(1000), "millinillion");
	}

	#[test]
	fn matches_the_legacy_illion_names() {
		let fixture = std::fs::read_to_string(concat!(
			env!("CARGO_MANIFEST_DIR"),
			"/tests/fixtures/legacy.tsv"
		))
		.expect("the legacy fixture is readable");

		let mut checked = 0;
		for line in fixture.lines() {
			let mut columns = line.split('\t');
			let (Some(number), Some("en"), Some(expected)) =
				(columns.next(), columns.next(), columns.next())
			else {
				continue;
			};
			let Some(index) = number.strip_prefix("illion:") else {
				continue;
			};
			let index: usize = index.parse().expect("an illion index");
			// `illion:1` is a thousand; the first illion is a million.
			if index < 2 {
				continue;
			}

			assert_eq!(
				name(index - 1),
				expected.strip_prefix("one ").expect("an illion name"),
				"illion:{index}"
			);
			checked += 1;
		}

		assert_eq!(checked, 9999);
	}
}
