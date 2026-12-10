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
import { SLOW_DIGITS } from "./math.js";

const STORAGE_KEY = "written-numbers:converter";

const els = {
	input: document.querySelector("#number-input"),
	result: document.querySelector("#result"),
	evaluated: document.querySelector("#evaluated"),
	meta: document.querySelector("#result-meta"),
	note: document.querySelector("#result-note"),
	bar: document.querySelector("#result-bar"),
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
	download: document.querySelector("#download-result"),
	jumpButton: document.querySelector("#jump-button"),
};

const state = {
	number: "(2^70 - 1) * 3",
	ordinal: false,
	hundredAnd: false,
	commas: false,
	// Longest result the user approved this session; the gate only asks again
	// for something bigger.
	approvedDigits: 0,
	pendingDigits: 0,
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

// Chromium stops adding line boxes to one block after about 65k lines and
// lays the rest out as a single enormous line, which widens the page. Chunks
// keep every block far below that.
const RESULT_CHUNK = 20_000;
// Past a few million pixels the browser stops painting reliably, so the page
// renders a prefix and the full text stays copyable and downloadable.
const MAX_RENDERED = 2_000_000;

function setResult(text, stateName) {
	els.result.dataset.state = stateName;
	const rendered = text.slice(0, MAX_RENDERED);
	if (rendered.length <= RESULT_CHUNK) {
		els.result.textContent = rendered;
	} else {
		els.result.textContent = "";
		for (let start = 0; start < rendered.length; start += RESULT_CHUNK) {
			let end = Math.min(rendered.length, start + RESULT_CHUNK);
			if (end < rendered.length) {
				const space = text.indexOf(" ", end);
				if (space !== -1 && space - end < RESULT_CHUNK) end = space + 1;
			}
			const chunk = document.createElement("p");
			chunk.className = "result-chunk";
			chunk.textContent = text.slice(start, end);
			els.result.append(chunk);
		}
	}
	if (text.length > MAX_RENDERED) {
		els.note.hidden = false;
		els.note.textContent = `Showing the first ${MAX_RENDERED.toLocaleString()} of ${text.length.toLocaleString()} characters.`;
		els.download.hidden = false;
	} else {
		els.note.hidden = true;
		els.note.textContent = "";
		els.download.hidden = true;
	}
	updateJump();
}

function setMeta(text) {
	els.meta.textContent = text;
	updateBar();
}

// The bar carries the timing and the actions; it is only meaningful once a
// result exists.
function updateBar() {
	const hasResult = els.result.dataset.state === "ok";
	els.bar.hidden = !hasResult || (els.meta.textContent === "" && els.note.hidden);
}

function formatDuration(ms) {
	if (ms < 0.001) return "<1 µs";
	if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
	return ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : `${ms.toFixed(2)} ms`;
}

// Every stage that delays the result, so the numbers add up to the total.
function timingText(result, renderMs, totalMs) {
	const bytes =
		result.bytes === undefined
			? ""
			: ` · ${result.bytes.toLocaleString()} bytes`;
	if (result.cache === "hit") {
		const parts = ["cached"];
		if (result.mathMs !== undefined)
			parts.push(`math ${formatDuration(result.mathMs)}`);
		if (result.wasmMs !== undefined)
			parts.push(`library ${formatDuration(result.wasmMs)}`);
		if (result.ms !== undefined)
			parts.push(`took ${formatDuration(result.ms)}`);
		return `${result.digits.toLocaleString()} digits · ${parts.join(" · ")}`;
	}
	const parts = [];
	if (result.mathMs !== undefined)
		parts.push(`math ${formatDuration(result.mathMs)}`);
	if (result.wasmMs !== undefined)
		parts.push(`library ${formatDuration(result.wasmMs)}`);
	parts.push(`render ${formatDuration(renderMs)}`);
	const other =
		totalMs -
		(result.mathMs ?? 0) -
		(result.wasmMs ?? 0) -
		renderMs;
	if (other > 1 && result.engine === "worker")
		parts.push(`transfer ${formatDuration(other)}`);
	parts.push(`total ${formatDuration(totalMs)}`);
	return `${result.digits.toLocaleString()} digits · ${parts.join(" · ")}${bytes}`;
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

// Pauses a result long enough to be slow. One approval covers everything up
// to that size for the rest of the session.
function gateDigits() {
	return Math.max(SLOW_DIGITS, state.approvedDigits);
}

function pauseForLength(digits) {
	if (digits <= gateDigits()) return false;
	state.pendingDigits = digits;
	showLengthWarning(digits);
	setResult(
		"This result is large enough that converting it is paused.",
		"empty",
	);
	setMeta(`${digits.toLocaleString()} digits`);
	state.words = "";
	return true;
}

async function runConversion(generation, input, digits, showDecimal, started) {
	// Yield a task so the loading state paints before the wasm call or the
	// worker handoff. A timer runs in hidden tabs, where requestAnimationFrame
	// never fires.
	await new Promise((resolve) => setTimeout(resolve, 0));
	if (generation !== state.generation) return;

	const result = await convertNumber(input, optionsHeader(), {
		slowDigits: gateDigits(),
	});
	if (generation !== state.generation) return;

	els.result.dataset.cache = result.cache === "hit" ? "hit" : "miss";

	if (!result.ok) {
		if (result.slow) {
			pauseForLength(result.digits ?? 0);
			return;
		}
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
	const renderStarted = performance.now();
	setResult(result.words, "ok");
	const renderMs = performance.now() - renderStarted;
	setMeta(timingText(result, renderMs, performance.now() - started));
}

async function convert() {
	const generation = ++state.generation;
	const started = performance.now();
	const expression = state.number;

	if (PLAIN_NUMBER.test(expression.trim())) {
		const digits = digitCount(expression);
		showEvaluated(null);
		if (pauseForLength(digits)) return;
		hideLengthWarning();
		setResult("Converting…", "loading");
		setMeta(digits ? `${digits.toLocaleString()} digits` : "");
		await runConversion(generation, expression, digits, false, started);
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
		await runConversion(generation, expression, 0, true, started);
		return;
	}

	const evaluated = evaluateInput(expression, {
		slowDigits: gateDigits(),
	});
	if (!evaluated.ok) {
		if (evaluated.slow) {
			pauseForLength(evaluated.digits ?? 0);
			return;
		}
		hideLengthWarning();
		showEvaluated(null);
		state.words = "";
		els.result.dataset.engine = "main";
		setResult(errorText(evaluated), "error");
		setMeta("");
		return;
	}

	showEvaluated(evaluated.plain ? null : evaluated.text);
	if (pauseForLength(evaluated.digits)) return;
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
		started,
	);
}

function showLengthWarning(digits) {
	els.warning.hidden = false;
	els.warningText.textContent = `This result has about ${digits.toLocaleString()} digits. Building it can take a few seconds on a slower computer.`;
}

function hideLengthWarning() {
	els.warning.hidden = true;
}

// The jump control only appears for an output taller than the viewport, and
// flips direction: it offers the end you are not near.
function updateJump() {
	const long = els.result.getBoundingClientRect().height > window.innerHeight;
	els.jumpButton.hidden = !long;
	if (!long) return;
	const max = document.documentElement.scrollHeight - window.innerHeight;
	const toTop = window.scrollY > max / 2;
	els.jumpButton.dataset.direction = toTop ? "top" : "bottom";
	els.jumpButton.textContent = toTop ? "Top" : "Bottom";
	els.jumpButton.setAttribute(
		"aria-label",
		toTop ? "Jump to top" : "Jump to bottom",
	);
}

// Instant, not smooth: the stylesheet sets `scroll-behavior: smooth`, which
// makes a jump across a multi-million-character result take seconds.
function jump() {
	if (els.jumpButton.dataset.direction === "top") {
		window.scrollTo({ top: 0, behavior: "instant" });
		return;
	}
	const bottom = els.result.getBoundingClientRect().bottom + window.scrollY;
	window.scrollTo({ top: bottom, behavior: "instant" });
}

function onNumberInput() {
	state.number = els.input.value;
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

function downloadResult() {
	if (!state.words) return;
	const url = URL.createObjectURL(
		new Blob([state.words], { type: "text/plain" }),
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = "written-numbers.txt";
	link.click();
	URL.revokeObjectURL(url);
}

function clear() {
	state.number = "";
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
	els.download.addEventListener("click", downloadResult);
	els.jumpButton.addEventListener("click", jump);
	window.addEventListener("scroll", updateJump, { passive: true });
	window.addEventListener("resize", updateJump);
	els.convertAnyway.addEventListener("click", () => {
		state.approvedDigits = Math.max(
			state.approvedDigits,
			state.pendingDigits,
		);
		hideLengthWarning();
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
