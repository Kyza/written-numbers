// @ts-ignore
import init, { to_words, to_words_into } from "./wasm";

export default init;
// @ts-ignore
export * from "./wasm";

export type ValidNumber = string | bigint | number;
export type Options = {
	language: "en" | "la" | string;
};
export type LanguageOptions = Record<string, any>;

export function toWords({
	number,
	options,
	languageOptions,
}: {
	number: ValidNumber;
	options?: Options;
	languageOptions?: LanguageOptions;
}) {
	number ??= "";
	options ??= { language: "en" };
	languageOptions ??= {};

	return to_words(
		number.toString(),
		options,
		processLanguageOptions(languageOptions),
	);
}

export function toWordsInto({
	number,
	options,
	languageOptions,
	buffer,
}: {
	number: ValidNumber;
	options?: Options;
	languageOptions?: LanguageOptions;
	buffer?: Uint8Array;
}): string {
	number ??= "";
	options ??= { language: "en" };
	languageOptions ??= {};

	const processed = processLanguageOptions(languageOptions);
	const header = new Uint8Array([
		processed.hundred_and === "true" ? 1 : 0,
		processed.commas === "true" ? 1 : 0,
		processed.ordinal === "true" ? 1 : 0,
		options.language === "en" ? 0 : 1,
	]);

	let out = buffer ?? new Uint8Array(64);
	for (;;) {
		const result = to_words_into(number.toString(), header, out);
		if (result === -1) {
			out = new Uint8Array(out.length * 2 || 1);
			continue;
		}
		if (result < 0) {
			return errorName(result);
		}

		return new TextDecoder().decode(out.subarray(0, result));
	}
}

function errorName(code: number): string {
	switch (code) {
		case -2:
			return "NotANumber";
		case -3:
			return "UnimplementedLanguage";
		case -5:
			throw new Error(
				"toWordsInto wrote more bytes than an i32 can report",
			);
		default:
			throw new Error(`toWordsInto failed with ${code}`);
	}
}

function processLanguageOptions(languageOptions: LanguageOptions) {
	const processed: Record<string, string> = {};
	for (const [key, val] of Object.entries(languageOptions)) {
		processed[snakeCase(key)] = val.toString();
	}
	return processed;
}

function snakeCase(str: string) {
	return str.replace(/[A-Z]/g, (s) => `_${s.toLowerCase()}`);
}
