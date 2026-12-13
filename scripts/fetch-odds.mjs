#!/usr/bin/env node
// Fetches upcoming games + betting lines and writes site/data/odds.json.
//
// PLUGGABLE ODDS SOURCE (set with the ODDS_SOURCE env var):
//   espn      (default) free public ESPN scoreboard JSON, no key or signup; lines are DraftKings' lines as shown by ESPN.
//   oddsapi   The Odds API (https://the-odds-api.com). Needs ODDS_API_KEY. Which sportsbook's lines to use is set by
//             ODDS_BOOKMAKER: the bookmaker key from The Odds API's bookmaker list. Default is empty (none); if it is
//             empty, the oddsapi source is skipped and the ESPN lines are kept. Some books need a paid plan.
//             Games the chosen book has no line for fall back to the ESPN line.
// The page never shows a sportsbook name and never sees the API key; only site/data/odds.json is served.
// Output fields are neutral: each game has "lines" (what the page shows) and nothing names the book.
// Run locally:  node scripts/fetch-odds.mjs        (Node 18+)
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const OUT = new URL("../site/data/odds.json", import.meta.url).pathname;
const DAYS = 7;
const SOURCE = (process.env.ODDS_SOURCE || "espn").toLowerCase();
const BOOK = (process.env.ODDS_BOOKMAKER || "").trim();
const LEAGUES = [
  { key: "nfl",   label: "NFL",   path: "football/nfl",                      qs: "",            oddsApi: "americanfootball_nfl" },
  { key: "ncaaf", label: "College Football", path: "football/college-football", qs: "&groups=80", oddsApi: "americanfootball_ncaaf" },
  { key: "ncaab", label: "College Hoops",    path: "basketball/mens-college-basketball", qs: "&groups=50&limit=400", oddsApi: "basketball_ncaab" },
  { key: "nba",   label: "NBA",   path: "basketball/nba",                    qs: "",            oddsApi: "basketball_nba" },
  { key: "nhl",   label: "NHL",   path: "hockey/nhl",                        qs: "",            oddsApi: "icehockey_nhl" },
];
const LOCAL = [/^Kentucky Wildcats$/, /^Louisville Cardinals$/, /^Western Kentucky Hilltoppers$/, /^Tennessee Titans$/, /^Nashville Predators$/];
const isLocal = (n) => LOCAL.some((r) => r.test(n));

const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(d).replaceAll("-", "");
const num = (s) => (s === undefined || s === null || s === "" ? null : Number(String(s).replace(/^[ou]/, "")));
const ml = (s) => (s === undefined || s === null || s === "" || s === "OFF" ? null : String(s));

async function getJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (bowlinggreenbetting odds job)" } });
  if (!r.ok) throw new Error(r.status + " " + url.replace(/apiKey=[^&]+/, "apiKey=***"));
  return r.json();
}

function normalize(league, ev) {
  const c = ev.competitions?.[0];
  if (!c) return null;
  const home = c.competitors.find((x) => x.homeAway === "home");
  const away = c.competitors.find((x) => x.homeAway === "away");
  const o = c.odds?.[0];
  const t = (x) => ({ name: x.team.displayName, short: x.team.shortDisplayName, abbr: x.team.abbreviation, rank: x.curatedRank?.current && x.curatedRank.current < 99 ? x.curatedRank.current : null, record: x.records?.[0]?.summary ?? null, score: x.score ?? null });
  let line = null;
  if (o) {
    line = {
      spreadHome: num(o.pointSpread?.home?.close?.line),
      spreadHomePrice: ml(o.pointSpread?.home?.close?.odds),
      spreadAwayPrice: ml(o.pointSpread?.away?.close?.odds),
      total: num(o.total?.over?.close?.line) ?? o.overUnder ?? null,
      overPrice: ml(o.total?.over?.close?.odds),
      underPrice: ml(o.total?.under?.close?.odds),
      mlHome: ml(o.moneyline?.home?.close?.odds),
      mlAway: ml(o.moneyline?.away?.close?.odds),
    };
    if (line.spreadHome === null && typeof o.spread === "number") line.spreadHome = o.spread;
  }
  return {
    id: ev.id, league: league.key, leagueLabel: league.label, start: ev.date,
    state: ev.status?.type?.state, statusText: ev.status?.type?.shortDetail,
    away: t(away), home: t(home), venue: c.venue?.fullName ?? null,
    local: isLocal(home.team.displayName) || isLocal(away.team.displayName),
    lines: line,
  };
}

