"use strict";
// Validate on a replayed copy; callers commit only after the coach approves the preview.
function readDraftRecord(
  text,
  roster,
  bestOf,
  { history = [], blue = "A" } = {},
) {
  const engine = typeof module === "undefined" ? Draft : require("./engine.js");
  const reject = (message) => {
    throw Error(message);
  };
  if (text.length > 64000)
    reject("Paste the header and just one game's 20 rows.");
  if (!["A", "B"].includes(blue))
    reject("Choose which series team is on Blue.");
  const lines = text
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  const columns = lines.shift().split("\t");
  const required = [
    "user_id:token",
    "item_id:token",
    "label:float",
    "patch:float",
    "team_result:float",
    "match_id:token",
    "timestamp:float",
    "action_type:token",
    "hero_action:token",
    "draft_format:token",
    "first_team:float",
    "series_id:token",
    "game_number:float",
  ];
  const absent = required.filter((name) => !columns.includes(name));
  if (absent.length)
    reject(
      "Missing .inter header fields: " +
        absent.join(", ") +
        ". Keep the tab-separated header.",
    );
  if (new Set(columns).size !== columns.length)
    reject("A header column appears twice.");
  const bySlot = new Map(),
    champions = new Map(roster.map((c) => [c.key, c])),
    ids = new Set(roster.map((c) => c.id));
  let metadata = null;
  const state = engine.replay(bestOf, history, ids),
    gameNumber = state.games.length;
  const previous = history
    .filter((e) => e.type === "result")
    .map((e) => e.source);
  if (state.complete) reject("The series has already ended.");
  if (history.length && history.at(-1).type !== "result")
    reject(
      "The active line has draft decisions or side settings in the next game. Return to its empty opening to append.",
    );
  if (previous.some((s) => !s))
    reject(
      "Missing source history. Import the original Game 1 file and each intervening record first.",
    );
  const locks = engine.locks(state);
  function integer(value) {
    return /^(0|[1-9]\d*)(?:\.0+)?$/.test(value) ? Number(value) : NaN;
  }
  for (const [i, line] of lines.entries()) {
    const cells = line.split("\t"),
      row = i + 2;
    const error = (message) => reject("Row " + row + " · " + message);
    if (cells.length !== columns.length)
      error("Column count differs from the header.");
    const get = (name) => cells[columns.indexOf(name)].trim();
    const slot = integer(get("timestamp:float"));
    if (!Number.isInteger(slot) || slot > 19) error("Draft slot must be 0–19.");
    const turnError = (message) =>
      error("T" + (slot + 1) + " (slot " + slot + "): " + message);
    if (bySlot.has(slot))
      turnError("Duplicate slot, also on row " + bySlot.get(slot).row + ".");
    if (get("draft_format:token") !== "td20_10.1")
      turnError("Expected tournament format td20_10.1.");
    if (integer(get("game_number:float")) !== gameNumber)
      turnError(
        gameNumber === 1
          ? "Only Game 1 can start a series without earlier pick history."
          : "Expected the next game, G" + gameNumber + ".",
      );
    const match = get("match_id:token"),
      series = get("series_id:token"),
      patch = get("patch:float");
    if (
      !match ||
      !series ||
      [series, match].some(
        (s) => s.length > 128 || /[\x00-\x1f\x7f]/.test(s),
      ) ||
      !/^\d{1,10}(?:\.0+)?$/.test(patch) ||
      !Number.isSafeInteger(integer(patch)) ||
      integer(patch) <= 0
    )
      turnError("Missing match, series or source patch.");
    if (previous.some((s) => s.series !== series))
      turnError(
        "Different source series. Expected " + previous[0].series + ".",
      );
    if (previous.some((s) => s.match === match))
      turnError("That source match is already in the series.");
    if (previous.some((s) => s.patch !== patch))
      turnError(
        "Source patches differ. This importer cannot verify compatibility.",
      );
    const user = get("user_id:token"),
      team =
        user === match + "_0"
          ? blue
          : user === match + "_1"
            ? engine.other(blue)
            : null;
    const first = integer(get("first_team:float")),
      won = integer(get("team_result:float"));
    if (!team || ![0, 1].includes(first) || ![0, 1].includes(won))
      turnError("Invalid blue/red side, first team or game result.");
    const current = {
      match,
      series,
      patch,
      first: first ? team : engine.other(team),
      winner: won ? team : engine.other(team),
    };
    if (
      metadata &&
      Object.keys(current).some((k) => current[k] !== metadata[k])
    )
      turnError(
        "Match, series, patch, first team or winner conflicts with another row.",
      );
    metadata = current;
    const key = get("item_id:token"),
      champ = champions.get(key),
      kind = get("action_type:token");
    if (!champ)
      turnError("Unknown Riot champion ID " + key + " in the pinned roster.");
    if (
      !["ban", "pick"].includes(kind) ||
      integer(get("label:float")) !== Number(kind === "pick") ||
      get("hero_action:token") !== "champion_" + key + "_" + kind
    )
      turnError("Champion or action fields disagree.");
    bySlot.set(slot, { row, id: champ.id, team, kind });
  }
  const events = [];
  const add = (e) => {
    engine.apply(state, e, ids);
    events.push(e);
  };
  for (let slot = 0; slot < 20; slot++) {
    const move = bySlot.get(slot);
    if (!move)
      reject(
        "Missing T" +
          (slot + 1) +
          " (slot " +
          slot +
          "). Expected one explicit row for every slot 0–19.",
      );
    if (slot === 0) add({ type: "setup", blue, first: metadata.first });
    const turn = engine.turn(state),
      where =
        "Row " + move.row + " · T" + (slot + 1) + " (slot " + slot + "): ";
    if (turn.team !== move.team || turn.kind !== move.kind)
      reject(
        where +
          "Expected " +
          (turn.team === blue ? "Blue" : "Red") +
          " " +
          turn.kind +
          ".",
      );
    try {
      add({ type: "move", id: move.id });
    } catch (error) {
      const lock = locks.find((l) => l.id === move.id);
      if (lock)
        reject(
          where +
            move.id +
            " is Fearless-locked by Team " +
            lock.team +
            "'s G" +
            lock.game +
            " pick.",
        );
      reject(where + move.id + " — " + error.message);
    }
  }
  const { series, match, patch } = metadata;
  add({
    type: "result",
    team: metadata.winner,
    source: { series, match, patch },
  });
  return {
    ...metadata,
    blue,
    gameNumber,
    locks,
    score: state.score,
    complete: state.complete,
    events,
    moves: state.games[gameNumber - 1].moves,
  };
}
if (typeof module !== "undefined") module.exports = readDraftRecord;
