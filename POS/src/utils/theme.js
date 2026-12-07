const THEME_MODE_KEYS = [
	"pos-theme",
	"pos_theme",
	"pos-next-theme",
	"pos_next_theme",
	"posnext-theme",
	"POS-theme",
	"theme",
];

const DESK_MODE_KEYS = ["data-theme-mode", "data-theme"];

const POS_MODE_KEYS = THEME_MODE_KEYS.filter((key) => key !== "theme");



const systemPrefersDark = () => {
	try {
		return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
	} catch {
		return false;
	}
};

const normalizeMode = (value) => {
	if (typeof value !== "string") return null;
	const mode = value.trim().toLowerCase();
	if (!mode) return null;
	if (mode === "dark") return "dark";
	if (mode === "light") return "light";
	if (["automatic", "auto", "system", "user", "default"].includes(mode)) return "automatic";
	return null;
};

const readStorageMode = (keys) => {
	for (const key of keys) {
		try {
			const mode = normalizeMode(window.localStorage.getItem(key));
			if (mode) return mode;
		} catch {
			// localStorage can be blocked; fall through.
		}
	}
	return null;
};

const readGlobalMode = () => {
	const globals = [window, window.parent, window.top].filter(Boolean);
	for (const w of globals) {
		try {
			const frappe = w.frappe || w.Frappe;
			const boot = frappe?.boot || w.boot;
			for (const value of [
				w.__POS_THEME__,
				w.__POS_NEXT_THEME__,
				w.posTheme,
				w.pos_theme,
				w.desk_theme,
				boot?.desk_theme,
				boot?.deskTheme,
				boot?.theme,
			]) {
				const mode = normalizeMode(value);
				if (mode) return mode;
			}
		} catch {
			// Cross-origin parent access can throw; standalone POS still works.
		}
	}
	return null;
};

const readDomMode = () => {
	const docs = [document];
	try {
		if (window.parent?.document) docs.push(window.parent.document);
	} catch {}
	try {
		if (window.top?.document) docs.push(window.top.document);
	} catch {}

	for (const doc of docs) {
		const root = doc?.documentElement;
		if (!root) continue;

		// `data-theme-mode` is Frappe Desk's selection; `data-theme` is resolved light/dark.
		const mode = normalizeMode(root.getAttribute("data-theme-mode"));
		if (mode === "automatic") return "automatic";
		if (mode === "light" || mode === "dark") return mode;

		const resolved = normalizeMode(root.getAttribute("data-theme"));
		if (resolved === "light" || resolved === "dark") return resolved;
	}
	return null;
};

const readFrappeLocalStorageMode = () => {
	// Frappe's own key is `theme`; POS-specific keys are handled separately.
	try {
		const mode = normalizeMode(window.localStorage.getItem("theme"));
		if (mode) return mode;
	} catch {}
	return null;
};

export const getPosThemeMode = () => {
	// A POS-local user preference wins; otherwise follow Frappe Desk; otherwise OS.
	return readStorageMode(THEME_MODE_KEYS.filter((key) => key !== "theme")) ?? readGlobalMode() ?? readDomMode() ?? readFrappeLocalStorageMode() ?? "automatic";
};

export const resolvePosTheme = (mode = getPosThemeMode()) => {
	const selected = normalizeMode(mode) ?? "automatic";
	if (selected === "dark") return "dark";
	if (selected === "light") return "light";
	return systemPrefersDark() ? "dark" : "light";
};

const setAttr = (root, name, value) => {
	if (root.getAttribute(name) !== value) root.setAttribute(name, value);
};

export const applyPosTheme = () => {
	const selected = getPosThemeMode();
	const resolved = resolvePosTheme(selected);
	const root = document.documentElement;
	const mode = normalizeMode(selected) ?? "automatic";
	const isDark = resolved === "dark";

	setAttr(root, "data-theme", resolved);
	setAttr(root, "data-theme-mode", mode);
	setAttr(root, "data-pos-theme", resolved);
	if (root.classList.contains("dark") !== isDark) root.classList.toggle("dark", isDark);
	if (root.classList.contains("pos-dark") !== isDark) root.classList.toggle("pos-dark", isDark);
	if (root.style.colorScheme !== resolved) root.style.colorScheme = resolved;

	return resolved;
};

export const setPosTheme = (mode) => {
	const selected = normalizeMode(mode) ?? "automatic";
	if (selected === "automatic") {
		clearPosTheme();
		return selected;
	}

	try {
		window.localStorage.setItem("pos-theme", selected);
	} catch {}
	applyPosTheme();
	window.dispatchEvent(new CustomEvent("pos-theme-changed", { detail: { mode: selected, theme: resolvePosTheme(selected) } }));
	return selected;
};

export const clearPosTheme = () => {
	// `automatic` means no POS override: use Frappe Desk's setting, then OS preference.
	for (const key of POS_MODE_KEYS) {
		try {
			window.localStorage.removeItem(key);
		} catch {}
	}

	const root = document.documentElement;
	root.removeAttribute("data-theme-mode");
	root.removeAttribute("data-theme");
	applyPosTheme();
	window.dispatchEvent(
		new CustomEvent("pos-theme-changed", {
			detail: { mode: getPosThemeMode(), theme: resolvePosTheme() },
		})
	);
	return "automatic";
};

let mediaQuery = null;
let observer = null;
let parentObserver = null;
let initialized = false;

export const initTheme = () => {
	applyPosTheme();
	if (initialized) return;
	initialized = true;

	mediaQuery = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
	mediaQuery?.addEventListener?.("change", applyPosTheme);
	// Safari fallback.
	if (mediaQuery?.addListener) mediaQuery.addListener(applyPosTheme);

	window.addEventListener("storage", applyPosTheme);
	window.addEventListener("frappe:theme-changed", applyPosTheme);
	window.addEventListener("frappe:desk-theme-changed", applyPosTheme);
	window.addEventListener("pos-theme-changed", applyPosTheme);

	const options = { attributes: true, attributeFilter: ["data-theme", "data-theme-mode", "class"] };
	observer = new MutationObserver(applyPosTheme);
	observer.observe(document.documentElement, options);

	try {
		const parentRoot = window.parent?.document?.documentElement;
		if (parentRoot && parentRoot !== document.documentElement) {
			parentObserver = new MutationObserver(applyPosTheme);
			parentObserver.observe(parentRoot, options);
		}
	} catch {}

	window.POSNext = {
		...(window.POSNext || {}),
		setTheme: setPosTheme,
		clearTheme: clearPosTheme,
		applyTheme: applyPosTheme,
		themeMode: getPosThemeMode,
	};
};

export const destroyTheme = () => {
	observer?.disconnect();
	parentObserver?.disconnect();
	mediaQuery?.removeEventListener?.("change", applyPosTheme);
	mediaQuery?.removeListener?.(applyPosTheme);
	initialized = false;
};
