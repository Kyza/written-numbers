// Shared motion layer: short one-shot transitions for sections and data bars.
//
// Everything here is opt-in from JavaScript and skipped when the visitor asks
// for reduced motion, so the page stays complete without it.

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function observeOnce(elements, className) {
	if (reduceMotion.matches || !("IntersectionObserver" in window)) return;
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				entry.target.classList.add(className);
				observer.unobserve(entry.target);
			}
		},
		{ rootMargin: "0px 0px -8% 0px", threshold: 0.05 },
	);
	for (const element of elements) observer.observe(element);
}

function initSectionReveal() {
	// Only sections below the fold get the reveal class, so nothing already on
	// screen is hidden for a frame.
	const sections = [...document.querySelectorAll("main section")].filter(
		(section) => section.getBoundingClientRect().top >= window.innerHeight,
	);
	for (const section of sections) section.classList.add("reveal");
	observeOnce(sections, "is-visible");
}

function initBarReveal() {
	observeOnce(document.querySelectorAll(".data-bar"), "is-grown");
}

initSectionReveal();
initBarReveal();
