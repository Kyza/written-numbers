// Converter page: runs the vendored wasm and wires the controls, URL and
// localStorage. Conversions go through the engine, which keeps light input on
// the main thread and hands heavy input to a worker.

import init from "../wasm/written_numbers_wasm.js";
import { convert as convertNumber, shouldUseWorker } from "./engine.js";
import {
	digitCount,
	evaluateInput,
	PLAIN_NUMBER,
} from "./conversion.js";

const STORAGE_KEY = "written-numbers:converter";
const MAX_AUTO_DIGITS = 1000;

const els = {
	input: document.querySelector("#number-input"),
	result: document.querySelector("#result"),
	evaluated: document.querySelector("#evaluated"),
	meta: document.querySelector("#result-meta"),
	warning: document.querySelector("#length-warning"),
	warningText: document.querySelector("#length-warning-text"),
	convertAnyway: document.querySelector("#convert-anyway"),
	ordinal: document.querySelector("#opt-ordinal"),
	hundredAnd: document.querySelector("#opt-hundred-and"),
	commas: document.querySelector("#opt-commas"),
	minDigits: document.querySelector("#min-digits"),
	maxDigits: document.querySelector("#max-digits"),
	random: document.querySelector("#random-number"),
	clear: document.querySelector("#clear"),
	copy: document.querySelector("#copy-result"),
};

const state = {
	number: "1234",
	ordinal: false,
	hundredAnd: false,
	commas: false,
	// The last input the user approved despite its length.
	confirmedLongInput: null,
	generation: 0,
	words: "",
};

function readStored() {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		return raw ? JSON.parse(raw) : {};
	} catch {
		return {};
	}
}

function persist() {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				number: state.number,
				ordinal: state.ordinal,
				hundredAnd: state.hundredAnd,
				commas: state.commas,
				minDigits: els.minDigits.value,
				maxDigits: els.maxDigits.value,
			}),
		);
	} catch {
		// Storage can be disabled; the converter still works.
	}
}

// The query string wins over localStorage so a shared link reproduces it.
function loadState() {
	const stored = readStored();
	state.number =
		typeof stored.number === "string" ? stored.number : state.number;
	state.ordinal = stored.ordinal === true;
	state.hundredAnd = stored.hundredAnd === true;
	state.commas = stored.commas === true;

	const params = new URLSearchParams(location.search);
	if (params.has("number")) {
		state.number = params.get("number") ?? "";
		state.ordinal = params.get("ordinal") === "1";
		state.hundredAnd = params.get("and") === "1";
		state.commas = params.get("commas") === "1";
	}
}

function syncUrl() {
	const params = new URLSearchParams();
	params.set("number", state.number);
	params.set("and", state.hundredAnd ? "1" : "0");
	params.set("commas", state.commas ? "1" : "0");
	params.set("ordinal", state.ordinal ? "1" : "0");
	try {
		history.replaceState(null, "", `${location.pathname}?${params}`);
	} catch {
		// replaceState is unavailable on some origins (for example file://).
	}
}

function syncControls() {
	els.input.value = state.number;
	els.ordinal.checked = state.ordinal;
	els.hundredAnd.checked = state.hundredAnd;
	els.commas.checked = state.commas;
}

function setResult(text, stateName) {
	els.result.textContent = text;
	els.result.dataset.state = stateName;
}

function setMeta(text) {
	els.meta.textContent = text;
}

function formatDuration(ms) {
	if (ms < 0.001) return "<1 µs";
	return ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : `${ms.toFixed(2)} ms`;
}

function previewDecimal(text) {
	const limit = 120;
	return text.length > limit ? `${text.slice(0, limit)}\u2026` : text;
}

function showEvaluated(text) {
	els.evaluated.hidden = text === null;
	els.evaluated.textContent = text === null ? "" : `= ${previewDecimal(text)}`;
}

function errorText(result) {
	return `${result.error} at ${result.position}.`;
}

function optionsHeader() {
	return new Uint8Array([
		state.hundredAnd ? 1 : 0,
		state.commas ? 1 : 0,
		state.ordinal ? 1 : 0,
		0, // Language::English
	]);
}

// Pauses a conversion whose result is long enough to be expensive.
function pauseForLength(digits, expression) {
	if (digits > MAX_AUTO_DIGITS && state.confirmedLongInput !== expression) {
		showLengthWarning(digits);
		els.result.dataset.engine = shouldUseWorker(expression)
			? "worker"
			: "main";
		setResult(
			"This number is long enough that converting it automatically is paused.",
			"empty",
		);
		setMeta(`${digits.toLocaleString()} digits`);
		state.words = "";
		return true;
	}
	return false;
}

async function runConversion(generation, input, digits, showDecimal) {
	// Yield a task so the loading state paints before the wasm call or the
	// worker handoff. A timer runs in hidden tabs, where requestAnimationFrame
	// never fires.
	await new Promise((resolve) => setTimeout(resolve, 0));
	if (generation !== state.generation) return;

	const result = await convertNumber(input, optionsHeader());
	if (generation !== state.generation) return;

	els.result.dataset.cache = result.cache === "hit" ? "hit" : "miss";

	if (!result.ok) {
		state.words = "";
		els.result.dataset.engine = result.engine;
		setResult(
			typeof result.position === "number"
				? `${result.error} at ${result.position}.`
				: result.error,
			"error",
		);
		setMeta(digits ? `${digits.toLocaleString()} digits` : "");
		return;
	}

	showEvaluated(showDecimal ? result.decimal : null);
	state.words = result.words;
	els.result.dataset.engine = result.engine;
	setResult(result.words, "ok");
	const bytes =
		result.bytes === undefined
			? ""
			: ` · ${result.bytes.toLocaleString()} bytes`;
	setMeta(
		`${result.digits.toLocaleString()} digits · ${formatDuration(result.ms)}${bytes}`,
	);
}

