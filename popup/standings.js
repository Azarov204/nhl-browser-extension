// Standings tab: Wildcard, Division, Conference and League views for any season.
// Older seasons had other conferences and divisions, ties, and no wildcard, so
// groups come from the data and each season's format flags decide what's shown.
"use strict";

const STANDINGS_VIEWS = [
  ["wildcard", "Wildcard", "wildcardInUse"],
  ["division", "Division", "divisionsInUse"],
  ["conference", "Conference", "conferencesInUse"],
  ["league", "League", null],
];

const CLINCH_LABELS = {
  x: "Clinched a playoff spot",
  y: "Clinched the division",
  z: "Clinched the conference",
  p: "Clinched the Presidents' Trophy",
  e: "Eliminated from the playoffs",
};

// Used for the current season until the season list has loaded.
const MODERN_FORMAT = {
  wildcardInUse: true, divisionsInUse: true, conferencesInUse: true,
  pointForOTlossInUse: true, tiesInUse: false,
};

const STANDINGS_MAX_AGE_MS = 300_000;
const STREAK_MAX_WEEKS = 12;   // how far back to look for the start of a losing streak

const standingsState = {
  seasons: null,        // newest first, from /standings-season
  seasonsLoading: false,
  seasonId: null,       // null = current season
  entries: new Map(),   // "current" or season id -> { teams, fetchedAt, finals, error, loading }
};

// ---------- season helpers ----------
function seasonLabel(id) {
  const s = String(id);
  return `${s.slice(0, 4)}-${s.slice(6)}`; // 20262027 -> "2026-27"
}

function isCurrentSeason() {
  const s = standingsState;
  return s.seasonId == null || s.seasonId === s.seasons?.[0]?.id;
}

function seasonInfo() {
  const s = standingsState;
  if (isCurrentSeason()) return s.seasons?.[0] || MODERN_FORMAT;
  return s.seasons.find((x) => x.id === s.seasonId);
}

function seasonEntry() {
  const s = standingsState;
  const key = isCurrentSeason() ? "current" : s.seasonId;
  if (!s.entries.has(key)) s.entries.set(key, { teams: null, fetchedAt: 0, finals: null, error: null, loading: false });
  return s.entries.get(key);
}

const viewAvailable = ([, , flag], info) => !flag || Boolean(info[flag]);

/** The saved view if this season supports it, otherwise the next one that it does. */
function effectiveView(info) {
  const saved = Settings.get().standingsView;
  const start = Math.max(0, STANDINGS_VIEWS.findIndex(([val]) => val === saved));
  return STANDINGS_VIEWS.slice(start).find((v) => viewAvailable(v, info))[0];
}

/** W5, L2, or T3 in seasons with ties. Overtime and shootout losses count as L. */
function streakText(team) {
  if (!team.streakCode || !team.streakCount) return "–";
  if (!isLosing(team)) return `${team.streakCode}${team.streakCount}`;
  return `L${Math.max(team.losingRun || 0, team.streakCount)}`;
}

const isLosing = (team) => team.streakCode === "L" || team.streakCode === "OT";

/**
 * The API ends a streak when a loss changes type, so a regulation loss after two
 * overtime losses reads L1. This counts back through finished regular-season games
 * to set each losing team's `losingRun`, one week of the schedule per request. If a
 * request fails, teams keep what's been counted so far, or the API's own count.
 */
async function addLosingRuns(teams, endDate) {
  const counting = new Map(teams.filter(isLosing).map((team) => {
    team.losingRun = 0;
    return [team.teamAbbrev?.default, team];
  }));

  const countGame = (team, opponent) => {
    const counted = counting.get(team.abbrev);
    if (!counted) return;
    if (team.score < opponent.score) counted.losingRun++;
    if (team.score >= opponent.score || counted.losingRun >= counted.gamesPlayed) counting.delete(team.abbrev);
  };

  try {
    let start = shiftDate(endDate, -6);
    for (let week = 0; week < STREAK_MAX_WEEKS && counting.size; week++) {
      const data = await NhlApi.schedule(start);
      const games = (data.gameWeek || []).flatMap((day) => day.games || [])
        .filter((g) => g.gameType === 2 && FINAL_STATES.has(g.gameState))
        .sort((a, b) => b.startTimeUTC.localeCompare(a.startTimeUTC));
      for (const g of games) {
        countGame(g.homeTeam, g.awayTeam);
        countGame(g.awayTeam, g.homeTeam);
      }
      start = shiftDate(start, -7);
    }
  } catch {
    // streakText falls back to the API's own count.
  }
}

