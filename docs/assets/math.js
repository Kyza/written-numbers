// Exact decimal arithmetic and a recursive-descent parser for the converter.
//
// A Decimal is `{ coeff, scale }` with value `coeff * 10^-scale`; a negative
// scale is an integer with trailing zeros. Coefficients are native BigInt, so
// multiplication and conversion use V8's subquadratic algorithms instead of a
// handwritten O(n^2) decimal library.

// Results above this many digits are gated, not refused: the caller is asked
// once and can retry with a higher `slowDigits`. There is no hard size cap.
export const SLOW_DIGITS = 2_000_000;
const DIVISION_PRECISION = 50;
const MAX_DIVISION_PRECISION = 1_000;
// Guards the recursive descent against a stack overflow on deeply nested input.
const MAX_DEPTH = 1_000;

const ZERO = Object.freeze({ coeff: 0n, scale: 0 });
const ONE = Object.freeze({ coeff: 1n, scale: 0 });

class MathError extends Error {
	constructor(message, position) {
		super(message);
		this.position = position;
	}
}

// A result big enough to be slow. The caller may retry the same expression
// with a higher `slowDigits` after confirming.
class SlowResult extends Error {
	constructor(digits, position) {
		super("Result is large");
		this.digits = digits;
		this.position = position;
	}
}

function isDigit(char) {
	return char >= "0" && char <= "9";
}

function digitsOf(coeff) {
	if (coeff === 0n) return 1;
	return (coeff < 0n ? -coeff : coeff).toString().length;
}

function pow10(power) {
	return 10n ** BigInt(power);
}

// Trims trailing zeros from the coefficient, keeping the value unchanged.
function normalize(coeff, scale) {
	if (coeff === 0n) return ZERO;
	if (coeff % 10n !== 0n) return { coeff, scale };
	const text = coeff.toString();
	let end = text.length;
	while (end > 1 && text.charCodeAt(end - 1) === 48) end -= 1;
	return {
		coeff: BigInt(text.slice(0, end)),
		scale: scale - (text.length - end),
	};
}

// Length of the plain decimal string without building it.
function plainLength(decimal) {
	if (decimal.coeff === 0n) return 1;
	const size = digitsOf(decimal.coeff);
	const sign = decimal.coeff < 0n ? 1 : 0;
	const scale = decimal.scale;
	if (scale <= 0) return sign + size - scale;
	if (size > scale) return sign + size + 1;
	return sign + 2 + scale;
}

// Gates a result that would be slow to build before it reaches the DOM.
function checkResult(decimal, position, slowDigits) {
	const digits = Math.max(digitsOf(decimal.coeff), plainLength(decimal));
	if (digits > slowDigits) throw new SlowResult(digits, position);
	return decimal;
}

function toPlainString(decimal) {
	if (decimal.coeff === 0n) return "0";
	const negative = decimal.coeff < 0n;
	const digits = (negative ? -decimal.coeff : decimal.coeff).toString();
	const scale = decimal.scale;
	let text;
	if (scale <= 0) {
		text = digits + "0".repeat(-scale);
	} else if (digits.length > scale) {
		const split = digits.length - scale;
		text = `${digits.slice(0, split)}.${digits.slice(split)}`;
	} else {
		text = `0.${"0".repeat(scale - digits.length)}${digits}`;
	}
	return negative ? `-${text}` : text;
}

function negate(decimal) {
	if (decimal.coeff === 0n) return ZERO;
	return { coeff: -decimal.coeff, scale: decimal.scale };
}

function add(left, right, position, slowDigits) {
	if (left.coeff === 0n) return right;
	if (right.coeff === 0n) return left;
	const scale = Math.max(left.scale, right.scale);
	const shiftLeft = scale - left.scale;
	const shiftRight = scale - right.scale;
	if (
		shiftLeft + digitsOf(left.coeff) > slowDigits + 1 ||
		shiftRight + digitsOf(right.coeff) > slowDigits + 1
	) {
		throw new SlowResult(
			Math.max(
				shiftLeft + digitsOf(left.coeff),
				shiftRight + digitsOf(right.coeff),
			),
			position,
		);
	}
	const coeff =
		left.coeff * pow10(shiftLeft) + right.coeff * pow10(shiftRight);
	return checkResult(normalize(coeff, scale), position, slowDigits);
}

