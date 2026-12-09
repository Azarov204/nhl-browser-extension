// Tests for the extension's logic and rendering, using the real code and saved
// API responses. Open tests/index.html in a browser to run them.
"use strict";

// ---------- tiny test runner ----------
const allTests = [];
const test = (group, name, fn) => allTests.push({ group, name, fn });

function fail(message) { throw new Error(message); }
function eq(actual, expected, label = "value") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) fail(`${label}\n  expected: ${e}\n  actual:   ${a}`);
}
function ok(condition, label) { if (!condition) fail(label); }

async function waitFor(condition, label = "condition") {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await new Promise((r) => originalSetTimeout(r, 5));
  }
  fail(`Timed out waiting for ${label}`);
}

// ---------- helpers ----------
const originalSetTimeout = window.setTimeout.bind(window);
const FIX = window.FIXTURES;
const GAME_ID = 2026020447;      // Winnipeg at Utah, Dec 2 2026: Utah won 6-5 in a shootout
const RAIL = FIX[`gamecenter/${GAME_ID}/right-rail`];
const REG = (number) => ({ number, periodType: "REG", maxRegulationPeriods: 3 });
const OT = (number = 4) => ({ number, periodType: "OT", maxRegulationPeriods: 3 });
const SO = { number: 5, periodType: "SO", maxRegulationPeriods: 3 };

const realGame = () => structuredClone(FIX["score/2026-12-02"].games.find((g) => g.id === GAME_ID));
const game = (over = {}) => ({ ...realGame(), ...over });
const liveGame = (over = {}) => game({
  gameState: "LIVE",
  periodDescriptor: REG(3),
  clock: { timeRemaining: "11:44", secondsRemaining: 704, running: true, inIntermission: false },
  ...over,
});
const futureGame = (over = {}) => game({ gameState: "FUT", ...over });

const text = (node) => node.textContent.trim();
const cells = (row, tag = "td") => [...row.querySelectorAll(tag)].map(text);
const tableRows = (table) => [...table.tBodies[0].rows];
const standingsTeams = () => [...$("standingsBody").querySelectorAll(".st-team .team-name-text")].map(text);
const standingsTables = () => [...$("standingsBody").querySelectorAll(".st-table")];
const radios = () => [...document.querySelectorAll("input[name=standingsView]")];
const enabledViews = () => radios().filter((r) => !r.disabled).map((r) => r.value);
const checkedView = () => radios().find((r) => r.checked)?.value;

function seasonFixture(id) {
  const info = FIX["standings-season"].seasons.find((s) => s.id === id);
  return { info, teams: FIX[`standings/${info.standingsEnd}`].standings };
}

async function showSeason(id) {
  await loadSeasons();
  showTab("standings");
  chooseSeason(id);
  await waitFor(() => seasonEntry().teams, `season ${id} to load`);
  renderStandings();
}

async function resetAll() {
  closeSeasonList();
  showTab("scores");
  await Settings.reset();
  clearTimeout(state.timer);
  clearTimeout(state.midnightTimer);
  setClock("2026-12-02T12:00:00");
  failingPaths.clear();
  state.expandedId = null;
  state.details.clear();
  state.records.clear();
  state.games = [];
  state.date = "2026-12-02";
  state.today = "2026-12-02";
  standingsState.entries.clear();
  standingsState.seasonId = null;
  fetchLog.length = 0;
}

// ---------- game status text ----------
const STATUS = "Game status";
test(STATUS, "upcoming game shows its start time", () => {
  const g = futureGame();
  eq(gameStatus(g).top, startTime(g));
  eq(gameStatus(g).bottom, "");
});
test(STATUS, "pregame is labelled", () => eq(gameStatus(game({ gameState: "PRE" })).bottom, "Pregame"));
test(STATUS, "live game shows period and clock", () => {
  const s = gameStatus(liveGame());
  eq([s.top, s.bottom, s.live], ["3rd", "11:44", true]);
});
test(STATUS, "the late-game CRIT state counts as live", () => {
  eq(gameStatus(liveGame({ gameState: "CRIT" })).top, "3rd");
});
test(STATUS, "intermission is labelled", () => {
  const s = gameStatus(liveGame({ periodDescriptor: REG(1), clock: { timeRemaining: "12:00", secondsRemaining: 720, inIntermission: true } }));
  eq([s.top, s.bottom], ["1st Int", "12:00"]);
});
test(STATUS, "end of a period is labelled", () => {
  eq(gameStatus(liveGame({ clock: { timeRemaining: "00:00", secondsRemaining: 0, inIntermission: false } })).top, "End 3rd");
});
test(STATUS, "overtime periods are labelled", () => {
  eq(gameStatus(liveGame({ periodDescriptor: OT() })).top, "OT");
  eq(gameStatus(liveGame({ periodDescriptor: OT(5) })).top, "2OT");
});
test(STATUS, "live shootout is labelled, with no clock", () => {
  const s = gameStatus(liveGame({ periodDescriptor: SO }));
  eq([s.top, s.bottom], ["Shootout", ""]);
});
test(STATUS, "finals show how they ended", () => {
  eq(gameStatus(game({ gameState: "FINAL", periodDescriptor: REG(3) })), { top: "Final", bottom: "" });
  eq(gameStatus(game({ gameState: "OFF", periodDescriptor: OT() })), { top: "Final", bottom: "OT" });
  eq(gameStatus(game({ gameState: "OFF", periodDescriptor: SO })), { top: "Final", bottom: "SO" });
});
test(STATUS, "postponed and cancelled games are labelled", () => {
  eq(gameStatus(game({ gameScheduleState: "PPD" })).top, "Postponed");
  eq(gameStatus(game({ gameScheduleState: "CNCL" })).top, "Cancelled");
});

// ---------- formatting ----------
const FORMAT = "Formatting";
test(FORMAT, "save percentage has three decimals and no leading zero or % sign", () => {
  eq(formatSavePct({ shotsAgainst: 28, saves: 27, savePctg: 0.964286 }), ".964");
  eq(formatSavePct({ shotsAgainst: 5, saves: 0, savePctg: 0 }), ".000");
});
test(FORMAT, "a perfect save percentage is 1.000", () => {
  eq(formatSavePct({ shotsAgainst: 20, saves: 20, savePctg: 1 }), "1.000");
});
test(FORMAT, "save percentage is a dash with no shots, and worked out if the API omits it", () => {
  eq(formatSavePct({ shotsAgainst: 0, saves: 0 }), "–");
  eq(formatSavePct({ shotsAgainst: 4, saves: 3 }), ".750");
});
test(FORMAT, "dates cross month and year boundaries", () => {
  eq(shiftDate("2026-12-31", 1), "2027-01-01");
  eq(shiftDate("2026-03-01", -1), "2026-02-28");
});
test(FORMAT, "nearby dates get friendly names", () => {
  eq(dateLabel("2026-12-02"), "Today");
  eq(dateLabel("2026-12-01"), "Yesterday");
  eq(dateLabel("2026-12-03"), "Tomorrow");
  ok(dateLabel("2026-12-10").includes("10"), "other dates show the day");
});
test(FORMAT, "season labels are shortened, including across a century", () => {
  eq(seasonLabel(20262027), "2026-27");
  eq(seasonLabel(19992000), "1999-00");
});

