# PuckPulse

A browser extension for following the NHL from your toolbar: live scores, box scores and league standings in a small popup. It works in Firefox and Chrome, is free and open source, needs no account or API key, and collects no data.

Chrome: https://chromewebstore.google.com/detail/puckpulse-live-hockey-sco/mjammjijbdpbonldcacghmkcpjbifokf?authuser=0&hl=en

Firefox: https://addons.mozilla.org/en-CA/firefox/addon/puckpulse-live-nhl-scores/

<!-- Add a screenshot here once you have one:
![Scores and standings in the popup](docs/screenshot.png)
-->

## Features

### Scores

- Every game of the day in a compact box: team logos, names, records, score, period and time left
- A small house icon marks the home team
- Click a game to expand it (one at a time):
  - Goals and shots by period, with a dash for periods not yet played
  - Team stats: shots on goal, faceoff %, power play, penalty minutes, hits, blocked shots, giveaways and takeaways, with bars in each team's colours
  - Goalie lines: goals against, shots against, saves and save percentage
  - A scoring summary grouped by period
- Upcoming games show puck drop, arena and TV channels instead
- Browse other days with the ‹ › arrows

### Standings

- **Wildcard, Division, Conference and League** views
- Each team's current streak, such as W5 or L2. Losing streaks include overtime and shootout losses, so they can be longer than the ones on NHL.com
- A line in the Wildcard view marks the two teams holding the wildcard spots
- A season dropdown going back to 1917-18. Past seasons use that era's team names, logos, divisions and ties, and views a season didn't have are greyed out

### Settings

Open these with the gear icon. Changes save immediately.

| Setting | Options |
| --- | --- |
| Theme | System, Light, Dark |
| Team names | Winnipeg Jets, Jets, WPG |
| Game order | Live games first, or by start time |
| Live refresh | 15s, 30s, 60s, Off |
| Show team records | On, Off |
| Hide scores | Spoiler mode: scores stay hidden until you open a game |
| Favourite teams | Pinned to the top of the game list and starred |

## Install

### From a browser store

