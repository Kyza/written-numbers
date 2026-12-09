// Tests for the exact decimal evaluator. Run with `node --test`.
import assert from "node:assert/strict";
import test from "node:test";

import { evaluateExpression } from "./math.js";

function value(source, options) {
	const result = evaluateExpression(source, options);
	assert.equal(
		result.ok,
		true,
		`${source}: ${result.error} at ${result.position}`,
	);
	return result.text;
}

function failure(source, options) {
	const result = evaluateExpression(source, options);
	assert.equal(
		result.ok,
		false,
		`${source} unexpectedly produced ${result.text}`,
	);
	assert.equal(typeof result.position, "number");
	return result;
}

test("precedence and associativity", () => {
	assert.equal(value("1+2*3"), "7");
	assert.equal(value("2^3^2"), "512");
	assert.equal(value("-2^2"), "-4");
	assert.equal(value("(-2)^2"), "4");
	assert.equal(value("1-2-3"), "-4");
	assert.equal(value("8/4/2"), "1");
	assert.equal(value("2*3+4*5"), "26");
	assert.equal(value("2^-3"), "0.125");
});

test("decimal arithmetic", () => {
	assert.equal(value("0.1+0.2"), "0.3");
	assert.equal(value("1.5*2"), "3");
	assert.equal(value("1/8"), "0.125");
	assert.equal(value("1/2"), "0.5");
	assert.equal(value("100/4"), "25");
	assert.equal(value("1/3"), `0.${"3".repeat(50)}`);
	assert.equal(value("2/3"), `0.${"6".repeat(49)}7`);
	assert.equal(value("1.20"), "1.2");
	assert.equal(value("0.000"), "0");
	assert.equal(value("-0"), "0");
});

test("number literals", () => {
	assert.equal(value("1e3"), "1000");
	assert.equal(value(".5"), "0.5");
	assert.equal(value("5."), "5");
	assert.equal(value("1.2e-3"), "0.0012");
	assert.equal(value("0e10"), "0");
	assert.equal(value("-.5"), "-0.5");
});

test("huge results stay exact and bounded", () => {
	const big = evaluateExpression("10^100000");
	assert.equal(big.ok, true);
	assert.equal(big.text.length, 100001);
	assert.equal(big.digits, 100001);

	const power = value("2^10000");
	assert.equal(power, (2n ** 10000n).toString());
	// The plain decimal text parses back to the same value.
	assert.equal(value(power), power);
});

function slow(source, options) {
	const result = evaluateExpression(source, options);
	assert.equal(result.slow, true, `${source} was not gated`);
	return result;
}

test("the slow gate is confirmable, not a cap", () => {
	assert.ok(slow("2^100", { slowDigits: 10 }).digits >= 31);
	assert.equal(value("2^100", { slowDigits: Infinity }).length, 31);

	// A literal longer than the old 100k cap now evaluates.
	assert.equal(value("1".repeat(100001)).length, 100001);

	// With the default gate, million-digit results pause instead of erroring.
	slow("2^10000000");
	slow("1e5000000");
	slow("2^100000000000");

	// An exponent that cannot be a Number is an honest error after confirming.
	failure("2^99999999999999999", { slowDigits: Infinity });
	failure("1e500000000000000000000");

	failure("1/3", { divisionPrecision: 1001 });
	failure("1/3", { divisionPrecision: -1 });
});

test("syntax and arithmetic errors carry positions", () => {
	assert.deepEqual(failure("").position, 0);
	assert.equal(failure("1+").position, 2);
	assert.equal(failure("(1").position, 2);
	assert.equal(failure("1)").position, 1);
	assert.equal(failure("1..2").position, 2);
	assert.equal(failure("1/0").position, 1);
	assert.equal(failure("1/0").error, "Division by zero");
	assert.equal(failure("abc").position, 0);
	assert.equal(failure("1 2").position, 2);
	assert.equal(failure(".").position, 0);
	assert.equal(failure("2^1.5").position, 2);
});

// Deterministic PRNG so a failing random case can be replayed.
function randomGenerator(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function expressionGenerator(random) {
	const leaf = () => {
		const n = BigInt(Math.floor(random() * 21));
		return { source: n.toString(), value: { num: n, den: 1n } };
	};

	const expression = (depth) => {
		if (depth <= 0) return leaf();
		const kind = Math.floor(random() * 6);
		if (kind < 2) {
			const inner = expression(depth - 1);
			return {
				source: `(-${inner.source})`,
				value: { num: -inner.value.num, den: inner.value.den },
			};
		}
		if (kind === 2) {
			const inner = expression(depth - 1);
			const exponent = BigInt(Math.floor(random() * 4));
			return {
				source: `(${inner.source})^${exponent}`,
				value: {
					num: inner.value.num ** exponent,
					den: inner.value.den ** exponent,
				},
			};
		}

		const left = expression(depth - 1);
		const right = expression(depth - 1);
		let op = ["+", "-", "*", "/"][Math.floor(random() * 4)];
		// Division by zero is not part of this property; use addition instead.
		if (op === "/" && right.value.num === 0n) op = "+";

		const { num: ln, den: ld } = left.value;
		const { num: rn, den: rd } = right.value;
		let value;
		if (op === "+") value = { num: ln * rd + rn * ld, den: ld * rd };
		else if (op === "-") value = { num: ln * rd - rn * ld, den: ld * rd };
		else if (op === "*") value = { num: ln * rn, den: ld * rd };
		else {
			value = { num: ln * rd, den: ld * rn };
			// Keep the denominator positive so the tolerance math is signed.
			if (value.den < 0n) value = { num: -value.num, den: -value.den };
		}

		return { source: `(${left.source}${op}${right.source})`, value };
	};

	return () => expression(3);
}

function textToRational(text) {
	const negative = text.startsWith("-");
	const body = negative ? text.slice(1) : text;
	const [integer, fraction = ""] = body.split(".");
	const num = BigInt((integer || "0") + fraction);
	return {
		num: negative ? -num : num,
		den: 10n ** BigInt(fraction.length),
	};
}

// |actual - expected| <= 1e-12 * max(1, |expected|), all in BigInt.
function withinTolerance(actual, expected) {
	const difference = actual.num * expected.den - expected.num * actual.den;
	const differenceDen = actual.den * expected.den;
	const absoluteDifference = difference < 0n ? -difference : difference;
	const absoluteExpected = expected.num < 0n ? -expected.num : expected.num;
	const scale =
		expected.den > absoluteExpected ? expected.den : absoluteExpected;
	return (
		absoluteDifference * 10n ** 12n * expected.den <=
		differenceDen * scale
	);
}

test("random expressions agree with exact rational arithmetic", () => {
	const random = randomGenerator(0x5eed);
	const next = expressionGenerator(random);
	for (let i = 0; i < 3000; i += 1) {
		const { source, value: expected } = next();
		const result = evaluateExpression(source);
		assert.equal(
			result.ok,
			true,
			`${source}: ${result.error} at ${result.position}`,
		);
		assert.ok(
			withinTolerance(textToRational(result.text), expected),
			`${source}: ${result.text} is not within 1e-12 of ${expected.num}/${expected.den}`,
		);
	}
});