// ---------- which day is today ----------
const ROLLOVER = "Day rollover";
test(ROLLOVER, "the day changes at local midnight, to the second", () => {
  setClock("2026-12-31T23:59:59");
  eq(localToday(), "2026-12-31");
  setClock("2027-01-01T00:00:00");
  eq(localToday(), "2027-01-01");
});
test(ROLLOVER, "time until midnight is measured on the local clock", () => {
  eq(msUntilMidnight(new Date("2026-12-02T23:59:00")), 60000);
  eq(msUntilMidnight(new Date("2026-12-02T00:00:00")), 86400000);
});
test(ROLLOVER, "today follows the user's clock even when the NHL is still on last night", async () => {
  const saved = FIX["score/2026-12-02"].currentDate;
  FIX["score/2026-12-02"].currentDate = "2026-12-01";
  try {
    state.today = state.date = null;
    await refresh();
    eq([state.today, state.date], ["2026-12-02", "2026-12-02"]);
    eq(text($("dateLabel")), "Today");
    ok(fetchLog.includes("score/2026-12-02"), "asks for the local day");
    ok(!fetchLog.includes("score/now"), "doesn't ask the NHL what day it is");
  } finally {
    FIX["score/2026-12-02"].currentDate = saved;
  }
});
test(ROLLOVER, "someone viewing today moves to the new day after midnight", async () => {
  state.today = state.date = "2026-12-01";
  state.expandedId = GAME_ID;
  setClock("2026-12-02T00:00:05");
  await refresh();
  eq(state.date, "2026-12-02");
  eq(state.expandedId, null, "the open game belonged to the old day");
  eq(text($("dateLabel")), "Today");
  eq(dateLabel("2026-12-01"), "Yesterday");
  ok($("todayBtn").classList.contains("hidden"), "already on today");
  ok(document.querySelector(`#games .game[data-id="${GAME_ID}"]`), "shows the new day's games");
});
test(ROLLOVER, "someone viewing another day stays there and its label updates", async () => {
  state.today = "2026-12-01";
  state.date = "2026-12-02";
  setClock("2026-12-03T00:00:05");
  await refresh();
  eq(state.today, "2026-12-03");
  eq(state.date, "2026-12-02");
  eq(text($("dateLabel")), "Yesterday");
  ok(!$("todayBtn").classList.contains("hidden"), "offers a way back to today");
});
test(ROLLOVER, "a popup left open rolls over at midnight, even with auto-refresh off", async () => {
  await Settings.save({ refreshSeconds: 0 });
  state.today = state.date = "2026-12-01";
  setClock("2026-12-01T23:59:00");
  let fire;
  let delay;
  window.setTimeout = (fn, ms) => { fire = fn; delay = ms; return 0; };
  try { scheduleMidnight(); } finally { window.setTimeout = originalSetTimeout; }
  ok(delay > 59000 && delay <= 60000, `fires at midnight, not after ${delay}ms`);
  setClock("2026-12-02T00:00:00");
  await fire();
  eq(state.date, "2026-12-02");
  eq(text($("dateLabel")), "Today");
});
test(ROLLOVER, "records for last night keep updating while a late game finishes", async () => {
  state.today = "2026-12-07";
  const calls = () => fetchLog.filter((p) => p === "standings/2026-12-02").length;
  state.games = [liveGame()];
  await loadRecords("2026-12-02");
  await loadRecords("2026-12-02");
  eq(calls(), 1, "no refetch while nothing changed");
  state.games = [realGame()];
  await loadRecords("2026-12-02");
  eq(calls(), 2, "refetch when the late game ends");
  await loadRecords("2026-12-02");
  eq(calls(), 2, "then stays put");
});

// ---------- compact game box ----------
const BOX = "Compact game box";
test(BOX, "only the home team gets the house icon", () => {
  const g = realGame();
  eq(teamRow(g.homeTeam, g, g.awayTeam, true, false).querySelectorAll(".home-icon").length, 1);
  eq(teamRow(g.awayTeam, g, g.homeTeam, false, false).querySelectorAll(".home-icon").length, 0);
});
test(BOX, "team name follows the name setting", async () => {
  const team = realGame().homeTeam;
  eq(displayName(team), "Utah Mammoth");
  await Settings.save({ nameStyle: "nickname" });
  eq(displayName(team), "Mammoth");
  await Settings.save({ nameStyle: "abbrev" });
  eq(displayName(team), "UTA");
});
test(BOX, "upcoming games show no score", () => {
  const g = futureGame();
  eq(teamRow(g.homeTeam, g, g.awayTeam, true, false).querySelector(".score"), null);
});
test(BOX, "the losing team of a final is dimmed, and only then", () => {
  const g = realGame();
  ok(teamRow(g.awayTeam, g, g.homeTeam, false, false).classList.contains("lost"), "loser dimmed");
  ok(!teamRow(g.homeTeam, g, g.awayTeam, true, false).classList.contains("lost"), "winner not dimmed");
  const l = liveGame();
  ok(!teamRow(l.awayTeam, l, l.homeTeam, false, false).classList.contains("lost"), "live game not dimmed");
});
test(BOX, "hide scores conceals the score and the winner until the game is opened", async () => {
  await Settings.save({ hideScores: true });
  const g = realGame();
  const closed = teamRow(g.awayTeam, g, g.homeTeam, false, false);
  eq(text(closed.querySelector(".score")), "•");
  ok(!closed.classList.contains("lost"), "dimming would reveal the loser");
  eq(text(teamRow(g.awayTeam, g, g.homeTeam, false, true).querySelector(".score")), "5");
});
test(BOX, "favourite teams are starred and highlighted", async () => {
  await Settings.save({ favorites: ["UTA"] });
  const g = realGame();
  eq(teamRow(g.homeTeam, g, g.awayTeam, true, false).querySelectorAll(".fav-star").length, 1);
  eq(teamRow(g.awayTeam, g, g.homeTeam, false, false).querySelectorAll(".fav-star").length, 0);
  ok(gameCard(g).classList.contains("favorite"), "card highlighted");
});

// ---------- team records ----------
const RECORDS = "Team records";
test(RECORDS, "a past day's record includes that day's result", async () => {
  state.today = "2026-12-07";
  state.games = [realGame()];
  await loadRecords("2026-12-02");
  ok(fetchLog.includes("standings/2026-12-02"), "uses that day's standings");
  const g = realGame();
  eq(teamRecord(g.awayTeam, g), "14-11-5", "Winnipeg, including the shootout loss");
  eq(teamRecord(g.homeTeam, g), "16-11-3", "Utah, including the win");
});
test(RECORDS, "today's record uses the latest standings", async () => {
  state.games = [realGame()];
  await loadRecords("2026-12-02");
  ok(fetchLog.includes("standings/now"), "uses current standings");
});
test(RECORDS, "records reload when another game goes final, and not otherwise", async () => {
  state.games = [liveGame()];
  await loadRecords("2026-12-02");
  await loadRecords("2026-12-02");
  eq(fetchLog.filter((p) => p === "standings/now").length, 1, "no refetch while nothing changed");
  state.games = [realGame()];
  await loadRecords("2026-12-02");
  eq(fetchLog.filter((p) => p === "standings/now").length, 2, "refetch once a game finished");
});
test(RECORDS, "only regular-season games show a record", async () => {
  state.games = [realGame()];
  await loadRecords("2026-12-02");
  const g = realGame();
  ok(teamRecord(g.homeTeam, g), "regular season has one");
  const playoff = game({ gameType: 3 });
  eq(teamRecord(playoff.homeTeam, playoff), null);
});
test(RECORDS, "records can be turned off", async () => {
  state.games = [realGame()];
  await loadRecords("2026-12-02");
  await Settings.save({ showRecords: false });
  const g = realGame();
  eq(teamRecord(g.homeTeam, g), null);
  eq(teamRow(g.homeTeam, g, g.awayTeam, true, false).querySelector(".record"), null);
});

