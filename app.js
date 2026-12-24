"use strict";
const $ = (selector) => document.querySelector(selector);
const catalog = new Map(ROSTER.map((champion) => [champion.id, champion]));
const ids = new Set(catalog.keys());
const key = "counterfold.workspace.v1";
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const nameOf = (id) => catalog.get(id).name;
const pic = (id, cls = "") =>
  `<img class="${cls}" alt="" src="assets/champions/${id}.png">`;
const pad = (n) => String(n).padStart(2, "0");
const branchName = (b) => (b === "A" ? "Main line" : "Alternate");
function fresh(
  sample = true,
  bestOf = 5,
  names = { A: "Northstar", B: "Ember" },
) {
  return {
    bestOf,
    names,
    sample,
    pools: Brief.defaults(),
    watch: ["Vi", "Sejuani", "Maokai", "Rell"],
    active: "A",
    branches: { A: sample ? Draft.sample() : [], B: null },
  };
}
let db = fresh(),
  saveLabel = "Saved on this device";
let rawSave = null,
  protectedSave = false,
  missingRoles = [],
  badLink = false;
function loadNotice(title, detail, allowDownload = false) {
  $("#load-title").textContent = title;
  $("#load-detail").textContent = detail;
  $("#download-original").hidden = !allowDownload;
  $("#load-notice").hidden = false;
}
function replayProblem(err) {
  return err?.message?.startsWith("Unsupported replay")
    ? err.message
    : "Invalid or incomplete replay. Ask the sender to copy the complete link again.";
}
try {
  rawSave = localStorage.getItem(key);
  if (rawSave !== null) {
    const restored = Brief.restoreWorkspace(JSON.parse(rawSave), ids);
    db = restored.db;
    missingRoles = restored.missing;
    if (missingRoles.length)
      loadNotice(
        "Older role-pool data",
        "Using example pools for " +
          missingRoles.join(", ") +
          ". Existing pools and picks are preserved. Opening or reviewing keeps the original save. Editing will save the updated format.",
        true,
      );
  }
} catch (err) {
  protectedSave = true;
  loadNotice(
    "Local save unavailable",
    rawSave === null
      ? "Browser storage is unavailable. This practice session is temporary."
      : "Your original save is protected. " +
          (err instanceof SyntaxError
            ? "The saved JSON is incomplete."
            : err.message) +
          " This practice board is temporary.",
    rawSave !== null,
  );
}
let view = "board",
  selected = null,
  query = "",
  category = "All classes",
  showUsed = false;
let lastDialogFocus = null;
let reviewGame = null,
  reviewTurn = null,
  reviewRole = null;
