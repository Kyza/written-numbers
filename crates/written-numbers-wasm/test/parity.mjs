// Compares the `toWords` wrapper with the zero-copy `toWordsInto` wrapper over
// a sample of the frozen legacy fixture. Both wrappers are loaded from
// `src/index.ts`; only the import of the generated wasm module is resolved.
//
// Run after `wasm-pack build crates/written-numbers-wasm --target web
// --out-dir ./dist/wasm`:
//
//   node crates/written-numbers-wasm/test/parity.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageDir = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
);
const wasmDir = path.join(packageDir, "dist/wasm");
const wasmJs = path.join(wasmDir, "written_numbers_wasm.js");
const wasmBytes = fs.readFileSync(
	path.join(wasmDir, "written_numbers_wasm_bg.wasm"),
);

const source = fs
	.readFileSync(path.join(packageDir, "src/index.ts"), "utf8")
	.replaceAll(
		'from "./wasm"',
		`from ${JSON.stringify(pathToFileURL(wasmJs).href)}`,
	);
const temporary = path.join(
	os.tmpdir(),
	`written-numbers-parity-${process.pid}.ts`,
);
fs.writeFileSync(temporary, source);

let wrapper;
try {
	wrapper = await import(pathToFileURL(temporary).href);
} finally {
	fs.rmSync(temporary);
}
await wrapper.default({ module_or_path: wasmBytes });

const { toWords, toWordsInto } = wrapper;
const fixture = path.join(
	packageDir,
	"../written-numbers/tests/fixtures/legacy.tsv",
);
const lines = fs.readFileSync(fixture, "utf8").split("\n");

// Every 997th English row keeps the sample varied without checking the whole
// fixture through a second API.
const cases = [];
for (const [index, line] of lines.entries()) {
	const [number, flags, expected] = line.split("\t");
	if (!number || !flags || !expected) continue;
	if (!flags.startsWith("en") || number.startsWith("illion:")) continue;
	if (expected.startsWith("!")) continue;
	if (index % 997 !== 0) continue;

	cases.push({
		number,
		languageOptions: {
			hundredAnd: flags.includes("+and"),
			commas: flags.includes("+commas"),
			ordinal: flags.includes("+ord"),
		},
	});
}

for (const { number, languageOptions } of cases) {
	const call = {
		number,
		options: { language: "en" },
		languageOptions,
	};

	assert.equal(
		toWordsInto({ ...call, buffer: new Uint8Array(8) }),
		toWords(call),
		`${number} ${JSON.stringify(languageOptions)}`,
	);
}

const errors = [
	["42", "la"],
	["abc", "en"],
	["", "en"],
];
for (const [number, language] of errors) {
	const call = { number, options: { language } };

	assert.equal(
		toWordsInto({ ...call, buffer: new Uint8Array(4) }),
		toWords(call),
		`${number} ${language}`,
	);
}

console.log(`parity: ${cases.length + errors.length} cases match`);
