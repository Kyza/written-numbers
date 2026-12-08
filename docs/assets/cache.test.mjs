// Tests for the bounded conversion cache. Run with `node --test`.
import assert from "node:assert/strict";
import test from "node:test";

import { cacheKey, LruCache } from "./cache.js";

function value(words, decimal = "1") {
	return { words, decimal, digits: 1 };
}

test("hit and miss accounting", () => {
	const cache = new LruCache();
	assert.equal(cache.get("a"), undefined);
	cache.set("a", value("one"));
	assert.equal(cache.get("a").words, "one");

	assert.deepEqual(cache.stats(), {
		hits: 1,
		misses: 1,
		entries: 1,
		chars: "a".length + "one".length + "1".length,
	});
});

test("the least recently used entry is evicted first", () => {
	const cache = new LruCache({ maxEntries: 2 });
	cache.set("a", value("one"));
	cache.set("b", value("two"));

	// Touching "a" makes "b" the least recently used entry.
	assert.equal(cache.get("a").words, "one");
	cache.set("c", value("three"));

	assert.equal(cache.get("b"), undefined);
	assert.equal(cache.get("a").words, "one");
	assert.equal(cache.get("c").words, "three");
});

test("the entry-count limit evicts old entries", () => {
	const cache = new LruCache({ maxEntries: 2 });
	for (const key of ["a", "b", "c", "d"]) cache.set(key, value(key));

	assert.equal(cache.stats().entries, 2);
	assert.equal(cache.get("a"), undefined);
	assert.equal(cache.get("b"), undefined);
	assert.equal(cache.get("c").words, "c");
	assert.equal(cache.get("d").words, "d");
});

test("the character budget evicts old entries", () => {
	// Each entry accounts for 1 key char + 4 word chars + 1 decimal char.
	const cache = new LruCache({ maxChars: 10 });
	cache.set("a", value("1234", "5"));
	cache.set("b", value("6789", "0"));

	assert.deepEqual(cache.stats(), {
		hits: 0,
		misses: 0,
		entries: 1,
		chars: 6,
	});
	assert.equal(cache.get("a"), undefined);
	assert.equal(cache.get("b").words, "6789");
});

test("an oversized entry is not stored", () => {
	const cache = new LruCache({ maxChars: 5 });
	const oversized = value("12345");

	assert.equal(cache.set("k", oversized), oversized);
	assert.equal(cache.get("k"), undefined);
	assert.deepEqual(cache.stats(), {
		hits: 0,
		misses: 1,
		entries: 0,
		chars: 0,
	});
});

test("updating a key replaces its accounted characters", () => {
	const cache = new LruCache();
	cache.set("k", value("one"));
	cache.set("k", value("twenty"));

	assert.equal(cache.stats().entries, 1);
	assert.equal(cache.stats().chars, "k".length + "twenty".length + 1);
	assert.equal(cache.get("k").words, "twenty");
});

test("a single header byte changes the key", () => {
	const base = [0, 0, 0, 0];
	assert.equal(cacheKey("1234", base), cacheKey("1234", [0, 0, 0, 0]));
	assert.notEqual(cacheKey("1234", base), cacheKey("1234", [1, 0, 0, 0]));
	assert.notEqual(cacheKey("1234", base), cacheKey("1234", [0, 1, 0, 0]));
	assert.notEqual(cacheKey("1234", base), cacheKey("1234", [0, 0, 1, 0]));
	assert.notEqual(cacheKey("1234", base), cacheKey("1234", [0, 0, 0, 1]));
});

test("the key cannot be confused by the input and header boundary", () => {
	assert.notEqual(
		cacheKey("1:0,0,0,0", [0, 0, 0, 0]),
		cacheKey("1", [0, 0, 0, 0]),
	);
});

test("a hit returns the cached value by identity", () => {
	const cache = new LruCache();
	const cached = value("one");
	cache.set("a", cached);

	assert.equal(cache.get("a"), cached);
});
