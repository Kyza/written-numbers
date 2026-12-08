//! Proves the core conversion path allocates nothing.
//!
//! A counting global allocator wraps the system allocator. Only the thread
//! that opts in is counted, so the test harness and other tests running in
//! parallel cannot pollute the count.

use std::{
	alloc::{GlobalAlloc, Layout, System},
	cell::Cell,
	sync::atomic::{AtomicUsize, Ordering},
};

use written_numbers::{EnglishOptions, Options, write_words};

/// Counts allocations made by threads that opted in via [`COUNTING`].
struct CountingAllocator;

/// The number of allocations made since the last reset while counting.
static ALLOCATIONS: AtomicUsize = AtomicUsize::new(0);

thread_local! {
	/// Whether the current thread is counting its allocations.
	static COUNTING: Cell<bool> = const { Cell::new(false) };
}

/// Whether the calling thread is counting, false during thread teardown.
fn counting() -> bool {
	COUNTING.try_with(Cell::get).unwrap_or(false)
}

#[expect(
	unsafe_code,
	reason = "a global allocator must implement the unsafe GlobalAlloc trait"
)]
unsafe impl GlobalAlloc for CountingAllocator {
	unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
		if counting() {
			ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
		}
		unsafe { System.alloc(layout) }
	}

	unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
		unsafe { System.dealloc(pointer, layout) }
	}
}

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator;

/// One conversion case and the English options it runs with.
const CASES: &[(&str, EnglishOptions)] = &[
	(
		"1234",
		EnglishOptions {
			hundred_and: false,
			commas: false,
			ordinal: false,
		},
	),
	(
		"1000001",
		EnglishOptions {
			hundred_and: true,
			commas: false,
			ordinal: false,
		},
	),
	(
		"123456789012345678901234567890",
		EnglishOptions {
			hundred_and: false,
			commas: true,
			ordinal: false,
		},
	),
	(
		"-489.9094",
		EnglishOptions {
			hundred_and: false,
			commas: false,
			ordinal: false,
		},
	),
	(
		"999999999999999999999999.000001",
		EnglishOptions {
			hundred_and: true,
			commas: true,
			ordinal: true,
		},
	),
];

#[test]
fn writes_without_allocating() {
	// Large enough that no case can grow the buffer and allocate.
	let mut out = String::with_capacity(4096);

	COUNTING.with(|counting| counting.set(true));
	for &(number, english) in CASES {
		out.clear();
		let options = Options {
			english,
			..Options::default()
		};

		ALLOCATIONS.store(0, Ordering::Relaxed);
		write_words(number, &options, &mut out).expect("a written number");
		let allocations = ALLOCATIONS.load(Ordering::Relaxed);

		assert_eq!(allocations, 0, "{number} allocated");
		assert!(!out.is_empty(), "{number}");
	}

	// Proves the counter is live, so the loop above cannot pass vacuously.
	ALLOCATIONS.store(0, Ordering::Relaxed);
	drop(Vec::<u8>::with_capacity(1));
	assert_eq!(ALLOCATIONS.load(Ordering::Relaxed), 1, "the counter counts");

	COUNTING.with(|counting| counting.set(false));
}
