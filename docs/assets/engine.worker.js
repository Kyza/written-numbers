// Module worker for conversions too heavy for the main thread.
//
// It owns the wasm instance of the worker realm, runs the same evaluator as
// the page and grows the same output buffer.

import init from "../wasm/written_numbers_wasm.js";
import { evaluateExpression } from "./math.js";
import {
	convertWithWasm,
	digitCount,
	messageFor,
	PLAIN_NUMBER,
} from "./conversion.js";

const ready = init();

self.addEventListener("message", async (event) => {
	const { id, input, header } = event.data;
	const started = performance.now();

	try {
		await ready;

		const text = input.trim();
		const evaluated =
			text === "" || PLAIN_NUMBER.test(text)
				? {
						ok: true,
						text: input,
						digits: digitCount(input),
						plain: true,
					}
				: evaluateExpression(input);

		if (!evaluated.ok) {
			self.postMessage({
				id,
				ok: false,
				error: evaluated.error,
				position: evaluated.position,
			});
			return;
		}

		const converted = convertWithWasm(
			evaluated.text,
			new Uint8Array(header),
		);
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

		self.postMessage({
			id,
			ok: true,
			words: converted.words,
			decimal: evaluated.text,
			digits: evaluated.digits,
			ms: performance.now() - started,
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
