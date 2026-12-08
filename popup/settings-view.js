// Settings screen inside the popup. Every change saves immediately.
"use strict";

function segmented(key, label, hint, options) {
  const value = Settings.get()[key];
  return el("fieldset", { class: "setting" },
    el("legend", { class: "setting-label" }, label),
    hint ? el("div", { class: "setting-hint" }, hint) : null,
    el("div", { class: "segmented", role: "radiogroup" },
      options.map(([val, text]) => el("label", { class: "segment" },
        el("input", {
          type: "radio", name: key, value: String(val), checked: val === value,
          onchange: () => Settings.save({ [key]: val }),
        }),
        el("span", {}, text),
      )),
    ),
  );
}

function switchRow(key, label, hint) {
  return el("label", { class: "setting switch-row" },
    el("span", {},
      el("span", { class: "setting-label" }, label),
      hint ? el("span", { class: "setting-hint" }, hint) : null,
    ),
    el("input", {
      type: "checkbox", class: "switch", checked: Settings.get()[key],
      onchange: (e) => Settings.save({ [key]: e.target.checked }),
    }),
  );
}

function favoritesPicker() {
  const favs = new Set(Settings.get().favorites);
  const variant = Settings.isDark() ? "dark" : "light";
  const teams = Object.entries(NHL_TEAMS).sort((a, b) => a[1].name.localeCompare(b[1].name));

  return el("fieldset", { class: "setting" },
    el("legend", { class: "setting-label" }, "Favourite teams"),
    el("div", { class: "setting-hint" }, "Their games are pinned to the top and marked with a star."),
    el("div", { class: "team-grid" },
      teams.map(([abbrev, t]) => el("button", {
          type: "button",
          class: `team-pick${favs.has(abbrev) ? " picked" : ""}`,
          title: t.name,
          "aria-pressed": String(favs.has(abbrev)),
          onclick: (e) => {
            if (favs.has(abbrev)) favs.delete(abbrev); else favs.add(abbrev);
            const on = favs.has(abbrev);
            e.currentTarget.classList.toggle("picked", on);
            e.currentTarget.setAttribute("aria-pressed", String(on));
            Settings.save({ favorites: [...favs] });
          },
        },
        el("img", { src: `https://assets.nhle.com/logos/nhl/svg/${abbrev}_${variant}.svg`, alt: "", width: 24, height: 24 }),
        el("span", {}, abbrev),
      )),
    ),
  );
}

function renderSettings() {
  $("settingsBody").replaceChildren(
    segmented("theme", "Theme", null,
      [["system", "System"], ["light", "Light"], ["dark", "Dark"]]),
    segmented("nameStyle", "Team names", "How teams are named in the game list and standings.",
      [["full", "Winnipeg Jets"], ["nickname", "Jets"], ["abbrev", "WPG"]]),
    segmented("sortOrder", "Game order", null,
      [["status", "Live first"], ["time", "By start time"]]),
    segmented("refreshSeconds", "Live refresh", "How often scores update while the popup is open.",
      [[15, "15s"], [30, "30s"], [60, "60s"], [0, "Off"]]),
    switchRow("showRecords", "Show team records", "Each team's W-L-OTL record, updated once the game is final."),
    switchRow("hideScores", "Hide scores", "Spoiler mode: scores stay hidden until you open a game."),
    favoritesPicker(),
    el("button", {
      type: "button", class: "link-btn reset-btn",
      onclick: async () => { await Settings.reset(); renderSettings(); },
    }, "Reset to defaults"),
  );
}

function showSettings(open) {
  $("mainView").classList.toggle("hidden", open);
  $("settingsView").classList.toggle("hidden", !open);
  if (open) {
    renderSettings();
    $("closeSettings").focus();
  } else {
    $("openSettings").focus();
  }
}

$("openSettings").addEventListener("click", () => showSettings(true));
$("closeSettings").addEventListener("click", () => showSettings(false));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("settingsView").classList.contains("hidden")) {
    e.preventDefault();
    showSettings(false);
  }
});
