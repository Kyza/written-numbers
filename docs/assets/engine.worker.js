// Module worker for conversions too heavy for the main thread.
//
// It owns the wasm instance of the worker realm, runs the same evaluator as
// the page and grows the same output buffer.

import init from "../wasm/written_numbers_wasm.js";
import { cacheKey, LruCache } from "./cache.js";
import { evaluateExpression } from "./math.js";
import {
	convertWithWasm,
	digitCount,
	messageFor,
	PLAIN_NUMBER,
} from "./conversion.js";

const ready = init();
// Each realm has its own cache; this one serves the worker instance.
const cache = new LruCache();

self.addEventListener("message", async (event) => {
	const { id, input, header, slowDigits } = event.data;
	const started = performance.now();
	const key = cacheKey(input, header);

	const cached = cache.get(key);
	if (cached) {
		self.postMessage({
			id,
			ok: true,
			...cached,
			cache: "hit",
		});
		return;
	}

	try {
		await ready;

		const text = input.trim();
		const evalStarted = performance.now();
		const evaluated =
			text === "" || PLAIN_NUMBER.test(text)
				? {
						ok: true,
						text: input,
						digits: digitCount(input),
						plain: true,
					}
				: evaluateExpression(input, { slowDigits });
		const mathMs = performance.now() - evalStarted;

		if (!evaluated.ok) {
			self.postMessage({
				id,
				ok: false,
				error: evaluated.error,
				position: evaluated.position,
				slow: evaluated.slow,
				digits: evaluated.digits,
				mathMs,
			});
			return;
		}

		const convertStarted = performance.now();
		const converted = convertWithWasm(
			evaluated.text,
			new Uint8Array(header),
		);
		const wasmMs = performance.now() - convertStarted;
		if (!converted.ok) {
			self.postMessage({
				id,
				ok: false,
				error: messageFor(converted.code),
				position: null,
				name: converted.name,
			});
			return;
		}

		cache.set(key, {
			words: converted.words,
			decimal: evaluated.text,
			digits: evaluated.digits,
			mathMs,
			wasmMs,
			ms: performance.now() - started,
		});
		self.postMessage({
			id,
			ok: true,
			words: converted.words,
			decimal: evaluated.text,
			digits: evaluated.digits,
			ms: performance.now() - started,
			mathMs,
			wasmMs,
			cache: "miss",
		});
	} catch (error) {
		self.postMessage({
			id,
			ok: false,
			error: String(error?.message ?? error),
			position: 0,
		});
	}
});
