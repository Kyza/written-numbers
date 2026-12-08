// Shared page behaviour: theme switching and code-block copy buttons.
//
// The theme is applied before first paint by a tiny inline script in each
// page's <head>; this module only renders the button state and cycles it.

const THEME_KEY = "written-numbers:theme";
const THEMES = ["auto", "dark", "light"];
const STYLE_KEY = "written-numbers:style";
const LAYOUT_KEY = "written-numbers:layout";
const STYLES = [
	"mocha",
	"latte",
	"terminal",
	"paper",
	"brutalist",
	"glass",
	"blueprint",
	"neon",
	"swiss",
	"rustacean",
];
const DEFAULT_STYLE = "mocha";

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
	// A chosen theme replaces a style variant; the two are alternate looks.
	root.removeAttribute("data-style");
	try {
		localStorage.removeItem(STYLE_KEY);
	} catch {
		// Storage can be disabled; the theme still applies for this page.
	}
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

function validStyle(value) {
	return STYLES.includes(value) ? value : null;
}

function storedStyle() {
	try {
		return validStyle(localStorage.getItem(STYLE_KEY));
	} catch {
		return null;
	}
}

// Applies a style to <html>. The implicit Mocha default needs no attribute.
function applyStyle(style, { persist = true, explicit = true } = {}) {
	const root = document.documentElement;
	if (style === DEFAULT_STYLE && !explicit) {
		root.removeAttribute("data-style");
	} else {
		root.dataset.style = style;
	}
	if (explicit) {
		// A chosen style owns light/dark, so it replaces the auto theme.
		root.removeAttribute("data-theme");
		try {
			localStorage.removeItem(THEME_KEY);
		} catch {
			// Storage can be disabled; the style still applies for this page.
		}
	}
	if (persist) {
		try {
			localStorage.setItem(STYLE_KEY, style);
		} catch {
			// Storage can be disabled; the style still applies for this page.
		}
	}
}

function initStyle() {
	// The lab pins Mocha so every preview is compared against the default.
	if (document.documentElement.hasAttribute("data-style-lab")) return;
	const fromQuery = validStyle(
		new URLSearchParams(location.search).get("style"),
	);
	const stored = storedStyle();
	const style = fromQuery ?? stored ?? DEFAULT_STYLE;
	applyStyle(style, {
		persist: Boolean(fromQuery),
		explicit: Boolean(fromQuery || stored),
	});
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

async function copyText(text) {
	if (navigator.clipboard && window.isSecureContext) {
		await navigator.clipboard.writeText(text);
		return;
	}
	fallbackCopy(text);
}

function initCodeCopy() {
	for (const block of document.querySelectorAll(".code-block")) {
		const code = block.querySelector("pre code");
		const button = block.querySelector(".code-copy");
		if (!code || !button) continue;

		button.addEventListener("click", async () => {
			try {
				await copyText(code.textContent);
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

// Applies the layout named by ?layout= or localStorage. The page's layout
// picker lists what it accepts; the first option is the fallback.
function initLayout() {
	const select = document.querySelector("[data-layout-select]");
	if (!select) return;

	const layouts = [...select.options].map((option) => option.value);
	const fallback = layouts[0];
	const fromQuery = new URLSearchParams(location.search).get("layout");
	let stored = null;
	try {
		stored = localStorage.getItem(LAYOUT_KEY);
	} catch {
		// Storage can be disabled; the query string still works.
	}

	let layout = fallback;
	if (fromQuery !== null) {
		layout = layouts.includes(fromQuery) ? fromQuery : fallback;
	} else if (stored !== null && layouts.includes(stored)) {
		layout = stored;
	}

	applyLayout(layout);
	select.value = layout;
	if (fromQuery !== null && layouts.includes(fromQuery)) {
		try {
			localStorage.setItem(LAYOUT_KEY, fromQuery);
		} catch {
			// Storage can be disabled; the layout still applies for this page.
		}
	}

	select.addEventListener("change", () => {
		const chosen = layouts.includes(select.value) ? select.value : fallback;
		applyLayout(chosen);
		try {
			localStorage.setItem(LAYOUT_KEY, chosen);
		} catch {
			// Storage can be disabled; the layout still applies for this page.
		}
		const params = new URLSearchParams(location.search);
		params.set("layout", chosen);
		try {
			history.replaceState(null, "", `${location.pathname}?${params}`);
		} catch {
			// replaceState is unavailable on some origins (for example file://).
		}
	});
}

function applyLayout(layout) {
	document.documentElement.dataset.layout = layout;
}

// Turns the numbers already in a table into proportional bars. The width is
// derived from the cell text, so the bar never disagrees with the figure.
function initDataBars() {
	for (const table of document.querySelectorAll("[data-bars]")) {
		const cells = [...table.querySelectorAll("tbody tr td:last-child")];
		const values = cells.map((cell) => Number.parseFloat(cell.textContent));
		const max = Math.max(...values.filter(Number.isFinite));
		if (!Number.isFinite(max) || max <= 0) continue;

		cells.forEach((cell, index) => {
			const value = values[index];
			if (!Number.isFinite(value)) return;
			const bar = document.createElement("span");
			bar.className = "data-bar";
			bar.setAttribute("aria-hidden", "true");
			bar.style.setProperty(
				"--bar-width",
				`${Math.max(2, (value / max) * 100)}%`,
			);
			cell.append(bar);
		});
	}
}

// Toggles the visual state of the example option buttons in the style lab.
function initPreviewOptions() {
	for (const button of document.querySelectorAll("[data-preview-option]")) {
		button.addEventListener("click", () => {
			const pressed = button.getAttribute("aria-pressed") === "true";
			button.setAttribute("aria-pressed", String(!pressed));
		});
	}
}

function initPreviewCopy() {
	for (const button of document.querySelectorAll("[data-copy-preview]")) {
		button.addEventListener("click", async () => {
			const result = button
				.closest(".style-card")
				?.querySelector(".style-preview-result");
			if (!result) return;
			try {
				await copyText(result.textContent.trim());
				flash(button, "Copied");
			} catch {
				flash(button, "Copy failed");
			}
		});
	}
}

function initStyleChooser() {
	for (const button of document.querySelectorAll("[data-use-style]")) {
		button.addEventListener("click", () => {
			const style = validStyle(button.dataset.useStyle);
			if (!style) return;
			applyStyle(style);
			location.href = "./index.html";
		});
	}
}

initStyle();
initLayout();
initTheme();
initDataBars();
initCodeCopy();
initTocHighlight();
initPreviewOptions();
initPreviewCopy();
initStyleChooser();
