// Live scores for bowlinggreenbetting.com.
// While the page is open, this polls ESPN's free public scoreboard JSON (CORS: access-control-allow-origin: *)
// about once a minute, but only for leagues that have a game in progress or starting within 10 minutes.
// It updates the score and status (quarter/period, clock, Final) of matching games on the odds board.
// If a request fails, the board simply keeps showing the hourly data (site/data/odds.json).
// No API key is used or exposed.
(function () {
  "use strict";
  var POLL_MS = 60000;          // live refresh interval
  var CHECK_MS = 60000;         // how often to re-check whether polling is needed
  var SOON_MS = 10 * 60000;     // start polling 10 minutes before a game's start time
  var MAX_GAME_MS = 6 * 3600000; // stop treating a game as possibly live 6 hours after its start
  var PATHS = {
    nfl: "football/nfl",
    ncaaf: "football/college-football",
    ncaab: "basketball/mens-college-basketball",
    nba: "basketball/nba",
    nhl: "hockey/nhl"
  };
  var QS = { ncaaf: "&groups=80", ncaab: "&groups=50&limit=400" };
  var BASE = "https://site.api.espn.com/apis/site/v2/sports/";

  var getEvents = null, onUpdate = null;
  var cache = {};        // "league:yyyymmdd" -> { events: [...] }
  var timer = null, lastPoll = 0, inFlight = false, lastOk = null, failures = 0;
  var stats = { polls: 0, requests: 0, errors: 0, matched: 0 };

  function ymdET(d) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d).replace(/-/g, "");
  }
  // Games on the board that are live now, or should be (started, not yet marked final), or start within SOON_MS.
  function activeGames() {
    var now = Date.now(), out = [];
    (getEvents() || []).forEach(function (g) {
      if (!PATHS[g.league] || g.state === "post") return;
      var start = Date.parse(g.start);
      if (isNaN(start)) return;
      if (g.state === "in" || (now >= start - SOON_MS && now <= start + MAX_GAME_MS)) out.push(g);
    });
    return out;
  }
  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }

  function findMatch(g, list) {
    var i, e;
    for (i = 0; i < list.length; i++) if (String(list[i].id) === String(g.id)) return list[i];
    // Fallback: same teams (abbreviation or name) and start time within 3 hours.
    var ga = norm(g.away.abbr), gh = norm(g.home.abbr), gan = norm(g.away.name), ghn = norm(g.home.name), st = Date.parse(g.start);
    for (i = 0; i < list.length; i++) {
      e = list[i];
      var c = e.competitions && e.competitions[0]; if (!c) continue;
      var h = c.competitors.filter(function (x) { return x.homeAway === "home"; })[0];
      var a = c.competitors.filter(function (x) { return x.homeAway === "away"; })[0];
      if (!h || !a) continue;
      var okA = norm(a.team.abbreviation) === ga || norm(a.team.displayName) === gan;
      var okH = norm(h.team.abbreviation) === gh || norm(h.team.displayName) === ghn;
      if (okA && okH && Math.abs(Date.parse(e.date) - st) < 3 * 3600000) return e;
    }
    return null;
  }

  function apply(g, e) {
    var c = e.competitions && e.competitions[0]; if (!c || !e.status || !e.status.type) return false;
    var st = e.status.type.state;
    if (st !== "in" && st !== "post" && st !== "pre") return false;
    var h = c.competitors.filter(function (x) { return x.homeAway === "home"; })[0];
    var a = c.competitors.filter(function (x) { return x.homeAway === "away"; })[0];
    var before = JSON.stringify([g.state, g.statusText, g.away.score, g.home.score]);
    g.state = st;
    g.statusText = e.status.type.shortDetail || e.status.type.detail || g.statusText;
    if (st !== "pre") {
      if (a && a.score != null) g.away.score = String(a.score);
      if (h && h.score != null) g.home.score = String(h.score);
    }
    g.liveUpdated = st !== "pre";
    return before !== JSON.stringify([g.state, g.statusText, g.away.score, g.home.score]);
  }

  function fetchBoard(league, ymd) {
    stats.requests++;
    var url = BASE + PATHS[league] + "/scoreboard?dates=" + ymd + (QS[league] || "");
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) { return { league: league, ymd: ymd, events: j.events || [], ok: true }; })
      .catch(function () { stats.errors++; return { league: league, ymd: ymd, events: [], ok: false }; });
  }

  function poll() {
    if (inFlight) return Promise.resolve();
    var games = activeGames();
    if (!games.length) return Promise.resolve();
    var keys = {}, reqs = [];
    games.forEach(function (g) {
      var d = new Date(Date.parse(g.start));
      // the ET date of the start, plus the previous ET date (late West Coast games can be filed a day apart)
      [ymdET(d), ymdET(new Date(d.getTime() - 6 * 3600000))].forEach(function (y) {
        var k = g.league + ":" + y;
        if (!keys[k]) { keys[k] = true; reqs.push(fetchBoard(g.league, y)); }
      });
    });
    inFlight = true; lastPoll = Date.now(); stats.polls++;
    return Promise.all(reqs).then(function (res) {
      var byLeague = {}, anyOk = false;
      res.forEach(function (r) {
        if (!r.ok) return;
        anyOk = true;
        byLeague[r.league] = (byLeague[r.league] || []).concat(r.events);
      });
      if (anyOk) { lastOk = new Date(); failures = 0; } else { failures++; }
      var changed = false, matched = 0;
      games.forEach(function (g) {
        var list = byLeague[g.league]; if (!list) return;
        var e = findMatch(g, list);
        if (!e) return;
        matched++;
        if (apply(g, e)) changed = true;
      });
      stats.matched = matched;
      inFlight = false;
      if (onUpdate) onUpdate({ changed: changed, ok: anyOk, lastOk: lastOk, live: countLive() });
    }).catch(function () { inFlight = false; stats.errors++; });
  }

  function countLive() {
    return (getEvents() || []).filter(function (g) { return g.state === "in"; }).length;
  }

  function tick() {
    if (document.hidden) return;               // paused while the tab is hidden
    if (!activeGames().length) return;          // nothing live or starting soon: no requests
    if (Date.now() - lastPoll >= POLL_MS - 1000) poll();
  }
  function start() {
    if (timer) return;
    timer = setInterval(tick, CHECK_MS);
    tick();
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && activeGames().length) { lastPoll = 0; tick(); } // catch up right away when back
  });

  window.BGBLive = {
    init: function (opts) { getEvents = opts.getEvents; onUpdate = opts.onUpdate; start(); },
    activeGames: activeGames,
    pollNow: poll,
    countLive: countLive,
    info: function () { return { stats: stats, lastOk: lastOk, failures: failures, lastPoll: lastPoll, active: activeGames().length, hidden: document.hidden }; }
  };
})();