// Each column: API field, heading, hover text, and optionally how to work out the value.
function standingsColumns(info) {
  return [
    ["gamesPlayed", "GP", "Games played"],
    ["wins", "W", "Wins"],
    ["losses", "L", "Losses"],
    info.tiesInUse ? ["ties", "T", "Ties"] : null,
    info.pointForOTlossInUse ? ["otLosses", "OTL", "Overtime and shootout losses"] : null,
    ["points", "PTS", "Points"],
    ["streak", "STRK", "Streak: W won, L lost (including overtime and shootouts), T tied", streakText],
  ].filter(Boolean);
}

// ---------- table ----------
/** Names come from the API here, so past seasons keep the team's name at the time. */
function standingsName(team) {
  switch (Settings.get().nameStyle) {
    case "abbrev": return team.teamAbbrev?.default;
    case "nickname": return team.teamCommonName?.default || team.teamName?.default;
    default: return team.teamName?.default;
  }
}

function standingsLogo(team) {
  return el("img", {
    src: logoUrl({ logo: team.teamLogo }), alt: "", width: 20, height: 20,
    onerror: (e) => {
      // Not every historical logo has a dark version: try the original, then hide it.
      if (e.target.src !== team.teamLogo) e.target.src = team.teamLogo;
      else e.target.classList.add("hidden");
    },
  });
}

function standingsRow(team, rank, columns) {
  const clinch = team.clinchIndicator;
  return el("tr", {},
    el("td", { class: "st-rank" }, rank),
    el("td", { class: "st-logo" }, standingsLogo(team)),
    el("th", { scope: "row", class: "st-team" }, el("div", { class: "st-team-inner", title: team.teamName?.default },
      el("span", { class: "team-name-text" }, standingsName(team)),
      isCurrentSeason() && isFavorite({ abbrev: team.teamAbbrev?.default })
        ? el("span", { class: "fav-star", title: "Favourite team" }, "★") : null,
      clinch ? el("span", { class: "tag", title: CLINCH_LABELS[clinch] || "Playoff status" }, clinch) : null,
    )),
    columns.map(([key, , , value]) => el("td", { class: key === "points" ? "st-pts" : null },
      value ? value(team) : team[key] ?? 0)),
  );
}

/**
 * One table. `rows` is a list of [team, rank], and `cutAfter` draws the labelled
 * wildcard line after that many rows.
 */
function standingsTable(title, rows, info, { cutAfter = null } = {}) {
  const columns = standingsColumns(info);
  const span = 3 + columns.length;
  const body = [];
  rows.forEach(([team, rank], i) => {
    if (i === cutAfter) {
      body.push(el("tr", { class: "st-cut" },
        el("td", { colspan: span }, el("span", {}, "Wildcard cutoff"))));
    }
    body.push(standingsRow(team, rank, columns));
  });

  return el("table", { class: `st-table${columns.length > 6 ? " st-many" : ""}` },
    el("colgroup", {},
      el("col", { class: "st-col-rank" }),
      el("col", { class: "st-col-logo" }),
      el("col", {}),
      columns.map(([key]) => el("col", {
        class: key === "points" ? "st-col-pts" : key === "streak" ? "st-col-streak" : "st-col-stat",
      })),
    ),
    el("thead", {}, el("tr", {},
      el("th", { scope: "col", colspan: 3, class: "st-title" }, title),
      columns.map(([, label, full]) => el("th", { scope: "col", title: full }, label)),
    )),
    el("tbody", {}, body),
  );
}

const conferenceHeading = (conf) => el("h2", { class: "st-conference" }, `${conf} Conference`);
const divisionTitle = (name) => el("h3", { class: "st-division" }, name);
const bySequence = (key) => (a, b) => a[key] - b[key];
const namesIn = (teams, key) => [...new Set(teams.map((t) => t[key]).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b));

/** Runs `render(conferenceName, itsTeams)` per conference; seasons without any get one group. */
function perConference(teams, render) {
  const names = namesIn(teams, "conferenceName");
  if (!names.length) return [render(null, teams)];
  return names.map((name) => render(name, teams.filter((t) => t.conferenceName === name)));
}

// ---------- views ----------
function wildcardView(teams, info) {
  return perConference(teams, (conf, group) => {
    const qualifiers = namesIn(group, "divisionName").map((div) => {
      const top3 = group.filter((t) => t.divisionName === div && t.divisionSequence <= 3)
        .sort(bySequence("divisionSequence"));
      return standingsTable(divisionTitle(div), top3.map((t) => [t, t.divisionSequence]), info);
    });
    const race = group.filter((t) => t.divisionSequence > 3)
      .sort((a, b) => a.wildcardSequence - b.wildcardSequence || a.conferenceSequence - b.conferenceSequence);
    return el("section", { class: "st-group" },
      conferenceHeading(conf),
      qualifiers,
      standingsTable(divisionTitle("Wildcard"), race.map((t, i) => [t, i + 1]), info, { cutAfter: 2 }),
    );
  });
}

