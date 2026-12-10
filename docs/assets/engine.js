// Chooses between the main thread and a reusable worker for a conversion.
//
// Light input stays synchronous on the page. Heavy input goes to one module
// worker; a newer request cancels the old one so a runaway power can be
// stopped by terminating the worker.

import { cacheKey, LruCache } from "./cache.js";
import {
	convertWithWasm,
	digitCount,
	evaluateInput,
	messageFor,
	PLAIN_NUMBER,
} from "./conversion.js";

export const WORKER_DIGIT_THRESHOLD = 500_000;

const MAX_EXPRESSION_LENGTH = 10_000;
const NUMBER_LITERAL = /\d+(?:\.\d*)?/g;

let worker = null;
let workerUnavailable = false;
let nextRequestId = 1;
let generation = 0;
// Requests posted to the current worker, by id.
const pending = new Map();
const cache = new LruCache();

// Whether any numeric literal in an expression is longer than the threshold.
function hasLongLiteral(text) {
	for (const match of text.matchAll(NUMBER_LITERAL)) {
		if (digitCount(match[0]) > WORKER_DIGIT_THRESHOLD) return true;
	}
	return false;
}

// Whether the input is heavy enough to hand to the worker.
export function shouldUseWorker(input) {
	const text = input.trim();
	if (text === "") return false;
	if (PLAIN_NUMBER.test(text)) {
		return digitCount(text) > WORKER_DIGIT_THRESHOLD;
	}
	return (
		text.length > MAX_EXPRESSION_LENGTH ||
		text.includes("^") ||
		hasLongLiteral(text)
	);
}

function cancelRunningWorker() {
	if (!worker || pending.size === 0) return;
	worker.terminate();
	worker = null;
	for (const entry of pending.values()) entry.resolve({ superseded: true });
	pending.clear();
}

function handleMessage(event) {
	const entry = pending.get(event.data.id);
	// A reply from a superseded request has no entry and is dropped.
	if (!entry) return;
	pending.delete(event.data.id);
	entry.resolve(event.data);
}

function handleError(event) {
	const failed = [...pending.values()];
	pending.clear();
	const failedWorker = worker;
	worker = null;
	workerUnavailable = true;
	failedWorker?.terminate();
	for (const entry of failed) {
		entry.reject(new Error(event.message || "Worker failed"));
	}
}

function ensureWorker() {
	if (worker) return worker;
	if (workerUnavailable) return null;
	try {
		worker = new Worker(new URL("./engine.worker.js", import.meta.url), {
			type: "module",
		});
	} catch (error) {
		workerUnavailable = true;
		console.warn("Worker unavailable; using the main thread.", error);
		return null;
	}
	worker.addEventListener("message", handleMessage);
	worker.addEventListener("error", handleError);
	return worker;
}

function requestWorker(activeWorker, input, header, options) {
	const id = nextRequestId++;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		activeWorker.postMessage({
			id,
			input,
			header,
			slowDigits: options.slowDigits,
		});
	});
}

// Caches a successful result and marks it as a miss for this request.
function remember(key, result) {
	if (result.ok) {
		cache.set(key, {
			words: result.words,
			decimal: result.decimal,
			digits: result.digits,
			mathMs: result.mathMs,
			wasmMs: result.wasmMs,
			ms: result.ms,
		});
	}
	result.cache = "miss";
	return result;
}

function convertOnMainThread(input, header, options) {
	const started = performance.now();
	const evaluated = evaluateInput(input, options);
	const mathMs = performance.now() - started;
	if (!evaluated.ok) {
		return {
			ok: false,
			error: evaluated.error,
			position: evaluated.position,
			slow: evaluated.slow,
			digits: evaluated.digits,
			engine: "main",
			mathMs,
		};
	}

	const convertStarted = performance.now();
	const converted = convertWithWasm(evaluated.text, header);
	const wasmMs = performance.now() - convertStarted;
	const ms = performance.now() - started;
	if (!converted.ok) {
		return {
			ok: false,
			error: messageFor(converted.code),
			position: null,
			name: converted.name,
			decimal: evaluated.text,
			digits: evaluated.digits,
			engine: "main",
			mathMs,
			wasmMs,
			ms,
		};
	}

	return {
		ok: true,
		words: converted.words,
		decimal: evaluated.text,
		digits: evaluated.digits,
		bytes: converted.bytes,
		engine: "main",
		mathMs,
		wasmMs,
		ms,
	};
}

/**
 * Converts `input` to words, using the worker when it is heavy.
 *
 * Resolves to `{ ok, words, decimal, digits, engine, ms }`, an error object
 * with `error` and `position`, or `{ superseded: true }` when a newer request
 * replaced this one. A worker that cannot start falls back to the main thread.
 */
export async function convert(input, header, options = {}) {
	const requestGeneration = ++generation;
	cancelRunningWorker();

	const key = cacheKey(input, header);
	const cached = cache.get(key);
	if (cached) {
		return {
			ok: true,
			words: cached.words,
			decimal: cached.decimal,
			digits: cached.digits,
			// The value does not record which path produced it; the input
			// alone decides where a fresh conversion would run.
			engine: shouldUseWorker(input) ? "worker" : "main",
			mathMs: cached.mathMs,
			wasmMs: cached.wasmMs,
			ms: cached.ms,
			cache: "hit",
		};
	}

	if (!shouldUseWorker(input)) {
		return remember(key, convertOnMainThread(input, header, options));
	}

	const activeWorker = ensureWorker();
	if (!activeWorker) {
		return remember(key, convertOnMainThread(input, header, options));
	}

	let reply;
	try {
		reply = await requestWorker(activeWorker, input, header, options);
	} catch {
		if (requestGeneration !== generation) {
			return { superseded: true, engine: "worker" };
		}
		return remember(key, convertOnMainThread(input, header, options));
	}

	if (requestGeneration !== generation) {
		return { superseded: true, engine: "worker" };
	}
	if (!reply.ok) {
		return {
			ok: false,
			error: reply.error,
			position: reply.position,
			slow: reply.slow,
			digits: reply.digits,
			name: reply.name,
			engine: "worker",
			mathMs: reply.mathMs,
			cache: "miss",
		};
	}

	const result = {
		ok: true,
		words: reply.words,
		decimal: reply.decimal,
		digits: reply.digits,
		engine: "worker",
		ms: reply.ms,
		mathMs: reply.mathMs,
		wasmMs: reply.wasmMs,
		cache: reply.cache === "hit" ? "hit" : "miss",
	};
	cache.set(key, {
		words: result.words,
		decimal: result.decimal,
		digits: result.digits,
		mathMs: result.mathMs,
		wasmMs: result.wasmMs,
		ms: result.ms,
	});
	return result;
}

// Cache counters for the main-thread realm.
export function cacheStats() {
	return cache.stats();
}
