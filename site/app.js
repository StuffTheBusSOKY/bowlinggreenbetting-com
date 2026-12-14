(function () {
  "use strict";
  var TZ = "America/Chicago";
  var LEAGUES = [
    { key: "local", label: "Local Teams" },
    { key: "nfl", label: "NFL" },
    { key: "ncaaf", label: "College Football" },
    { key: "ncaab", label: "College Hoops" },
    { key: "nba", label: "NBA" },
    { key: "nhl", label: "NHL" }
  ];
  var PAGE = 8; // games shown per tab before "show more"
  var $ = function (id) { return document.getElementById(id); };
  var state = { data: null, tab: "local", shown: PAGE };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmtNum(n) { if (n == null) return null; return (n > 0 ? "+" : "") + (Number.isInteger(n) ? n : n.toString()); }
  function neg(n) { return n == null ? null : -n; }
  function dayKey(iso) { return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso)); }
  function dayLabel(iso) {
    var k = dayKey(iso), now = new Date(), tk = dayKey(now.toISOString()), tm = dayKey(new Date(now.getTime() + 864e5).toISOString());
    if (k === tk) return "Today";
    if (k === tm) return "Tomorrow";
    return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" }).format(new Date(iso));
  }
  function timeLabel(iso) { return new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(new Date(iso)) + " CT"; }
  function name(t) { return (t.rank ? '<span class="rk">#' + t.rank + "</span>" : "") + esc(t.short || t.name) + (t.record ? '<span class="rec">' + esc(t.record) + "</span>" : ""); }
  // Score shown next to the team name once a game is in progress or final.
  function hasScore(g) { return (g.state === "in" || g.state === "post") && g.away.score != null && g.home.score != null; }
  function teamCell(g, side) {
    var sc = hasScore(g) ? '<span class="score">' + esc(g[side].score) + "</span>" : "";
    return '<div class="team' + (sc ? " withscore" : "") + '"><span class="tname">' + name(g[side]) + "</span>" + sc + "</div>";
  }

  function cell(top, bottom) {
    if (top == null) return '<div class="cell na">—</div>';
    return '<div class="cell">' + esc(top) + (bottom ? "<small>" + esc(bottom) + "</small>" : "") + "</div>";
  }
  function lineRows(g, L) {
    var sa = L.spreadHome == null ? null : fmtNum(neg(L.spreadHome));
    var sh = L.spreadHome == null ? null : fmtNum(L.spreadHome);
    var ov = L.total == null ? null : "O " + L.total, un = L.total == null ? null : "U " + L.total;
    return '<div class="grid"><div class="h" style="text-align:left"></div><div class="h">Spread</div><div class="h">Total</div><div class="h">ML</div>' +
      teamCell(g, "away") + cell(sa, L.spreadAwayPrice) + cell(ov, L.overPrice) + cell(L.mlAway) +
      teamCell(g, "home") + cell(sh, L.spreadHomePrice) + cell(un, L.underPrice) + cell(L.mlHome) + "</div>";
  }
  function gameCard(g) {
    var live = g.state === "in", done = g.state === "post";
    var head = '<div class="ghead"><span>' + (live ? '<span class="badge live">Live</span> ' + esc(g.statusText || "") : done ? '<span class="badge final">Final</span> ' + (/final/i.test(g.statusText || "") && (g.statusText || "").length > 5 ? esc(g.statusText) : "") : esc(timeLabel(g.start))) +
      " · " + esc(g.leagueLabel) + "</span>" + (g.local ? '<span class="badge">Local</span>' : "") + "</div>";
    var body = "";
    if (g.lines) {
      body += lineRows(g, g.lines);
    } else {
      body += '<div class="grid">' + teamCell(g, "away") + '</div><div class="grid">' + teamCell(g, "home") + '</div>' +
        (hasScore(g) ? "" : '<p class="noline">Lines not posted yet — check back closer to game time.</p>');
    }
    return '<article class="game' + (g.local ? " local" : "") + (live ? " islive" : "") + '" data-id="' + esc(g.id) + '">' + head + body + "</article>";
  }
  function rankKey(g) { var r = Math.min(g.away.rank || 99, g.home.rank || 99); return r; }
  function eventsFor(tab) {
    var ev = (state.data.events || []).slice();
    if (tab === "local") return ev.filter(function (g) { return g.local; }).sort(function (a, b) { return a.start.localeCompare(b.start); });
    ev = ev.filter(function (g) { return g.league === tab; });
    return ev.sort(function (a, b) { var d = dayKey(a.start).localeCompare(dayKey(b.start)); return d || rankKey(a) - rankKey(b) || a.start.localeCompare(b.start); });
  }
  function renderTabs() {
    $("tabs").innerHTML = LEAGUES.map(function (l) {
      var n = eventsFor(l.key).length;
      return '<button class="tab" role="tab" data-k="' + l.key + '" aria-selected="' + (state.tab === l.key) + '">' + esc(l.label) + '<span class="n">' + n + "</span></button>";
    }).join("");
    Array.prototype.forEach.call($("tabs").querySelectorAll(".tab"), function (b) {
      b.addEventListener("click", function () { state.tab = b.getAttribute("data-k"); state.shown = PAGE; render(); });
    });
  }
  function renderBoard() {
    var ev = eventsFor(state.tab), out = "", last = "";
    if (!ev.length) { $("board").innerHTML = '<p class="empty">No games with lines right now. Check back soon.</p>'; return; }
    ev.slice(0, state.shown).forEach(function (g) {
      var dl = dayLabel(g.start);
      if (dl !== last) { out += '<div class="day">' + esc(dl) + "</div>"; last = dl; }
      out += gameCard(g);
    });
    if (ev.length > state.shown) out += '<button class="more" id="more">Show more (' + (ev.length - state.shown) + ")</button>";
    $("board").innerHTML = out;
    var m = $("more"); if (m) m.addEventListener("click", function () { state.shown += PAGE; renderBoard(); });
  }
  function render() { renderTabs(); renderBoard(); }

  // Live scores (live.js): re-draw the board when a score or status changes, and keep a small status note.
  function liveNote(info) {
    var el = $("live-note"); if (!el) return;
    var live = state.data ? (state.data.events || []).filter(function (g) { return g.state === "in"; }).length : 0;
    var t = info && info.lastOk ? new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(info.lastOk) + " CT" : "";
    if (live) {
      el.innerHTML = '<span class="dot"></span>' + live + (live === 1 ? " game" : " games") + " live · scores update every minute" + (t ? " · last score check " + esc(t) : "");
    } else {
      el.innerHTML = "Scores update every minute while games are in progress.";
    }
    if (info && info.changed) render();
  }
  function startLive() {
    if (!window.BGBLive || !state.data || state.data.sample) return;
    window.BGBLive.init({ getEvents: function () { return state.data.events; }, onUpdate: liveNote });
    liveNote(null);
  }

  function load(url) { return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  load("data/odds.json").catch(function () { return load("data/sample-odds.json"); }).then(function (d) {
    state.data = d;
    var upd = d.generatedAt ? new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(d.generatedAt)) + " CT" : "";
    $("odds-status").textContent = d.sample ? "Sample data" : "Last updated " + upd + " · refreshed about once an hour";
    if (d.sample) $("sample-banner").hidden = false;
    var src = d.sample ? "Sample odds — preview." : "";
    $("odds-source").textContent = src;
    // default to Local if it has games, else NFL
    if (!eventsFor("local").length) state.tab = "nfl";
    render();
    startLive();
  }).catch(function () {
    $("odds-status").textContent = "Lines are unavailable right now. Please check back soon.";
  });
})();
