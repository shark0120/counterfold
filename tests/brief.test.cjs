const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../engine.js"),
  B = require("../brief.js");
const ids = new Set(require("../assets/roster.js").map((c) => c.id));
const readRecord = require("../record.js");
const H = require("../trial-handoff.js");
test("Candidate files reproduce the sender's active line, chosen role, preference and note without either move", () => {
  const db = fixture();
  db.branches.B = [
    ...D.sample(),
    ...["Syndra", "Ezreal", "Sona"].map((id) => ({ type: "move", id })),
  ];
  const before = structuredClone(db);
  const h = H.issue(
    db,
    ids,
    ["Azir", "Leblanc"],
    "Mid",
    "Leblanc",
    "Keep Azir available at T14.",
  );
  const r = H.read(JSON.stringify(h), ids);
  assert.equal(h.originLine, "B");
  assert.equal(r.db.branches.B, null);
  assert.deepEqual(r.db.branches.A, db.branches.B);
  assert.deepEqual(h.position, {
    game: 2,
    turn: 13,
    team: "B",
    teamName: "Ember",
    action: "ban",
  });
  assert.deepEqual(
    r.previews.map((p) => B.legalRoleIds(r.db.pools.Mid, p.availability)),
    [[], ["Azir"]],
  );
  assert.deepEqual(
    r.previews.map((p) => p.nextOpening.lineup.matched),
    [4, 4],
  );
  assert.deepEqual(db, before);
  assert.throws(
    () => H.issue(db, ids, ["Vi", "Azir"], "Mid", null, ""),
    /Illegal hypothetical/,
  );
});
test("Candidate handoff detects damaged notes, checkpoints, future versions and truncated JSON; old briefs stay readable", () => {
  const h = H.issue(fixture(), ids, ["Syndra", "Azir"], "Mid", null, "");
  for (const changes of [
    { coachReason: "Changed" },
    { position: { ...h.position, turn: 19 } },
    { baseReplay: "#cf1=incomplete" },
    { preferred: "Azir" },
  ])
    assert.throws(
      () => H.read(JSON.stringify({ ...h, ...changes }), ids),
      /checksum/,
    );
  assert.throws(
    () =>
      H.read(
        JSON.stringify({ ...h, schema: "counterfold.candidate-handoff/2" }),
        ids,
      ),
    /Unsupported/,
  );
  assert.throws(() => H.read("{", ids), /Incomplete JSON/);
  const old = B.report(fixture(), ids);
  assert.equal(H.read(JSON.stringify(old), ids).type, "legacy");
  assert.equal(
    H.read(
      B.markdown(old, (id) => id),
      ids,
    ).type,
    "legacy",
  );
});
test("Judge replay separates the recorded opening from the next legal support at G3 T7", () => {
  const fs = require("node:fs"),
    path = require("node:path");
  const hash = fs
    .readFileSync(
      path.join(__dirname, "../evidence/record-series/judge-g3-t7.txt"),
      "utf8",
    )
    .trim()
    .split("index.html")[1];
  const { db, cursor } = B.unpack(hash, ids);
  assert.deepEqual(cursor, [3, 3, 7]);
  for (const [key, legal] of [
    ["A", ["Rell"]],
    ["B", []],
  ]) {
    const state = D.replay(3, db.branches[key], ids),
      g3 = state.games[2];
    assert.deepEqual(state.score, { A: 1, B: 1 });
    assert.equal(D.locks(state).length, 20);
    assert.ok(state.games[0].source && state.games[1].source && !g3.source);
    const opening = B.opening(state, 3, db.pools).roles.find(
      (row) => row.role === "Support",
    );
    assert.equal(opening.pressure, 25);
    assert.deepEqual(
      D.availability(D.checkpoint(state, 3, 6), db.pools.Support).now,
      ["Rell"],
    );
    assert.deepEqual(D.availability(state, db.pools.Support).now, legal);
    assert.equal(D.turn(state).team, "B");
  }
});
const recordRoster = require("../assets/roster.js");
const recordSource = require("node:fs").readFileSync(
  require("node:path").join(__dirname, "../evidence/synthetic-g1.inter"),
  "utf8",
);
function editSlot(slot, edit) {
  return recordSource
    .trimEnd()
    .split("\n")
    .flatMap((line) => {
      const fields = line.split("\t");
      if (fields[7] !== slot + ".0") return [line];
      return edit(fields).map((row) => row.join("\t"));
    })
    .join("\n");
}
test("An out-of-order red-first Game 1 builds the same replay, pressure and lineup as direct moves", () => {
  const imported = readRecord(recordSource, recordRoster, 3);
  const manual = [
    { type: "setup", blue: "A", first: "B" },
    ...D.sample().slice(0, 20),
    {
      type: "result",
      team: "B",
      source: {
        series: "synthetic_series",
        match: "synthetic_g1",
        patch: "2623",
      },
    },
  ];
  assert.deepEqual(imported.events, manual);
  const state = D.replay(3, imported.events, ids),
    reference = D.replay(3, manual, ids);
  assert.deepEqual(D.checkpoint(state, 1, 9), D.checkpoint(reference, 1, 9));
  assert.deepEqual(
    B.opening(state, 3, B.defaults()),
    B.opening(reference, 3, B.defaults()),
  );
  assert.equal(D.locks(state).length, 10);
  assert.throws(
    () => D.apply(state, { type: "move", id: "Vi" }, ids),
    /Fearless/,
  );
  D.apply(state, { type: "move", id: "Aurora" }, ids);
});
test("Record validation locates a missing turn, duplicate slot and illegal repick", () => {
  const parse = (text) => readRecord(text, recordRoster, 5);
  assert.throws(() => parse(editSlot(7, () => [])), /Missing T8 \(slot 7\)/);
  assert.throws(() => parse(editSlot(7, (r) => [r, r])), /T8 .*Duplicate slot/);
  assert.throws(
    () =>
      parse(
        editSlot(7, (r) => {
          r[1] = "254";
          r[6] = "Vi";
          r[9] = "champion_254_pick";
          return [r];
        }),
      ),
    /Row \d+ · T8 .*Vi.*Already used/,
  );
});
test("Unordered lineups, later games, mixed teams and conflicting actions cannot become imported histories", () => {
  const parse = (text) => readRecord(text, recordRoster, 5);
  assert.throws(() => parse("Blue\tRed\nVi\tAshe"), /Missing .inter header/);
  for (const [column, value, error] of [
    [14, "3", /Only Game 1/],
    [11, "blind", /Expected tournament/],
    [12, "0", /conflicts/],
    [4, "0", /conflicts/],
    [2, "0", /disagree/],
    [1, "99999", /Unknown Riot/],
    [7, "", /slot must/],
  ])
    assert.throws(
      () =>
        parse(
          editSlot(6, (r) => {
            r[column] = value;
            return [r];
          }),
        ),
      error,
    );
  assert.throws(
    () =>
      parse(
        editSlot(7, (r) => {
          r[0] = "synthetic_g1_1";
          r[12] = "1";
          r[4] = "1";
          return [r];
        }),
      ),
    /T8 .*Expected Blue pick/,
  );
});
function fixture() {
  const common = D.sample(),
    end = (id) => [...common, { type: "move", id }];
  return {
    names: { A: "夜鷹", B: "Ember" },
    bestOf: 5,
    active: "B",
    sample: true,
    watch: ["Vi", "Sejuani", "Maokai", "Rell"],
    pools: B.defaults(),
    branches: { A: end("Maokai"), B: end("Rell") },
  };
}
test("A G2 standard ban can empty Mid now without changing the projected G3 lineup", () => {
  const s = D.replay(
    5,
    [
      ...D.sample(),
      ...["Syndra", "Ezreal", "Sona"].map((id) => ({ type: "move", id })),
    ],
    ids,
  );
  const original = structuredClone(s),
    pools = B.defaults();
  const a = B.previewMove(s, "Azir", ids, pools),
    b = B.previewMove(s, "Leblanc", ids, pools);
  assert.deepEqual(B.legalRoleIds(pools.Mid, a.availability), []);
  assert.deepEqual(B.legalRoleIds(pools.Mid, b.availability), ["Azir"]);
  assert.deepEqual(a.availability.reasons.get("Azir"), {
    kind: "ban",
    team: "B",
    id: "Azir",
    game: 2,
    turn: 13,
  });
  assert.deepEqual(a.nextOpening, b.nextOpening);
  assert.deepEqual(
    a.nextOpening.roles.find((r) => r.role === "Mid").remaining,
    ["Azir"],
  );
  assert.deepEqual(a.nextOpening.lineup.shortage, {
    roles: ["Bot"],
    candidates: [],
  });
  assert.throws(() => B.previewMove(s, "Syndra", ids, pools), /Already used/);
  assert.throws(() => B.previewMove(s, "Vi", ids, pools), /Fearless/);
  assert.deepEqual(s, original);
});
test("Candidate trials handle a G2 projection, last-game boundaries and missing coach pools", () => {
  const s = D.start(3),
    pools = B.defaults();
  pools.Bot = [];
  const first = B.previewMove(s, "Azir", ids, pools);
  assert.equal(first.nextOpening.throughGame, 1);
  assert.equal(first.nextOpening.lineup.status, "unconfigured");
  for (const winner of ["A", "B"]) {
    fill(s);
    D.apply(s, { type: "result", team: winner }, ids);
  }
  const legal = [...ids].filter((id) => !D.availability(s, []).reasons.has(id));
  for (const id of legal.slice(0, 19)) D.apply(s, { type: "move", id }, ids);
  const last = B.previewMove(s, legal[19], ids, pools);
  assert.equal(last.nextOpening, null);
  assert.equal(last.availability.draftOpen, false);
  assert.deepEqual(B.legalRoleIds(pools.Mid, last.availability), []);
});
function realRecord(n) {
  return require("node:fs").readFileSync(
    require("node:path").join(
      __dirname,
      "../evidence/record-series/g" + n + ".inter",
    ),
    "utf8",
  );
}
test("Swapped sides preserve series identities, prior locks and source IDs through replay", () => {
  const g1 = readRecord(realRecord(1), recordRoster, 3, { blue: "A" });
  const g2 = readRecord(realRecord(2), recordRoster, 3, {
    blue: "B",
    history: g1.events,
  });
  assert.equal(g2.first, "A");
  assert.equal(g2.winner, "B");
  assert.equal(g2.locks.length, 10);
  assert.deepEqual(g2.score, { A: 1, B: 1 });
  const db = fixture();
  db.active = "B";
  db.bestOf = 3;
  db.branches = { A: g1.events, B: [...g1.events, ...g2.events] };
  const packed = B.pack(db, [3, 2, 20]),
    reread = B.unpack(packed, ids).db;
  assert.deepEqual(db.branches, reread.branches);
  const s = D.replay(3, reread.branches.B, ids);
  assert.deepEqual(
    s.games.slice(0, 2).map((g) => [g.blue, g.first, g.winner]),
    [
      ["A", "B", "A"],
      ["B", "A", "B"],
    ],
  );
  assert.equal(D.locks(s).length, 20);
  assert.equal(B.opening(s, 3, db.pools).status, "recorded");
  assert.deepEqual(
    g2.moves
      .map((m) => m.id)
      .filter((id) => g2.locks.some((lock) => lock.id === id)),
    [],
  );
  assert.equal(g2.moves[0].id, g1.moves[0].id);
  const sameSides = readRecord(realRecord(2), recordRoster, 3, {
    blue: "A",
    history: g1.events,
  });
  assert.equal(sameSides.complete, true);
  assert.throws(
    () =>
      readRecord(realRecord(2), recordRoster, 3, {
        blue: "A",
        history: [...g1.events, ...sameSides.events],
      }),
    /series has already ended/,
  );
});
test("Append rejects wrong series, reused match, missing history, occupied opening and patch conflicts", () => {
  const g1 = readRecord(realRecord(1), recordRoster, 5),
    g2 = realRecord(2);
  const append = (text, history = g1.events) =>
    readRecord(text, recordRoster, 5, { history, blue: "B" });
  assert.throws(
    () => append(g2.replaceAll(g1.series, "foreign")),
    /Different source series/,
  );
  assert.throws(
    () => append(g2.replaceAll("843033311440913636", g1.match)),
    /already in the series/,
  );
  assert.throws(
    () => append(g2.replaceAll("\t2617\t", "\t2616\t")),
    /Source patches differ/,
  );
  assert.throws(
    () => append(g2.replaceAll("\t2\tLCS", "\t3\tLCS")),
    /Expected the next game, G2/,
  );
  assert.throws(
    () => append(g2, [...g1.events, { type: "move", id: "Olaf" }]),
    /active line has draft decisions/,
  );
  assert.throws(
    () =>
      append(
        g2,
        g1.events.map(({ source, ...e }) => e),
      ),
    /Missing source history/,
  );
  const rows = g2.trimEnd().split("\n"),
    fields = rows[7].split("\t");
  fields[1] = "254";
  fields[6] = "Vi";
  fields[9] = "champion_254_pick";
  rows[7] = fields.join("\t");
  assert.throws(
    () => append(rows.join("\n")),
    /T7 .*Vi is Fearless-locked by Team B's G1 pick/,
  );
});
function fill(s) {
  const unavailable = D.availability(s, []).reasons;
  for (const id of ids) {
    if (!D.turn(s)) break;
    if (!unavailable.has(id)) D.apply(s, { type: "move", id }, ids);
  }
}
test("A shared flex pick fills one slot; a legal backup frees the other role", () => {
  const row = (role, remaining, total = remaining.length) => ({
    role,
    remaining,
    total,
  });
  const rows = [
    row("Top", ["Ornn"]),
    row("Jungle", ["Rell"]),
    row("Mid", ["Ahri"]),
    row("Bot", ["Varus"]),
    row("Support", ["Rell"]),
  ];
  const clash = B.lineup(rows);
  assert.equal(clash.matched, 4);
  assert.deepEqual(clash.shortage, {
    roles: ["Jungle", "Support"],
    candidates: ["Rell"],
  });
  rows[1] = row("Jungle", ["Rell", "Sejuani"]);
  assert.deepEqual(B.lineup(rows).assignment, {
    Top: "Ornn",
    Jungle: "Sejuani",
    Mid: "Ahri",
    Bot: "Varus",
    Support: "Rell",
  });
  rows[0] = row("Top", []);
  assert.equal(B.lineup(rows).status, "unconfigured");
  rows[4] = row("Support", [], 1);
  const both = B.lineup(rows);
  assert.equal(both.status, "shortage");
  assert.deepEqual(both.missing, ["Top"]);
  assert.deepEqual(both.shortage, { roles: ["Support"], candidates: [] });
});
test("Distinct allocation and shortage witnesses agree with exhaustive enumeration on 512 overlapping pools", () => {
  const ids = ["Rell", "Maokai", "Sejuani"];
  for (let pattern = 0; pattern < 512; pattern++) {
    const rows = ["Top", "Jungle", "Support"].map((role, i) => ({
      role,
      total: 3,
      remaining: ids.filter((_, j) => pattern & (1 << (3 * i + j))),
    }));
    rows.push(
      { role: "Bot", total: 1, remaining: ["Varus"] },
      { role: "Mid", total: 1, remaining: ["Ahri"] },
    );
    function search(i, taken) {
      if (i === rows.length) return taken.length;
      const options = rows[i].remaining.filter((id) => !taken.includes(id));
      return Math.max(
        search(i + 1, taken),
        ...options.map((id) => search(i + 1, [...taken, id])),
      );
    }
    const actual = B.lineup(rows);
    assert.equal(actual.matched, search(0, []));
    assert.equal(
      new Set(Object.values(actual.assignment)).size,
      actual.matched,
    );
    for (const [role, id] of Object.entries(actual.assignment))
      assert.ok(rows.find((r) => r.role === role).remaining.includes(id));
    if (actual.matched < 5) {
      const w = actual.shortage;
      assert.deepEqual(
        new Set(w.candidates),
        new Set(
          rows
            .filter((r) => w.roles.includes(r.role))
            .flatMap((r) => r.remaining),
        ),
      );
      assert.ok(w.candidates.length < w.roles.length);
    } else assert.equal(actual.status, "feasible");
  }
});
test("Missing legacy role fields default independently without mutating the source", () => {
  const db = fixture();
  db.pools = { Top: [], Jungle: ["Ivern"] };
  const before = structuredClone(db);
  const restored = B.restoreWorkspace(db, ids);
  assert.deepEqual(restored.missing, ["Mid", "Bot", "Support"]);
  assert.deepEqual(restored.db.pools, { ...B.defaults(), ...db.pools });
  assert.deepEqual(db, before);
  delete db.pools;
  assert.deepEqual(B.restoreWorkspace(db, ids).db.pools, B.defaults());
});
test("Damaged role data and required draft history cannot silently migrate", () => {
  for (const pools of [null, [], { Mid: null }, { Top: ["MissingChampion"] }])
    assert.throws(() => B.restoreWorkspace({ ...fixture(), pools }, ids));
  for (const key of [
    "watch",
    "bestOf",
    "branches",
    "active",
    "names",
    "sample",
  ]) {
    const db = fixture();
    delete db[key];
    assert.throws(() => B.restoreWorkspace(db, ids));
  }
});
test("Equal aggregate reserves hide the cost of spending a flex pick", () => {
  const db = fixture(),
    r = B.report(db, ids);
  for (const key of ["A", "B"])
    assert.equal(
      D.reserve(D.replay(5, db.branches[key], ids), db.watch).length,
      1,
    );
  for (const target of [3, 4, 5]) {
    const a = r.branches.A.openings[target],
      b = r.branches.B.openings[target];
    assert.equal(a.status, "projected");
    assert.equal(a.throughTurn, 10);
    assert.deepEqual(a.roles.find((p) => p.role === "Support").remaining, [
      "Braum",
      "Rell",
    ]);
    assert.deepEqual(b.roles.find((p) => p.role === "Support").remaining, [
      "Braum",
    ]);
    assert.deepEqual(
      r.differences[target].map((p) => [
        p.role,
        p.mainPressure,
        p.alternatePressure,
      ]),
      [
        ["Jungle", 75, 75],
        ["Support", 50, 75],
      ],
    );
    assert.deepEqual(b.roles.at(-1).spent.at(-1), {
      id: "Rell",
      game: 2,
      turn: 10,
      team: "A",
    });
  }
});
test("Openings exclude current-game picks and ordinary bans; earlier projections don't read future games", () => {
  const s = D.start(5),
    pools = B.defaults();
  for (const winner of ["A", "B", "A", "B"]) {
    fill(s);
    D.apply(s, { type: "result", team: winner }, ids);
  }
  const game3 = s.games[2],
    p = game3.moves.find((m) => m.kind === "pick").id;
  const ban = s.games[0].moves[0].id;
  pools.Jungle = [p, ban, ban];
  pools.Top = [];
  const g3 = B.opening(s, 3, pools),
    g4 = B.opening(s, 4, pools),
    g5 = B.opening(s, 5, pools);
  assert.deepEqual(g3.roles[1].remaining, [p, ban]);
  assert.equal(g3.roles[1].total, 2);
  assert.equal(g3.roles[0].pressure, null);
  assert.equal(g4.roles[1].pressure, 50);
  assert.equal(g5.roles[1].pressure, 50);
  assert.deepEqual(
    [g3, g4, g5].map((o) => o.status),
    ["recorded", "recorded", "recorded"],
  );
});
test("Clinched games remain unplayed and Bo3 cannot forecast game four", () => {
  const s = D.start(3);
  for (let i = 0; i < 2; i++) {
    fill(s);
    D.apply(s, { type: "result", team: "B" }, ids);
  }
  assert.deepEqual(B.opening(s, 3, B.defaults()).roles, []);
  assert.equal(B.opening(s, 3, B.defaults()).status, "unplayed");
  assert.throws(() => B.opening(s, 4, B.defaults()));
});
test("Timing delta survives identical eventual remaining pools", () => {
  const a = {
    status: "recorded",
    roles: [
      {
        role: "Mid",
        pressure: 50,
        remaining: ["Ahri"],
        spent: [{ id: "Azir", game: 1 }],
      },
    ],
  };
  const b = structuredClone(a);
  b.roles[0].spent[0].game = 2;
  assert.deepEqual(B.delta(a, b)[0].timing, [
    { id: "Azir", mainGame: 1, alternateGame: 2 },
  ]);
});
test("Portable replay preserves Unicode names, both logs, custom flex pools and the review cursor", () => {
  const db = fixture();
  db.pools.Top = [];
  db.pools.Mid = ["Ivern", "Rell"];
  const hash = B.pack(db, [5, 1, 6]);
  assert.match(hash, /^#cf1=[A-Za-z0-9_-]+$/);
  assert.deepEqual(B.unpack(hash, ids), { db, cursor: [5, 1, 6] });
  const empty = fixture();
  empty.active = "A";
  empty.branches = { A: [], B: null };
  assert.deepEqual(B.unpack(B.pack(empty, [3, 1, 0]), ids).db, empty);
});
test("Illegal picks, unknown versions, broken encodings and impossible cursors are rejected", () => {
  const db = fixture();
  db.branches.B.push({ type: "move", id: "Vi" });
  assert.throws(() => B.unpack(B.pack(db, [3, 2, 10]), ids));
  assert.throws(() => B.unpack(B.pack(fixture(), [5, 1, 21]), ids));
  assert.throws(() => B.unpack("#cf1=!", ids));
  assert.throws(() => B.unpack("#cf2=aaaa", ids));
  const bad = fixture();
  bad.pools.Top = ["ghost"];
  assert.throws(() => B.unpack(B.pack(bad, [3, 2, 0]), ids));
});
test("Handoff exports cover the selected opening, team attribution, alternatives and both lines", () => {
  const db = fixture();
  db.names.A = "<staff>_[X]";
  const r = B.report(db, ids, 5),
    md = B.markdown(r, (id) => id);
  assert.equal(r.focusGame, 5);
  assert.equal(r.branches.B.games.length, 2);
  assert.match(md, /Staff handoff · G5 opening/);
  assert.match(md, /Support alternatives · Main only: Rell/);
  assert(!md.includes("<staff>"));
  assert(md.includes("&lt;staff&gt;"));
  assert.match(md, /G2 T10/);
});
function judgeOpening() {
  const hash = require("node:fs")
    .readFileSync(
      require("node:path").join(
        __dirname,
        "../evidence/record-series/judge-g3-t7.txt",
      ),
      "utf8",
    )
    .trim()
    .split("index.html")[1];
  const { db } = B.unpack(hash, ids);
  return {
    db,
    state: D.checkpoint(D.replay(3, db.branches.A, ids), 3, 6),
  };
}
test("Pressure scan finds the pick that empties Support at G3 T7 and leaves the board alone", () => {
  const { db, state } = judgeOpening();
  const original = structuredClone(state);
  const rows = B.scan(state, ids, db.pools);
  assert.deepEqual(state, original);
  assert.equal(rows[0].id, "Rell");
  assert.deepEqual(
    rows[0].roles.find((r) => r.role === "Support"),
    { role: "Support", before: 1, left: [] },
  );
  assert.ok(rows.every((row) => row.lineup === null));
  assert.ok(
    rows
      .find((row) => row.id === "Maokai")
      .roles.every((r) => r.role !== "Support"),
  );
});
test("Pressure scan agrees with playing each option on the practice board", () => {
  const state = D.replay(5, D.sample(), ids),
    pools = B.defaults();
  const rows = B.scan(state, ids, pools);
  const legal = new Set(
    B.roles.flatMap((r) => B.legalRoleIds(pools[r], D.availability(state, []))),
  );
  assert.deepEqual(new Set(rows.map((r) => r.id)), legal);
  for (const row of rows) {
    const after = B.previewMove(state, row.id, ids, pools);
    for (const r of row.roles)
      assert.deepEqual(r.left, B.legalRoleIds(pools[r.role], after.availability));
    assert.equal(row.lineup.after, after.nextOpening.lineup.matched);
  }
});
test("Bans in a scan never change the next opening; a closed draft has nothing to scan", () => {
  const opening = D.start(3);
  for (const row of B.scan(opening, ids, B.defaults())) {
    assert.equal(row.kind, "ban");
    assert.equal(row.lineup.after, row.lineup.before);
  }
  const { db } = judgeOpening();
  const full = D.replay(3, db.branches.A.slice(0, 21), ids);
  assert.equal(D.turn(full), null);
  assert.deepEqual(B.scan(full, ids, db.pools), []);
});
