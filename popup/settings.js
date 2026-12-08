// User settings: stored with the extension storage API (synced across a user's
// devices where the browser supports it). Loaded in <head> so the saved theme is
// applied before the popup paints, avoiding a light/dark flash.
"use strict";

const SETTINGS_DEFAULTS = {
  theme: "system",        // "system" | "light" | "dark"
  nameStyle: "full",      // compact view: "full" (Winnipeg Jets) | "nickname" (Jets) | "abbrev" (WPG)
  favorites: [],          // team abbrevs pinned to the top and highlighted
  hideScores: false,      // spoiler mode: hide scores in the compact view until a game is opened
  showRecords: true,      // W-L-OTL record next to each team name, updated once a game is final
  standingsView: "wildcard", // "wildcard" | "division" | "conference" | "league"
  refreshSeconds: 30,     // live refresh interval; 0 = off
  sortOrder: "status",    // "status" (live, upcoming, final) | "time" (puck drop)
};

const Settings = (() => {
  const extApi = globalThis.browser ?? globalThis.chrome;
  const area = extApi?.storage?.sync ?? extApi?.storage?.local;
  const THEME_CACHE = "nhlScoresTheme"; // synchronous copy so the first paint has the right theme

  let current = { ...SETTINGS_DEFAULTS };
  const listeners = [];

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_CACHE, theme); } catch { /* storage disabled */ }
  }

  // Run immediately, before <body> renders.
  try { applyTheme(localStorage.getItem(THEME_CACHE) || SETTINGS_DEFAULTS.theme); } catch { applyTheme("system"); }

  async function load() {
    try {
      const saved = area
        ? await area.get("settings")
        : { settings: JSON.parse(localStorage.getItem("nhlScoresSettings") || "null") };
      current = { ...SETTINGS_DEFAULTS, ...(saved?.settings || {}) };
    } catch {
      current = { ...SETTINGS_DEFAULTS };
    }
    applyTheme(current.theme);
    return current;
  }

  async function save(patch) {
    current = { ...current, ...patch };
    applyTheme(current.theme);
    try {
      if (area) await area.set({ settings: current });
      else localStorage.setItem("nhlScoresSettings", JSON.stringify(current));
    } catch (err) {
      console.warn("Couldn't save settings", err);
    }
    listeners.forEach((fn) => fn(current, patch));
    return current;
  }

  return {
    load,
    save,
    reset: () => save({ ...SETTINGS_DEFAULTS }),
    get: () => current,
    onChange: (fn) => listeners.push(fn),
    isDark: () => current.theme === "dark" ||
      (current.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches),
  };
})();
