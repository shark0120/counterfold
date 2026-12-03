/* The action sequence is expressed relative to the first drafting team. */
const Draft = (() => {
  const turns = [];
  function phase(kind, sequence, round) {
    for (const seat of sequence)
      turns.push({ kind, first: seat === "1", round });
  }
  phase("ban", "121212", 1);
  phase("pick", "122112", 1);
  phase("ban", "2121", 2);
  phase("pick", "2112", 2);
  const other = (team) => (team === "A" ? "B" : "A");
  const isTeam = (team) => team === "A" || team === "B";
  const blankGame = () => ({ first: "A", blue: "A", moves: [], winner: null });
  function start(bestOf) {
    if (![3, 5].includes(bestOf))
      throw Error("Choose a best of three or five.");
    return {
      bestOf,
      games: [blankGame()],
      score: { A: 0, B: 0 },
      complete: false,
    };
  }
  const current = (state) => state.games.at(-1);
  function turn(state) {
    const game = current(state);
    const step = turns[game.moves.length];
    if (!step || state.complete) return null;
    return { ...step, team: step.first ? game.first : other(game.first) };
  }
  function locks(state) {
    return state.games
      .slice(0, -1)
      .flatMap((game, index) =>
        game.moves
          .filter((move) => move.kind === "pick")
          .map((move) => ({ ...move, game: index + 1 })),
      );
  }
  function apply(state, event, roster) {
    if (state.complete) throw Error("The series has a winner.");
    const game = current(state);
    if (event.type === "setup") {
      if (game.moves.length || !isTeam(event.blue) || !isTeam(event.first))
        throw Error("Set sides before the opening ban.");
      game.blue = event.blue;
      game.first = event.first;
    } else if (event.type === "move") {
      const step = turn(state);
      if (!step) throw Error("Both lineups are complete.");
      if (!roster.has(event.id)) throw Error("Unknown champion.");
      if (locks(state).some((move) => move.id === event.id))
        throw Error("Fearless lock from an earlier game.");
      if (game.moves.some((move) => move.id === event.id))
        throw Error("Already used in this draft.");
      game.moves.push({ id: event.id, kind: step.kind, team: step.team });
    } else if (event.type === "result") {
      if (game.moves.length !== turns.length || !isTeam(event.team))
        throw Error("Complete the draft and select its winner.");
      game.winner = event.team;
      if (event.source) game.source = { ...event.source };
      state.score[event.team]++;
      state.complete = state.score[event.team] > state.bestOf / 2;
      if (!state.complete) state.games.push(blankGame());
    } else throw Error("Unknown action.");
    return state;
  }
  function replay(bestOf, events, roster) {
    return events.reduce((s, e) => apply(s, e, roster), start(bestOf));
  }
  function spent(state) {
    return new Set(
      state.games.flatMap((g) =>
        g.moves.filter((m) => m.kind === "pick").map((m) => m.id),
      ),
    );
  }
  function reserve(state, watch) {
    const used = spent(state);
    return watch.filter((id) => !used.has(id));
  }
  // View the draft immediately after a turn and before the game's result.
  function checkpoint(state, gameNumber, count) {
    const game = state.games[gameNumber - 1];
    if (
      !Number.isInteger(gameNumber) ||
      !game ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > game.moves.length
    )
      throw Error("Unrecorded checkpoint.");
    const prior = state.games.slice(0, gameNumber - 1);
    const score = { A: 0, B: 0 };
    for (const finished of prior) score[finished.winner]++;
    return {
      bestOf: state.bestOf,
      complete: false,
      score,
      games: [
        ...prior,
        { ...game, moves: game.moves.slice(0, count), winner: null },
      ],
    };
  }
  function availability(state, watch) {
    const game = current(state),
      gameNumber = state.games.length;
    const reasons = new Map();
    state.games.forEach((g, index) => {
      g.moves.forEach((m, turnIndex) => {
        if (m.kind === "pick" || index === gameNumber - 1)
          reasons.set(m.id, { ...m, game: index + 1, turn: turnIndex + 1 });
      });
    });
    const draftOpen = !state.complete && game.moves.length < turns.length;
    const nextPossible = !state.complete && gameNumber < state.bestOf;
    return {
      reasons,
      draftOpen,
      nextPossible,
      now: draftOpen ? watch.filter((id) => !reasons.has(id)) : [],
      retained: watch.filter((id) => reasons.get(id)?.kind !== "pick"),
    };
  }
  function compare(left, right) {
    const diffs = [];
    const key = (move) => move && move.kind + move.team + move.id;
    for (let n = 0; n < Math.max(left.games.length, right.games.length); n++) {
      const a = left.games[n],
        b = right.games[n];
      if (a?.first !== b?.first || a?.blue !== b?.blue)
        diffs.push({ game: n + 1, field: "setup", a, b });
      for (
        let i = 0;
        i < Math.max(a?.moves.length || 0, b?.moves.length || 0);
        i++
      ) {
        const x = a?.moves[i],
          y = b?.moves[i];
        if (key(x) !== key(y))
          diffs.push({ game: n + 1, field: "turn", index: i + 1, a: x, b: y });
      }
      if (a?.winner !== b?.winner && (a?.winner || b?.winner))
        diffs.push({
          game: n + 1,
          field: "result",
          a: a?.winner,
          b: b?.winner,
        });
    }
    return diffs;
  }
  function sample() {
    const moves = (ids) => ids.split(" ").map((id) => ({ type: "move", id }));
    return [
      ...moves(
        "Aurora Yone Kalista Skarner Rumble Renata Vi Xayah Rakan Orianna Kaisa JarvanIV Jayce Poppy Camille Azir Ahri Ornn Nautilus Gnar",
      ),
      { type: "result", team: "A" },
      ...moves("Aurora Yone Skarner Leona Poppy Tristana Ashe Varus Sejuani"),
    ];
  }
  return {
    turns,
    other,
    current,
    turn,
    locks,
    apply,
    start,
    replay,
    reserve,
    checkpoint,
    availability,
    compare,
    sample,
  };
})();
if (typeof module !== "undefined") module.exports = Draft;