function multiply(left, right, position, slowDigits) {
	if (left.coeff === 0n || right.coeff === 0n) return ZERO;
	const digits = digitsOf(left.coeff) + digitsOf(right.coeff);
	if (digits > slowDigits + 1) throw new SlowResult(digits, position);
	return checkResult(
		normalize(left.coeff * right.coeff, left.scale + right.scale),
		position,
		slowDigits,
	);
}

function divide(dividend, divisor, precision, position, slowDigits) {
	if (divisor.coeff === 0n) throw new MathError("Division by zero", position);
	const numeratorAbs = dividend.coeff < 0n ? -dividend.coeff : dividend.coeff;
	const divisorAbs = divisor.coeff < 0n ? -divisor.coeff : divisor.coeff;
	if (numeratorAbs === 0n) return ZERO;

	const negative = (dividend.coeff < 0n) !== (divisor.coeff < 0n);
	const numeratorDigits = digitsOf(numeratorAbs);
	const divisorDigits = digitsOf(divisorAbs);
	// quotient = numerator * 10^shift / divisor, rounded half-up.
	const shift = precision + divisor.scale - dividend.scale;
	const magnitude = shift + numeratorDigits - divisorDigits;
	if (magnitude > slowDigits + 1) {
		throw new SlowResult(magnitude, position);
	}
	// |quotient| < 10^(magnitude + 1) <= 0.1, so it rounds to zero.
	if (magnitude < -1) return ZERO;

	let numerator = numeratorAbs;
	let denominator = divisorAbs;
	if (shift >= 0) numerator *= pow10(shift);
	else denominator *= pow10(-shift);

	let quotient = numerator / denominator;
	if ((numerator % denominator) * 2n >= denominator) quotient += 1n;
	return checkResult(
		normalize(negative ? -quotient : quotient, precision),
		position,
		slowDigits,
	);
}

function powBigInt(base, exponent) {
	let result = 1n;
	let factor = base;
	let remaining = exponent;
	while (remaining > 0) {
		if (remaining & 1) result *= factor;
		remaining >>= 1;
		if (remaining) factor *= factor;
	}
	return result;
}

// Returns the exponent as a Number, or null when it is beyond Number's exact
// integer range (or not an integer).
function exponentNumber(exponent) {
	if (exponent.scale > 0) return null;
	const big = exponent.coeff * pow10(-exponent.scale);
	if (big > 9007199254740991n || big < -9007199254740991n) return null;
	return Number(big);
}

// Powers are exact. A negative exponent is exact when the base is a power of
// ten; otherwise it is the reciprocal computed at DIVISION_PRECISION, like
// division itself. 0^0 is 1 and 0 to a negative power is a division by zero.
function power(base, exponentNode, precision, position, slowDigits) {
	const exponent = exponentNode.value;
	if (exponent.scale > 0) {
		throw new MathError("Exponent must be an integer", exponentNode.pos);
	}
	const value = exponentNumber(exponent);
	const baseDigits = digitsOf(base.coeff);
	if (value === null) {
		// Beyond Number's exact range. Gate it; if the caller already
		// confirmed, say plainly that it cannot be computed.
		const estimate = Math.max(10_000_000, baseDigits) * baseDigits;
		if (estimate > slowDigits) {
			throw new SlowResult(estimate, exponentNode.pos);
		}
		throw new MathError("Exponent is too large to compute", exponentNode.pos);
	}
	if (value === 0) return ONE;
	if (base.coeff === 0n) {
		if (value < 0) throw new MathError("Division by zero", position);
		return ZERO;
	}

	const magnitude = Math.abs(value);
	if (
		magnitude * baseDigits > slowDigits ||
		magnitude * Math.max(0, baseDigits - base.scale) > slowDigits
	) {
		throw new SlowResult(
			Math.max(
				magnitude * baseDigits,
				magnitude * Math.max(0, baseDigits - base.scale),
			),
			exponentNode.pos,
		);
	}

	if (base.coeff === 1n || base.coeff === -1n) {
		const sign = base.coeff < 0n && magnitude % 2 === 1 ? -1n : 1n;
		return checkResult(
			{ coeff: sign, scale: base.scale * value },
			exponentNode.pos,
			slowDigits,
		);
	}

	const raised = normalize(
		powBigInt(base.coeff, magnitude),
		base.scale * magnitude,
	);
	if (value > 0) return checkResult(raised, exponentNode.pos, slowDigits);
	return divide(ONE, raised, precision, position, slowDigits);
}