async function fetchEspn(errors) {
  const dates = [...new Set(Array.from({ length: DAYS }, (_, i) => ymd(new Date(Date.now() + i * 86400000))))];
  const events = new Map();
  for (const lg of LEAGUES) {
    for (const d of dates) {
      try {
        const j = await getJson("https://site.api.espn.com/apis/site/v2/sports/" + lg.path + "/scoreboard?dates=" + d + lg.qs);
        for (const ev of j.events ?? []) {
          const n = normalize(lg, ev);
          if (n && n.state !== "post") events.set(lg.key + ":" + ev.id, n);
        }
      } catch (e) { errors.push(String(e.message)); }
    }
  }
  return [...events.values()].sort((a, b) => a.start.localeCompare(b.start));
}

// Overlay the chosen sportsbook's lines from The Odds API. Returns how many games got them.
async function overlayOddsApi(list, key, errors) {
  let hits = 0;
  for (const lg of LEAGUES) {
    try {
      const u = "https://api.the-odds-api.com/v4/sports/" + lg.oddsApi + "/odds?regions=us&bookmakers=" + encodeURIComponent(BOOK) + "&markets=h2h,spreads,totals&oddsFormat=american&apiKey=" + key;
      const rows = await getJson(u);
      for (const r of rows) {
        const bm = r.bookmakers?.find((x) => x.key === BOOK);
        if (!bm) continue;
        const g = list.find((x) => x.league === lg.key && x.home.name === r.home_team && x.away.name === r.away_team);
        if (!g) continue;
        const mk = (k) => bm.markets.find((m) => m.key === k)?.outcomes ?? [];
        const sp = mk("spreads"), tot = mk("totals"), h2h = mk("h2h");
        const sph = sp.find((o) => o.name === r.home_team), spa = sp.find((o) => o.name === r.away_team);
        const ov = tot.find((o) => o.name === "Over"), un = tot.find((o) => o.name === "Under");
        g.lines = {
          spreadHome: sph?.point ?? null, spreadHomePrice: sph ? String(sph.price) : null,
          spreadAwayPrice: spa ? String(spa.price) : null,
          total: ov?.point ?? null, overPrice: ov ? String(ov.price) : null, underPrice: un ? String(un.price) : null,
          mlHome: h2h.find((o) => o.name === r.home_team) ? String(h2h.find((o) => o.name === r.home_team).price) : null,
          mlAway: h2h.find((o) => o.name === r.away_team) ? String(h2h.find((o) => o.name === r.away_team).price) : null,
        };
        hits++;
      }
    } catch (e) { errors.push("oddsapi " + lg.key + ": " + e.message); }
  }
  return hits;
}

async function main() {
  const errors = [];
  let list = await fetchEspn(errors);
  let providerStatus = "espn";
  if (SOURCE === "oddsapi") {
    const key = process.env.ODDS_API_KEY;
    if (!key) { providerStatus = "oddsapi-missing-key-fell-back-to-espn"; }
    else if (!BOOK) { providerStatus = "oddsapi-no-bookmaker-set-fell-back-to-espn"; }
    else { const hits = await overlayOddsApi(list, key, errors); providerStatus = "oddsapi:" + hits; }
  }
  list = list.filter((g) => g.local || g.lines);
  const out = { generatedAt: new Date().toISOString(), sample: false, errors, events: list };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log("wrote", OUT, list.length, "games;", list.filter((g) => g.local).length, "local; source:", providerStatus, "; errors:", errors.length);
}
main().catch((e) => { console.error(e); process.exit(1); });