// ---------- goals and shots tables ----------
const PERIODS = "Goals and shots tables";
test(PERIODS, "goals by period match the real shootout game", () => {
  const table = periodTable("Goals", realGame(), RAIL.linescore.byPeriod, RAIL.linescore.totals, true).querySelector("table");
  eq(cells(table.tHead.rows[0], "th").slice(1), ["1", "2", "3", "OT", "SO", "T"]);
  eq(cells(tableRows(table)[0]), ["1", "2", "2", "0", "0", "5"], "Winnipeg");
  eq(cells(tableRows(table)[1]), ["2", "2", "1", "0", "1", "6"], "Utah");
});
test(PERIODS, "the total comes from the API when it gives one, otherwise it's added up", () => {
  const byPeriod = [{ periodDescriptor: REG(1), away: 1, home: 0 }];
  const total = (totals) => cells(tableRows(periodTable("Goals", realGame(), byPeriod, totals, true).querySelector("table"))[0]).at(-1);
  eq(total({ away: 7, home: 0 }), "7");
  eq(total(null), "1");
});
test(PERIODS, "periods not yet played show a dash", () => {
  const table = periodTable("Goals", realGame(), [{ periodDescriptor: REG(1), away: 1, home: 0 }], { away: 1, home: 0 }, true).querySelector("table");
  eq(cells(tableRows(table)[0]), ["1", "–", "–", "1"]);
});
test(PERIODS, "the shootout column of the shots table is a dash, and uncounted", () => {
  const shots = [...RAIL.shotsByPeriod.filter((p) => p.periodDescriptor.periodType !== "SO"),
    { periodDescriptor: SO, away: 3, home: 4 }];
  const table = periodTable("Shots", realGame(), shots, null, true,
    { columnsFrom: RAIL.linescore.byPeriod, noShootout: true }).querySelector("table");
  eq(cells(tableRows(table)[0]), ["9", "11", "7", "5", "–", "32"], "Winnipeg");
  eq(cells(tableRows(table)[1]), ["10", "17", "7", "5", "–", "39"], "Utah");
});
test(PERIODS, "shots keep the shootout column even if the API leaves it out", () => {
  const shots = RAIL.shotsByPeriod.filter((p) => p.periodDescriptor.periodType !== "SO");
  const table = periodTable("Shots", realGame(), shots, null, true,
    { columnsFrom: RAIL.linescore.byPeriod, noShootout: true }).querySelector("table");
  eq(cells(table.tHead.rows[0], "th").slice(1), ["1", "2", "3", "OT", "SO", "T"]);
});

// ---------- scoring summary ----------
const SCORING = "Scoring summary";
test(SCORING, "goals are grouped under a heading per period, in order", () => {
  const block = goalsBlock(realGame(), RAIL.linescore.byPeriod);
  eq([...block.querySelectorAll(".goal-period-title")].map(text),
    ["1st Period", "2nd Period", "3rd Period", "Overtime", "Shootout"]);
});
test(SCORING, "periods with no goals say so", () => {
  const block = goalsBlock(realGame(), RAIL.linescore.byPeriod);
  const overtime = [...block.querySelectorAll(".goal-period")].find((p) => text(p).startsWith("Overtime"));
  ok(text(overtime).includes("No goals"), "overtime had no goals");
});
test(SCORING, "the running score always has the home team first", () => {
  const block = goalsBlock(realGame(), RAIL.linescore.byPeriod);
  // Winnipeg, the away team, scored first.
  eq(text(block.querySelector(".goal-score")), "0–1");
});
test(SCORING, "a shootout goal has no time column, so the team sits at the left edge", () => {
  const block = goalsBlock(realGame(), RAIL.linescore.byPeriod);
  const shootout = [...block.querySelectorAll(".goal-period")].find((p) => text(p).startsWith("Shootout"));
  const li = shootout.querySelector("li");
  eq(li.querySelector(".goal-time"), null);
  ok(li.firstElementChild.classList.contains("goal-team"), "team comes first");
  ok(block.querySelector(".goal-period .goal-time"), "regular goals keep their time");
});
test(SCORING, "the heading is centered and a game with no periods says no goals yet", () => {
  const block = goalsBlock(game({ goals: [] }), []);
  ok(block.querySelector(".block-title").classList.contains("centered"), "centered heading");
  ok(text(block).includes("No goals yet"), "empty message");
});

// ---------- team stats ----------
const STATS = "Team stats";
test(STATS, "the home team is on the left", () => {
  const block = statsBlock(realGame(), RAIL.teamGameStats, null);
  const sides = [...block.querySelectorAll(".stat-team")].map(text);
  ok(sides[0].startsWith("UTA"), "Utah on the left");
  ok(sides[1].startsWith("WPG"), "Winnipeg on the right");
  const first = block.querySelector(".stat");
  eq([...first.querySelectorAll(".stat-val")].map(text), ["39", "32"], "shots: Utah, Winnipeg");
});
test(STATS, "every stat row appears when the data has it", () => {
  const block = statsBlock(realGame(), RAIL.teamGameStats, null);
  eq([...block.querySelectorAll(".stat-label")].map(text), STAT_ROWS.map((r) => r.label));
});
test(STATS, "bars are split in proportion, in each team's colours", () => {
  const block = statsBlock(realGame(), RAIL.teamGameStats, null);
  const home = block.querySelector(".bar-home");
  const away = block.querySelector(".bar-away");
  eq(Math.round(parseFloat(home.style.width)), Math.round((39 / 71) * 100));
  eq(Math.round(parseFloat(home.style.width) + parseFloat(away.style.width)), 100);
  ok(home.style.background !== away.style.background, "teams have different colours");
});
test(STATS, "text stats have no bar, and a 0-0 stat splits evenly", () => {
  const stats = [{ category: "powerPlay", homeValue: "1/4", awayValue: "0/3" }, { category: "hits", homeValue: 0, awayValue: 0 }];
  const block = statsBlock(realGame(), stats, null);
  const rows = block.querySelectorAll(".stat");
  eq(rows[0].querySelector(".bar"), null);
  eq(parseFloat(rows[1].querySelector(".bar-home").style.width), 50);
});
test(STATS, "faceoff percentage is shown as a whole percent", () => {
  const stats = [{ category: "faceoffWinningPctg", homeValue: 0.611111, awayValue: 0.388889 }];
  eq([...statsBlock(realGame(), stats, null).querySelectorAll(".stat-val")].map(text), ["61%", "39%"]);
});

