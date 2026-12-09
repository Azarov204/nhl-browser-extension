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

  if (!(path in window.FIXTURES)) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => structuredClone(window.FIXTURES[path]) };
};

// The page's clock starts on the day of the saved games, in the user's time zone,
// so "today" is predictable. Tests can move it with setClock("2026-12-02T23:59:00").
const RealDate = Date;
let clockOffset = 0;
const setClock = (localTime) => { clockOffset = new RealDate(localTime).getTime() - RealDate.now(); };
window.Date = class extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + clockOffset);
  }
  static now() { return RealDate.now() + clockOffset; }
};
setClock("2026-12-02T12:00:00");
