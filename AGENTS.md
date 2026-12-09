# Working on written-numbers

## Workspace Overview

written-numbers is a two-crate Rust workspace:

- `written-numbers` (in `crates/written-numbers/`): the core number-to-words
  library. It validates and normalizes a number string, dispatches on language
  through a `LanguagesMap` (`HashMap<String, fn(&str, &LanguageOptions) ->
  ToWordsReturn>`), and returns the words as a `String` from `to_words`. The
  English and Latin vocabulary, illion naming and ordinals live in `english`
  and `latin`, with shared helpers in `util`.
- `written-numbers-wasm` (in `crates/written-numbers-wasm/`): the `wasm-bindgen`
  bridge behind the npm package. It exposes `to_words(number, options,
  language_options)` to JS, and the TypeScript wrapper in `src/index.ts` keeps
  the `toWords({ number, options, languageOptions })` API.

The core is being rewritten in place to be `#![no_std]` and dependency-free:
it validates and normalizes a number string, streams the words into a
`core::fmt::Write` sink (`write_words`), and owns the English vocabulary,
illion naming and ordinals. The wasm wrapper gains a zero-copy buffer entry
point. Until that lands, the legacy std implementation is what the fixtures
pin, and it is not refactored.

The core must be `no_std` and dependency-free. The rewrite removes the std and
dependencies the legacy core still has; do not add more. Anything that needs
std (JS bindings, tests, examples, benchmarks) lives in the wasm crate, an
example, an integration test or a dev-dependency.

Language support is a closed enum. There is no plugin or function-pointer
registry for adding languages; the current `LanguagesMap` is legacy and is
replaced, not extended.

## Driver: pi

This repository is developed by pi.

- pi uses only this file and `agents/docs/`. Ignore global skills, memories,
  MCP servers, extensions and instructions from other repositories.
- Do not spawn subagents unless the user asks for one in the current session.
- Do not push, open pull requests, or tag unless the user asks.
- Work in this checkout. Do not create worktrees or branches unless the user
  asks.
- Session notes live in `.scratch/` and are never committed.

## Parity

The English output of 0.1.3 is the oracle for the rewrite. Do not change it
silently.

- Every difference from the frozen fixture must appear in
  `crates/written-numbers/tests/fixtures/known-differences.tsv` with the legacy
  text, the new text and a reason, reviewed by the user.
- A known difference that stops differing is also a failure: the list may not
  rot.
- A misspelling fix is a difference like any other.

## Code Guidelines

Write code for the engineer who has to change it next. The compiler and the
tests accept code that is duplicated, oversized, and over-guarded, so passing
checks is the minimum and not the goal.

### 1. Read Before Writing

- **Search for existing code first:** Before adding a helper, type, or constant,
  search the workspace for one that already does the job. Extend or reuse it.
- **Read the whole module you are changing:** its `//!` docs, its public items,
  and its callers. Match the naming, error handling and layering already used
  there.
- **Respect the crate split:** the core owns number logic and knows nothing
  about wasm or JS. The wasm crate owns bindings, JS value conversion and
  buffer plumbing. Put code in the lowest crate that can own it.
- **Keep the core alloc-free:** no `String`, `Vec`, `format!` or `to_string()`
  in the core path. Write into the caller's `fmt::Write`.

### 2. Change the Design Instead of Patching Around It

- **Finish with less code where possible:** When a change makes old code
  redundant, delete the old code in the same change.
- **Do not add a flag to bend a function:** If a function needs a new `bool` or
  `Option` parameter to serve one caller, split or restructure it.
- **Do not widen visibility to make code compile:** Needing `pub(crate)` or
  `pub(super)` on an internal helper usually means the code is in the wrong
  module. Move it.
- **Do not write compatibility code:** The crate is pre-1.0. Change APIs
  directly and update every caller. No shims or aliases unless asked.
- **Build only what the task needs:** No trait with one implementation, no
  option nothing sets, no parameter for a future case.

### 3. Handle Only States That Can Occur

- **Find out instead of guarding:** Read the callers until you know whether a
  value can be missing. Then handle it properly or make it unrepresentable.
- **Do not hide failures behind defaults:** Avoid `unwrap_or_default()`, empty
  fallbacks and ignored `Result`s on anything that should always succeed.
  Return the error, or use `expect` with a message that states the invariant.
- **Keep fallbacks visible:** When a fallback is real behavior, name it and say
  why it exists in a `//` comment.

### 4. Keep Files and Functions Readable

- **Split by responsibility, not by size rule:** Past roughly 800 lines or 80
  lines per function, look for a part with its own purpose and move it out.