// ---------- goalies ----------
const GOALIES = "Goalies";
async function loadedGoalies() {
  state.games = [realGame()];
  await loadDetail(GAME_ID);
  return state.details.get(GAME_ID).data.goalies;
}
test(GOALIES, "lines match the real game, home team first", async () => {
  const goalies = await loadedGoalies();
  const block = statsBlock(realGame(), RAIL.teamGameStats, goalies);
  const rows = tableRows(block.querySelector(".goalie-table"));
  eq(rows.length, 2);
  ok(text(rows[0]).includes("UTA"), "home goalie first");
  eq(cells(rows[0]).slice(0), [String(goalies.home[0].goalsAgainst), String(goalies.home[0].shotsAgainst), String(goalies.home[0].saves), formatSavePct(goalies.home[0])]);
  ok(/^\.\d{3}$/.test(cells(rows[1])[3]), "away save % has three decimals");
});
test(GOALIES, "goalies who didn't play are left out", async () => {
  const goalies = await loadedGoalies();
  const box = FIX[`gamecenter/${GAME_ID}/boxscore`].playerByGameStats;
  ok(box.homeTeam.goalies.length > goalies.home.length, "the saved game has an unused backup");
  ok(goalies.home.every((g) => g.toi !== "00:00"), "nobody with no ice time");
});
test(GOALIES, "the table has colour boxes but no home icon", async () => {
  const goalies = await loadedGoalies();
  const table = statsBlock(realGame(), RAIL.teamGameStats, goalies).querySelector(".goalie-table");
  eq(table.querySelectorAll(".home-icon").length, 0);
  eq(table.querySelectorAll(".swatch").length, 2);
});
test(GOALIES, "decisions are tagged, with O shown as OTL", () => {
  const list = [{ name: { default: "A" }, decision: "O", shotsAgainst: 1, saves: 1 }];
  const table = goaliesTable(realGame(), { home: list, away: [] }, { home: "#000", away: "#fff" });
  eq(text(table.querySelector(".tag")), "OTL");
});
test(GOALIES, "if the box score fails, the rest of the stats still load", async () => {
  failingPaths.add(`gamecenter/${GAME_ID}/boxscore`);
  const goalies = await loadedGoalies();
  eq(goalies, null);
  eq(statsBlock(realGame(), RAIL.teamGameStats, goalies).querySelector(".goalie-table"), null);
  ok(state.details.get(GAME_ID).data.linescore, "line score still there");
});
test(GOALIES, "a failed refresh keeps the goalies already showing", async () => {
  await loadedGoalies();
  failingPaths.add(`gamecenter/${GAME_ID}/boxscore`);
  await loadDetail(GAME_ID);
  ok(state.details.get(GAME_ID).data.goalies?.home.length, "goalies kept");
});

// ---------- expanding games ----------
const EXPAND = "Expanding games";
const twoGames = () => {
  const a = liveGame();
  const b = liveGame({ id: 999 });
  state.games = [a, b];
  renderAll();
  return [a, b];
};
const openCards = () => [...document.querySelectorAll("#games .game.open")].map((c) => Number(c.dataset.id));
test(EXPAND, "opening a game closes the other one", () => {
  const [a, b] = twoGames();
  toggle(a.id);
  eq(openCards(), [a.id]);
  toggle(b.id);
  eq(openCards(), [b.id]);
});
test(EXPAND, "clicking the open game closes it", () => {
  const [a] = twoGames();
  toggle(a.id);
  toggle(a.id);
  eq(openCards(), []);
});
test(EXPAND, "a game that hasn't started has no goals or shots, and fetches nothing", () => {
  const g = futureGame();
  state.games = [g];
  renderAll();
  toggle(g.id);
  const details = document.querySelector("#games .game.open .details");
  eq(details.querySelectorAll(".period-table").length, 0);
  ok(text(details).includes("Puck drop"), "shows game info");
  eq(fetchLog.filter((p) => p.startsWith("gamecenter")), []);
});
test(EXPAND, "a started game shows every section", async () => {
  state.games = [realGame()];
  renderAll();
  toggle(GAME_ID);
  await waitFor(() => document.querySelector("#games .goalie-table"), "details to load");
  const details = document.querySelector("#games .game.open .details");
  eq(details.querySelectorAll(".period-table").length, 2, "goals and shots");
  ok(details.querySelector(".goal-period"), "scoring");
  ok(details.querySelector(".gc-link").href.includes("nhl.com"), "NHL.com link");
});
test(EXPAND, "finished games aren't fetched again, but live ones are", async () => {
  state.games = [realGame()];
  renderAll();
  toggle(GAME_ID);
  await waitFor(() => state.details.get(GAME_ID)?.data, "details");
  toggle(GAME_ID);
  fetchLog.length = 0;
  toggle(GAME_ID);
  eq(fetchLog.length, 0, "final game reused");
  toggle(GAME_ID);
  state.games = [liveGame()];
  toggle(GAME_ID);
  await waitFor(() => fetchLog.includes(`gamecenter/${GAME_ID}/right-rail`), "live refetch");
});
test(EXPAND, "API text can't inject markup", () => {
  const g = game({ goals: [{ periodDescriptor: REG(1), timeInPeriod: "01:00", teamAbbrev: "<b>X</b>", name: { default: "<img src=x>" }, homeScore: 1, awayScore: 0 }] });
  const block = goalsBlock(g, [{ periodDescriptor: REG(1), away: 0, home: 1 }]);
  eq(block.querySelector("img"), null);
  eq(block.querySelector("b"), null);
});

// ---------- game order ----------
const ORDER = "Game order";
const orderedIds = () => [...document.querySelectorAll("#games .game")].map((c) => Number(c.dataset.id));
const mixedDay = () => {
  state.games = [
    game({ startTimeUTC: "2026-12-03T00:00:00Z" }),                              // final, started first
    futureGame({ id: 2, startTimeUTC: "2026-12-03T03:00:00Z" }),
    liveGame({ id: 3, startTimeUTC: "2026-12-03T01:00:00Z" }),
  ];
};
test(ORDER, "by default: live, then upcoming, then finished", () => {
  mixedDay();
  renderAll();
  eq(orderedIds(), [3, 2, GAME_ID]);
});
test(ORDER, "the start-time option ignores status", async () => {
  mixedDay();
  await Settings.save({ sortOrder: "time" });
  eq(orderedIds(), [GAME_ID, 3, 2]);
});
test(ORDER, "favourites come first in either order", async () => {
  state.games = [realGame(), futureGame({ id: 2, homeTeam: { abbrev: "VAN" }, awayTeam: { abbrev: "SEA" } })];
  await Settings.save({ favorites: ["UTA"] });
  eq(orderedIds(), [GAME_ID, 2], "final favourite above an upcoming game");
  await Settings.save({ sortOrder: "time", favorites: ["VAN"] });
  eq(orderedIds()[0], 2, "favourite first by start time too");
});
test(ORDER, "a day with no games says so", () => {
  state.games = [];
  renderAll();
  ok(text($("games")).includes("No NHL games"), "empty message");
});

