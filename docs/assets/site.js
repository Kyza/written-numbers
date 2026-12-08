// Shared page behaviour: theme switching and code-block copy buttons.
//
// The theme is applied before first paint by a tiny inline script in each
// page's <head>; this module only renders the button state and cycles it.

const THEME_KEY = "written-numbers:theme";
const THEMES = ["auto", "dark", "light"];

function storedTheme() {
	try {
		const value = localStorage.getItem(THEME_KEY);
		return THEMES.includes(value) ? value : "auto";
	} catch {
		return "auto";
	}
}

function applyTheme(theme) {
	const root = document.documentElement;
	if (theme === "auto") {
		root.removeAttribute("data-theme");
	} else {
		root.dataset.theme = theme;
	}
	try {
		localStorage.setItem(THEME_KEY, theme);
	} catch {
		// Storage can be disabled; the theme still applies for this page.
	}
}

function initTheme() {
	for (const button of document.querySelectorAll("[data-theme-toggle]")) {
		let theme = storedTheme();
		const label = () =>
			`${theme.charAt(0).toUpperCase()}${theme.slice(1)} theme`;
		button.textContent = label();
		button.addEventListener("click", () => {
			theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
			applyTheme(theme);
			button.textContent = label();
		});
	}
}

function initCodeCopy() {
	for (const block of document.querySelectorAll(".code-block")) {
		const code = block.querySelector("pre code");
		const button = block.querySelector(".code-copy");
		if (!code || !button) continue;

		button.addEventListener("click", async () => {
			const text = code.textContent;
			try {
				if (navigator.clipboard && window.isSecureContext) {
					await navigator.clipboard.writeText(text);
				} else {
					fallbackCopy(text);
				}
				flash(button, "Copied");
			} catch {
				flash(button, "Copy failed");
			}
		});
	}
}

// Copies through a hidden textarea for browsers without the async clipboard
// API (or pages served over plain http).
function fallbackCopy(text) {
	const area = document.createElement("textarea");
	area.value = text;
	area.setAttribute("readonly", "");
	area.style.position = "fixed";
	area.style.opacity = "0";
	document.body.append(area);
	area.select();
	const copied = document.execCommand("copy");
	area.remove();
	if (!copied) throw new Error("copy command rejected");
}

function flash(button, text) {
	const original = button.dataset.label || button.textContent;
	button.dataset.label = original;
	button.textContent = text;
	setTimeout(() => {
		button.textContent = original;
	}, 1200);
}

// Highlights the table-of-contents entry for the section in view.
function initTocHighlight() {
	const links = [...document.querySelectorAll(".docs-toc a[href^='#']")];
	if (!links.length) return;
	const targets = links
		.map((link) => document.getElementById(link.hash.slice(1)))
		.filter(Boolean);
	if (!targets.length) return;

	const setActive = (id) => {
		for (const link of links) {
			link.classList.toggle("active", link.hash === `#${id}`);
		}
	};

	const observer = new IntersectionObserver(
		(entries) => {
			const visible = entries
				.filter((entry) => entry.isIntersecting)
				.sort((a, b) => a.target.offsetTop - b.target.offsetTop);
			if (visible.length) setActive(visible[0].target.id);
		},
		{ rootMargin: "-20% 0px -65% 0px", threshold: 0 },
	);
	for (const target of targets) observer.observe(target);
}

initTheme();
initCodeCopy();
initTocHighlight();
