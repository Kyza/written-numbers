// Shared conversion primitives for the converter page and its worker.
//
// Both realms call the same wasm entry point, grow the output buffer the same
// way and speak the same error text.

import { to_words_into } from "../wasm/written_numbers_wasm.js";
import { evaluateExpression } from "./math.js";

// A plain decimal skips the evaluator and goes straight to the wasm.
export const PLAIN_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

const INITIAL_BUFFER = 256;
// A runaway input must not grow the JS buffer without bound.
const MAX_BUFFER = 1 << 26;

const ERROR_NAMES = {
	"-1": "BufferTooSmall",
	"-2": "NotANumber",
	"-3": "UnimplementedLanguage",
	"-4": "BadOptions",
	"-5": "OutputTooLong",
};

export function digitCount(text) {
	return (text.match(/\d/g) ?? []).length;
}

// The input is a math expression. A plain decimal keeps the direct path;
// anything else is evaluated first.
export function evaluateInput(source) {
	const text = source.trim();
	if (text === "" || PLAIN_NUMBER.test(text)) {
		return {
			ok: true,
			text: source,
			digits: digitCount(source),
			plain: true,
		};
	}
	return evaluateExpression(source);
}

function errorName(code) {
	return ERROR_NAMES[code] ?? String(code);
}

export function messageFor(code) {
	switch (code) {
		case -2:
			return "Not a number. Enter digits, an optional minus sign and at most one decimal point.";
		case -3:
			return "That language is not implemented. Only English is available.";
		case -4:
			return "The options header was rejected. This page always sends four bytes, so this is a bug.";
		case -5:
			return "The result is longer than the wasm binding can report.";
		default:
			return `Conversion failed with code ${code}.`;
	}
}

// Converts through the wasm, doubling the buffer while it reports -1.
//
// Returns `{ ok: true, words, bytes }` or `{ ok: false, code, name }`.
export function convertWithWasm(number, header) {
	let out = new Uint8Array(INITIAL_BUFFER);
	let written;
	for (;;) {
		written = to_words_into(number, header, out);
		if (written !== -1 || out.length > MAX_BUFFER) break;
		out = new Uint8Array(out.length * 2);
	}

	if (written < 0) {
		return { ok: false, code: written, name: errorName(written) };
	}
	return {
		ok: true,
		words: new TextDecoder().decode(out.subarray(0, written)),
		bytes: written,
	};
}