- **Module layout:** A module with children is `name/mod.rs`, never `name.rs`
  beside a `name/` folder.
- **Tests stay inline:** Unit tests live in `#[cfg(test)] mod tests` in the file
  they test. Integration and parity tests live in `tests/`.
- **Name things for what they are:** No `new_`, `_v2`, `_inner`, `_impl`,
  `helper` or `util`. Name both halves of a wrapper for what they do.
- **Test behavior, not structure:** A test should fail when user-visible
  behavior breaks and keep passing when code is reorganized.

### 5. Keep the Session Out of the Repository

- **No history or session reasoning:** Comments and docs describe the code as
  it is, not what it used to do or what was tried.
- **No stray files:** No planning notes, status reports, scratch scripts or
  one-off benchmarks. Use `target/`, `.scratch/` or a temp directory.
- **Stay inside the task:** Do not reformat or rename code the task does not
  touch. Report problems outside the task instead of fixing them silently.

### 6. Review Your Own Diff Before Finishing

Read the complete diff as a reviewer who has not seen the conversation, and fix
what that reviewer would reject: duplicated functions, old code beside its
replacement, unused parameters or branches, comments that restate the code, a
file pushed past a readable size.

In the final report, state what you deleted or simplified, what you left
awkward and why, and anything you could not verify.

## Documentation & Comment Guidelines

Write documentation for a human Rust engineer reading the code for the first
time.

- Start `///` comments directly: functions with a third-person present-tense
  verb (`Returns`, `Parses`, `Writes`); types by stating what they represent.
- Keep the summary under ~100 characters; details go in a second paragraph.
- Use `# Errors`, `# Panics`, `# Safety` and `# Examples` for `Result`,
  panicking and `unsafe` APIs.
- `//!` module docs: 1–3 sentences on what the module owns.
- `//` inline comments explain *why*: invariants, parity quirks, buffer limits,
  wasm memory rules.
- Never restate the identifier, and never describe a past version.
- One doc comment per item.

## Testing

- Unit tests inline; parity and integration tests in `tests/`.
- `crates/written-numbers/tests/fixtures/legacy.tsv` is the frozen oracle:
  `number \t flags \t result`. Treat it as an artifact, not scratch. Its
  README records the command, line count and SHA-256.
- `crates/written-numbers/tests/fixtures/known-differences.tsv` is the reviewed
  allow-list.
- A zero-allocation test uses a counting allocator and asserts the core path
  allocates zero times.
- Test on real strings and real error variants, not on the shape of the code.

## Gates

A change is finished when these run clean, in this order:

```sh
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build -p written-numbers --target wasm32-unknown-unknown
cargo build -p written-numbers-wasm --target wasm32-unknown-unknown
wasm-pack build crates/written-numbers-wasm --target web --out-dir ./dist/wasm
```

- A warning fails the gate. Do not add `#[allow]` to get past one; fix the lint
  or state in this file why the lint is wrong.
- Run the set before the first edit as well as after the last. A suite that is
  already red is reported to the user, not worked around.
- Quote the command and its real output in the final report. A check that did
  not run is never reported as passing.

## Bugs

1. Reproduce first as a test in the layer that owns the behavior. It fails
   before the fix and passes after.
2. Read the failure. If it fails for a different reason than the one being
   chased, the reproduction is wrong.
3. Narrow it before editing: delete parts of the input or read the callers
   until only one path can produce the symptom.
4. Fix the cause. A guard at the call site that leaves the bad state
   constructible is a symptom fix.
5. When the symptom is cost, measure it before changing anything.

A fix ships with the test that would have caught it, asserting behavior.

## Guidelines for Using Git

1. Do not push or tag without explicit user approval.
2. Never open a Pull Request on the user's behalf or write a PR description.
3. Never attach yourself as a co-author.
4. One logical change per commit: code, tests and docs together.
5. Commit finished work before stopping.
6. A commit that needs a description says what changed, why, and what was
   verified.

## Profiling (hotpath)

Instrument at function level only. `hotpath` is a dev-dependency: examples
that measure put `#[hotpath::measure]` on the functions that do real work and
`#[hotpath::main(percentiles = [50, 95])]` on the example's `main`.

- Spread measures across the functions that do real work.
- Never time inside a function with `Instant` pairs.
- Skip one-line wrappers and field access.
- Keep measurement out of the library path; a hand-rolled timer is only a
  cross-check and must say so when quoted.

## Design exploration

Ponytail governs implementation, not visual exploration: when exploring
design, produce distinct directions without pruning for simplicity, and apply
Ponytail only after a direction is chosen.
