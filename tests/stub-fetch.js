// Replaces network calls with the saved responses in fixtures.js, so tests are
// repeatable and work offline. Tests can inspect `fetchLog` and use `failingPaths`.
"use strict";

const fetchLog = [];
const failingPaths = new Set();

// Nothing is answered until every script has loaded, as happens with a real network.
let releaseFetches;
const fetchesReleased = new Promise((resolve) => { releaseFetches = resolve; });

window.fetch = async (url) => {
  const path = String(url).replace(/^.*\/v1\//, "");
  fetchLog.push(path);
  await fetchesReleased;
  if (failingPaths.has(path)) return { ok: false, status: 500, json: async () => ({}) };

  // "Now" is the day of the saved games, which makes the current date predictable.
  const key = path === "score/now" ? "score/2026-12-02" : path;
  if (!(key in window.FIXTURES)) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => structuredClone(window.FIXTURES[key]) };
};