<!-- Add your store links here once the extension is published:
- [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/YOUR-ADDON-SLUG/)
- [Chrome Web Store](https://chromewebstore.google.com/detail/YOUR-EXTENSION-ID)
-->

Not published yet. For now, install it from source using the steps below.

### From source

Download or clone this repository. There's nothing to build or install first.

```
git clone https://github.com/Azarov204/nhl-browser-extension.git
```

**Firefox**

1. Go to `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…** and choose `manifest.json`
3. Pin the extension from the toolbar's puzzle-piece menu
4. If the popup asks for access to api-web.nhle.com, click **Allow access**

Firefox removes temporary add-ons when it restarts.

**Chrome and Edge**

1. Go to `chrome://extensions` and turn on **Developer mode**
2. Click **Load unpacked** and choose this folder
3. Pin the extension from the toolbar's puzzle-piece menu

Chrome shows a harmless warning about `browser_specific_settings`, a key only Firefox uses.

## Customize it

This is plain HTML, CSS and JavaScript with no build step or dependencies, so you can edit a file and see the result right away.

**To see your changes:** click **Reload** on the extension in `about:debugging` or `chrome://extensions`, then reopen the popup.

**Opening `popup.html` directly won't work.** The NHL API only allows these requests from the installed extension, so the page can't load any data on its own.

### Change the default settings

Edit `SETTINGS_DEFAULTS` at the top of `popup/settings.js`:

```js
const SETTINGS_DEFAULTS = {
  theme: "dark",           // start in dark mode
  nameStyle: "abbrev",     // WPG instead of Winnipeg Jets
  favorites: ["WPG"],      // star a team from the start
  refreshSeconds: 60,
  // ...
};
```

Defaults only apply until a setting is saved. If you've already changed settings, click **Reset to defaults** in the settings screen to see your new ones.

### Change the colours

The palette is at the top of `popup/popup.css`. There's one block for light mode and two identical blocks for dark mode, one used when dark is chosen in Settings and one when following the system, so edit both:

```css
--bg: #202124;     /* popup background */
--card: #292a2d;   /* game boxes */
--link: #8ab4f8;   /* accent colour: links, active tab, selected options */
--live: #f28b82;   /* live games and the wildcard line */
```

### Change team colours and names

Each team has an entry in `popup/teams.js`, with its colours in order of preference:

```js
WPG: { name: "Winnipeg Jets", colors: ["#041E42", "#004C97", "#AC162C"] },
```

The stat bars use a team's first colour. They skip any colour that would vanish against the background or look too much like the other team's. The two limits for that are `visible` and `SIMILAR` in `matchupColors`; a higher `SIMILAR` makes matchups more strict about looking different.

These names appear in the compact game boxes and team colours in the stat bars. The Standings tab uses the API's names, so past seasons keep the names teams had at the time.

### Add or remove team stats

Edit `STAT_ROWS` at the top of `popup/popup.js`. Delete a line to remove a stat, or add one:

```js
{ key: "faceoffWins", label: "Faceoffs won" },
{ key: "powerPlayPctg", label: "Power play %", format: (v) => `${Math.round(v * 100)}%` },
```

Available keys: `sog`, `faceoffWinningPctg`, `faceoffWins`, `powerPlay`, `powerPlayPctg`, `pim`, `hits`, `blockedShots`, `giveaways`, `takeaways`.

### Add or remove standings columns

Edit `standingsColumns` in `popup/standings.js`. Each entry is the API field, the column heading and its hover text:

```js
["goalDifferential", "DIFF", "Goal differential"],
```

Fields that fit well: `goalFor`, `goalAgainst`, `goalDifferential`, `regulationWins`, `regulationPlusOtWins`. Values appear exactly as the API sends them, so `pointPctg`, for example, shows as `0.75`.

Long team names shorten as columns are added. To make more room, widen the popup or remove a column.

### Change the size

- **Width:** `width: 400px` on `body` in `popup/popup.css`
- **Maximum height:** `max-height: 580px` on both `body` and `.view` in the same file
- **Rows in the season dropdown:** the `10.5` in `.season-list`. Keep the `.5`, since the cut-off row shows there's more to scroll to

Browsers cap extension popups at about 800×600.

### Change how often data updates

- **Live refresh:** the options are in the `refreshSeconds` line of `popup/settings-view.js`
- **When no games are live:** `REFRESH_IDLE_MS` in `popup/popup.js`
- **Current standings:** `STANDINGS_MAX_AGE_MS` in `popup/standings.js`

Please keep these reasonable, since the API is a free service that nobody has promised to keep open.

### Rename it and change the icon

- **Name:** `name` and `default_title` in `manifest.json`, and `<title>` in `popup/popup.html`
- **Icon:** replace the PNG files in `icons/`, keeping the same file names and sizes (16, 32, 48 and 128 pixels)

### Project layout

```
manifest.json            Extension config: name, version, permissions
icons/                   Toolbar and store icons
popup/
  popup.html             Page structure
  popup.css              All styling
  api.js                 Every NHL API call
  popup.js               Scores tab: game boxes, expanded stats, auto-refresh
  standings.js           Standings tab: views and season dropdown
  teams.js               Team names, colours and colour-matching logic
  settings.js            Saving settings and applying the theme
  settings-view.js       Settings screen
tests/                   Test page, saved API responses and the API check
.github/workflows/       The daily API check
```

## Testing

There are two kinds of test, and neither needs anything installed.

### Test page

Open `tests/index.html` in Firefox or Chrome by double-clicking it. It runs in a few seconds and lists every result, with any failures first. **Run it after changing the code.**

It runs the extension's real code against saved NHL responses in `tests/fixtures.js`, so it works offline and gives the same result every time. It covers the cases that are hard to catch by hand, such as overtime and shootouts, live game states, spoiler mode and seven different eras of standings formats.

Some tests check today's defaults and layout. If you customize something on purpose, such as a standings column or a default setting, the matching test will fail and should be updated to match.

To refresh the saved responses, run this from the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File tests\update-fixtures.ps1
```

The test page doesn't cover the parts that need a real install: the popup itself, saved settings across browsers, and the permission prompt. Try those by hand before a release.

### NHL API check

The API is unofficial, so it can change even when this code doesn't. `tests/check-api.ps1` asks the live API for everything the extension reads and fails if a field has gone, or if a team was added, moved or renamed without a matching change in `popup/teams.js`.

```powershell
powershell -ExecutionPolicy Bypass -File tests\check-api.ps1
```

Once this is on GitHub, `.github/workflows/api-check.yml` runs it every day and GitHub emails you if it fails. You can also start it from the repository's **Actions** tab.

GitHub turns off scheduled runs in a public repository after 60 days without activity, and emails you before it does. Click **Enable workflow** in the **Actions** tab to turn them back on.

## Data source

All data comes from the NHL's public web API at `api-web.nhle.com`, which needs no key. **It's unofficial and undocumented, so it could change or stop working without notice.** If it does, `popup/api.js` is the first place to look. The community-maintained [NHL API Reference](https://github.com/Zmalski/NHL-API-Reference) lists its endpoints.

| Used for | Endpoint |
| --- | --- |
| Scores | `/v1/score/{date}` |
| Expanded game stats | `/v1/gamecenter/{id}/right-rail` |
| Goalie lines | `/v1/gamecenter/{id}/boxscore` |
| Standings and records | `/v1/standings/now`, `/v1/standings/{date}` |
| List of seasons | `/v1/standings-season` |
| Length of losing streaks | `/v1/schedule/{date}` |

## Privacy

The extension has no analytics, ads or tracking, and sends nothing to the developer. See the [privacy policy](PRIVACY.md).

## Publishing your own version

If you publish a modified copy, use your own name and add-on ID so it doesn't conflict with this one. [docs/STORE_LISTING.md](docs/STORE_LISTING.md) has the submission steps and ready-to-use store text.

## License

[MIT](LICENSE): you're free to use, change and share this code. The license covers the code only, not NHL names, logos or data.

## Disclaimer

This is an unofficial fan project, not affiliated with or endorsed by the National Hockey League. NHL, the NHL Shield and team names and logos are trademarks of the NHL and its teams.