function divisionView(teams, info) {
  return perConference(teams, (conf, group) => el("section", { class: "st-group" },
    conf ? conferenceHeading(conf) : null,
    namesIn(group, "divisionName").map((div) => {
      const inDivision = group.filter((t) => t.divisionName === div).sort(bySequence("divisionSequence"));
      return standingsTable(divisionTitle(div), inDivision.map((t) => [t, t.divisionSequence]), info);
    }),
  ));
}

function conferenceView(teams, info) {
  return perConference(teams, (conf, group) => el("section", { class: "st-group" },
    conf ? conferenceHeading(conf) : null,
    standingsTable("Team", [...group].sort(bySequence("conferenceSequence")).map((t) => [t, t.conferenceSequence]), info),
  ));
}

function leagueView(teams, info) {
  const sorted = [...teams].sort(bySequence("leagueSequence"));
  return el("section", { class: "st-group" },
    standingsTable("Team", sorted.map((t) => [t, t.leagueSequence]), info));
}

const VIEW_RENDERERS = {
  wildcard: wildcardView,
  division: divisionView,
  conference: conferenceView,
  league: leagueView,
};

// ---------- rendering ----------
function renderViewPicker() {
  const info = seasonInfo();
  const current = effectiveView(info);
  $("standingsViews").replaceChildren(...STANDINGS_VIEWS.map((view) => {
    const [val, text] = view;
    const available = viewAvailable(view, info);
    return el("label", { class: "segment", title: available ? null : `Not used in ${seasonLabel(info.id)}` },
      el("input", {
        type: "radio", name: "standingsView", value: val, checked: val === current, disabled: !available,
        onchange: () => {
          Settings.save({ standingsView: val });
          $("standingsBody").scrollTop = 0;
        },
      }),
      el("span", {}, text),
    );
  }));
}

function standingsFooter(entry, info) {
  if (!entry.teams?.length) return "";
  if (!isCurrentSeason()) {
    const end = parseDate(info.standingsEnd).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
    return `Final regular-season standings · ${end}`;
  }
  return `Updated ${new Date(entry.fetchedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}`;
}

function renderStandings() {
  const entry = seasonEntry();
  const info = seasonInfo();
  const body = $("standingsBody");
  if (entry.teams?.length) {
    body.replaceChildren(...[VIEW_RENDERERS[effectiveView(info)](entry.teams, info)].flat());
  } else if (entry.error) {
    body.replaceChildren(el("div", { class: "notice error" },
      "Couldn't load the standings. ", el("br"), el("span", { class: "muted" }, entry.error)));
  } else if (entry.teams) {
    body.replaceChildren(el("div", { class: "notice" }, "No standings available."));
  } else {
    body.replaceChildren(el("div", { class: "notice" }, "Loading standings…"));
  }
  $("standingsUpdated").textContent = standingsFooter(entry, info);
}

// ---------- data ----------
function todaysFinals() {
  if (!state.nhlToday || state.date !== state.nhlToday) return null;
  return state.games.filter((g) => FINAL_STATES.has(g.gameState)).length;
}

/**
 * Past seasons never change, so they're fetched once. The current season reloads
 * when its data is old or a game has finished since the last fetch.
 */
async function loadStandings() {
  const entry = seasonEntry();
  if (entry.loading) return;

  const current = isCurrentSeason();
  const finals = current ? todaysFinals() : null;
  if (entry.teams) {
    if (!current) return;
    const old = Date.now() - entry.fetchedAt >= STANDINGS_MAX_AGE_MS;
    const newResults = finals != null && entry.finals != null && finals !== entry.finals;
    if (entry.finals == null) entry.finals = finals;
    if (!old && !newResults) return;
  }

  entry.loading = true;
  try {
    const info = seasonInfo();
    const data = await NhlApi.standings(current ? null : info.standingsEnd);
    const teams = data.standings || [];
    // Count back from the season's last day, or from today if it's still going.
    const today = state.nhlToday || new Date().toISOString().slice(0, 10);
    await addLosingRuns(teams, info.standingsEnd && info.standingsEnd < today ? info.standingsEnd : today);
    entry.teams = teams;
    entry.fetchedAt = Date.now();
    entry.finals = finals;
    entry.error = null;
  } catch (err) {
    entry.error = err.message;
  }
  entry.loading = false;
  if (seasonEntry() === entry) renderStandings();
}