class Parser {
	constructor(source, precision, slowDigits) {
		this.source = source;
		this.index = 0;
		this.depth = 0;
		this.precision = precision;
		this.slowDigits = slowDigits;
	}

	skipWhitespace() {
		while (this.index < this.source.length) {
			const code = this.source.charCodeAt(this.index);
			const space =
				code === 32 ||
				code === 9 ||
				code === 10 ||
				code === 13 ||
				code === 12 ||
				code === 11;
			if (!space) break;
			this.index += 1;
		}
	}

	enter(position) {
		this.depth += 1;
		if (this.depth > MAX_DEPTH) {
			throw new MathError("Expression is nested too deeply", position);
		}
	}

	leave() {
		this.depth -= 1;
	}

	parse() {
		this.skipWhitespace();
		if (this.index >= this.source.length) {
			throw new MathError("Expected a number", 0);
		}
		const node = this.parseExpression();
		this.skipWhitespace();
		if (this.index < this.source.length) {
			throw new MathError(
				`Unexpected "${this.source[this.index]}"`,
				this.index,
			);
		}
		return node;
	}

	parseExpression() {
		let left = this.parseTerm();
		for (;;) {
			this.skipWhitespace();
			const char = this.source[this.index];
			if (char !== "+" && char !== "-") return left;
			const position = this.index;
			this.index += 1;
			const right = this.parseTerm();
			const value =
				char === "+"
					? add(left.value, right.value, position, this.slowDigits)
					: add(
							left.value,
							negate(right.value),
							position,
							this.slowDigits,
						);
			left = { value, pos: left.pos };
		}
	}

	parseTerm() {
		let left = this.parseUnary();
		for (;;) {
			this.skipWhitespace();
			const char = this.source[this.index];
			if (char !== "*" && char !== "/") return left;
			const position = this.index;
			this.index += 1;
			const right = this.parseUnary();
			const value =
				char === "*"
					? multiply(
							left.value,
							right.value,
							position,
							this.slowDigits,
						)
					: divide(
							left.value,
							right.value,
							this.precision,
							position,
							this.slowDigits,
						);
			left = { value, pos: left.pos };
		}
	}

	parseUnary() {
		this.skipWhitespace();
		const position = this.index;
		const char = this.source[position];
		if (char === "-" || char === "+") {
			this.index += 1;
			const operand = this.parsePower();
			return {
				value: char === "-" ? negate(operand.value) : operand.value,
				pos: position,
			};
		}
		return this.parsePower();
	}

	parsePower() {
		const base = this.parsePrimary();
		this.skipWhitespace();
		if (this.source[this.index] !== "^") return base;
		const position = this.index;
		this.index += 1;
		this.enter(position);
		try {
			const exponent = this.parseUnary();
			return {
				value: power(
					base.value,
					exponent,
					this.precision,
					position,
					this.slowDigits,
				),
				pos: base.pos,
			};
		} finally {
			this.leave();
		}
	}

