// Thin wrapper around the public (unofficial, key-free) NHL web API.
// Docs collected by the community: https://github.com/Zmalski/NHL-API-Reference
"use strict";

const NHL_API_BASE = "https://api-web.nhle.com/v1";
const NHL_API_ORIGIN = "https://api-web.nhle.com/*";

async function nhlGet(path) {
  const res = await fetch(NHL_API_BASE + path, { cache: "no-store" });
  if (!res.ok) throw new Error(`NHL API returned ${res.status} for ${path}`);
  return res.json();
}

const NhlApi = {
  /** Scoreboard for a date ("YYYY-MM-DD"), or NHL's current day when omitted. */
  scores(date) {
    return nhlGet(date ? `/score/${date}` : "/score/now");
  },

  /** Line score, shots by period and team stats (sog, hits, PIM, PP, faceoffs…). */
  gameDetail(gameId) {
    return nhlGet(`/gamecenter/${gameId}/right-rail`);
  },

  /** League standings as of the end of a date ("YYYY-MM-DD"), or right now when omitted. */
  standings(date) {
    return nhlGet(date ? `/standings/${date}` : "/standings/now");
  },

  /** Every season with standings, including its end date and format (ties, wildcard…). */
  standingsSeasons() {
    return nhlGet("/standings-season");
  },

  /** Every game in the week starting on a date ("YYYY-MM-DD"), in any season. */
  schedule(date) {
    return nhlGet(`/schedule/${date}`);
  },

  /** Per-player box score; used for goaltender lines. */
  boxscore(gameId) {
    return nhlGet(`/gamecenter/${gameId}/boxscore`);
  },
};
