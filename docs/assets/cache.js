// An LRU cache for conversion results.
//
// Unbounded by default; callers can still pass an entry count or character
// budget, and then the least recently used entry is evicted first.

const DEFAULT_MAX_ENTRIES = Infinity;
const DEFAULT_MAX_CHARS = Infinity;

export class LruCache {
	constructor({
		maxEntries = DEFAULT_MAX_ENTRIES,
		maxChars = DEFAULT_MAX_CHARS,
	} = {}) {
		this.maxEntries = maxEntries;
		this.maxChars = maxChars;
		this.entries = new Map();
		this.chars = 0;
		this.hits = 0;
		this.misses = 0;
	}

	get(key) {
		const entry = this.entries.get(key);
		if (entry === undefined) {
			this.misses += 1;
			return undefined;
		}
		this.hits += 1;
		// Reinsert so the map's insertion order stays least-to-most recent.
		this.entries.delete(key);
		this.entries.set(key, entry);
		return entry.value;
	}

	/**
	 * Stores `value` and returns it.
	 *
	 * An entry larger than `maxChars` is returned but not stored.
	 */
	set(key, value) {
		const existing = this.entries.get(key);
		if (existing !== undefined) {
			this.entries.delete(key);
			this.chars -= existing.chars;
		}

		const chars = entryChars(key, value);
		if (chars > this.maxChars) return value;

		this.entries.set(key, { value, chars });
		this.chars += chars;
		this.#evict();
		return value;
	}

	clear() {
		this.entries.clear();
		this.chars = 0;
	}

	stats() {
		return {
			hits: this.hits,
			misses: this.misses,
			entries: this.entries.size,
			chars: this.chars,
		};
	}

	#evict() {
		while (
			this.entries.size > this.maxEntries ||
			this.chars > this.maxChars
		) {
			const oldest = this.entries.keys().next().value;
			const entry = this.entries.get(oldest);
			this.entries.delete(oldest);
			this.chars -= entry.chars;
		}
	}
}

function entryChars(key, value) {
	return key.length + value.words.length + value.decimal.length;
}

/**
 * Builds an unambiguous cache key from the input and the options header.
 *
 * The input length prefixes the input, so neither the input nor the header
 * bytes can make two different requests share a key.
 */
export function cacheKey(input, header) {
	return `${input.length}:${input}:${header[0]},${header[1]},${header[2]},${header[3]}`;
}
