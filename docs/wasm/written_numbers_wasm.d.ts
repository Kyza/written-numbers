/* tslint:disable */
/* eslint-disable */
/**
 * Converts a number to words and returns either the words or an error name.
 */
export function to_words(number: string, options: any, language_options: any): any;
/**
 * Writes the words for `number` into `out` and returns the bytes written.
 *
 * `options` must be exactly a four-byte [`OptionsHeader`]. Returns `-1` when
 * `out` is too small, `-2` for an invalid number, `-3` for an unimplemented
 * language, `-4` when `options` is not a header and `-5` when the words are
 * longer than an `i32` can report.
 */
export function to_words_into(number: string, options: Uint8Array, out: Uint8Array): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly to_words: (a: number, b: number, c: any, d: any) => any;
  readonly to_words_into: (a: number, b: number, c: number, d: number, e: number, f: number, g: any) => number;
  readonly __wbindgen_exn_store: (a: number) => void;
  readonly __externref_table_alloc: () => number;
  readonly __wbindgen_export_2: WebAssembly.Table;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
