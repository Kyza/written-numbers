//! A fixed-buffer sink for streamed words.

use core::fmt;

/// Writes UTF-8 text into a caller-provided byte slice.
///
/// The writer tracks how many bytes have been written. A write that does not
/// fit in the remaining space fails without writing anything.
pub struct SliceWriter<'a> {
	buffer: &'a mut [u8],
	len: usize,
}

impl<'a> SliceWriter<'a> {
	/// Creates an empty writer over `buffer`.
	pub fn new(buffer: &'a mut [u8]) -> Self {
		Self { buffer, len: 0 }
	}

	/// Returns the text written so far.
	pub fn written(&self) -> &str {
		core::str::from_utf8(&self.buffer[..self.len])
			.expect("SliceWriter only accepts UTF-8")
	}
}

impl fmt::Write for SliceWriter<'_> {
	fn write_str(&mut self, text: &str) -> fmt::Result {
		let bytes = text.as_bytes();
		let end = self.len.checked_add(bytes.len()).ok_or(fmt::Error)?;
		let destination =
			self.buffer.get_mut(self.len..end).ok_or(fmt::Error)?;

		destination.copy_from_slice(bytes);
		self.len = end;

		Ok(())
	}
}

#[cfg(test)]
mod tests {
	use super::SliceWriter;
	use core::fmt::Write;

	#[test]
	fn writes_into_a_larger_buffer() {
		let mut buffer = [0u8; 16];
		let mut writer = SliceWriter::new(&mut buffer);

		write!(writer, "one hundred").unwrap();

		assert_eq!(writer.written(), "one hundred");
	}

	#[test]
	fn writes_when_the_buffer_fits_exactly() {
		let mut buffer = [0u8; 11];
		let mut writer = SliceWriter::new(&mut buffer);

		write!(writer, "eleven").unwrap();

		assert_eq!(writer.written(), "eleven");
	}

	#[test]
	fn rejects_a_write_that_does_not_fit() {
		let mut buffer = [0u8; 5];
		let mut writer = SliceWriter::new(&mut buffer);

		writer.write_str("four").unwrap();
		assert!(writer.write_str("teen").is_err());

		assert_eq!(writer.written(), "four");
	}

	#[test]
	fn preserves_utf8_output() {
		let mut buffer = [0u8; 32];
		let mut writer = SliceWriter::new(&mut buffer);

		write!(writer, "café").unwrap();

		assert_eq!(writer.written(), "café");
	}
}