let shared = false;
if (Brief.isReplayHash(location.hash)) {
  try {
    const imported = Brief.unpack(location.hash, ids);
    db = imported.db;
    [targetOpening, replayGame, replayTurn] = imported.cursor;
    view = "brief";
    if (
      new URLSearchParams(location.search).get("view") === "compare" &&
      db.branches.B
    ) {
      view = "compare";
      [, reviewGame, reviewTurn] = imported.cursor;
      window.history.replaceState(
        window.history.state,
        "",
        location.pathname + location.hash,
      );
    }
    shared = true;
    $("#load-notice").hidden = true;
    $("#leave-replay").hidden = false;
    $("#append-record").hidden = false;
    $("#restore-append").hidden = !window.history.state?.counterfoldAppend;
  } catch (err) {
    badLink = true;
    loadNotice(
      "Replay could not open",
      replayProblem(err) + " Return to your local board to continue.",
    );
    for (const selector of ["#new", "#series", "nav", "#view"])
      $(selector).hidden = true;
    $("#leave-replay").hidden = false;
    saveLabel = "Replay unavailable";
  }
}
window.addEventListener("hashchange", (e) => {
  if (
    Brief.isReplayHash(location.hash) ||
    Brief.isReplayHash(new URL(e.oldURL).hash)
  )
    location.reload();
});
const events = () => db.branches[db.active];
const state = () => Draft.replay(db.bestOf, events(), ids);
const team = (t) => esc(db.names[t]);
function persist(navigation = false) {
  if (shared) {
    saveLabel = "Replay workspace · temporary";
    return;
  }
  if (badLink || protectedSave) {
    saveLabel = "Temporary workspace";
    return;
  }
  if (navigation && missingRoles.length) return;
  try {
    localStorage.setItem(key, JSON.stringify(db));
    saveLabel = "Saved on this device";
    if (missingRoles.length) {
      missingRoles = [];
      $("#load-notice").hidden = true;
    }
  } catch {
    saveLabel = "Session only · storage unavailable";
  }
}
function say(msg) {
  $("#status").textContent = msg;
  clearTimeout(say.timer);
  say.timer = setTimeout(() => {
    $("#status").textContent = "";
  }, 3200);
}
function act(event) {
  Draft.apply(state(), event, ids);
  events().push(event);
  replayGame = replayTurn = null;
  selected = null;
  persist();
  render();
}
function modal(title, html) {
  lastDialogFocus = document.activeElement;
  $("#dialog-body").innerHTML = `<h2>${title}</h2>${html}`;
  $("#dialog").showModal();
}
function shut() {
  $("#dialog").close();
}
$("#dialog").addEventListener("close", () => lastDialogFocus?.focus());
function blocked(s) {
  return new Map(
    [...Draft.availability(s, []).reasons].map(([id, move]) => [
      id,
      move.game < s.games.length
        ? "Locked · G" + move.game
        : move.kind === "ban"
          ? "Banned"
          : "Picked",
    ]),
  );
}
function overview(s) {
  const n = s.games.length;
  $("#series").innerHTML =
    `<div class="seriesinfo"><span class="eyebrow">${db.sample ? "PRACTICE SERIES" : "CUSTOM SERIES"} <em>/</em> BO${db.bestOf}</span><h2>${team("A")} <small>vs</small> ${team("B")}</h2></div>
    <div class="games">${Array.from({ length: db.bestOf }, (_, i) => {
      const g = s.games[i];
      return `<div class="game ${g?.winner ? "done" : i === n - 1 ? "live" : ""}"><span>G${i + 1}</span><b>${g?.winner ? "✓" : i === n - 1 ? "●" : "–"}</b></div>`;
    }).join(
      "",
    )}</div><div class="score"><span class="eyebrow">SERIES SCORE</span><strong>${s.score.A}<em>:</em>${s.score.B}</strong></div>`;
  $("#saved").textContent = saveLabel;
  for (const button of document.querySelectorAll("[data-view]"))
    button.setAttribute("aria-current", String(button.dataset.view === view));
}
function branchButtons() {
  return `<div class="branches"><span class="branchglyph" aria-hidden="true">⑂</span>${[
    "A",
    "B",
  ]
    .filter((b) => db.branches[b])
    .map(
      (b) =>
        `<button data-branch="${b}" aria-pressed="${db.active === b}">${branchName(b)}</button>`,
    )
    .join(
      "",
    )}${db.branches.B ? "" : '<button id="fork">＋ Fork line</button>'}</div>`;
}
function lineup(s, t) {
  const g = Draft.current(s),
    step = Draft.turn(s);
  const moves = g.moves.filter((m) => m.team === t),
    picks = moves.filter((m) => m.kind === "pick");
  const bans = moves.filter((m) => m.kind === "ban"),
    blue = g.blue === t;
  const up = step?.team === t;
  return `<section class="lineup ${blue ? "blue" : "red"}"><div class="linehead"><div><span class="eyebrow">${blue ? "BLUE" : "RED"} SIDE</span><h3>${team(t)}</h3></div><span class="seat">${g.first === t ? "1st" : "2nd"} pick</span></div>
    <div class="slots">${Array.from({ length: 5 }, (_, i) =>
      picks[i]
        ? `<div class="slot filled">${pic(picks[i].id)}<span>${esc(nameOf(picks[i].id))}</span></div>`
        : `<div class="slot ${up && step.kind === "pick" && i === picks.length ? "next" : ""}"><b>${up && step.kind === "pick" && i === picks.length ? "+" : "·"}</b><span>Pick ${i + 1}</span></div>`,
    ).join("")}</div>
    <div class="banrow"><span class="eyebrow">BANS</span>${Array.from({ length: 5 }, (_, i) => (bans[i] ? `<span class="banicon" title="${esc(nameOf(bans[i].id))}" aria-label="Banned ${esc(nameOf(bans[i].id))}">${pic(bans[i].id)}</span>` : '<span class="banempty">–</span>')).join("")}</div></section>`;
}
function activePanel(s) {
  const step = Draft.turn(s),
    g = Draft.current(s);
  if (!step) {
    return `<section class="clock"><span class="eyebrow">${s.complete ? "SERIES COMPLETE" : "DRAFT COMPLETE"}</span><h2>${s.complete ? team(g.winner) + " wins" : "Record the winner"}</h2>${
      s.complete
        ? '<button data-view="history">Review series history →</button>'
        : ["A", "B"]
            .map((t) => `<button data-winner="${t}">${team(t)} won →</button>`)
            .join(" ")
    }</section>`;
  }
  return `<section class="clock"><div class="eyebrow"><i></i> ON THE CLOCK <span>${pad(g.moves.length + 1)} / 20</span></div><h2>${team(step.team)} to ${step.kind}</h2><p>Game ${s.games.length} <em>·</em> ${step.kind === "ban" ? "Ban" : "Pick"} phase ${step.round}</p>
    <div class="selection">${selected ? pic(selected) : '<b class="cross">＋</b>'}<span>${selected ? esc(nameOf(selected)) : "Select a champion"}</span></div>
    <button class="primary" id="lock" ${selected ? "" : "disabled"}>Lock ${step.kind}<b>→</b></button></section>`;
}
function scanPanel(s) {
  const step = Draft.turn(s);
  if (!step) return "";
  const rows = Brief.scan(s, ids, db.pools);
  const next = s.games.length + 1;
  const item = (row) => {
    const effects = row.roles.map(
      (r) =>
        `<span class="${r.left.length ? "" : "emptied"}">${r.role} ${r.before} → ${r.left.length}</span>`,
    );
    if (row.lineup && row.lineup.after < row.lineup.before)
      effects.push(
        `<span class="emptied">G${next} lineup ${row.lineup.before}/5 → ${row.lineup.after}/5</span>`,
      );
    return `<li><button data-champ="${row.id}" aria-pressed="${selected === row.id}">${pic(row.id)}<span>${esc(nameOf(row.id))}</span><small>${effects.join("")}</small></button></li>`;
  };
  return `<section class="panel scan"><div class="panelhead"><h3>Pressure scan</h3><span class="minor">G${s.games.length} T${Draft.current(s).moves.length + 1}</span></div>
  <p>What each ${step.kind} by ${team(step.team)} takes out of the configured role pools. Counts, not a win prediction.</p>
  ${
    rows.length
      ? `<ol>${rows.slice(0, 4).map(item).join("")}</ol>${rows.length > 4 ? `<details><summary>${rows.length - 4} more options</summary><ol>${rows.slice(4).map(item).join("")}</ol></details>` : ""}`
      : "<p>No configured champion is legal this turn.</p>"
  }</section>`;
}
function reservePanel(s) {
  return `<section class="panel reserves"><div class="panelhead"><h3>Reserve pool</h3><button id="edit-watch" class="textbtn">Edit</button></div>${reserveDetail(s)}</section>`;
}
function reserveDetail(s) {
  const pool = Draft.availability(s, db.watch);
  const game = s.games.length;
  const futureLabel = pool.nextPossible
    ? `unpicked for G${game + 1}, if played`
    : "unpicked · final game";
  const available = pool.draftOpen
    ? `${pool.now.length} available in G${game}`
    : "Draft closed";
  return `<div class="count"><b>${pool.retained.length}</b><span>/ ${db.watch.length} ${futureLabel}</span></div>
    <div class="legal-count">${available}</div>
    <ul class="pool-reasons">${
      db.watch
        .map((id) => {
          const cause = pool.reasons.get(id);
          const reason = cause
            ? `${cause.kind === "ban" ? "Ban" : "Pick"} · ${team(cause.team)} · G${cause.game} T${pad(cause.turn)}`
            : pool.draftOpen
              ? "Available"
              : "Unused";
          return `<li data-reserve="${id}">${pic(id)}<span>${esc(nameOf(id))}</span><small>${reason}</small></li>`;
        })
        .join("") || "<li>No champions tracked</li>"
    }</ul>`;
}
function renderPool(s) {
  const unavailable = blocked(s),
    search = query.toLowerCase().trim();
  const norm = (str) => str.toLowerCase().replace(/[^a-z0-9]/g, "");
  const rows = ROSTER.filter(
    (c) =>
      (!search ||
        norm(c.name).includes(norm(search)) ||
        norm(c.id).includes(norm(search))) &&
      (category === "All classes" || c.classes.includes(category)) &&
      (showUsed || !unavailable.has(c.id)),
  );
  $("#pool-count").textContent = `${rows.length} shown · patch 16.23.1`;
  $("#pool-list").innerHTML = rows.length
    ? rows
        .map((c) => {
          const reason = unavailable.get(c.id);
          return `<button class="champ" data-champ="${c.id}" aria-label="${esc(c.name)}${reason ? ", " + reason : ""}" aria-pressed="${selected === c.id}" ${reason || !Draft.turn(s) ? "disabled" : ""}>${pic(c.id)}<span>${esc(c.name)}</span>${reason ? `<small>${reason}</small>` : ""}</button>`;
        })
        .join("")
    : '<p class="empty">No champions match these filters.</p>';
}
function board(s) {
  const step = Draft.turn(s),
    g = Draft.current(s);
  $("#view").innerHTML =
    `<div class="toolbar"><h2>Game ${pad(s.games.length)} <small>/ Draft board</small></h2>${branchButtons()}</div>
  <div class="workgrid"><div class="workspace"><div class="teams">${lineup(s, "A")}${lineup(s, "B")}</div>
  <div class="drafttools"><span>${g.moves.length} of 20 turns locked</span><div>${Draft.turn(s) ? '<button id="preview-candidates">Compare candidates</button>' : ""}${!g.moves.length ? '<button id="setup">Set sides & order</button>' : ""}<button id="undo" ${events().length ? "" : "disabled"}>↶ Undo last action</button></div></div>
  <section class="panel pool"><div class="panelhead"><h3>Champion pool</h3><span class="minor" id="pool-count"></span></div>
  <div class="filters"><input id="search" type="search" placeholder="Search champions…" aria-label="Search champions" value="${esc(query)}"><select id="class" aria-label="Champion class">${["All classes", "Assassin", "Fighter", "Mage", "Marksman", "Support", "Tank"].map((c) => `<option ${c === category ? "selected" : ""}>${c}</option>`).join("")}</select><label><input id="used" type="checkbox" ${showUsed ? "checked" : ""}> Show unavailable</label></div><button id="pool-lock" class="primary" hidden></button><div class="poolgrid" id="pool-list"></div></section></div>
  <aside><div id="active-panel">${activePanel(s)}</div>${scanPanel(s)}${reservePanel(s)}<button class="historylink" data-view="history"><b>${Draft.locks(s).length}</b> prior-game Fearless locks <span>→</span></button></aside></div>`;
  renderPool(s);
}
function renderHistory(s) {
  $("#view").innerHTML =
    `<div class="toolbar"><h2>Series history</h2>${branchButtons()}</div><p class="intro">Picks leave both teams’ pool for later games. Each game starts with a fresh set of standard bans.</p>` +
    s.games
      .map(
        (g, index) =>
          `<section class="panel archive"><div class="panelhead"><h3>Game ${pad(index + 1)}</h3><span class="pill">${g.winner ? team(g.winner) + " won" : "In draft"}</span></div>${[
            "A",
            "B",
          ]
            .map((t) => {
              const moves = g.moves.filter((m) => m.team === t);
              return `<div class="archrow"><b>${team(t)}</b><div><small>PICKS</small>${
                moves
                  .filter((m) => m.kind === "pick")
                  .map(
                    (m) =>
                      `<span class="chip">${pic(m.id)}${esc(nameOf(m.id))}</span>`,
                  )
                  .join("") || "—"
              }</div><div><small>STANDARD BANS</small>${
                moves
                  .filter((m) => m.kind === "ban")
                  .map((m) => esc(nameOf(m.id)))
                  .join(" · ") || "—"
              }</div></div>`;
            })
            .join("")}</section>`,
      )
      .join("");
}
function diffCell(d, x) {
  if (!x) return "—";
  if (d.field === "setup")
    return `${team(x.blue)} blue · ${team(x.first)} first`;
  if (d.field === "result") return team(x) + " won";
  return `${pic(x.id)} <span>${esc(nameOf(x.id))}<small>${team(x.team)} · ${x.kind}</small></span>`;
}
function roleAtCheckpoint(checkpoints, pools, game, count) {
  const available = (role, i) => Brief.legalRoleIds(db.pools[role], pools[i]);
  const gap = (role) =>
    Math.abs(available(role, 0).length - available(role, 1).length);
  const role = (reviewRole ??= [...Brief.roles].sort(
    (a, b) => gap(b) - gap(a),
  )[0]);
  return `<section class="panel reply-panel"><div class="panelhead"><h3>Role options after G${game} T${count}</h3>
  <label>Comfort pool <select id="review-role">${Brief.roles.map((r) => `<option ${r === role ? "selected" : ""}>${r}</option>`).join("")}</select></label></div>
  <div class="lineup-lines">${checkpoints
    .map((s, i) => {
      const step = Draft.turn(s),
        options = available(role, i),
        blocked = db.pools[role].filter((id) => pools[i].reasons.has(id));
      const label = !step
        ? "Draft closed"
        : !db.pools[role].length
          ? "Pool not configured"
          : options.length
            ? options.map((id) => esc(nameOf(id))).join(", ")
            : "No legal " + role + " options";
      return `<div><b>${branchName(i ? "B" : "A")}</b><strong>${label}</strong>
    ${step ? `<small>Next · ${team(step.team)} ${step.kind} at T${count + 1}</small>` : ""}
    ${
      blocked.length
        ? `<details><summary>Unavailable (${blocked.length})</summary><ul>${blocked
            .map((id) => {
              const m = pools[i].reasons.get(id);
              return `<li>${esc(nameOf(id))} · ${team(m.team)} ${m.kind} · G${m.game} T${m.turn}</li>`;
            })
            .join("")}</ul></details>`
        : ""
    }</div>`;
    })
    .join("")}</div></section>`;
}
function comparison(s) {
  if (!db.branches.B) {
    $("#view").innerHTML =
      `<div class="toolbar"><h2>Branch comparison</h2></div><section class="panel compareempty"><h3>Explore a second line</h3><p>Fork the current draft, change a pick and see which champions you preserve for later games.</p><button id="fork" class="solid">Fork current line →</button></section>`;
    return;
  }
  const states = ["A", "B"].map((b) =>
    Draft.replay(db.bestOf, db.branches[b], ids),
  );
  const diffs = Draft.compare(...states);
  const commonGame = Math.min(...states.map((st) => st.games.length));
  const game = Math.min(reviewGame ?? commonGame, commonGame);
  const commonTurn = Math.min(
    ...states.map((st) => st.games[game - 1].moves.length),
  );
  const count = Math.min(reviewTurn ?? commonTurn, commonTurn);
  const checkpoints = states.map((st) => Draft.checkpoint(st, game, count));
  const pools = checkpoints.map((st) => Draft.availability(st, db.watch));
  const options = (from, to, active, prefix) =>
    Array.from({ length: to - from + 1 }, (_, i) => {
      const n = i + from;
      return `<option value="${n}" ${active === n ? "selected" : ""}>${prefix} ${n}</option>`;
    }).join("");
  const onlyLines = pools.map((pool, i) =>
    pool.now.filter((id) => !pools[1 - i].now.includes(id)),
  );
  const exclusive = onlyLines
    .map((line, i) =>
      line.length
        ? `Available only on ${branchName(i ? "B" : "A")}: ${line.map((id) => esc(nameOf(id))).join(", ")}.`
        : "",
    )
    .filter(Boolean)
    .join(" ");
  $("#view").innerHTML =
    `<div class="toolbar"><h2>Branch comparison</h2>${branchButtons()}</div>
    <section class="panel checkpoint"><div><h3>Compare at the same turn</h3><p>Both reserve pools are shown immediately after this decision, before the game result.</p></div>
    <div class="checkpoint-inputs"><select id="review-game" aria-label="Comparison game">${options(1, commonGame, game, "Game")}</select><select id="review-turn" aria-label="Completed turns">${options(0, commonTurn, count, "After turn")}</select></div></section>
    ${roleAtCheckpoint(checkpoints, pools, game, count)}
    <div class="impact-jump"><span>Cross-game impact</span>${Brief.targets(
      db.bestOf,
    )
      .map((n) => `<button data-opening="${n}">G${n} pressure →</button>`)
      .join("")}</div>
    <p class="exclusive">${exclusive || (pools[0].draftOpen ? "Both lines offer the same tracked champions at this turn." : "Both drafts have closed at this turn.")}</p>
    <div class="comparecards">${checkpoints
      .map((st, i) => {
        const b = i ? "B" : "A",
          end = states[i];
        return `<section class="panel"><div class="panelhead"><h3>${branchName(b)}</h3><button data-openbranch="${b}" class="textbtn">Open board →</button></div>${reserveDetail(st)}<p>Saved line · G${end.games.length}, ${Draft.current(end).moves.length}/20 turns · score ${end.score.A}–${end.score.B}</p></section>`;
      })
      .join(
        "",
      )}</div><section class="panel"><div class="panelhead"><h3>Full draft log differences</h3><span class="minor">${diffs.length} rows</span></div>${diffs.length ? `<table><thead><tr><th>Decision</th><th>Main line</th><th>Alternate</th></tr></thead><tbody>${diffs.map((d) => `<tr><th>G${d.game} · ${d.field === "turn" ? "Turn " + pad(d.index) : d.field}</th><td><div>${diffCell(d, d.a)}</div></td><td><div>${diffCell(d, d.b)}</div></td></tr>`).join("")}</tbody></table>` : "<p>Both lines contain the same decisions. Open either board and try a different pick.</p>"}</section>`;
}
function render() {
  const s = state();
  overview(s);
  if (view === "board") board(s);
  else if (view === "history") renderHistory(s);
  else if (view === "brief") seriesBrief(s);
  else comparison(s);
}
function setupForm() {
  const g = Draft.current(state());
  const opts = (val) =>
    ["A", "B"]
      .map(
        (t) =>
          `<option value="${t}" ${val === t ? "selected" : ""}>${team(t)}</option>`,
      )
      .join("");
  modal(
    "Set sides & order",
    `<form id="sideform"><label>Blue side<select name="blue">${opts(g.blue)}</select></label><label>First drafting team<select name="first">${opts(g.first)}</select></label><button class="solid">Apply settings</button></form>`,
  );
}
function newForm() {
  modal(
    "New series",
    `<form id="newform"><p>${shared || protectedSave ? "Starting a series replaces both temporary lines. Your local save stays on this device." : "Starting a series replaces both saved lines on this device."}</p><label>Team A<input name="a" required maxlength="24" value="Northstar"></label><label>Team B<input name="b" required maxlength="24" value="Ember"></label><label>Format<select name="format"><option value="5">Best of five</option><option value="3">Best of three</option></select></label><button class="solid">Start empty series</button><button type="button" id="practice">Load practice series</button></form>`,
  );
}
function reset(next) {
  targetOpening = 3;
  replayGame = replayTurn = null;
  reviewGame = reviewTurn = null;
  db = next;
  selected = null;
  query = "";
  category = "All classes";
  showUsed = false;
  view = "board";
  persist();
  shut();
  render();
}
function editWatch() {
  modal(
    "Edit reserve pool",
    `<p>Track comfort picks you want to preserve for later games. This list applies to both lines.</p><form id="watchform"><div class="watchoptions">${ROSTER.map((c) => `<label><input type="checkbox" value="${c.id}" ${db.watch.includes(c.id) ? "checked" : ""}>${esc(c.name)}</label>`).join("")}</div><button class="solid">Save reserve pool</button></form>`,
  );
}
document.addEventListener("submit", (e) => {
  const f = e.target;
  if (!["newform", "sideform", "watchform"].includes(f.id)) return;
  e.preventDefault();
  const data = new FormData(f);
  if (f.id === "newform") {
    const a = data.get("a").trim(),
      b = data.get("b").trim();
    if (!a || !b || a.toLowerCase() === b.toLowerCase()) {
      say("Enter two distinct team names.");
      return;
    }
    reset(fresh(false, Number(data.get("format")), { A: a, B: b }));
  } else if (f.id === "sideform") {
    shut();
    act({ type: "setup", blue: data.get("blue"), first: data.get("first") });
  } else {
    db.watch = [...f.querySelectorAll(":checked")].map((el) => el.value);
    persist();
    shut();
    render();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "review-role") {
    reviewRole = e.target.value;
    render();
    return;
  }
  if (e.target.id === "review-game" || e.target.id === "review-turn") {
    const control = e.target.id;
    if (control === "review-game") {
      reviewGame = Number(e.target.value);
      reviewTurn = null;
    } else reviewTurn = Number(e.target.value);
    comparison(state());
    document.getElementById(control).focus();
    return;
  }
  if (e.target.id === "search") query = e.target.value;
  else if (e.target.id === "class") category = e.target.value;
  else if (e.target.id === "used") showUsed = e.target.checked;
  else return;
  renderPool(state());
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("button, a.brand");
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.champ) {
    selected = d.champ;
    $("#active-panel").innerHTML = activePanel(state());
    for (const el of document.querySelectorAll("[data-champ]"))
      el.setAttribute("aria-pressed", String(el.dataset.champ === selected));
    const quickLock = $("#pool-lock"),
      step = Draft.turn(state());
    quickLock.textContent = `Lock ${nameOf(selected)} · ${db.names[step.team]} ${step.kind} →`;
    quickLock.hidden = false;
  } else if (d.view || b.matches(".brand")) {
    e.preventDefault();
    $("#status").textContent = "";
    if (d.view === "compare") reviewGame = reviewTurn = reviewRole = null;
    view = d.view || "board";
    render();
  } else if (d.branch || d.openbranch) {
    replayGame = replayTurn = null;
    $("#status").textContent = "";
    db.active = d.branch || d.openbranch;
    if (d.openbranch) view = "board";
    selected = null;
    persist(true);
    render();
  } else if (d.winner) {
    act({ type: "result", team: d.winner });
    say("Result saved.");
  } else if (b.id === "fork") {
    if (db.branches.B) return;
    db.branches.B = events().map((e) => ({ ...e }));
    db.active = "B";
    selected = null;
    view = "board";
    persist();
    render();
    say("Alternate created. Main line is saved.");
  } else if (["lock", "pool-lock"].includes(b.id) && selected) {
    const id = selected;
    query = "";
    act({ type: "move", id });
    say(nameOf(id) + " locked.");
  } else if (b.id === "undo" && events().length) {
    events().pop();
    selected = null;
    persist();
    render();
    say("Last action undone.");
  } else if (b.id === "new") newForm();
  else if (b.id === "practice") reset(fresh());
  else if (b.id === "setup") setupForm();
  else if (b.id === "edit-watch") editWatch();
});
$("#download-original").addEventListener("click", () => {
  if (rawSave !== null)
    downloadFile("counterfold-original-save.json", rawSave, "application/json");
});
if (!badLink) {
  if (shared || protectedSave || rawSave === null) persist();
  render();
} else $("#saved").textContent = saveLabel;
if (!location.hash && new URLSearchParams(location.search).get("view") === "handoff") {
  openCoachHandoff(true);
}