async function convert() {
	const generation = ++state.generation;
	const expression = state.number;

	if (PLAIN_NUMBER.test(expression.trim())) {
		const digits = digitCount(expression);
		showEvaluated(null);
		if (pauseForLength(digits, expression)) return;
		hideLengthWarning();
		setResult("Converting…", "loading");
		setMeta(digits ? `${digits.toLocaleString()} digits` : "");
		await runConversion(generation, expression, digits, false);
		return;
	}

	if (shouldUseWorker(expression)) {
		// The worker evaluates too, so the page never runs a heavy expression
		// itself. It also keeps the tab responsive, so the long-input pause is
		// not needed on this path.
		showEvaluated(null);
		hideLengthWarning();
		setResult("Converting…", "loading");
		setMeta("");
		await runConversion(generation, expression, 0, true);
		return;
	}

	const evaluated = evaluateInput(expression);
	if (!evaluated.ok) {
		hideLengthWarning();
		showEvaluated(null);
		state.words = "";
		els.result.dataset.engine = "main";
		setResult(errorText(evaluated), "error");
		setMeta("");
		return;
	}

	showEvaluated(evaluated.plain ? null : evaluated.text);
	if (pauseForLength(evaluated.digits, expression)) return;
	hideLengthWarning();
	setResult("Converting…", "loading");
	setMeta(
		evaluated.digits ? `${evaluated.digits.toLocaleString()} digits` : "",
	);
	// Pass the evaluated decimal so the engine does not run the expression a
	// second time on the main-thread path.
	await runConversion(
		generation,
		evaluated.text,
		evaluated.digits,
		!evaluated.plain,
	);
}

function showLengthWarning(digits) {
	els.warning.hidden = false;
	els.warningText.textContent = `This input has ${digits.toLocaleString()} digits. Converting it can take a while and freeze the tab.`;
}

function hideLengthWarning() {
	els.warning.hidden = true;
}

function onNumberInput() {
	state.number = els.input.value;
	state.confirmedLongInput = null;
	persist();
	syncUrl();
	convert();
}

function onToggle() {
	state.ordinal = els.ordinal.checked;
	state.hundredAnd = els.hundredAnd.checked;
	state.commas = els.commas.checked;
	persist();
	syncUrl();
	convert();
}

function randomDigits(min, max) {
	min = Math.max(1, Math.trunc(min) || 1);
	// The inputs are user typed; cap them so a stray extra zero cannot hang
	// the page before the length warning gets a chance to appear.
	max = Math.min(100000, Math.max(min, Math.trunc(max) || min));
	const length = min + Math.floor(Math.random() * (max - min + 1));
	let result = String(1 + Math.floor(Math.random() * 9));
	for (let i = 1; i < length; i++) {
		result += String(Math.floor(Math.random() * 10));
	}
	return result;
}

function randomize() {
	state.number = randomDigits(
		Number(els.minDigits.value),
		Number(els.maxDigits.value),
	);
	state.confirmedLongInput = null;
	els.input.value = state.number;
	persist();
	syncUrl();
	convert();
}

async function copyResult() {
	if (!state.words) return;
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(state.words);
		} else {
			const area = document.createElement("textarea");
			area.value = state.words;
			area.setAttribute("readonly", "");
			area.style.position = "fixed";
			area.style.opacity = "0";
			document.body.append(area);
			area.select();
			document.execCommand("copy");
			area.remove();
		}
		els.copy.textContent = "Copied";
	} catch {
		els.copy.textContent = "Copy failed";
	}
	setTimeout(() => {
		els.copy.textContent = "Copy result";
	}, 1200);
}

function clear() {
	state.number = "";
	state.confirmedLongInput = null;
	els.input.value = "";
	els.input.focus();
	persist();
	syncUrl();
	convert();
}

function wire() {
	els.input.addEventListener("input", onNumberInput);
	for (const toggle of [els.ordinal, els.hundredAnd, els.commas]) {
		toggle.addEventListener("change", onToggle);
	}
	els.random.addEventListener("click", randomize);
	els.clear.addEventListener("click", clear);
	els.copy.addEventListener("click", copyResult);
	els.convertAnyway.addEventListener("click", () => {
		state.confirmedLongInput = state.number;
		convert();
	});
	for (const digits of [els.minDigits, els.maxDigits]) {
		digits.addEventListener("change", persist);
	}
}

async function main() {
	loadState();
	const stored = readStored();
	if (stored.minDigits) els.minDigits.value = stored.minDigits;
	if (stored.maxDigits) els.maxDigits.value = stored.maxDigits;
	syncControls();
	syncUrl();
	wire();

	try {
		await init();
	} catch (error) {
		setResult(
			"The wasm module could not be loaded. Serve this site over http instead of opening the file directly.",
			"error",
		);
		console.error(error);
		return;
	}

	convert();
}

main();