// ---------- refresh timing ----------
const TIMING = "Refresh timing";
function scheduledDelay() {
  let delay = null;
  window.setTimeout = (fn, ms) => { delay = ms; return 0; };
  try { scheduleRefresh(); } finally { window.setTimeout = originalSetTimeout; }
  return delay;
}
test(TIMING, "live games update every 30 seconds by default", () => {
  state.games = [liveGame()];
  eq(scheduledDelay(), 30_000);
});
test(TIMING, "the refresh setting changes the interval", async () => {
  state.games = [liveGame()];
  await Settings.save({ refreshSeconds: 15 });
  eq(scheduledDelay(), 15_000);
});
test(TIMING, "turning refresh off schedules nothing", async () => {
  state.games = [liveGame()];
  await Settings.save({ refreshSeconds: 0 });
  eq(scheduledDelay(), null);
});
test(TIMING, "with nothing live it checks only every 5 minutes", () => {
  state.games = [realGame(), futureGame({ id: 2 })];
  eq(scheduledDelay(), 300_000);
});

// ---------- team colours and names ----------
const COLOURS = "Team colours and names";
const CARD = { dark: "#292a2d", light: "#ffffff" };
const NEUTRAL = { home: "NEUTRAL-H", away: "NEUTRAL-A" };
test(COLOURS, "every current team has a name and valid colours", () => {
  const current = FIX["standings/now"].standings.map((t) => t.teamAbbrev.default);
  eq(current.length, 32);
  for (const abbrev of current) {
    const team = NHL_TEAMS[abbrev];
    ok(team, `${abbrev} is missing from teams.js`);
    ok(team.name, `${abbrev} has no name`);
    ok(team.colors.length >= 2, `${abbrev} needs a backup colour`);
    team.colors.forEach((c) => ok(/^#[0-9A-F]{6}$/i.test(c), `${abbrev} has a bad colour: ${c}`));
  }
});
test(COLOURS, "the home team gets its primary colour", () => {
  eq(matchupColors("NYI", "COL", CARD.dark, NEUTRAL).home, NHL_TEAMS.NYI.colors[0]);
});
test(COLOURS, "two reds: the away team switches colour", () => {
  const { home, away } = matchupColors("WSH", "NJD", CARD.dark, NEUTRAL);
  eq(home, "#C8102E");
  ok(away !== "#CE1126", "Devils red would look the same");
});
test(COLOURS, "colours that vanish against the background are skipped", () => {
  eq(matchupColors("PIT", "NYI", CARD.dark, NEUTRAL).home, "#FCB514", "black skipped in dark mode");
  eq(matchupColors("PIT", "NYI", CARD.light, NEUTRAL).home, "#000000", "black fine in light mode");
  ok(matchupColors("NYR", "TOR", CARD.light, NEUTRAL).away !== "#FFFFFF", "white skipped in light mode");
});
test(COLOURS, "no matchup ever ends up with two look-alike colours", () => {
  const teams = Object.keys(NHL_TEAMS);
  for (const bg of Object.values(CARD)) {
    for (const h of teams) for (const a of teams) {
      if (h === a) continue;
      const c = matchupColors(h, a, bg, { home: "#1a73e8", away: "#888888" });
      if (c.away !== "#888888") ok(colorDistance(c.home, c.away) >= 40, `${h} vs ${a} on ${bg}: ${c.home} ${c.away}`);
    }
  }
});
test(COLOURS, "an unknown team falls back instead of failing", () => {
  eq(matchupColors("XXX", "YYY", CARD.dark, NEUTRAL), { home: "NEUTRAL-H", away: "NEUTRAL-A" });
  eq(fullName({ abbrev: "XXX", name: { default: "Expansion" } }), "Expansion");
});

// ---------- standings: each format ----------
const STANDINGS = "Standings";
const ERAS = [
  { id: 19171918, views: ["league"], columns: ["GP", "W", "L", "T", "PTS", "STRK"] },
  { id: 19261927, views: ["division", "league"], columns: ["GP", "W", "L", "T", "PTS", "STRK"] },
  { id: 19751976, views: ["division", "conference", "league"], columns: ["GP", "W", "L", "T", "PTS", "STRK"] },
  { id: 20012002, views: ["division", "conference", "league"], columns: ["GP", "W", "L", "T", "OTL", "PTS", "STRK"] },
  { id: 20122013, views: ["division", "conference", "league"], columns: ["GP", "W", "L", "OTL", "PTS", "STRK"] },
  { id: 20202021, views: ["division", "league"], columns: ["GP", "W", "L", "OTL", "PTS", "STRK"] },
  { id: 20242025, views: ["wildcard", "division", "conference", "league"], columns: ["GP", "W", "L", "OTL", "PTS", "STRK"] },
];
for (const era of ERAS) {
  const label = seasonLabel(era.id);
  test(STANDINGS, `${label}: offers the right views`, async () => {
    await showSeason(era.id);
    eq(enabledViews(), era.views);
  });
  test(STANDINGS, `${label}: shows the right columns`, async () => {
    await showSeason(era.id);
    eq(cells(standingsTables()[0].tHead.rows[0], "th").slice(1), era.columns);
  });
  test(STANDINGS, `${label}: the last column is each team's streak, and nothing is cut off`, async () => {
    await showSeason(era.id);
    await Settings.save({ standingsView: "league" });
    const { teams } = seasonFixture(era.id);
    const rows = tableRows(standingsTables()[0]);
    eq(rows.length, teams.length);
    for (const row of rows) {
      const team = teams.find((t) => t.teamName.default === text(row.querySelector(".team-name-text")));
      const code = team.streakCode === "OT" ? "L" : team.streakCode;   // no saved schedule here, so the API's count
      eq(text(row.cells[row.cells.length - 1]), `${code}${team.streakCount}`, team.teamName.default);
    }
    const stats = standingsTables()[0].querySelectorAll("thead th:not(.st-title), tbody td:not(.st-logo)");
    for (const cell of stats) {
      ok(cell.scrollWidth <= cell.clientWidth, `"${text(cell)}" doesn't fit its column`);
    }
  });
  test(STANDINGS, `${label}: every view lists each team exactly once`, async () => {
    await showSeason(era.id);
    const expected = seasonFixture(era.id).teams.map((t) => t.teamName.default).sort();
    for (const view of era.views) {
      await Settings.save({ standingsView: view });
      eq(checkedView(), view);
      eq(standingsTeams().sort(), expected, `${label} ${view}`);
    }
  });
}

test(STANDINGS, "wildcard view: top three per division, then the race", async () => {
  await showSeason(20242025);
  const tables = standingsTables();
  eq(tables.length, 6, "two divisions and a wildcard table per conference");
  const titles = tables.map((t) => text(t.querySelector(".st-division")));
  eq(titles, ["Atlantic", "Metropolitan", "Wildcard", "Central", "Pacific", "Wildcard"]);
  [0, 1, 3, 4].forEach((i) => eq(tableRows(tables[i]).length, 3, titles[i]));
});
test(STANDINGS, "wildcard line sits under exactly the two teams holding the spots", async () => {
  await showSeason(20242025);
  const { teams } = seasonFixture(20242025);
  const tables = standingsTables();
  [2, 5].forEach((i) => {
    const rows = tableRows(tables[i]);
    const cut = rows.findIndex((r) => r.classList.contains("st-cut"));
    eq(cut, 2, "line after the second team");
    const named = rows.slice(0, 2).map((r) => text(r.querySelector(".team-name-text")));
    const holders = named.map((n) => teams.find((t) => t.teamName.default === n).wildcardSequence);
    eq(holders, [1, 2]);
  });
});
test(STANDINGS, "the wildcard race follows the wildcard order, not the conference order", () => {
  const { info, teams } = seasonFixture(20242025);
  const race = teams.filter((t) => t.conferenceName === "Eastern" && t.divisionSequence > 3)
    .sort((a, b) => a.wildcardSequence - b.wildcardSequence);
  const expected = race.map((t) => t.teamName.default);
  [race[0].conferenceSequence, race[1].conferenceSequence] = [race[1].conferenceSequence, race[0].conferenceSequence];
  $("standingsBody").replaceChildren(...wildcardView(teams, info));
  eq(standingsTeams().slice(6, 6 + race.length), expected);
});
test(STANDINGS, "only the wildcard view has the line", async () => {
  await showSeason(20242025);
  eq(document.querySelectorAll(".st-cut").length, 2);
  for (const view of ["division", "conference", "league"]) {
    await Settings.save({ standingsView: view });
    eq(document.querySelectorAll(".st-cut").length, 0, view);
  }
});
test(STANDINGS, "conferences and divisions use different header levels", async () => {
  await showSeason(20242025);
  await Settings.save({ standingsView: "division" });
  eq([...document.querySelectorAll("#standingsBody h2")].map(text), ["Eastern Conference", "Western Conference"]);
  eq([...document.querySelectorAll("#standingsBody h3")].map(text), ["Atlantic", "Metropolitan", "Central", "Pacific"]);
  const size = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize);
  ok(size("#standingsBody h2") > size("#standingsBody h3"), "conference header is larger");
});
test(STANDINGS, "league view has no conference headers and ranks 1 to the end", async () => {
  await showSeason(20242025);
  await Settings.save({ standingsView: "league" });
  eq(document.querySelectorAll("#standingsBody h2").length, 0);
  const ranks = [...document.querySelectorAll("#standingsBody .st-rank")].map((c) => Number(text(c)));
  eq(ranks, Array.from({ length: 32 }, (_, i) => i + 1));
});
test(STANDINGS, "a season without conferences has no conference headers", async () => {
  await showSeason(20202021);
  eq(document.querySelectorAll("#standingsBody h2").length, 0);
  eq([...document.querySelectorAll("#standingsBody h3")].map(text),
    ["Discover Central", "Honda West", "MassMutual East", "Scotia North"]);
});
test(STANDINGS, "old conference names are kept", async () => {
  await showSeason(19751976);
  eq([...document.querySelectorAll("#standingsBody h2")].map(text),
    ["Clarence Campbell Conference", "Prince of Wales Conference"]);
});
test(STANDINGS, "real historical numbers come through, including ties", async () => {
  await showSeason(19751976);
  await Settings.save({ standingsView: "league" });
  const row = [...document.querySelectorAll("#standingsBody tbody tr")]
    .find((r) => text(r.querySelector(".st-team")).startsWith("Montréal"));
  eq(cells(row).slice(2, 7), ["80", "58", "11", "11", "127"]);
});
test(STANDINGS, "streaks read as a letter and a count, with overtime losses as L", () => {
  eq(streakText({ streakCode: "W", streakCount: 5 }), "W5");
  eq(streakText({ streakCode: "L", streakCount: 5 }), "L5");
  eq(streakText({ streakCode: "OT", streakCount: 2 }), "L2");
  eq(streakText({ streakCode: "T", streakCount: 3 }), "T3");
});

// A week of made-up results for team AAA against BBB, oldest first.
function scheduleWeek(results, over = {}) {
  const games = results.map((r, i) => ({
    gameType: 2, gameState: "OFF", startTimeUTC: `2026-12-0${i + 1}T01:00:00Z`,
    homeTeam: { abbrev: "AAA", score: r[0] }, awayTeam: { abbrev: "BBB", score: r[1] }, ...over,
  }));
  return { gameWeek: [{ games }] };
}
const losingTeam = (over = {}) => ({ teamAbbrev: { default: "AAA" }, streakCode: "OT", streakCount: 1, gamesPlayed: 20, ...over });
async function withSchedule(weeks, fn) {
  const paths = Object.keys(weeks).map((date) => `schedule/${date}`);
  Object.entries(weeks).forEach(([date, week]) => { FIX[`schedule/${date}`] = week; });
  try { await fn(); } finally { paths.forEach((p) => delete FIX[p]); }
}
test(STANDINGS, "a losing streak joins regulation and overtime losses", async () => {
  const team = losingTeam();
  await withSchedule({ "2026-12-01": scheduleWeek([[5, 1], [1, 2], [2, 3], [3, 4]]) }, () => addLosingRuns([team], "2026-12-07"));
  eq(streakText(team), "L3");
});
test(STANDINGS, "a losing streak can run back over several weeks", async () => {
  const team = losingTeam();
  await withSchedule({
    "2026-12-01": scheduleWeek([[1, 2], [1, 2]]),
    "2026-11-24": scheduleWeek([[1, 2]]),
    "2026-11-17": scheduleWeek([[4, 0], [1, 2]]),
  }, () => addLosingRuns([team], "2026-12-07"));
  eq(streakText(team), "L4");
  eq(fetchLog.filter((p) => p.startsWith("schedule/")).length, 3, "stops once the streak's start is found");
});
test(STANDINGS, "a tie ends a losing streak", async () => {
  const team = losingTeam();
  await withSchedule({ "2026-12-01": scheduleWeek([[1, 2], [2, 2], [1, 2]]) }, () => addLosingRuns([team], "2026-12-07"));
  eq(streakText(team), "L1");
});
test(STANDINGS, "a losing streak ignores games that aren't finished regular-season games", async () => {
  const team = losingTeam();
  const week = scheduleWeek([[5, 1], [1, 2]]);
  week.gameWeek[0].games.push(
    { ...week.gameWeek[0].games[0], gameType: 3, startTimeUTC: "2026-12-05T01:00:00Z" },
    { ...week.gameWeek[0].games[0], gameState: "LIVE", startTimeUTC: "2026-12-06T01:00:00Z" },
  );
  await withSchedule({ "2026-12-01": week }, () => addLosingRuns([team], "2026-12-07"));
  eq(streakText(team), "L1");
});
test(STANDINGS, "a team that's lost every game stops looking at the start of its season", async () => {
  const team = losingTeam({ gamesPlayed: 2 });
  await withSchedule({
    "2026-12-01": scheduleWeek([[1, 2], [1, 2]]),
    "2026-11-24": scheduleWeek([[1, 2]]),
  }, () => addLosingRuns([team], "2026-12-07"));
  eq(streakText(team), "L2");
  eq(fetchLog.filter((p) => p.startsWith("schedule/")).length, 1);
});
test(STANDINGS, "winning teams need no schedule requests", async () => {
  await addLosingRuns([losingTeam({ streakCode: "W" }), losingTeam({ streakCode: "T" })], "2026-12-07");
  eq(fetchLog.filter((p) => p.startsWith("schedule/")).length, 0);
});
test(STANDINGS, "if the schedule fails, the streak uses the API's count", async () => {
  const team = losingTeam({ streakCount: 2 });
  await addLosingRuns([team], "2026-12-07");
  eq(streakText(team), "L2");
});
test(STANDINGS, "past seasons count back from their last day, current ones from today", async () => {
  await showSeason(20242025);
  ok(fetchLog.includes("schedule/2025-04-11"), "past season");
  await resetAll();
  await loadSeasons();
  showTab("standings");
  await waitFor(() => seasonEntry().teams, "current season");
  ok(fetchLog.includes("schedule/2026-11-26"), "current season");
});
test(STANDINGS, "a team with no streak yet shows a dash", () => {
  eq(streakText({}), "–");
  eq(streakText({ streakCode: "W", streakCount: 0 }), "–");
});
test(STANDINGS, "past seasons keep the team name they had then", async () => {
  await showSeason(20242025);
  ok(standingsTeams().includes("Utah Hockey Club"), "not Utah Mammoth");
});
test(STANDINGS, "the name setting applies", async () => {
  await showSeason(20242025);
  await Settings.save({ nameStyle: "abbrev" });
  ok(standingsTeams().includes("UTA"), "abbreviations");
  await Settings.save({ nameStyle: "nickname" });
  ok(standingsTeams().includes("Bruins"), "nicknames");
});
test(STANDINGS, "an unavailable view falls back without changing your preference", async () => {
  await Settings.save({ standingsView: "wildcard" });
  await showSeason(19751976);
  eq(checkedView(), "division");
  eq(Settings.get().standingsView, "wildcard");
  chooseSeason(standingsState.seasons[0].id);
  await waitFor(() => seasonEntry().teams, "current season");
  renderStandings();
  eq(checkedView(), "wildcard");
});
test(STANDINGS, "clinch tags appear with their meaning", async () => {
  await showSeason(20242025);
  const tag = document.querySelector("#standingsBody .st-team .tag");
  ok(tag, "the final standings have clinch tags");
  ok(CLINCH_LABELS[text(tag)], `unknown clinch code: ${text(tag)}`);
  eq(tag.title, CLINCH_LABELS[text(tag)]);
});
test(STANDINGS, "favourite stars show on the current season only", async () => {
  await Settings.save({ favorites: ["BOS"] });
  await loadSeasons();
  showTab("standings");
  await waitFor(() => seasonEntry().teams, "current season");
  renderStandings();
  eq(document.querySelectorAll("#standingsBody .fav-star").length, 1, "current");
  await showSeason(20242025);
  eq(document.querySelectorAll("#standingsBody .fav-star").length, 0, "past");
});

// ---------- standings: data ----------
const DATA = "Standings data";
const standingsCalls = () => fetchLog.filter((p) => p.startsWith("standings/"));
test(DATA, "a past season uses its final date and is only fetched once", async () => {
  await showSeason(20242025);
  await showSeason(19751976);
  await showSeason(20242025);
  seasonEntry().fetchedAt = 0;   // long since loaded: still no need to fetch a finished season again
  await loadStandings();
  eq(standingsCalls().filter((p) => p === "standings/2025-04-17").length, 1);
});
test(DATA, "the footer says whether standings are final or live", async () => {
  await showSeason(19751976);
  ok(text($("standingsUpdated")).startsWith("Final regular-season standings"), "past season");
  chooseSeason(standingsState.seasons[0].id);
  await waitFor(() => seasonEntry().teams, "current season");
  renderStandings();
  ok(text($("standingsUpdated")).startsWith("Updated"), "current season");
});
test(DATA, "current standings reload when a game finishes, and not otherwise", async () => {
  state.games = [liveGame()];
  showTab("standings");
  await waitFor(() => seasonEntry().teams, "standings");
  const count = () => standingsCalls().filter((p) => p === "standings/now").length;
  eq(count(), 1);
  await loadStandings();
  eq(count(), 1, "nothing changed");
  state.games = [realGame()];
  await loadStandings();
  eq(count(), 2, "a game finished");
});
test(DATA, "a failed load shows an error, and trying again works", async () => {
  await loadSeasons();
  failingPaths.add("standings/1976-04-04");
  showTab("standings");
  chooseSeason(19751976);
  await waitFor(() => seasonEntry().error, "the error");
  renderStandings();
  ok(text($("standingsBody")).includes("Couldn't load"), "error shown");
  failingPaths.clear();
  await loadStandings();
  eq(seasonEntry().error, null);
  ok(standingsTeams().length, "table shown after retry");
});
test(DATA, "a failed reload keeps the standings already showing", async () => {
  showTab("standings");
  await waitFor(() => seasonEntry().teams, "standings");
  const before = standingsTeams().length;
  ok(before, "has teams");
  failingPaths.add("standings/now");
  seasonEntry().fetchedAt = 0;
  await loadStandings();
  eq(standingsTeams().length, before);
});
test(DATA, "if the season list fails, the current season still works", async () => {
  const saved = standingsState.seasons;
  standingsState.seasons = null;
  failingPaths.add("standings-season");
  try {
    showTab("standings");
    await waitFor(() => seasonEntry().teams, "standings");
    await loadSeasons();
    eq(standingsState.seasons, null);
    ok(standingsTeams().length, "table shown");
    eq(checkedView(), "wildcard");
  } finally {
    standingsState.seasons = saved;
  }
});

// ---------- season dropdown ----------
const DROPDOWN = "Season dropdown";
async function openDropdown() {
  await loadSeasons();
  buildSeasonPicker();
  showTab("standings");
  await waitFor(() => seasonEntry().teams, "standings");
  openSeasonList();
}
const key = (k) => $("seasonList").dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
const activeOption = () => text($("seasonList").querySelector(".active"));
test(DROPDOWN, "lists every season, newest first, without the lockout year", async () => {
  await openDropdown();
  const labels = seasonOptions().map(text);
  eq(labels.length, FIX["standings-season"].seasons.length);
  eq(labels.at(-1), "1917-18");
  eq(labels[0], seasonLabel(Math.max(...FIX["standings-season"].seasons.map((s) => s.id))));
  ok(!labels.includes("2004-05"), "no 2004-05");
});
test(DROPDOWN, "opens at about 10 seasons and scrolls", async () => {
  await openDropdown();
  const list = $("seasonList");
  const rows = list.clientHeight / seasonOptions()[0].offsetHeight;
  ok(rows >= 9.5 && rows <= 11, `shows ${rows.toFixed(1)} rows`);
  ok(list.scrollHeight > list.clientHeight, "scrolls");
});
test(DROPDOWN, "starts on the current season", async () => {
  await openDropdown();
  eq(activeOption(), text($("seasonButton")));
  eq(text(seasonOptions()[0]), text($("seasonButton")));
});
test(DROPDOWN, "keyboard: arrows, Home, End and Enter", async () => {
  await openDropdown();
  const labels = seasonOptions().map(text);
  key("ArrowDown");
  eq(activeOption(), labels[1]);
  key("ArrowUp");
  key("ArrowUp");
  eq(activeOption(), labels[0], "stops at the top");
  key("PageDown");
  eq(activeOption(), labels[10]);
  key("End");
  eq(activeOption(), "1917-18");
  key("ArrowDown");
  eq(activeOption(), "1917-18", "stops at the bottom");
  key("Home");
  eq(activeOption(), labels[0]);
  key("ArrowDown");
  key("Enter");
  eq(text($("seasonButton")), labels[1]);
  ok(!seasonListOpen(), "closes after choosing");
});
test(DROPDOWN, "Escape closes it without changing the season", async () => {
  await openDropdown();
  const before = text($("seasonButton"));
  key("ArrowDown");
  key("Escape");
  ok(!seasonListOpen(), "closed");
  eq(text($("seasonButton")), before);
});
test(DROPDOWN, "clicking an option chooses it", async () => {
  await openDropdown();
  seasonOptions().find((o) => text(o) === "1975-76").click();
  eq(text($("seasonButton")), "1975-76");
  eq(standingsState.seasonId, 19751976);
  ok(!seasonListOpen(), "closed");
});
test(DROPDOWN, "clicking elsewhere closes it", async () => {
  await openDropdown();
  document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  ok(!seasonListOpen(), "closed");
});
test(DROPDOWN, "reopening scrolls to the chosen season", async () => {
  await openDropdown();
  seasonOptions().find((o) => text(o) === "1975-76").click();
  openSeasonList();
  eq(activeOption(), "1975-76");
  const list = $("seasonList").getBoundingClientRect();
  const option = $("seasonList").querySelector(".active").getBoundingClientRect();
  ok(option.top >= list.top && option.bottom <= list.bottom, "in view");
});

// ---------- settings and tabs ----------
const SETTINGS = "Settings";
test(SETTINGS, "defaults are what the README says", () => {
  const s = Settings.get();
  eq([s.theme, s.nameStyle, s.sortOrder, s.refreshSeconds, s.showRecords, s.hideScores, s.favorites, s.standingsView],
    ["system", "full", "status", 30, true, false, [], "wildcard"]);
});
test(SETTINGS, "the theme setting overrides the system", async () => {
  await Settings.save({ theme: "dark" });
  eq(document.documentElement.dataset.theme, "dark");
  ok(Settings.isDark(), "dark");
  await Settings.save({ theme: "light" });
  eq(document.documentElement.dataset.theme, "light");
  ok(!Settings.isDark(), "light");
});
test(SETTINGS, "dark mode uses the dark logos", async () => {
  await Settings.save({ theme: "dark" });
  ok(logoUrl({ logo: "https://x/WPG_light.svg" }).endsWith("WPG_dark.svg"), "dark logo");
  await Settings.save({ theme: "light" });
  ok(logoUrl({ logo: "https://x/WPG_light.svg" }).endsWith("WPG_light.svg"), "light logo");
});
test(SETTINGS, "settings saved by an older version gain any newer defaults", async () => {
  localStorage.setItem("nhlScoresSettings", JSON.stringify({ theme: "dark" }));
  await Settings.load();
  eq(Settings.get().theme, "dark");
  eq(Settings.get().refreshSeconds, 30);
  eq(Settings.get().standingsView, "wildcard");
});
test(SETTINGS, "corrupted saved settings fall back to defaults", async () => {
  localStorage.setItem("nhlScoresSettings", "{not json");
  await Settings.load();
  eq(Settings.get().theme, "system");
});
test(SETTINGS, "the settings screen changes settings and picks favourites", () => {
  renderSettings();
  document.querySelector('input[name="nameStyle"][value="abbrev"]').click();
  eq(Settings.get().nameStyle, "abbrev");
  $("settingsBody").querySelector('.team-pick[title="Winnipeg Jets"]').click();
  eq(Settings.get().favorites, ["WPG"]);
  $("settingsBody").querySelector('.team-pick[title="Winnipeg Jets"]').click();
  eq(Settings.get().favorites, []);
});
test(SETTINGS, "the picker offers all 32 teams", () => {
  renderSettings();
  eq($("settingsBody").querySelectorAll(".team-pick").length, 32);
});
test(SETTINGS, "Reset to defaults restores everything", async () => {
  await Settings.save({ theme: "dark", favorites: ["WPG"], refreshSeconds: 0 });
  renderSettings();
  $("settingsBody").querySelector(".reset-btn").click();
  await waitFor(() => Settings.get().theme === "system", "reset");
  eq(Settings.get().favorites, []);
  eq(Settings.get().refreshSeconds, 30);
});
test(SETTINGS, "tabs switch between scores and standings", () => {
  showTab("standings");
  ok($("scoresPane").classList.contains("hidden"), "scores hidden");
  ok(!$("standingsPane").classList.contains("hidden"), "standings shown");
  eq($("tabStandings").getAttribute("aria-pressed"), "true");
  showTab("scores");
  ok(!$("scoresPane").classList.contains("hidden"), "scores shown");
  eq($("tabScores").getAttribute("aria-pressed"), "true");
});

// ---------- run ----------
async function runTests() {
  releaseFetches();
  await waitFor(() => state.date, "the extension to start");
  await new Promise((r) => originalSetTimeout(r, 50)); // let its first load settle

  const results = [];
  for (const t of allTests) {
    let error = null;
    try {
      await resetAll();
      await t.fn();
    } catch (err) {
      error = err.message;
    }
    results.push({ group: t.group, name: t.name, error });
  }
  await resetAll();
  localStorage.removeItem("nhlScoresSettings");
  showReport(results);
}

function showReport(results) {
  const failed = results.filter((r) => r.error);
  const summary = failed.length
    ? `${failed.length} of ${results.length} tests failed`
    : `All ${results.length} tests passed`;
  document.title = `${failed.length ? "FAIL" : "PASS"}: ${summary}`;
  const banner = document.getElementById("summary");
  banner.textContent = summary;
  banner.className = failed.length ? "fail" : "pass";

  const box = document.getElementById("results");
  const row = (r) => {
    const li = document.createElement("li");
    li.className = r.error ? "failed" : "passed";
    li.textContent = r.name;
    if (r.error) {
      const pre = document.createElement("pre");
      pre.textContent = r.error;
      li.append(pre);
    }
    return li;
  };
  // Failures first, then everything by group.
  const addGroup = (title, items) => {
    const h = document.createElement("h2");
    h.textContent = title;
    const ul = document.createElement("ul");
    ul.className = "results";
    ul.append(...items.map(row));
    box.append(h, ul);
  };
  if (failed.length) addGroup("Failures", failed);
  for (const group of [...new Set(results.map((r) => r.group))]) {
    addGroup(group, results.filter((r) => r.group === group));
  }
  window.testResults = { total: results.length, failed: failed.map((r) => ({ name: `${r.group}: ${r.name}`, error: r.error })) };
}

runTests();
