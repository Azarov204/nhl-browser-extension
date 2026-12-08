# Publishing to the Firefox and Chrome stores

Everything needed to submit this extension: a checklist, then text to paste into each store's form. Store rules change, so if a form asks for something not covered here, follow the form.

## Before you submit

### Do this once

- [ ] **Choose the final name.** See [Choosing a name](#choosing-a-name) below. If it changes, update `name` and `default_title` in `manifest.json`, `<title>` in `popup/popup.html`, and the title of `README.md` and `PRIVACY.md`.
- [ ] **Set a real add-on ID.** Replace `nhl-scores-tonight@example.local` in `manifest.json` with one of your own, like `rinkscores@yourname.dev`. It looks like an email address but doesn't need to be one. It can't change after you publish.
- [ ] **Raise the minimum Firefox version.** Change `strict_min_version` in `manifest.json` from `115.0` to `140.0`. Mozilla recommends this for its built-in data consent screen, and the validator may warn without it.
- [ ] **Fill in the placeholders:**
  - `YOUR-USERNAME/YOUR-REPO` in `README.md` and `PRIVACY.md`
  - `YOUR NAME` in `LICENSE`
- [ ] **Publish the privacy policy.** Once the repository is on GitHub, use this link: `https://github.com/Azarov204/nhl-browser-extension/blob/master/PRIVACY.md`
- [ ] **Test in the real browser.** Load it in each browser you're submitting to, and go through scores, an expanded game, every standings view, the season dropdown and each setting.
- [ ] **Take the screenshots.** See [Screenshots](#screenshots) below.

### Do this for every release

- [ ] Open `tests/index.html` in a browser and make sure every test passes.
- [ ] Increase `version` in `manifest.json`, such as `1.0.0` to `1.0.1`. Stores reject a version number that's already been used.
- [ ] Build a new zip.

## Build the zip

`manifest.json` must be at the top level of the zip, not inside a folder. Only include the files the extension needs. Run this from the project folder on Windows 10 or later, or macOS:

```powershell
tar -a -c -f nhl-scores.zip manifest.json popup icons
```

Avoid PowerShell's `Compress-Archive`: older versions write file paths in a way Firefox's validator can reject.

**For Chrome,** you can upload the same zip and get a harmless warning about `browser_specific_settings`. To avoid the warning, remove that block from `manifest.json` before zipping, then put it back.

## Choosing a name

"NHL" is a trademark, and both stores can reject or remove an extension whose name makes it look official. A name that doesn't start with "NHL" is safer. For example:

- Rink Scores
- Tonight's Hockey Scores
- Hockey Scoreboard & Standings
- Puck Drop: Hockey Scores

Search both stores first to check that the name is free. The text below doesn't use the extension's name, so it works whichever you pick. Saying it works "for NHL games" describes what it does, and the disclaimer makes clear it's unofficial.

---

## Text for both stores

### Short summary

Firefox allows up to 250 characters. Chrome takes its summary from `description` in `manifest.json`, with a 132-character limit. This one fits both (115 characters), so you can paste it into the manifest too:

> Live NHL scores, box scores and standings in your toolbar, with wildcard race and seasons back to 1917. Unofficial.

### Full description

```text
Follow every NHL game from your browser toolbar. Click the icon to see tonight's scores, then click any game for the full box score.

SCORES
• Every game of the day at a glance: team logos, records, score, period and time left
• Click a game for goals and shots by period, team stats, goalie lines and a scoring summary
• Team stats include faceoffs, power play, penalty minutes, hits, blocked shots, giveaways and takeaways
• Upcoming games show puck drop, arena and TV channels
• Browse past and future days

STANDINGS
• Wildcard, Division, Conference and League views
• A clear line shows who holds the wildcard spots
• Look up any season back to 1917-18, with that era's teams, logos and divisions

MAKE IT YOURS
• Light, dark or system theme
• Full team names, nicknames or abbreviations
• Pin and star your favourite teams
• Spoiler mode hides scores until you open a game
• Choose how often live games update

PRIVATE AND FREE
No account, no ads, no tracking. The extension collects no personal data, and its code is open source.

Scores come from the NHL's public web API, which isn't officially supported and could change without notice.

This is an unofficial fan project, not affiliated with or endorsed by the National Hockey League. NHL and team names and logos are trademarks of the NHL and its teams.
```

### Screenshots

Chrome requires at least one and allows up to five, sized exactly **1280×800** or 640×400, with square corners and no padding. Firefox is more flexible, so the same images work for both.

The popup is only 400 pixels wide. Take a screenshot of it, then place it on a 1280×800 background in any image editor. Pick a moment with live games if you can.

| # | Show | Caption |
| --- | --- | --- |
| 1 | The game list with live games | Every game tonight, at a glance |
| 2 | An expanded game with stats | Full box scores with one click |
| 3 | The Wildcard view | Follow the wildcard race |
| 4 | An older season, such as 1975-76 | Standings back to 1917-18 |
| 5 | The settings screen | Themes, favourite teams and spoiler mode |

---

## Firefox: addons.mozilla.org

Go to [addons.mozilla.org/developers](https://addons.mozilla.org/developers/), sign in with a free Firefox account and choose **Submit a New Add-on**.

| Field | What to enter |
| --- | --- |
| Distribution | **On this site** to appear in the store, or **On your own** to get a signed file to share yourself |
| Upload | Your zip |
| Compatibility | Firefox. Leave Android unticked, since it hasn't been tested there |
| Name | Your chosen name |
| Summary | The short summary above |
| Description | The full description above |
| Category | Games & Entertainment, or the closest match |
| Support site | `https://github.com/YOUR-USERNAME/YOUR-REPO/issues` |
| License | MIT |
| Privacy policy | Tick the option and paste in the text of `PRIVACY.md` |
| Source code | **No.** The code isn't minified or bundled, so the upload is the source |

### Notes to reviewer

```text
No account, API key or test data is needed. Click the toolbar icon to open the popup.

The extension has no build step. All code is plain, unminified JavaScript, exactly as uploaded.

Network access:
- api-web.nhle.com: the NHL's public API, for scores, stats and standings
- assets.nhle.com: team logo images only, loaded through <img> tags

No remote code is loaded. No user data is collected or sent anywhere.

Testing: on a day with no games, use the arrows at the top of the Scores tab to reach a day that has them. To see a finished game, go back a day and click it. The Standings tab works year-round.
```

---

## Chrome: Chrome Web Store

Register at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole). There's a one-time registration fee, $5 USD when this was written. Then choose **New item** and upload your zip.

### Store listing tab

| Field | What to enter |
| --- | --- |
| Description | The full description above |
| Category | Lifestyle → Entertainment, or Sports if offered |
| Language | English |
| Store icon | `icons/icon-128.png` |
| Screenshots | At least one, as described above |
| Promo tile (optional) | 440×280 PNG or JPEG |
| Support URL | `https://github.com/YOUR-USERNAME/YOUR-REPO/issues` |

### Privacy tab

**Single purpose:**

```text
Shows NHL game scores, box scores and league standings in a toolbar popup.
```

**Why `storage` is needed:**

```text
Saves the user's preferences on their device, including theme, team name style, favourite teams and refresh interval, so they're kept between uses.
```

**Why host permission is needed (`https://api-web.nhle.com/*`):**

```text
Downloads the scores, game stats and standings the extension displays from the NHL's public API. The extension accesses no other sites through this permission and can't read pages the user visits.
```

**Are you using remote code?** No.

```text
All JavaScript is included in the extension package. Team logos load from assets.nhle.com as images only, and API responses are used as data, never run as code.
```

**Data usage:** tick nothing under the types of data collected, then tick all three certifications:

- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** `https://github.com/YOUR-USERNAME/YOUR-REPO/blob/main/PRIVACY.md`

### Distribution tab

Choose **Public**, or **Unlisted** if only people with the link should be able to install it.

---

## After you publish

- Add the store links to the **Install** section of `README.md`, and remove the "Not published yet" line
- Add screenshots to the top of `README.md`
- Keep an eye on the API, since it's the most likely thing to break. Fix it in `popup/api.js`, then release a new version
- If a store rejects the extension, its message will state the reason. Fix that, increase the version and resubmit