async function loadSeasons() {
  const s = standingsState;
  if (s.seasons || s.seasonsLoading) return;
  s.seasonsLoading = true;
  try {
    const data = await NhlApi.standingsSeasons();
    const seasons = (data.seasons || []).slice().sort((a, b) => b.id - a.id);
    if (seasons.length) {
      s.seasons = seasons;
      buildSeasonPicker();
      if (standingsVisible()) {
        renderViewPicker();
        renderStandings();
      }
    }
  } catch {
    // The dropdown stays hidden and the current season still works; retried next time.
  }
  s.seasonsLoading = false;
}

const standingsVisible = () => !$("standingsPane").classList.contains("hidden");

function refreshVisibleStandings() {
  if (standingsVisible()) {
    loadSeasons();
    loadStandings();
  }
}

// ---------- tabs ----------
function showTab(name) {
  const standings = name === "standings";
  $("scoresPane").classList.toggle("hidden", standings);
  $("standingsPane").classList.toggle("hidden", !standings);
  for (const [id, on] of [["tabScores", !standings], ["tabStandings", standings]]) {
    $(id).classList.toggle("active", on);
    $(id).setAttribute("aria-pressed", String(on));
  }
  if (standings) {
    renderViewPicker();
    renderStandings();
    refreshVisibleStandings();
  }
}

$("tabScores").addEventListener("click", () => showTab("scores"));
$("tabStandings").addEventListener("click", () => showTab("standings"));

// ---------- season dropdown ----------
// A custom list because a native <select> can't have its open height limited.
const seasonOptions = () => [...$("seasonList").children];
const seasonListOpen = () => !$("seasonList").classList.contains("hidden");

function buildSeasonPicker() {
  const selected = standingsState.seasons[0].id;
  $("seasonList").replaceChildren(...standingsState.seasons.map((x) => el("li", {
    id: `season-${x.id}`,
    class: "season-option",
    role: "option",
    "data-id": x.id,
    "aria-selected": String(x.id === selected),
    onclick: () => chooseSeason(x.id),
  }, seasonLabel(x.id))));
  $("seasonButton").textContent = seasonLabel(selected);
  $("seasonPicker").classList.remove("hidden");
}

/** Highlights an option for keyboard use and keeps it in view. */
function setActiveSeason(option) {
  seasonOptions().forEach((o) => o.classList.toggle("active", o === option));
  $("seasonList").setAttribute("aria-activedescendant", option.id);
  option.scrollIntoView({ block: "nearest" });
}

function openSeasonList() {
  $("seasonList").classList.remove("hidden");
  $("seasonButton").setAttribute("aria-expanded", "true");
  setActiveSeason(seasonOptions().find((o) => o.getAttribute("aria-selected") === "true"));
  $("seasonList").focus();
}

function closeSeasonList({ refocus = false } = {}) {
  if (!seasonListOpen()) return;
  $("seasonList").classList.add("hidden");
  $("seasonButton").setAttribute("aria-expanded", "false");
  if (refocus) $("seasonButton").focus();
}

function chooseSeason(id) {
  seasonOptions().forEach((o) => o.setAttribute("aria-selected", String(Number(o.dataset.id) === id)));
  $("seasonButton").textContent = seasonLabel(id);
  closeSeasonList({ refocus: true });
  if (id === standingsState.seasonId) return;
  standingsState.seasonId = id;
  $("standingsBody").scrollTop = 0;
  renderViewPicker();
  renderStandings();
  loadStandings();
}

$("seasonButton").addEventListener("click", () => {
  if (seasonListOpen()) closeSeasonList();
  else openSeasonList();
});

$("seasonButton").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    openSeasonList();
  }
});

$("seasonList").addEventListener("keydown", (e) => {
  const options = seasonOptions();
  const i = options.findIndex((o) => o.classList.contains("active"));
  const moves = {
    ArrowDown: i + 1, ArrowUp: i - 1, PageDown: i + 10, PageUp: i - 10, Home: 0, End: options.length - 1,
  };
  if (e.key in moves) {
    e.preventDefault();
    setActiveSeason(options[Math.min(options.length - 1, Math.max(0, moves[e.key]))]);
  } else if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    chooseSeason(Number(options[i].dataset.id));
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeSeasonList({ refocus: true });
  }
});

// Clicking or tabbing anywhere else closes the list.
document.addEventListener("mousedown", (e) => {
  if (!$("seasonPicker").contains(e.target)) closeSeasonList();
});
$("seasonList").addEventListener("focusout", (e) => {
  if (!$("seasonPicker").contains(e.relatedTarget)) closeSeasonList();
});

// Favourites, name style, theme and the chosen view all affect the tables.
Settings.onChange(() => {
  if (!standingsVisible()) return;
  renderViewPicker();
  renderStandings();
});
