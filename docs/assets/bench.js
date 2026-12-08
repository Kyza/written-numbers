// Browser benchmark: times the same fixed cases as the native comparison,
// but through the vendored wasm. These numbers are not comparable with the
// hotpath numbers from the native benchmark in agents/docs/perf.md.

import init, { to_words_into } from "../wasm/written_numbers_wasm.js";

const button = document.querySelector("#run-benchmark");
const status = document.querySelector("#bench-status");
const output = document.querySelector("#bench-output");
const tableBody = document.querySelector("#bench-body");

// Repeats are fixed so runs on the same machine can be compared. They are
// chosen to keep one sample in the tens of milliseconds.
const CASES = [
	{ name: "3-digit", number: "123", ordinal: false, repeats: 10000 },
	{
		name: "30-digit",
		number: "123456789012345678901234567890",
		ordinal: false,
		repeats: 10000,
	},
	{ name: "300-digit", number: "123".repeat(100), ordinal: false, repeats: 5000 },
	{
		name: "3000-digit",
		number: "123".repeat(1000),
		ordinal: false,
		repeats: 1000,
	},
	{ name: "decimal", number: "123456.789", ordinal: false, repeats: 10000 },
	{ name: "ordinal", number: "123456", ordinal: true, repeats: 10000 },
];

const SAMPLES = 5;
const WARMUP = 20;

function header(ordinal) {
	return new Uint8Array([0, 0, ordinal ? 1 : 0, 0]);
}

// Finds a buffer that fits the words and returns it, outside the timed loop.
function fittingBuffer(number, options) {
	let out = new Uint8Array(256);
	for (;;) {
		const written = to_words_into(number, options, out);
		if (written === -1) {
			out = new Uint8Array(out.length * 2);
			continue;
		}
		if (written < 0) throw new Error(`conversion failed with ${written}`);
		return { out, written };
	}
}

function measure(testCase) {
	const options = header(testCase.ordinal);
	const { out } = fittingBuffer(testCase.number, options);

	for (let i = 0; i < WARMUP; i++) {
		to_words_into(testCase.number, options, out);
	}

	const samples = [];
	let bytes = 0;
	for (let sample = 0; sample < SAMPLES; sample++) {
		const start = performance.now();
		for (let i = 0; i < testCase.repeats; i++) {
			bytes += to_words_into(testCase.number, options, out);
		}
		const elapsed = performance.now() - start;
		samples.push((elapsed * 1000) / testCase.repeats);
	}
	// Touching the result keeps the loop honest.
	if (bytes <= 0) throw new Error("the wasm call wrote nothing");

	samples.sort((a, b) => a - b);
	const median = samples[Math.floor(samples.length / 2)];
	return { median, min: samples[0], max: samples.at(-1) };
}

function formatMicros(value) {
	return value < 10 ? value.toFixed(2) : value.toFixed(1);
}

async function run() {
	button.disabled = true;
	status.textContent = "Loading wasm…";
	tableBody.replaceChildren();
	output.hidden = true;

	try {
		await init();
	} catch (error) {
		status.textContent = `Could not load the wasm module: ${error}`;
		button.disabled = false;
		return;
	}

	const rows = [];
	for (const testCase of CASES) {
		status.textContent = `Measuring ${testCase.name}…`;
		// Let the status paint between cases.
		await new Promise((resolve) => requestAnimationFrame(resolve));
		rows.push({ ...testCase, ...measure(testCase) });
	}

	const slowest = Math.max(...rows.map((row) => row.median));
	const fills = [];
	for (const row of rows) {
		const tr = document.createElement("tr");
		const digits = (row.number.match(/\d/g) ?? []).length;
		const cells = [
			{ value: row.name },
			{ value: digits.toLocaleString(), numeric: true },
			{ value: row.repeats.toLocaleString(), numeric: true },
			{ value: formatMicros(row.median), numeric: true },
			{ value: formatMicros(row.min), numeric: true },
			{ value: formatMicros(row.max), numeric: true },
		];
		for (const cell of cells) {
			const td = document.createElement("td");
			td.textContent = cell.value;
			if (cell.numeric) td.className = "num";
			tr.append(td);
		}

		const bar = document.createElement("td");
		bar.className = "bar";
		const track = document.createElement("div");
		track.className = "bar-track";
		const fill = document.createElement("div");
		fill.className = "bar-fill";
		fill.dataset.width = `${Math.max(2, (row.median / slowest) * 100)}%`;
		fills.push(fill);
		track.append(fill);
		const label = document.createElement("span");
		label.className = "label";
		label.textContent = formatMicros(row.median);
		bar.append(track, label);
		tr.append(bar);

		tableBody.append(tr);
	}

	output.hidden = false;
	// Grow the bars after they are on screen; reduced motion turns the
	// transition off but still applies the final width.
	requestAnimationFrame(() => {
		for (const fill of fills) fill.style.width = fill.dataset.width;
	});
	status.textContent = `Done. ${SAMPLES} samples per case, median shown.`;
	button.disabled = false;
	button.textContent = "Run again";
}

button.addEventListener("click", run);
