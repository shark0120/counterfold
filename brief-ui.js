"use strict";
let targetOpening = 3,
  replayGame = null,
  replayTurn = null;
function replayCursor(s) {
  const game = Math.min(replayGame ?? s.games.length, s.games.length);
  const count = Math.min(
    replayTurn ?? s.games[game - 1].moves.length,
    s.games[game - 1].moves.length,
  );
  return [targetOpening, game, count];
}
function impactCell(role) {
  if (!role) return '<span class="minor">Series ended</span>';
  if (!role.total) return '<span class="minor">Pool not configured</span>';
  const cause = role.spent
    .map((m) => `${esc(nameOf(m.id))} · ${team(m.team)} G${m.game} T${m.turn}`)
    .join("<br>");
  return `<div class="pressure-score"><strong>${role.pressure}%</strong><span>${role.spent.length}/${role.total} spent</span></div>
    <meter aria-label="Pool Pressure" min="0" max="100" value="${role.pressure}"></meter>
    <p class="alternatives">Available · ${role.remaining.map((id) => esc(nameOf(id))).join(", ") || "None"}</p>
    ${cause ? `<details><summary>Spent picks (${role.spent.length})</summary><small>${cause}</small></details>` : ""}`;
}
function seriesBrief(s) {
  const report = Brief.report(db, ids);
  const n = (targetOpening = Brief.targets(db.bestOf).includes(targetOpening)
    ? targetOpening
    : 3);
  const branches = Object.values(report.branches);
  const openings = branches.map((b) => b.openings[n]);
  const changes = report.differences[n];
  const comparable = openings.every((o) => o.status !== "unplayed");
  const describe = (o) =>
    o.status === "unplayed"
      ? "Series ended"
      : (o.status === "recorded"
          ? "Recorded opening"
          : "Projection if played") +
        ` · through G${o.throughGame} T${o.throughTurn}`;
  const describeDelta = (p) => {
    const pieces = [];
    if (p.mainPressure !== p.alternatePressure)
      pieces.push(
        `${Math.abs(p.mainPressure - p.alternatePressure)} points higher on ${p.mainPressure > p.alternatePressure ? "Main" : "Alternate"}`,
      );
    for (const [i, list] of [p.mainOnly, p.alternateOnly].entries()) {
      const other = openings[1 - i].roles.find((r) => r.role === p.role);
      for (const id of list) {
        const cause = other.spent.find((move) => move.id === id);
        pieces.push(
          `${esc(nameOf(id))} available only on ${branches[i].name}; ${branches[1 - i].name} spent it at G${cause.game} T${cause.turn} (${team(cause.team)})`,
        );
      }
    }
    for (const t of p.timing)
      pieces.push(
        `${esc(nameOf(t.id))} · Main G${t.mainGame}, Alternate G${t.alternateGame}`,
      );
    return `<li><b>${p.role}</b> ${pieces.join(" · ")}</li>`;
  };
  const rows = Brief.roles
    .map((role, i) => ({
      role,
      i,
      changed: changes.some((c) => c.role === role),
      gap:
        comparable && openings.length === 2
          ? Math.abs(
              openings[0].roles[i].pressure - openings[1].roles[i].pressure,
            )
          : 0,
      max: Math.max(...openings.map((o) => o.roles[i]?.pressure ?? -1)),
    }))
    .sort(
      (a, b) =>
        b.gap - a.gap || Number(b.changed) - Number(a.changed) || b.max - a.max,
    );
  changes.sort(
    (a, b) =>
      Math.abs(b.mainPressure - b.alternatePressure) -
      Math.abs(a.mainPressure - a.alternatePressure),
  );
  $("#view").innerHTML =
    `<div class="toolbar"><h2>Series brief</h2><div class="brief-actions"><button id="edit-roles">Edit role pools</button><button id="share-brief" class="solid">Export & replay ↗</button></div></div>
  <section class="panel pressure"><div class="panelhead"><h3>Pool Pressure</h3><div class="target-buttons" aria-label="Opening game">${Brief.targets(
    db.bestOf,
  )
    .map(
      (g) =>
        `<button data-opening="${g}" aria-pressed="${n === g}">G${g}</button>`,
    )
    .join("")}</div></div>
  <p>Share of each comfort pool picked by either team before G${n}. Each role counts its own flex picks. Standard bans expire between games.</p>
  <section class="lineup-panel"><h4>Five-role lineup</h4><p>One team at the G${n} opening, before its draft starts. Each champion can fill one role.</p>
  <div class="lineup-lines">${branches
    .map((branch, i) => {
      const o = openings[i];
      if (o.status === "unplayed")
        return `<div><b>${branch.name}</b><p>Series ended before G${n}.</p></div>`;
      const summary = Brief.lineupText(o.lineup, nameOf);
      return `<div data-lineup="${o.lineup.status}"><b>${branch.name}</b><small>${describe(o)}</small><strong>${summary.title}</strong><p>${summary.details.map(esc).join(" ")}</p></div>`;
    })
    .join("")}</div></section>
  ${branches.length === 2 ? `<div class="impact-summary"><b>Branch impact · G${n} opening</b>${!comparable ? "<p>A line ended before this game.</p>" : changes.length ? `<ul>${changes.map(describeDelta).join("")}</ul>` : "<p>Same options and consumption games across roles.</p>"}</div>` : ""}
  <div class="pressure-scroll"><table class="pressure-table"><thead><tr><th>Role</th>${branches.map((b, i) => `<th>${b.name}<small>${describe(openings[i])}</small></th>`).join("")}</tr></thead><tbody>${rows.map(({ role, i }) => `<tr data-role="${role}"><th>${role}</th>${openings.map((o) => `<td>${impactCell(o.roles[i])}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>
  <section class="panel replay-panel"><div class="panelhead"><h3>Turn replay</h3>${branchButtons()}</div><div id="scrubber"></div></section>`;
  renderScrubber(s);
}
function renderScrubber(s) {
  const [, game, count] = replayCursor(s),
    g = s.games[game - 1],
    m = g.moves[count - 1];
  const turnText = m
    ? `${team(m.team)} · ${m.kind} · ${esc(nameOf(m.id))}`
    : "Before the opening ban";
  $("#scrubber").innerHTML =
    `<div class="replay-controls"><select aria-label="Replay game" id="replay-game">${s.games.map((_, i) => `<option value="${i + 1}" ${i + 1 === game ? "selected" : ""}>Game ${i + 1}</option>`).join("")}</select>
    <button id="prev-turn" aria-label="Previous turn" ${!count ? "disabled" : ""}>←</button><span>Turn ${count} / ${g.moves.length}</span><button id="next-turn" aria-label="Next turn" ${count >= g.moves.length ? "disabled" : ""}>→</button></div>
    <p class="replay-decision">${turnText}</p>`;
}
function editPools(role = "Jungle") {
  const html = `<form id="pool-form"><label>Position <select name="role" id="pool-role">${Brief.roles.map((r) => `<option ${r === role ? "selected" : ""}>${r}</option>`).join("")}</select></label><p>Choose the comfort picks your staff wants to preserve for this position. Both lines use the same pool.</p>
    <label>Find champion<input type="search" id="role-search"></label><div class="watchoptions">${ROSTER.map((c) => `<label data-pool-name="${esc(c.name.toLowerCase())}"><input type="checkbox" value="${c.id}" ${db.pools[role].includes(c.id) ? "checked" : ""}>${esc(c.name)}</label>`).join("")}</div><button class="solid">Save role pools</button></form>`;
  modal("Edit role pools", html);
  const form = $("#pool-form"),
    draft = structuredClone(db.pools);
  let activeRole = role;
  const capture = () => {
    draft[activeRole] = [...form.querySelectorAll("input:checked")].map(
      (el) => el.value,
    );
  };
  form.querySelector("#pool-role").onchange = (e) => {
    capture();
    activeRole = e.target.value;
    for (const el of form.querySelectorAll("input[type=checkbox]"))
      el.checked = draft[activeRole].includes(el.value);
  };
  form.querySelector("#role-search").oninput = (e) => {
    for (const label of form.querySelectorAll("[data-pool-name]"))
      label.hidden = !label.dataset.poolName.includes(
        e.target.value.toLowerCase().trim(),
      );
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    capture();
    db.pools = draft;
    persist();
    shut();
    render();
  };
}
function replayAddress() {
  const hash = Brief.pack(db, replayCursor(state()));
  return (
    (location.protocol === "file:"
      ? "index.html"
      : location.origin + location.pathname) + hash
  );
}
function exportBrief() {
  let address = "";
  try {
    address = replayAddress();
  } catch (err) {
    say(err.message);
  }
  modal(
    "Export series brief",
    `<p>Includes both saved lines, game results, picks, bans and opening pressure by role.</p>
    <div class="brief-actions"><button id="download-md">Download Markdown</button><button id="download-json">Download JSON</button></div>
    <label>Replay link<input id="replay-link" readonly value="${esc(address)}"></label>
    <p>${location.protocol === "file:" ? "Offline: paste this link into Open replay in another extracted copy." : "Anyone with the link can read the included draft."} The recipient’s saved board stays on their device.</p>
    <button id="copy-link" ${address ? "" : "disabled"}>Copy replay link</button>`,
  );
}
function downloadBrief(kind) {
  const r = Brief.report(db, ids, targetOpening);
  const data =
    kind === "json"
      ? JSON.stringify(r, null, 2) + "\n"
      : Brief.markdown(r, nameOf);
  downloadFile(
    "counterfold-series-brief." + kind,
    data,
    kind === "json" ? "application/json" : "text/markdown;charset=utf-8",
  );
}
function downloadFile(filename, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function openRecordForm(append = false) {
  const prior = append ? events() : [],
    n = append ? state().games.length : 1;
  const locked = append ? Draft.locks(state()) : [];
  if (append && !prior.some((e) => e.type === "result" && e.source)) {
    modal(
      "Source history needed",
      "<p>This line has no source series ID. Use Import draft record with the original Game 1 file, choose its sides and format, then append the next game. Your current board is still available.</p>",
    );
    return;
  }
  modal(
    append ? "Append the next game" : "Import a Game 1 draft",
    `<form id="record-form">
    <p>Choose a LoL-Draft .inter file or paste its header and 20 rows for G${n}. The ZIP includes a two-game example in evidence/record-series.</p>
    ${append ? `<p>Active line · ${branchName(db.active)} · Bo${db.bestOf}</p><details id="prior-locks" open><summary>${locked.length} earlier picks locked for both teams</summary><p>${locked.map((m) => esc(nameOf(m.id)) + " (G" + m.game + ", Team " + m.team + ")").join(", ") || "None"}</p></details>` : ""}
    <label>Local record file<input id="record-file" type="file" accept=".inter,.tsv,.txt"></label>
    <label>Draft record<textarea id="record-input" rows="5" required spellcheck="false"></textarea></label>
    <label>Blue side for this game<select required id="record-blue"><option value="">Choose the series team</option><option value="A">Blue = Team A · Red = Team B</option><option value="B">Blue = Team B · Red = Team A</option></select></label>
    ${append ? "" : `<label>Fearless planning format<select required id="record-format"><option value="">Choose a format</option><option value="5">Best of five</option><option value="3">Best of three</option></select></label>`}
    <button type="submit">Preview record</button><p id="record-error" role="alert"></p><div id="record-preview" aria-live="polite"></div>
    </form>`,
  );
  const form = $("#record-form"),
    preview = $("#record-preview"),
    error = $("#record-error");
  function reset() {
    preview.replaceChildren();
    error.textContent = "";
  }
  form.oninput = reset;
  const input = $("#record-input"),
    fileInput = $("#record-file");
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    input.value = "";
    reset();
    try {
      if (file.size > 64000)
        throw Error(
          "Choose a file with the header and only one game's 20 rows.",
        );
      const contents = await file.text();
      if (fileInput.files[0] === file && !input.value) input.value = contents;
    } catch (err) {
      error.textContent = err.message;
    }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    reset();
    const bestOf = append ? db.bestOf : Number($("#record-format").value),
      blue = $("#record-blue").value;
    try {
      const record = readDraftRecord($("#record-input").value, ROSTER, bestOf, {
        history: prior,
        blue,
      });
      const side = (t) => (t === blue ? "Blue" : "Red");
      preview.innerHTML = `<h3>Game ${n} · 20 verified turns</h3><p>Series ${esc(record.series)} · match ${esc(record.match)} · source patch ${esc(record.patch)} · ${side(record.first)} drafted first · ${side(record.winner)} won.</p>
        <p>Blue = Team ${blue} · Red = Team ${Draft.other(blue)}. Team ${record.winner} wins G${n}. Series score A–B: ${record.score.A}–${record.score.B}. ${record.complete ? "Series complete." : "Next opening: G" + (n + 1) + "."}</p>
        <details><summary>Review all 20 turns</summary><ol>${record.moves.map((m) => `<li>${side(m.team)} · ${m.kind} · ${esc(nameOf(m.id))}</li>`).join("")}</ol></details>
        <p>Open a temporary Bo${bestOf} with your current role and reserve pools. Analysis uses roster 16.23.1. Your local draft stays saved.</p>
        <button type="button" id="use-record" class="solid">Open imported replay</button>`;
      $("#use-record").onclick = () => {
        const imported = append
          ? structuredClone(db)
          : fresh(false, bestOf, { A: "Team A", B: "Team B" });
        imported.pools = db.pools;
        imported.watch = db.watch;
        imported.branches[imported.active] = [...prior, ...record.events];
        const hash = Brief.pack(imported, [3, n, 20]);
        if (append) {
          window.history.replaceState(
            window.history.state,
            "",
            Brief.pack(db, replayCursor(state())),
          );
          window.history.pushState({ counterfoldAppend: true }, "", hash);
          location.reload();
          return;
        }
        if (location.hash === hash) location.reload();
        else location.hash = hash;
      };
    } catch (err) {
      error.textContent = err.message;
    }
  };
}
function positionSelector(id, selectedRole) {
  return `<label>Inspect position<select id="${id}">${Brief.roles.map(
    (role) => `<option${role === selectedRole ? " selected" : ""}>${role}</option>`,
  ).join("")}</select></label>`;
}
function candidateCards(previews, options, role, owner, anchor) {
  const labelIds = (items) => items.map((id) => esc(nameOf(id))).join(", ");
  return `<div class="candidate-grid">${previews
    .map((p, i) => {
      const now = Brief.legalRoleIds(owner.pools[role], p.availability),
        next = p.nextOpening,
        pool = owner.pools[role];
      const current = !p.availability.draftOpen
        ? "Draft closed"
        : !pool.length
          ? "Pool not configured"
          : now.length
            ? labelIds(now)
            : "No legal " + role + " options";
      const reasons = pool
        .filter((id) => p.availability.reasons.has(id))
        .map((id) => {
          const m = p.availability.reasons.get(id);
          return `<li>${esc(nameOf(id))} · ${esc(owner.names[m.team])} ${m.kind} · G${m.game} T${m.turn}</li>`;
        });
      let forecast = "Final game · no later opening.";
      if (next) {
        const row = next.roles.find((r) => r.role === role),
          allocation = Brief.lineupText(next.lineup, nameOf);
        forecast = `<b>G${anchor.game + 1} if played</b><p>${role} · ${!pool.length ? "Pool not configured" : labelIds(row.remaining) || "None remaining"}</p><p>${esc(allocation.title)}. ${allocation.details.map(esc).join(" ")}</p>`;
      }
      return `<article><h3>${anchor.action === "ban" ? "Ban" : "Pick"} ${esc(nameOf(options[i]))}</h3><small>G${anchor.game} after T${anchor.turn} · ${role}</small><strong>${current}</strong>${reasons.length ? `<details><summary>Unavailable (${reasons.length})</summary><ul>${reasons.join("")}</ul></details>` : ""}<div class="candidate-forecast">${forecast}</div></article>`;
    })
    .join(
      "",
    )}</div>${previews[0].nextOpening ? "<p>Next-game projections use recorded picks and this trial move. Standard bans expire.</p>" : ""}`;
}
function previewCandidates() {
  const base = state(),
    step = Draft.turn(base),
    game = base.games.length,
    turn = Draft.current(base).moves.length + 1;
  if (!step) return;
  const available = Draft.availability(base, []),
    roles = Brief.roles;
  const roleOptions = roles.map((r) => `<option>${r}</option>`).join("");
  modal(
    "Compare candidates",
    `<section id="candidate-room">
    <p><b>${team(step.team)} · G${game} T${turn} · ${step.kind}</b> on ${branchName(db.active)}. Try two legal champions before locking.</p>
    <label>Search within<select id="candidate-pool"><option value="">All legal champions</option>${roleOptions}</select></label>
    <p id="candidate-count"></p>
    <div class="candidate-grid">${["A", "B"].map((k) => `<label>Candidate ${k}<input id="candidate-${k}" list="candidate-options" type="search" autocomplete="off" placeholder="Type a champion name"></label>`).join("")}</div>
    <datalist id="candidate-options"></datalist>
    <div id="candidate-result" aria-live="polite"></div>
    <details id="compose-trial" hidden><summary>Hand off this hypothesis</summary>
      <label>Coach's preference<select id="trial-preference"></select></label>
      <label>Reason for the next coach (optional)<textarea id="trial-note" rows="2" maxlength="320"></textarea></label>
      <p>Includes the active line, its coaching pools and both trial options. The recipient can open the JSON in Open coach handoff.</p>
      <button id="export-trial" type="button">Download hypothetical comparison</button><p id="trial-status" role="status"></p></details>
    <button id="dismiss-candidates">Back to draft</button></section>`,
  );
  const fields = ["A", "B"].map((k) => $("#candidate-" + k)),
    filter = $("#candidate-pool");
  let focusRole = null,
    choices = [];
  let exportKey = "";
  function configureExport(options, role) {
    const composer = $("#compose-trial"),
      key = JSON.stringify(options);
    if (key !== exportKey) {
      $("#trial-preference").innerHTML =
        '<option value="">Compare both</option>' +
        options
          .map(
            (id) =>
              `<option value="${esc(id)}">Prefer ${esc(nameOf(id))}</option>`,
          )
          .join("");
      $("#trial-note").value = "";
      $("#trial-status").textContent = "";
    }
    exportKey = key;
    composer.hidden = false;
    $("#export-trial").onclick = () => {
      try {
        const h = TrialHandoff.issue(
          db,
          ids,
          options,
          role,
          $("#trial-preference").value || null,
          $("#trial-note").value,
        );
        downloadFile(
          `counterfold-trial-g${game}-t${turn}.json`,
          JSON.stringify(h, null, 2) + "\n",
          "application/json",
        );
        $("#trial-status").textContent =
          "Hypothesis exported. Neither trial was locked.";
      } catch (err) {
        $("#trial-status").textContent = err.message;
      }
    };
  }
  const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

  function candidatesChanged() {
    $("#compose-trial").hidden = true;
    const inputs = fields.map((field) => field.value.trim());
    const found = inputs.map(
      (value) =>
        value &&
        ROSTER.find((c) =>
          [c.id, c.name].some((label) => normalize(label) === normalize(value)),
        ),
    );
    const output = $("#candidate-result");
    for (const [i, c] of found.entries()) {
      if (!inputs[i]) continue;
      if (!c || !choices.includes(c)) {
        const cause = c && available.reasons.get(c.id);
        output.textContent = cause
          ? `${c.name} unavailable · ${db.names[cause.team]} ${cause.kind} · G${cause.game} T${cause.turn}.`
          : "Choose a champion from the available list.";
        return;
      }
    }
    if (!found.every(Boolean)) {
      output.replaceChildren();
      return;
    }
    if (found[0] === found[1]) {
      output.textContent = "Choose two different champions.";
      return;
    }
    const previews = found.map((c) =>
      Brief.previewMove(base, c.id, ids, db.pools),
    );
    const legal = (r, i) =>
      Brief.legalRoleIds(db.pools[r], previews[i].availability);
    const gap = (r) => Math.abs(legal(r, 0).length - legal(r, 1).length);
    const containsCandidate = (r) =>
      found.some((c) => db.pools[r].includes(c.id));
    const role =
      focusRole ??
      [...roles].sort(
        (a, b) =>
          gap(b) - gap(a) ||
          Number(containsCandidate(b)) - Number(containsCandidate(a)),
      )[0];
    output.innerHTML = `${positionSelector("candidate-impact", role)}${candidateCards(
      previews,
      found.map((c) => c.id),
      role,
      db,
      { game, turn, action: step.kind },
    )}`;
    configureExport(
      found.map((c) => c.id),
      role,
    );
    $("#candidate-impact").onchange = (e) => {
      focusRole = e.target.value;
      candidatesChanged();
      $("#candidate-impact").focus();
    };
  }
  function updateChoices() {
    const pool = filter.value ? db.pools[filter.value] : null;
    choices = ROSTER.filter(
      (c) => !available.reasons.has(c.id) && (!pool || pool.includes(c.id)),
    );
    $("#candidate-options").innerHTML = choices
      .map((c) => `<option value="${esc(c.name)}"></option>`)
      .join("");
    let countText = choices.length + " legal candidates.";
    if (choices.length === 1)
      countText =
        "Only one legal candidate. Choose a wider pool to compare two.";
    if (!choices.length) {
      const cause = (pool ?? []).map((id) => {
        const m = available.reasons.get(id);
        return (
          nameOf(id) +
          " · " +
          db.names[m.team] +
          " " +
          m.kind +
          " G" +
          m.game +
          " T" +
          m.turn
        );
      });
      countText =
        (pool && !pool.length
          ? "Pool not configured."
          : "No legal candidates in this pool.") +
        " Choose another pool or all legal champions. " +
        cause.join(" / ");
    }
    $("#candidate-count").textContent = countText;
    fields.forEach((field) => {
      field.value = "";
      field.disabled = !choices.length;
    });
    focusRole = null;
    candidatesChanged();
  }
  filter.onchange = updateChoices;
  fields.forEach((field) => (field.oninput = candidatesChanged));
  $("#dismiss-candidates").onclick = shut;
  updateChoices();
}
function openCoachHandoff(loadExample = false) {
  const example = "evidence/candidate-transfer/g2-mid.json";
  modal(
    "Open coach handoff",
    `<section id="candidate-reader"><label>Choose a candidate JSON or earlier series brief<input type="file" id="handoff-file" accept=".json,.md,.txt"></label>
    ${loadExample ? `<p>Synthetic G2 T13 example. Inspect Bot and expand Unavailable (4) to trace the shortage. <a href="${example}" download>Download the example JSON</a> to open it offline.</p>` : ""}
    <p id="handoff-error" role="alert"></p><div id="received-trial" aria-live="polite"></div><button id="close-handoff">Back to my board</button></section>`,
  );
  const picker = $("#handoff-file"),
    output = $("#received-trial"),
    error = $("#handoff-error");
  $("#close-handoff").onclick = shut;
  let revision = 0;
  async function readInput(readText) {
    const current = ++revision;
    output.replaceChildren();
    error.textContent = "";
    if (!readText) return;
    try {
      const text = await readText();
      if (revision !== current) return;
      const received = TrialHandoff.read(text, ids);
      if (received.type === "legacy") {
        output.innerHTML =
          "<h3>Earlier series brief</h3><p>Read-only saved draft. This format records no candidate hypothesis or coach preference.</p><details><summary>Read original brief</summary><pre></pre></details>";
        output.querySelector("pre").textContent = received.text;
        return;
      }
      const { h, db: owner, previews } = received,
        a = h.position;
      output.innerHTML = `<h3>Hypothetical comparison · G${a.game} T${a.turn}</h3>
        <p>${esc(owner.names.A)} vs ${esc(owner.names.B)} · Bo${owner.bestOf} · ${branchName(h.originLine)}<br>
        ${esc(a.teamName)}${a.teamName==="Team "+a.team?"":" (Team "+a.team+")"} to ${a.action} · Sender inspected ${h.inspectRole}</p>
        <p><b>Coach preference</b> · ${h.preferred ? esc(nameOf(h.preferred)) : "Compare both"}${h.coachReason ? "<br><b>Coach’s reason</b> · " + esc(h.coachReason) : ""}</p>
        <p>Both trials recomputed from the sender’s pre-move board. Neither option is locked.</p>
        ${positionSelector("received-position", h.inspectRole)}
        <div id="received-cards"></div>`;
      const role = output.querySelector("#received-position");
      const cards = output.querySelector("#received-cards");
      function showPosition() {
        cards.innerHTML = candidateCards(previews, h.candidates, role.value, owner, a);
      }
      role.onchange = showPosition;
      showPosition();
    } catch (err) {
      if (revision !== current) return;
      error.textContent =
        err.message + " Choose another file or return to your board.";
    }
  }
  picker.onchange = () => {
    const file = picker.files[0];
    readInput(file && (() => {
      if (file.size > TrialHandoff.limit) throw Error("This file exceeds the 1 MiB handoff limit.");
      return file.text();
    }));
  };
  if (loadExample && /^https?:$/.test(location.protocol)) {
    readInput(async () => {
      const response = await fetch(example);
      if (!response.ok) throw Error("The bundled G2 example could not be loaded.");
      return response.text();
    });
  }
}
function openReplayForm() {
  modal(
    "Open replay",
    `<form id="import-replay"><label>Replay link<input name="address" required autocomplete="off" placeholder="Paste a Counterfold replay link"></label><p>The replay opens in a separate workspace.</p><div id="replay-error" role="alert"></div><button class="solid">Load replay</button></form>`,
  );
  $("#import-replay").onsubmit = (e) => {
    e.preventDefault();
    const input = new FormData(e.target).get("address").trim();
    const pos = input.indexOf("#");
    try {
      if (pos < 0) throw Error();
      const hash = input.slice(pos);
      Brief.unpack(hash, ids);
      if (location.hash === hash) location.reload();
      else location.hash = hash;
    } catch (err) {
      $("#replay-error").textContent =
        replayProblem(err) + " Close this dialog to return to your board.";
    }
  };
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.opening) {
    targetOpening = Number(b.dataset.opening);
    view = "brief";
    render();
  } else if (b.id === "edit-roles") editPools();
  else if (b.id === "share-brief") exportBrief();
  else if (b.id === "download-json" || b.id === "download-md")
    downloadBrief(b.id.split("-")[1]);
  else if (b.id === "copy-link") {
    const field = $("#replay-link");
    try {
      await navigator.clipboard.writeText(field.value);
      b.textContent = "Copied";
    } catch {
      field.select();
      b.textContent = "Press Ctrl+C or Copy";
    }
  } else if (b.id === "preview-candidates") previewCandidates();
  else if (b.id === "open-record") openRecordForm();
  else if (b.id === "open-handoff") openCoachHandoff();
  else if (b.id === "append-record") openRecordForm(true);
  else if (b.id === "restore-append") window.history.back();
  else if (b.id === "open-replay") openReplayForm();
  else if (b.id === "leave-replay") {
    location.hash = "";
  } else if (b.id === "prev-turn" || b.id === "next-turn") {
    const [, g, t] = replayCursor(state());
    replayGame = g;
    replayTurn = t + (b.id === "prev-turn" ? -1 : 1);
    renderScrubber(state());
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "replay-game") {
    replayGame = Number(e.target.value);
    replayTurn = 0;
    renderScrubber(state());
  }
});
