# Bowling Green Betting — UNPUBLISHED PREVIEW

One-page static site (HTML/CSS/JS) with today's odds for local and national games. **Nothing is deployed.** No GitHub repo, DNS or hosting has been created or changed.

## Layout
- `site/index.html`, `site/styles.css`, `site/app.js` — the page (open via any static server, e.g. `cd site && python3 -m http.server 8765`)
- `site/data/odds.json` — odds snapshot pulled from ESPN's free public scoreboard
- `site/data/sample-odds.json` — fallback, clearly labeled "Sample odds — preview"
- `site/assets/` — the browser-tab icon (favicon.svg)
- `scripts/fetch-odds.mjs` — odds fetcher (Node 18+)
- `.github/workflows/odds-and-pages.yml` — hourly job + Pages deploy (inactive until a repo exists)
- `screenshots/` — full-page mobile and desktop PNGs

## Odds source (pluggable)
Set with environment variables on the fetch job:
- `ODDS_SOURCE=espn` (default): free public ESPN scoreboard, no key needed.
- `ODDS_SOURCE=oddsapi`: The Odds API. Needs `ODDS_API_KEY` (stored as a repo secret, never sent to the browser) and `ODDS_BOOKMAKER` set to a bookmaker key from The Odds API's bookmaker list. If either is missing, the ESPN lines are kept. Games the chosen book has no line for fall back to the ESPN line.

The page never names a sportsbook and never sees the API key.

## To go live later (needs Tony's/management's OK)
1. Remove the `noindex` meta tag and the "PREVIEW" bar in `index.html`.
2. Create a repo, push this folder, enable Pages (source: GitHub Actions), add a CNAME for bowlinggreenbetting.com.
3. Optional: add repo secret ODDS_API_KEY and set ODDS_SOURCE / ODDS_BOOKMAKER in the workflow.
