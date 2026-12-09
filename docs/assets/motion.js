// Shared motion layer: short one-shot transitions for sections, groups,
// data bars, counters and small UI feedback.
//
// Everything here is opt-in from JavaScript and skipped when the visitor asks
// for reduced motion, so the page stays complete without it.

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const canAnimate = !reduceMotion.matches && !document.hidden;

document.documentElement.classList.add("motion");

function observeOnce(elements, className, onSeen) {
	if (!canAnimate) return;
	if (!("IntersectionObserver" in window)) {
		for (const element of elements) {
			element.classList.add(className);
			if (onSeen) onSeen(element);
		}
		return;
	}
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				entry.target.classList.add(className);
				if (onSeen) onSeen(entry.target);
				observer.unobserve(entry.target);
			}
		},
		{ rootMargin: "0px 0px -8% 0px", threshold: 0.05 },
	);
	for (const element of elements) observer.observe(element);
}

function belowFold(element) {
	return element.getBoundingClientRect().top >= window.innerHeight;
}

function initSectionReveal() {
	// Only sections below the fold get the reveal class, so nothing already on
	// screen is hidden for a frame.
	const sections = [...document.querySelectorAll("main section")].filter(belowFold);
	for (const section of sections) section.classList.add("reveal");
	observeOnce(sections, "is-visible");
}

function initGroupReveal() {
	// Cards, list links and table rows enter in a short stagger.
	const groups = document.querySelectorAll(".card-grid, .style-grid, .link-list");
	const children = [];
	for (const group of groups) {
		for (const child of group.children) {
			if (!belowFold(child)) continue;
			child.classList.add("reveal");
			child.style.setProperty("--stagger-index", Math.min(children.length, 5));
			children.push(child);
		}
	}
	const rows = [];
	for (const row of document.querySelectorAll("tbody tr")) {
		if (!belowFold(row)) continue;
		row.classList.add("reveal");
		row.style.setProperty("--stagger-index", Math.min(rows.length, 5));
		rows.push(row);
	}
	observeOnce([...children, ...rows], "is-visible");
}

function formatCount(value, decimals, grouped, prefix, suffix) {
	let text = value.toFixed(decimals);
	if (grouped) {
		const [whole, fraction] = text.split(".");
		text = Number(whole).toLocaleString("en-US");
		if (fraction) text += `.${fraction}`;
	}
	return prefix + text + suffix;
}

function animateCount(element, match) {
	const target = Number.parseFloat(match[2].replaceAll(",", ""));
	if (!Number.isFinite(target)) return;
	const decimals = (match[2].split(".")[1] ?? "").length;
	const grouped = match[2].includes(",");
	const start = performance.now();

	function frame(now) {
		const progress = Math.min(1, (now - start) / 180);
		const eased = 1 - (1 - progress) ** 3;
		element.textContent = formatCount(
			target * eased,
			decimals,
			grouped,
			match[1],
			match[3],
		);
		if (progress < 1) requestAnimationFrame(frame);
		else element.textContent = match[0];
	}
	requestAnimationFrame(frame);
}

function initCounters() {
	if (!canAnimate) return;
	const counters = [];
	for (const element of document.querySelectorAll("[data-count]")) {
		if (!belowFold(element)) continue;
		const match = element.textContent.trim().match(/^(\D*)([\d,]+(?:\.\d+)?)(.*)$/);
		if (!match) continue;
		element.textContent = formatCount(0, (match[2].split(".")[1] ?? "").length, match[2].includes(","), match[1], match[3]);
		counters.push([element, match]);
	}
	observeOnce(
		counters.map(([element]) => element),
		"is-counted",
		(element) => {
			const entry = counters.find(([candidate]) => candidate === element);
			if (entry) animateCount(entry[0], entry[1]);
		},
	);
}

function initResultFlash() {
	const result = document.querySelector("#result");
	if (!result || !canAnimate) return;
	new MutationObserver(() => {
		result.classList.add("is-updating");
		setTimeout(() => result.classList.remove("is-updating"), 140);
	}).observe(result, { childList: true, characterData: true, subtree: true });
}

function initCopyFeedback() {
	if (!canAnimate) return;
	for (const target of document.querySelectorAll("#copy-result, .code-copy")) {
		target.addEventListener("click", () => {
			target.classList.remove("copied");
			void target.offsetWidth;
			target.classList.add("copied");
			setTimeout(() => target.classList.remove("copied"), 140);
		});
	}
}

initSectionReveal();
initGroupReveal();
observeOnce(document.querySelectorAll(".data-bar"), "is-grown");
initCounters();
initResultFlash();
initCopyFeedback();
