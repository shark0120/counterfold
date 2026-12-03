const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../engine");
const roster = require("../assets/roster");
const ids = new Set(roster.map((c) => c.id));
const move = (s, id) => D.apply(s, { type: "move", id }, ids);
const win = (s, team) => D.apply(s, { type: "result", team }, ids);
const sample = () => D.replay(5, D.sample(), ids);
function finishDraft(s) {
  const denied = new Set(
    [...D.locks(s), ...D.current(s).moves].map((m) => m.id),
  );
  for (const id of ids) {
    if (!D.turn(s)) break;
    if (!denied.has(id)) move(s, id);
  }
}
test("At a shared turn a standard ban costs one option today and zero future picks", () => {
  const s = sample(),
    watch = ["Vi", "Sejuani", "Maokai", "Rell"];
  for (const id of ["Ivern", "Sona", "Ezreal", "Maokai", "Rell"]) move(s, id);
  const before = JSON.stringify(s);
  const cut = D.checkpoint(s, 2, 13),
    pool = D.availability(cut, watch);
  assert.deepEqual(pool.now, ["Rell"]);
  assert.deepEqual(pool.retained, ["Maokai", "Rell"]);
  assert.deepEqual(pool.reasons.get("Maokai"), {
    id: "Maokai",
    kind: "ban",
    team: "B",
    game: 2,
    turn: 13,
  });
  assert.equal(pool.reasons.get("Vi").game, 1);
  assert.deepEqual(D.availability(s, watch).now, []);
  assert.deepEqual(D.availability(D.checkpoint(s, 2, 12), watch).now, [
    "Maokai",
    "Rell",
  ]);
  assert.equal(JSON.stringify(s), before);
  assert.throws(() => D.checkpoint(s, 2, 15), /Unrecorded/);
});
test("Game transitions expire a standard ban, keep the precise pick cause, and close a decider", () => {
  const s = D.start(5);
  for (const winner of ["A", "B", "A", "B"]) {
    finishDraft(s);
    win(s, winner);
  }
  const g1 = s.games[0],
    priorPick = g1.moves.find((m) => m.kind === "pick").id;
  const ban = g1.moves[0].id;
  const pool = D.availability(s, [ban, priorPick]);
  assert.deepEqual(pool.now, [ban]);
  assert.deepEqual(pool.retained, [ban]);
  assert.equal(pool.reasons.get(priorPick).game, 1);
  assert.equal(pool.nextPossible, false);
  finishDraft(s);
  win(s, "A");
  assert.equal(D.availability(s, [ban]).draftOpen, false);
  const revisit = D.checkpoint(s, 3, 0);
  assert.deepEqual(revisit.score, { A: 1, B: 1 });
  assert.equal(D.locks(revisit).length, 20);
  assert.equal(D.availability(revisit, [ban]).nextPossible, true);
});
test("Tournament snake includes all 20 ordered turns even with red first", () => {
  const s = D.start(3);
  D.apply(s, { type: "setup", blue: "A", first: "B" }, ids);
  finishDraft(s);
  const m = D.current(s).moves;
  assert.deepEqual(
    m.map((m) => m.team).join(""),
    "BABABA" + "BAABBA" + "ABAB" + "ABBA",
  );
  assert.deepEqual(m.map((m) => m.kind[0]).join(""), "bbbbbbppppppbbbbpppp");
  for (const t of ["A", "B"])
    for (const kind of ["pick", "ban"])
      assert.equal(m.filter((x) => x.team === t && x.kind === kind).length, 5);
});
test("First Selection permits all four side and pick-order combinations", () => {
  for (const blue of ["A", "B"])
    for (const first of ["A", "B"]) {
      const s = D.start(5);
      D.apply(s, { type: "setup", blue, first }, ids);
      assert.equal(D.current(s).blue, blue);
      assert.equal(D.turn(s).team, first);
      move(s, "Vi");
      assert.throws(
        () => D.apply(s, { type: "setup", blue, first }, ids),
        /before/,
      );
    }
});
test("Cross-team locks forbid historical picks on both ban and pick turns", () => {
  const events = D.sample().slice(0, 21);
  const s = D.replay(5, events, ids);
  assert.equal(D.locks(s).length, 10);
  for (const id of ["Vi", "Xayah"])
    assert.throws(() => move(s, id), /Fearless/);
  for (const e of D.sample().slice(21, 27)) D.apply(s, e, ids);
  for (const id of ["Vi", "Xayah"])
    assert.throws(() => move(s, id), /Fearless/);
  move(s, "Ashe");
  assert.equal(D.turn(s).team, "B");
  assert.throws(() => move(s, "Vi"), /Fearless/);
});
test("Standard bans clear each game and are legal picks in the next", () => {
  const s = sample();
  move(s, "Kalista");
  assert.equal(D.current(s).moves.at(-1).kind, "pick");
  assert(!D.locks(s).some((m) => m.id === "Aurora"));
});
test("Illegal actions cannot change score, moves or history", () => {
  const s = sample(),
    initial = JSON.stringify(s);
  for (const id of ["Aurora", "Ashe", "not-a-champion"])
    assert.throws(() => move(s, id));
  assert.throws(() => win(s, "A"));
  assert.equal(JSON.stringify(s), initial);
});
test("A Bo5 at 2–2 has forty shared locks, plus ten standard bans in G5", () => {
  const s = D.start(5);
  for (const team of ["A", "B", "B", "A"]) {
    finishDraft(s);
    win(s, team);
  }
  const locks = new Set(D.locks(s).map((m) => m.id));
  assert.equal(locks.size, 40);
  assert.equal(s.games.length, 5);
  finishDraft(s);
  for (const m of D.current(s).moves.filter((m) => m.kind === "ban"))
    locks.add(m.id);
  assert.equal(locks.size, 50);
  win(s, "A");
  assert(s.complete);
  assert.equal(s.score.A, 3);
  assert.throws(() => move(s, "Zyra"), /winner/);
});
test("Best of three and five stop on a sweep", () => {
  for (const [length, count] of [
    [3, 2],
    [5, 3],
  ]) {
    const s = D.start(length);
    for (let i = 0; i < count; i++) {
      finishDraft(s);
      win(s, "B");
    }
    assert(s.complete);
    assert.equal(s.games.length, count);
    assert.throws(() => win(s, "B"));
  }
});
test("Undo across a result restores the editable completed draft", () => {
  const log = D.sample().slice(0, 21);
  const game2 = D.replay(5, log, ids);
  assert.equal(game2.score.A, 1);
  log.pop();
  const back = D.replay(5, log, ids);
  assert.equal(back.games.length, 1);
  assert.equal(back.score.A, 0);
  assert.equal(D.current(back).moves.length, 20);
  assert.equal(D.locks(back).length, 0);
  log.pop();
  assert.equal(D.turn(D.replay(5, log, ids)).kind, "pick");
});
test("Branches expose the first changed turn and the cost to a comfort pool", () => {
  const a = sample(),
    b = sample(),
    watch = ["Vi", "Sejuani", "Maokai", "Rell"];
  assert.deepEqual(D.compare(a, b), []);
  move(a, "Maokai");
  move(b, "Ivern");
  const [diff] = D.compare(a, b);
  assert.equal(diff.game, 2);
  assert.equal(diff.index, 10);
  assert.deepEqual([diff.a.id, diff.b.id], ["Maokai", "Ivern"]);
  assert.deepEqual(D.reserve(a, watch), ["Rell"]);
  assert.deepEqual(D.reserve(b, watch), ["Maokai", "Rell"]);
});
test("Side and winner changes are reported even when champion names agree", () => {
  const a = D.start(3),
    b = D.start(3);
  D.apply(b, { type: "setup", blue: "B", first: "A" }, ids);
  finishDraft(a);
  finishDraft(b);
  win(a, "A");
  win(b, "B");
  assert.deepEqual(
    D.compare(a, b).map((d) => d.field),
    ["setup", "result"],
  );
});
test("Pinned catalog has a portrait for every unique champion", () => {
  const fs = require("node:fs"),
    path = require("node:path");
  assert.equal(roster.length, 173);
  assert.equal(ids.size, roster.length);
  for (const id of ids)
    assert(
      fs.statSync(path.join(__dirname, "../assets/champions", id + ".png"))
        .size > 100,
    );
});
