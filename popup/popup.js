"use strict";

// Works in Firefox (browser.*) and Chrome (chrome.*); both return promises in MV3.
const ext = globalThis.browser ?? globalThis.chrome;

const LIVE_STATES = new Set(["LIVE", "CRIT"]);
const PRE_STATES = new Set(["FUT", "PRE"]);
const FINAL_STATES = new Set(["FINAL", "OFF"]);

const REFRESH_IDLE_MS = 300_000;  // when nothing is live (live interval comes from Settings)

const STAT_ROWS = [
  { key: "sog", label: "Shots on goal" },
  { key: "faceoffWinningPctg", label: "Faceoff %", format: (v) => `${Math.round(v * 100)}%` },
  { key: "powerPlay", label: "Power play" },
  { key: "pim", label: "Penalty minutes" },
  { key: "hits", label: "Hits" },
  { key: "blockedShots", label: "Blocked shots" },
  { key: "giveaways", label: "Giveaways" },
  { key: "takeaways", label: "Takeaways" },
];

const state = {
  today: null,           // "YYYY-MM-DD" on the user's clock
  date: null,            // date being viewed
  games: [],
  expandedId: null,      // only one game open at a time
  details: new Map(),    // game id -> { data, error, loading }
  records: new Map(),    // viewed date -> { abbrev: "W-L-OT" } entering that day's games
  timer: null,
  midnightTimer: null,
};

const $ = (id) => document.getElementById(id);

// ---------- DOM helper (never uses innerHTML for API data) ----------
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// ---------- formatting ----------
function ordinal(n) {
  return n + ({ 1: "st", 2: "nd", 3: "rd" }[n] || "th");
}

function periodLabel(pd, { short = false } = {}) {
  if (!pd) return "";
  if (pd.periodType === "SO") return "SO";
  if (pd.periodType === "OT") {
    const n = pd.number - (pd.maxRegulationPeriods || 3);
    return n > 1 ? `${n}OT` : "OT";
  }
  return short ? String(pd.number) : ordinal(pd.number);
}

