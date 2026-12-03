"use strict";
const TrialHandoff = (() => {
  const brief = typeof module === "undefined" ? Brief : require("./brief.js");
  const draft = typeof module === "undefined" ? Draft : require("./engine.js");
  const schema = "counterfold.candidate-handoff/1";
  const limit = 1024 * 1024;
  function fail(message) {
    throw Error(message);
  }
  function position(base, names) {
    const step = draft.turn(base);
    if (!step) fail("The recorded draft has no open turn for two candidates.");
    return {
      game: base.games.length,
      turn: draft.current(base).moves.length + 1,
      team: step.team,
      teamName: names[step.team],
      action: step.kind,
    };
  }
  // Detect damaged transport. The tuple order is fixed independently of JSON key order.
  function checksum(h) {
    const p = h.position;
    const parts = [
      h.hypothetical,
      h.baseReplay,
      h.originLine,
      p.game,
      p.turn,
      p.team,
      p.teamName,
      p.action,
      h.candidates,
      h.inspectRole,
      h.preferred,
      h.coachReason,
    ];
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(JSON.stringify(parts)))
      hash = Math.imul(hash ^ byte, 0x01000193);
    return (hash >>> 0).toString(16).padStart(8, "0");
  }
  function issue(db, ids, candidates, role, preferred, reason) {
    const events = db.branches[db.active],
      base = draft.replay(db.bestOf, events, ids);
    const anchor = position(base, db.names);
    const parent = { ...db, active: "A", branches: { A: events, B: null } };
    const h = {
      schema,
      hypothetical: true,
      originLine: db.active,
      position: anchor,
      candidates: [...candidates],
      inspectRole: role,
      preferred,
      coachReason: reason.trim(),
      baseReplay: brief.pack(parent, [3, anchor.game, anchor.turn - 1]),
    };
    h.checksum = checksum(h);
    verify(h, ids);
    return h;
  }
  function verify(h, ids) {
    if (h.schema !== schema)
      fail(
        "Unsupported candidate handoff version. Ask for a fresh export from a compatible board.",
      );
    if (
      h.hypothetical !== true ||
      !["A", "B"].includes(h.originLine) ||
      !h.position ||
      typeof h.baseReplay !== "string" ||
      !Array.isArray(h.candidates) ||
      h.candidates.length !== 2 ||
      !brief.roles.includes(h.inspectRole) ||
      typeof h.coachReason !== "string" ||
      h.coachReason.length > 320 ||
      !(h.preferred === null || h.candidates.includes(h.preferred))
    )
      fail(
        "Incomplete candidate handoff. Ask the sender to export both trials again.",
      );
    if (h.checksum !== checksum(h))
      fail(
        "The handoff checksum differs. Ask for a fresh copy of the original file.",
      );
    let imported;
    try {
      imported = brief.unpack(h.baseReplay, ids);
    } catch {
      fail("The base replay is incomplete or uses an unsupported roster.");
    }
    const { db, cursor } = imported;
    if (db.active !== "A" || db.branches.B !== null)
      fail("The base replay must contain only the sender’s active line.");
    const base = draft.replay(db.bestOf, db.branches.A, ids),
      actual = position(base, db.names);
    if (
      Object.entries(actual).some(([k, v]) => h.position[k] !== v) ||
      cursor[1] !== actual.game ||
      cursor[2] !== actual.turn - 1
    )
      fail("The stated turn or team disagrees with the base replay.");
    if (
      h.candidates[0] === h.candidates[1] ||
      !h.candidates.every((id) => ids.has(id))
    )
      fail("Two different roster champions are required.");
    const previews = h.candidates.map((id) => {
      try {
        return brief.previewMove(base, id, ids, db.pools);
      } catch (err) {
        fail(
          "Illegal hypothetical " +
            id +
            " at G" +
            actual.game +
            " T" +
            actual.turn +
            ": " +
            err.message,
        );
      }
    });
    return { type: "hypothesis", h, db, previews };
  }
  function read(text, ids) {
    if (typeof text !== "string" || text.length > limit)
      fail("This file exceeds the 1 MiB handoff limit.");
    text = text.trim();
    if (/^# Counterfold · Between-game brief(?:\r?\n|$)/.test(text)){
      if(!/^### G1 · /m.test(text))fail("Earlier Markdown brief is missing its first game.");
      return { type: "legacy", text };
    }
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      fail(
        "Incomplete JSON or unrecognized Markdown.",
      );
    }
    if (!value || typeof value !== "object" || Array.isArray(value))
      fail("This is not a Counterfold handoff file.");
    if (
      value.schema === "counterfold.series-brief/1" &&
      value.teams &&
      value.branches?.A?.games
    )
      return { type: "legacy", text };
    return verify(value, ids);
  }
  return { issue, read, limit };
})();
if (typeof module !== "undefined") module.exports = TrialHandoff;