	parsePrimary() {
		this.skipWhitespace();
		const position = this.index;
		const char = this.source[position];
		if (char === "(") {
			this.index += 1;
			this.enter(position);
			let inner;
			try {
				inner = this.parseExpression();
			} finally {
				this.leave();
			}
			this.skipWhitespace();
			if (this.source[this.index] !== ")") {
				throw new MathError('Expected ")"', this.index);
			}
			this.index += 1;
			return { value: inner.value, pos: position };
		}
		if (char === undefined) {
			throw new MathError("Expected a number", position);
		}
		if (isDigit(char) || char === ".") {
			return { value: this.parseNumber(), pos: position };
		}
		throw new MathError(`Unexpected "${char}"`, position);
	}

	parseNumber() {
		const start = this.index;
		let integer = "";
		let fraction = "";
		while (isDigit(this.source[this.index])) {
			integer += this.source[this.index];
			this.index += 1;
		}
		if (this.source[this.index] === ".") {
			this.index += 1;
			while (isDigit(this.source[this.index])) {
				fraction += this.source[this.index];
				this.index += 1;
			}
		}
		if (integer === "" && fraction === "") {
			throw new MathError('Unexpected "."', start);
		}

		let exponent = 0;
		const marker = this.source[this.index];
		if (marker === "e" || marker === "E") {
			this.index += 1;
			let sign = 1;
			if (this.source[this.index] === "+" || this.source[this.index] === "-") {
				if (this.source[this.index] === "-") sign = -1;
				this.index += 1;
			}
			const exponentPosition = this.index;
			let exponentDigits = "";
			while (isDigit(this.source[this.index])) {
				exponentDigits += this.source[this.index];
				this.index += 1;
			}
			if (exponentDigits === "") {
				throw new MathError(
					"Expected exponent digits",
					exponentPosition,
				);
			}
			const magnitude = Number(exponentDigits);
			if (!Number.isSafeInteger(magnitude)) {
				throw new MathError("Exponent is too large", exponentPosition);
			}
			if (magnitude > this.slowDigits) {
				throw new SlowResult(magnitude, exponentPosition);
			}
			exponent = sign * magnitude;
		}

		const digits = integer + fraction;
		const coeff = BigInt(digits === "" ? "0" : digits);
		const scale = fraction.length - exponent;
		return checkResult(normalize(coeff, scale), start, this.slowDigits);
	}
}

/**
 * Evaluates an exact decimal expression.
 *
 * Returns `{ ok: true, text, digits }` with the plain decimal result,
 * `{ ok: false, slow: true, digits, position }` when the result would be slow
 * to build, or `{ ok: false, error, position }` for a syntax or arithmetic
 * error. The optional `divisionPrecision` (0-1000, default 50) sets the
 * fraction digits a non-terminating division keeps; `slowDigits` (default
 * `SLOW_DIGITS`) sets the gate, and `Infinity` disables it after confirmation.
 */
export function evaluateExpression(source, options = {}) {
	const precision = options.divisionPrecision ?? DIVISION_PRECISION;
	const slowDigits = options.slowDigits ?? SLOW_DIGITS;
	if (
		!Number.isInteger(precision) ||
		precision < 0 ||
		precision > MAX_DIVISION_PRECISION
	) {
		return {
			ok: false,
			error: `Division precision must be an integer from 0 to ${MAX_DIVISION_PRECISION}`,
			position: 0,
		};
	}
	if (typeof source !== "string") {
		return { ok: false, error: "Expression must be a string", position: 0 };
	}

	try {
		const node = new Parser(source, precision, slowDigits).parse();
		const text = toPlainString(node.value);
		const digits =
			text.length -
			(text.startsWith("-") ? 1 : 0) -
			(text.includes(".") ? 1 : 0);
		return { ok: true, text, digits };
	} catch (error) {
		if (error instanceof SlowResult) {
			return {
				ok: false,
				slow: true,
				digits: error.digits,
				error: error.message,
				position: error.position,
			};
		}
		if (error instanceof MathError) {
			return {
				ok: false,
				error: error.message,
				position: error.position,
			};
		}
		throw error;
	}
}