function startTime(game) {
  return new Date(game.startTimeUTC).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function logoUrl(team) {
  return Settings.isDark() && team.logo ? team.logo.replace("_light.svg", "_dark.svg") : team.logo;
}

function parseDate(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(s, days) {
  const d = parseDate(s);
  d.setDate(d.getDate() + days);
  return formatDate(d);
}

/** Today on the user's clock. The NHL's own "current date" stays on last night's games well into the morning. */
function localToday() {
  return formatDate(new Date());
}

function msUntilMidnight(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
}

function dateLabel(s) {
  if (s === state.today) return "Today";
  if (s === shiftDate(state.today, -1)) return "Yesterday";
  if (s === shiftDate(state.today, 1)) return "Tomorrow";
  return parseDate(s).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

/** Two short lines for the right-hand status column, like Google's layout. */
function gameStatus(game) {
  const st = game.gameState;
  if (game.gameScheduleState === "PPD") return { top: "Postponed", bottom: "" };
  if (game.gameScheduleState === "CNCL") return { top: "Cancelled", bottom: "" };
  if (PRE_STATES.has(st)) return { top: startTime(game), bottom: st === "PRE" ? "Pregame" : "" };
  if (FINAL_STATES.has(st)) {
    const t = game.periodDescriptor?.periodType;
    return { top: "Final", bottom: t === "OT" || t === "SO" ? periodLabel(game.periodDescriptor) : "" };
  }
  // Live
  const clock = game.clock || {};
  const pd = game.periodDescriptor;
  if (clock.inIntermission) {
    return { top: `${periodLabel(pd)} Int`, bottom: clock.timeRemaining || "", live: true };
  }
  if (pd?.periodType === "SO") return { top: "Shootout", bottom: "", live: true };
  if (clock.secondsRemaining === 0) return { top: `End ${periodLabel(pd)}`, bottom: "", live: true };
  return { top: periodLabel(pd), bottom: clock.timeRemaining || "", live: true };
}

// ---------- compact card ----------
function fullName(team) {
  return NHL_TEAMS[team.abbrev]?.name || team.name?.default || team.abbrev;
}

/** Small house glyph marking the home team. */
function homeIcon() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", "home-icon");
  svg.setAttribute("aria-label", "Home team");
  const title = document.createElementNS(NS, "title");
  title.textContent = "Home team";
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", "M8 1.5 1 7.5h2V14h3.5v-4h3v4H13V7.5h2z");
  svg.append(title, path);
  return svg;
}

function displayName(team) {
  switch (Settings.get().nameStyle) {
    case "abbrev": return team.abbrev;
    case "nickname": return team.name?.default || fullName(team);
    default: return fullName(team);
  }
}

const isFavorite = (team) => Settings.get().favorites.includes(team.abbrev);
const isFavoriteGame = (game) => isFavorite(game.homeTeam) || isFavorite(game.awayTeam);

/** Regular-season record as of the end of the game's day, e.g. "20-7-3", or null. */
function teamRecord(team, game) {
  if (!Settings.get().showRecords || game.gameType !== 2) return null;
  return state.records.get(game.gameDate || state.date)?.map?.[team.abbrev] || null;
}

function teamRow(team, game, opponent, isHome, open) {
  const record = teamRecord(team, game);
  const started = !PRE_STATES.has(game.gameState);
  const spoilerHidden = Settings.get().hideScores && !open;
  const isFinal = FINAL_STATES.has(game.gameState);
  const lost = isFinal && !spoilerHidden && team.score < opponent.score;
  return el("div", { class: `team-row${lost ? " lost" : ""}` },
    el("img", { class: "logo", src: logoUrl(team), alt: "", width: 28, height: 28 }),
    el("span", { class: "team-name", title: fullName(team) },
      el("span", { class: "team-name-text" }, displayName(team)),
      isHome ? homeIcon() : null,
      isFavorite(team) ? el("span", { class: "fav-star", title: "Favourite team" }, "★") : null,
      record ? el("span", { class: "record", title: FINAL_STATES.has(game.gameState) ? "Record including this game (W-L-OTL)" : "Current record (W-L-OTL)" }, record) : null,
    ),
    started && !spoilerHidden ? el("span", { class: "score" }, team.score ?? 0) : null,
    started && spoilerHidden ? el("span", { class: "score hidden-score", title: "Score hidden — open the game to reveal" }, "•") : null,
  );
}

function gameCard(game) {
  const open = state.expandedId === game.id;
  const status = gameStatus(game);
  const fav = isFavoriteGame(game);

  const summary = el("button", {
      class: "summary",
      "aria-expanded": String(open),
      onclick: () => toggle(game.id),
    },
    el("div", { class: "teams" },
      teamRow(game.awayTeam, game, game.homeTeam, false, open),
      teamRow(game.homeTeam, game, game.awayTeam, true, open),
    ),
    el("div", { class: `status${status.live ? " live" : ""}` },
      el("span", { class: "status-top" }, status.live ? el("span", { class: "dot" }) : null, status.top),
      el("span", { class: "status-bottom" }, status.bottom),
    ),
  );

  return el("article", { class: `game${open ? " open" : ""}${fav ? " favorite" : ""}`, "data-id": game.id },
    summary,
    open ? el("div", { class: "details" }, detailContent(game)) : null,
  );
}

// ---------- expanded details ----------
function nhlLink(game) {
  return el("a", {
    class: "gc-link",
    href: `https://www.nhl.com${game.gameCenterLink || ""}`,
    target: "_blank",
    rel: "noopener",
  }, "Open on NHL.com ›");
}

function detailContent(game) {
  // Before puck drop there are no goals/shots/stats to show: just game info.
  if (PRE_STATES.has(game.gameState)) return [preGameBlock(game), nhlLink(game)];

  const entry = state.details.get(game.id);
  if (!entry || (entry.loading && !entry.data)) return el("div", { class: "muted" }, "Loading stats…");
  if (entry.error && !entry.data) return el("div", { class: "muted" }, `Couldn't load stats: ${entry.error}`);

  const d = entry.data;
  const parts = [
    periodTable("Goals", game, d.linescore?.byPeriod, d.linescore?.totals, true),
    periodTable("Shots", game, d.shotsByPeriod, null, true,
      { columnsFrom: d.linescore?.byPeriod, noShootout: true }),
  ];
  if (d.teamGameStats?.length) parts.push(statsBlock(game, d.teamGameStats, d.goalies));
  parts.push(goalsBlock(game, d.linescore?.byPeriod));
  parts.push(nhlLink(game));
  return parts;
}

/** Table of per-period values; periods not yet played show a dash. */
// `columnsFrom` lets the shots table reuse the goals table's periods so the
// columns always line up. Shootout attempts aren't shots, so `noShootout` shows
// a dash there and leaves them out of the total.
function periodTable(title, game, byPeriod = [], totals, started, { columnsFrom, noShootout = false } = {}) {
  byPeriod = byPeriod || [];
  const template = columnsFrom?.length ? columnsFrom : byPeriod;
  const regulation = template[0]?.periodDescriptor?.maxRegulationPeriods || 3;
  const isSO = (pd) => pd?.periodType === "SO";
  const entryFor = (pd) => (noShootout && isSO(pd) ? null : byPeriod.find((p) => p.periodDescriptor.number === pd.number));
  const cols = [];
  for (let i = 1; i <= regulation; i++) {
    cols.push({ label: String(i), entry: entryFor({ number: i }) });
  }
  const extra = new Map();
  for (const p of [...template, ...byPeriod]) {
    if (p.periodDescriptor.number > regulation) extra.set(p.periodDescriptor.number, p.periodDescriptor);
  }
  for (const pd of [...extra.values()].sort((a, b) => a.number - b.number)) {
    cols.push({ label: periodLabel(pd, { short: true }), entry: entryFor(pd) });
  }

  const counted = noShootout ? byPeriod.filter((p) => !isSO(p.periodDescriptor)) : byPeriod;
  const sum = (side) => counted.reduce((n, p) => n + (Number(p[side]) || 0), 0);
  const total = (side) => {
    if (!started) return "–";
    if (totals && totals[side] != null) return totals[side];
    return sum(side);
  };
  const cell = (entry, side) => (entry && entry[side] != null ? entry[side] : "–");

  const row = (team, side) => el("tr", {},
    el("th", { scope: "row" }, team.abbrev, side === "home" ? homeIcon() : null),
    cols.map((c) => el("td", {}, cell(c.entry, side))),
    el("td", { class: "total" }, total(side)),
  );

  return el("section", { class: "block" },
    el("table", { class: "period-table" },
      el("thead", {}, el("tr", {},
        el("th", { scope: "col", class: "table-title" }, title),
        cols.map((c) => el("th", { scope: "col" }, c.label)),
        el("th", { scope: "col", class: "total" }, "T"),
      )),
      el("tbody", {}, row(game.awayTeam, "away"), row(game.homeTeam, "home")),
    ),
  );
}

/** Team stats with the home team on the left and bars in each team's colours. */
/** Hockey-style save percentage: 0.964286 -> ".964", 1 -> "1.000". */
function formatSavePct(g) {
  if (!g.shotsAgainst) return "–";
  const pct = g.savePctg ?? g.saves / g.shotsAgainst;
  return pct.toFixed(3).replace(/^0/, "");
}

/** Goaltender lines, home team first to match the stats above. */
function goaliesTable(game, goalies, colors) {
  const teamRows = (team, list, color) => list.map((g, i) => el("tr", {},
    el("th", { scope: "row" }, el("div", { class: "goalie-name" },
      el("span", { class: "goalie-team" },
        i === 0 ? el("span", { class: "swatch", style: `background:${color}` }) : null,
        i === 0 ? team.abbrev : "",
      ),
      el("span", {}, g.name?.default || "—"),
      g.decision ? el("span", { class: "tag", title: { W: "Win", L: "Loss", O: "Overtime loss" }[g.decision] || "" },
        g.decision === "O" ? "OTL" : g.decision) : null,
    )),
    el("td", {}, g.goalsAgainst ?? 0),
    el("td", {}, g.shotsAgainst ?? 0),
    el("td", {}, g.saves ?? 0),
    el("td", { class: "total" }, formatSavePct(g)),
  ));

  return el("div", { class: "goalies" },
    el("table", { class: "goalie-table" },
      el("thead", {}, el("tr", {},
        el("th", { scope: "col", class: "table-title" }, "Goalies"),
        el("th", { scope: "col", title: "Goals against" }, "GA"),
        el("th", { scope: "col", title: "Shots against" }, "SA"),
        el("th", { scope: "col", title: "Saves" }, "SV"),
        el("th", { scope: "col", title: "Save percentage" }, "SV%"),
      )),
      el("tbody", {},
        teamRows(game.homeTeam, goalies.home, colors.home),
        teamRows(game.awayTeam, goalies.away, colors.away),
      ),
    ),
  );
}

function statsBlock(game, stats, goalies) {
  const css = getComputedStyle(document.documentElement);
  const colors = matchupColors(game.homeTeam.abbrev, game.awayTeam.abbrev,
    css.getPropertyValue("--card").trim(),
    { home: css.getPropertyValue("--away").trim(), away: css.getPropertyValue("--home").trim() });

  const byKey = new Map(stats.map((s) => [s.category, s]));
  const rows = STAT_ROWS.filter((r) => byKey.has(r.key)).map((r) => {
    const s = byKey.get(r.key);
    const fmt = r.format || ((v) => v);
    const h = Number(s.homeValue);
    const a = Number(s.awayValue);
    const numeric = Number.isFinite(a) && Number.isFinite(h);
    const homePct = numeric && a + h > 0 ? (h / (a + h)) * 100 : 50;

    return el("div", { class: "stat" },
      el("div", { class: "stat-line" },
        el("span", { class: "stat-val" }, fmt(s.homeValue)),
        el("span", { class: "stat-label" }, r.label),
        el("span", { class: "stat-val" }, fmt(s.awayValue)),
      ),
      numeric ? el("div", { class: "bar" },
        el("span", { class: "bar-home", style: `width:${homePct}%;background:${colors.home}` }),
        el("span", { class: "bar-away", style: `width:${100 - homePct}%;background:${colors.away}` }),
      ) : null,
    );
  });

  return el("section", { class: "block block-spaced" },
    el("div", { class: "stat-head" },
      el("span", { class: "stat-team" },
        el("span", { class: "swatch", style: `background:${colors.home}` }),
        game.homeTeam.abbrev, homeIcon()),
      el("span", { class: "block-title" }, "Team stats"),
      el("span", { class: "stat-team" },
        game.awayTeam.abbrev,
        el("span", { class: "swatch", style: `background:${colors.away}` })),
    ),
    rows,
    goalies && (goalies.home.length || goalies.away.length) ? goaliesTable(game, goalies, colors) : null,
  );
}

function periodHeading(pd) {
  if (pd.periodType === "SO") return "Shootout";
  if (pd.periodType === "OT") return periodLabel(pd) === "OT" ? "Overtime" : `${periodLabel(pd)} Overtime`;
  return `${ordinal(pd.number)} Period`;
}

/** Scoring summary grouped under one heading per played period. */
function goalsBlock(game, byPeriod = []) {
  const goals = game.goals || [];
  const periods = new Map();
  for (const p of byPeriod || []) periods.set(p.periodDescriptor.number, p.periodDescriptor);
  for (const g of goals) {
    if (g.periodDescriptor && !periods.has(g.periodDescriptor.number)) {
      periods.set(g.periodDescriptor.number, g.periodDescriptor);
    }
  }
  const ordered = [...periods.values()].sort((a, b) => a.number - b.number);

  return el("section", { class: "block block-spaced" },
    el("div", { class: "block-title centered" }, "Scoring"),
    ordered.length === 0 ? el("div", { class: "muted goals-empty" }, "No goals yet") : null,
    ordered.map((pd) => {
      const inPeriod = goals.filter((g) => g.periodDescriptor?.number === pd.number);
      return el("div", { class: "goal-period" },
        el("div", { class: "goal-period-title" }, periodHeading(pd)),
        inPeriod.length
          ? el("ul", { class: "goals" }, inPeriod.map((g) => el("li", {},
              pd.periodType === "SO" ? null : el("span", { class: "goal-time" }, g.timeInPeriod),
              el("span", { class: "goal-team" }, g.teamAbbrev),
              el("span", { class: "goal-name" },
                `${g.name?.default || ""}${g.goalsToDate ? ` (${g.goalsToDate})` : ""}`,
                g.strength && g.strength !== "ev" ? el("span", { class: "tag" }, g.strength.toUpperCase()) : null,
              ),
              el("span", { class: "goal-score", title: "Home–Away" }, `${g.homeScore}–${g.awayScore}`),
            )))
          : el("div", { class: "muted goals-empty" }, "No goals"),
      );
    }),
  );
}

function preGameBlock(game) {
  const tv = (game.tvBroadcasts || []).map((b) => b.network).filter(Boolean);
  return el("section", { class: "block pregame" },
    el("div", {}, el("span", { class: "muted" }, "Puck drop: "), startTime(game)),
    game.venue?.default ? el("div", {}, el("span", { class: "muted" }, "Venue: "), game.venue.default) : null,
    tv.length ? el("div", {}, el("span", { class: "muted" }, "TV: "), [...new Set(tv)].join(", ")) : null,
  );
}

// ---------- data flow ----------
async function loadDetail(gameId) {
  const prev = state.details.get(gameId);
  state.details.set(gameId, { ...prev, loading: true });
  try {
    // The box score only adds goalie lines, so a failure there shouldn't hide the rest.
    const [data, box] = await Promise.all([
      NhlApi.gameDetail(gameId),
      NhlApi.boxscore(gameId).catch(() => null),
    ]);
    const played = (list) => (list || []).filter((g) => g.toi && g.toi !== "00:00");
    data.goalies = box ? {
      home: played(box.playerByGameStats?.homeTeam?.goalies),
      away: played(box.playerByGameStats?.awayTeam?.goalies),
    } : (prev?.data?.goalies || null);
    state.details.set(gameId, { data, loading: false, fetchedAt: Date.now() });
  } catch (err) {
    state.details.set(gameId, { ...prev, loading: false, error: err.message });
  }
  rerenderCard(gameId);
}

function toggle(gameId) {
  const previous = state.expandedId;
  if (previous === gameId) {
    state.expandedId = null;
  } else {
    state.expandedId = gameId;
    if (previous != null) rerenderCard(previous, { focus: false });
    const game = state.games.find((g) => g.id === gameId);
    const cached = state.details.get(gameId);
    const stale = game && !PRE_STATES.has(game.gameState) &&
      (!cached?.data || !FINAL_STATES.has(game.gameState));
    if (stale) loadDetail(gameId);
  }
  rerenderCard(gameId);
}

function rerenderCard(gameId, { focus = true } = {}) {
  const old = document.querySelector(`.game[data-id="${gameId}"]`);
  const game = state.games.find((g) => g.id === gameId);
  if (old && game) {
    const card = gameCard(game);
    old.replaceWith(card);
    if (focus) card.querySelector(".summary").focus({ preventScroll: true });
    if (focus && state.expandedId === gameId) card.scrollIntoView({ block: "nearest" });
  }
}

function renderAll() {
  const main = $("games");
  main.replaceChildren();
  if (!state.games.length) {
    main.append(el("div", { class: "notice" }, "No NHL games scheduled."));
  } else {
    // Favourites first; then live/upcoming/final (or pure start time); ties by start time.
    const byStatus = Settings.get().sortOrder === "status";
    const rank = (g) => (!byStatus ? 0 : LIVE_STATES.has(g.gameState) ? 0 : PRE_STATES.has(g.gameState) ? 1 : 2);
    const sorted = [...state.games].sort((a, b) =>
      isFavoriteGame(b) - isFavoriteGame(a) ||
      rank(a) - rank(b) ||
      a.startTimeUTC.localeCompare(b.startTimeUTC));
    main.append(...sorted.map(gameCard));
  }
  $("dateLabel").textContent = dateLabel(state.date);
  $("todayBtn").classList.toggle("hidden", state.date === state.today);
}

/** Moves "today" on if the date has changed. Anyone viewing today moves with it; anyone on another day stays there. */
function syncToday() {
  const today = localToday();
  if (today === state.today) return;
  if (!state.date || state.date === state.today) {
    state.date = today;
    state.expandedId = null;
  }
  state.today = today;
}

async function refresh() {
  clearTimeout(state.timer);
  syncToday();
  try {
    const data = await NhlApi.scores(state.date);
    state.games = data.games || [];
    renderAll();
    loadRecords(state.date);
    refreshVisibleStandings();
    $("updated").textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}`;

    // Keep the expanded game's box score current while it's live.
    const id = state.expandedId;
    const g = id != null && state.games.find((x) => x.id === id);
    if (g && !PRE_STATES.has(g.gameState) &&
        (LIVE_STATES.has(g.gameState) || !state.details.get(id)?.data)) loadDetail(id);
  } catch (err) {
    $("games").replaceChildren(el("div", { class: "notice error" },
      "Couldn't reach the NHL API. ", el("br"), el("span", { class: "muted" }, err.message)));
  }
  scheduleRefresh();
  scheduleMidnight();
}

/** Rolls the day over at midnight even if auto-refresh is off. */
function scheduleMidnight() {
  clearTimeout(state.midnightTimer);
  state.midnightTimer = setTimeout(refresh, msUntilMidnight());
}

/**
 * Records as of the end of the viewed day, so a finished game shows the record
 * *including* that result. For today (and future days) the latest standings are
 * used. Either way they're refetched whenever another game goes final, because
 * last night's late games can still be running after midnight.
 */
async function loadRecords(date) {
  if (!Settings.get().showRecords) return;
  const past = date < state.today;
  const finals = state.games.filter((g) => FINAL_STATES.has(g.gameState)).length;
  const cached = state.records.get(date);
  if (cached && cached.finals === finals) return;

  state.records.set(date, { ...cached, finals }); // mark in-flight so we don't fetch twice
  try {
    const data = await NhlApi.standings(past ? date : null);
    const map = {};
    for (const t of data.standings || []) {
      map[t.teamAbbrev?.default] = `${t.wins}-${t.losses}-${t.otLosses}`;
    }
    state.records.set(date, { map, finals });
    if (state.date === date) renderAll();
  } catch {
    state.records.delete(date); // try again on the next refresh
  }
}

function scheduleRefresh() {
  clearTimeout(state.timer);
  const liveMs = Settings.get().refreshSeconds * 1000;
  if (!liveMs) return; // auto-refresh turned off
  const active = state.games.some((g) => LIVE_STATES.has(g.gameState) || g.gameState === "PRE");
  state.timer = setTimeout(refresh, active ? liveMs : REFRESH_IDLE_MS);
}

// Re-render when settings change (the settings screen saves on every click).
Settings.onChange((s, patch) => {
  if ("refreshSeconds" in patch) scheduleRefresh();
  if (patch.showRecords && state.date) loadRecords(state.date);
  if (state.date) renderAll();
  if ("theme" in patch && !$("settingsView").classList.contains("hidden")) {
    // Swap favourite-picker logos to the right light/dark variant.
    const variant = Settings.isDark() ? "dark" : "light";
    document.querySelectorAll(".team-pick img").forEach((img) => {
      img.src = img.src.replace(/_(light|dark)\.svg$/, `_${variant}.svg`);
    });
  }
});

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (Settings.get().theme === "system" && state.date) renderAll();
});

function goTo(date) {
  state.date = date;
  state.expandedId = null;
  $("games").replaceChildren(el("div", { class: "notice" }, "Loading games…"));
  refresh();
}

// Firefox MV3 treats host permissions as user-grantable; ask if we don't have it.
async function ensurePermission() {
  const origins = { origins: [NHL_API_ORIGIN] };
  try {
    if (await ext.permissions.contains(origins)) return true;
  } catch {
    return true; // e.g. opened as a plain page during development
  }
  $("permission").classList.remove("hidden");
  $("games").replaceChildren();
  $("grantBtn").addEventListener("click", async () => {
    if (await ext.permissions.request(origins)) {
      $("permission").classList.add("hidden");
      refresh();
    }
  });
  return false;
}

$("prevDay").addEventListener("click", () => state.date && goTo(shiftDate(state.date, -1)));
$("nextDay").addEventListener("click", () => state.date && goTo(shiftDate(state.date, 1)));
$("todayBtn").addEventListener("click", () => goTo(state.today));

Settings.load()
  .then(ensurePermission)
  .then((ok) => ok && refresh());
