"use strict";
const Brief = (() => {
  const engine = typeof module === "undefined" ? Draft : require("./engine.js");
  const roles = ["Top", "Jungle", "Mid", "Bot", "Support"];
  const lines = ["A", "B"];
  const lineName = (key) => (key === "A" ? "Main line" : "Alternate");
  const targets = (bestOf) => (bestOf === 5 ? [3, 4, 5] : [3]);
  function defaults() {
    return {
      Top: ["Ornn", "Gnar", "Renekton", "Jax"],
      Jungle: ["Vi", "Sejuani", "Maokai", "Rell"],
      Mid: ["Orianna", "Ahri", "Syndra", "Azir"],
      Bot: ["Ashe", "Kaisa", "Varus", "Xayah"],
      Support: ["Rakan", "Nautilus", "Braum", "Rell"],
    };
  }
  function lineup(rows) {
    const configured = rows.filter((row) => row.total > 0);
    const missing = rows.filter((row) => !row.total).map((row) => row.role);
    // A flex pick can move to another role if its current role has an alternative.
    const owner = new Map();
    function place(row, seen) {
      for (const id of row.remaining) {
        if (seen.has(id)) continue;
        seen.add(id);
        if (!owner.has(id) || place(owner.get(id), seen)) {
          owner.set(id, row);
          return true;
        }
      }
      return false;
    }
    for (const row of configured) place(row, new Set());
    const assignment = Object.fromEntries(
      [...owner].map(([id, row]) => [row.role, id]),
    );
    let shortage = null;
    if (owner.size < configured.length) {
      // At five positions there are at most 31 subsets. Show a smallest verifiable conflict.
      for (let mask = 1; mask < 1 << configured.length; mask++) {
        const subset = configured.filter((_, i) => mask & (1 << i));
        if (shortage && shortage.roles.length <= subset.length) continue;
        const candidates = [...new Set(subset.flatMap((row) => row.remaining))];
        if (candidates.length < subset.length)
          shortage = { roles: subset.map((row) => row.role), candidates };
      }
    }
    return {
      status: shortage
        ? "shortage"
        : missing.length
          ? "unconfigured"
          : "feasible",
      matched: owner.size,
      missing,
      assignment,
      shortage,
    };
  }
  function lineupText(result, nameOf) {
    const details = [];
    if (result.shortage) {
      const { roles, candidates } = result.shortage;
      details.push(
        roles.join(" + ") +
          (roles.length === 1
            ? " needs 1, has "
            : " need " + roles.length + ", have ") +
          candidates.length +
          (candidates.length
            ? " (" + candidates.map(nameOf).join(", ") + ")."
            : "."),
      );
    }
    if (result.missing.length)
      details.push("Set pools for " + result.missing.join(", ") + ".");
    if (result.status === "feasible")
      details.push(
        roles
          .map((role) => role + " · " + nameOf(result.assignment[role]))
          .join(" / "),
      );
    const title = {
      feasible: "Feasible",
      shortage: "Shortage",
      unconfigured: "Pool setup incomplete",
    }[result.status];
    return {
      title:
        title +
        " · " +
        result.matched +
        "/5" +
        (result.missing.length
          ? " covered by configured pools"
          : " assignable"),
      details,
    };
  }
  function opening(state, target, pools) {
    if (!targets(state.bestOf).includes(target))
      throw Error("Game outside this format.");
    return openingAt(state, target, pools);
  }
  function openingAt(state, target, pools) {
    const n = state.games.length;
    const status =
      n >= target ? "recorded" : state.complete ? "unplayed" : "projected";
    const throughGame = Math.min(target - 1, n);
    const throughTurn = state.games[throughGame - 1].moves.length;
    if (status === "unplayed")
      return { status, throughGame, throughTurn, roles: [] };
    const picks = new Map();
    state.games.slice(0, target - 1).forEach((game, i) =>
      game.moves.forEach((move, j) => {
        if (move.kind === "pick")
          picks.set(move.id, {
            id: move.id,
            game: i + 1,
            turn: j + 1,
            team: move.team,
          });
      }),
    );
    const rows = roles.map((role) => {
      const pool = [...new Set(pools[role])];
      const spent = pool
        .filter((id) => picks.has(id))
        .map((id) => picks.get(id));
      return {
        role,
        total: pool.length,
        pressure: pool.length
          ? Math.round((100 * spent.length) / pool.length)
          : null,
        spent,
        remaining: pool.filter((id) => !picks.has(id)),
      };
    });
    return {
      status,
      throughGame,
      throughTurn,
      roles: rows,
      lineup: lineup(rows),
    };
  }
  function legalRoleIds(pool, availability) {
    return availability.draftOpen
      ? pool.filter((id) => !availability.reasons.has(id))
      : [];
  }
  function previewMove(state, id, roster, pools) {
    const copy = structuredClone(state);
    engine.apply(copy, { type: "move", id }, roster);
    const game = copy.games.length;
    return {
      availability: engine.availability(copy, []),
      nextOpening: game < copy.bestOf ? openingAt(copy, game + 1, pools) : null,
    };
  }
  // Try every configured champion that is legal now and report which role pools it shrinks.
  function scan(state, roster, pools) {
    const step = engine.turn(state);
    if (!step) return [];
    const legal = (s, role) =>
      legalRoleIds([...new Set(pools[role])], engine.availability(s, []));
    const before = Object.fromEntries(
      roles.map((role) => [role, legal(state, role)]),
    );
    const game = state.games.length;
    const nextNow =
      game < state.bestOf ? openingAt(state, game + 1, pools) : null;
    return [...new Set(roles.flatMap((role) => before[role]))]
      .map((id) => {
        const { nextOpening } = previewMove(state, id, roster, pools);
        return {
          id,
          kind: step.kind,
          roles: roles
            .filter((role) => before[role].includes(id))
            .map((role) => ({
              role,
              before: before[role].length,
              left: before[role].filter((other) => other !== id),
            })),
          // A ban expires, so only a pick can change the next opening.
          lineup: nextNow && {
            before: nextNow.lineup.matched,
            after: nextOpening.lineup.matched,
          },
        };
      })
      .sort((x, y) => {
        const emptied = (row) => row.roles.filter((r) => !r.left.length).length;
        const lost = (row) =>
          row.lineup ? row.lineup.before - row.lineup.after : 0;
        const least = (row) => Math.min(...row.roles.map((r) => r.left.length));
        return (
          emptied(y) - emptied(x) ||
          lost(y) - lost(x) ||
          least(x) - least(y) ||
          y.roles.length - x.roles.length ||
          (x.id < y.id ? -1 : 1)
        );
      });
  }
  function delta(a, b) {
    if (!a || !b || a.status === "unplayed" || b.status === "unplayed")
      return [];
    return a.roles.flatMap((x, i) => {
      const y = b.roles[i];
      const mainOnly = x.remaining.filter((id) => !y.remaining.includes(id));
      const alternateOnly = y.remaining.filter(
        (id) => !x.remaining.includes(id),
      );
      // Include timing changes when the same champion was spent in different games.
      const timing = x.spent.flatMap((p) => {
        const q = y.spent.find((m) => m.id === p.id);
        return q && p.game !== q.game
          ? [{ id: p.id, mainGame: p.game, alternateGame: q.game }]
          : [];
      });
      return mainOnly.length || alternateOnly.length || timing.length
        ? [
            {
              role: x.role,
              mainPressure: x.pressure,
              alternatePressure: y.pressure,
              mainOnly,
              alternateOnly,
              timing,
            },
          ]
        : [];
    });
  }
  function report(db, ids, focusGame = 3) {
    const branches = {};
    for (const key of lines) {
      if (!db.branches[key]) continue;
      const s = engine.replay(db.bestOf, db.branches[key], ids);
      branches[key] = {
        name: lineName(key),
        score: s.score,
        complete: s.complete,
        games: s.games,
        openings: Object.fromEntries(
          targets(db.bestOf).map((n) => [n, opening(s, n, db.pools)]),
        ),
      };
    }
    return {
      schema: "counterfold.series-brief/1",
      patch: "16.23.1",
      bestOf: db.bestOf,
      focusGame,
      teams: db.names,
      fixture: db.sample ? "Practice series" : "Custom series",
      activeLine: db.active,
      rolePools: db.pools,
      pressureDefinition:
        "Rounded percentage of a role pool picked by either team before the target game. Projected openings include recorded picks only.",
      branches,
      differences: Object.fromEntries(
        targets(db.bestOf).map((n) => [
          n,
          delta(branches.A.openings[n], branches.B?.openings[n]),
        ]),
      ),
    };
  }
  // Escape user text for plain Markdown, including embedded HTML and layout controls.
  const md = (value) =>
    String(value)
      .replace(/[\r\n\t]+/g, " ")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/[\\`*_{}\[\]()#+.!|~-]/g, "\\$&");
  function markdown(r, nameOf) {
    const names = (ids) => ids.map((id) => md(nameOf(id))).join(", ") || "None";
    const t = (k) => md(r.teams[k]);
    const out = [
      "# Counterfold · Between-game brief",
      "",
      `${t("A")} vs ${t("B")} · Best of ${r.bestOf} · Patch ${r.patch}`,
      "",
      r.pressureDefinition,
    ];
    out.push("", `## Staff handoff · G${r.focusGame} opening`);
    for (const b of Object.values(r.branches)) {
      const o = b.openings[r.focusGame];
      if (o.status === "unplayed") {
        out.push(`- ${b.name} · Series ended before this game.`);
        continue;
      }
      const high = Math.max(...o.roles.map((p) => p.pressure ?? -1));
      const most = o.roles.filter((p) => p.pressure === high);
      const allocation = lineupText(o.lineup, (id) => md(nameOf(id)));
      out.push(
        `- ${b.name} · ${o.status} through G${o.throughGame} T${o.throughTurn} · ${most.map((p) => p.role + " " + p.pressure + "% (left: " + names(p.remaining) + ")").join("; ") || "No configured pools"}.`,
        `  - One-team opening lineup: ${allocation.title}. ${allocation.details.join(" ")}`,
      );
    }
    for (const d of r.differences[r.focusGame])
      out.push(
        `- ${d.role} alternatives · Main only: ${names(d.mainOnly)}. Alternate only: ${names(d.alternateOnly)}. Pressure: Main ${d.mainPressure}%, Alternate ${d.alternatePressure}%.`,
      );
    for (const b of Object.values(r.branches)) {
      out.push("", `## ${b.name} · ${b.score.A}–${b.score.B}`);
      b.games.forEach((g, i) => {
        out.push(
          "",
          `### G${i + 1} · ${g.winner ? t(g.winner) + " won" : "Result pending"}`,
          `Blue side: ${t(g.blue)} · First drafting team: ${t(g.first)}`,
        );
        if (g.source)
          out.push(
            `Source series ${md(g.source.series)} · match ${md(g.source.match)} · patch ${md(g.source.patch)}.`,
          );
        for (const side of lines) {
          const moves = g.moves.filter((m) => m.team === side);
          out.push(
            `- ${t(side)} — Picks: ${names(moves.filter((m) => m.kind === "pick").map((m) => m.id))}. Bans: ${names(moves.filter((m) => m.kind === "ban").map((m) => m.id))}.`,
          );
        }
      });
      const groups = new Map();
      for (const [n, o] of Object.entries(b.openings)) {
        const key = [o.status, o.throughGame, o.throughTurn].join("/");
        if (!groups.has(key)) groups.set(key, { o, games: [] });
        groups.get(key).games.push("G" + n);
      }
      for (const { games, o } of groups.values()) {
        out.push("", `### ${games.join(" / ")} opening · ${o.status}`);
        if (o.status === "unplayed") {
          out.push("Series ended before this game.");
          continue;
        }
        out.push(`Evidence through G${o.throughGame} T${o.throughTurn}.`);
        const allocation = lineupText(o.lineup, (id) => md(nameOf(id)));
        out.push(
          `One-team opening lineup: ${allocation.title}. ${allocation.details.join(" ")}`,
        );
        for (const p of o.roles) {
          const spent =
            p.spent
              .map(
                (m) =>
                  `${md(nameOf(m.id))} (${t(m.team)}, G${m.game} T${m.turn})`,
              )
              .join(", ") || "None";
          out.push(
            `- ${p.role} · ${p.pressure === null ? "Unconfigured" : p.pressure + "%"} · Spent: ${spent}. Alternatives: ${names(p.remaining)}.`,
          );
        }
      }
    }
    if (r.branches.B) {
      out.push("", "## Branch impact");
      for (const [n, rows] of Object.entries(r.differences)) {
        out.push("", `### G${n}`);
        if (
          Object.values(r.branches).some(
            (b) => b.openings[n].status === "unplayed",
          )
        )
          out.push(
            "Comparison unavailable: one or both lines ended before this game.",
          );
        else if (!rows.length)
          out.push("Same remaining role options and consumption games.");
        for (const p of rows)
          out.push(
            `- ${p.role} · Main only: ${names(p.mainOnly)}. Alternate only: ${names(p.alternateOnly)}.` +
              p.timing
                .map(
                  (k) =>
                    ` ${md(nameOf(k.id))} spent in G${k.mainGame} on Main and G${k.alternateGame} on Alternate.`,
                )
                .join(""),
          );
      }
    }
    return out.join("\n") + "\n";
  }
  const fail = () => {
    throw Error(
      "This replay is incomplete, unsupported or contains an illegal draft.",
    );
  };
  function validIds(list, ids) {
    return (
      Array.isArray(list) &&
      list.length <= ids.size &&
      new Set(list).size === list.length &&
      list.every((id) => ids.has(id))
    );
  }
  function validPools(pools, ids) {
    return pools && roles.every((role) => validIds(pools[role], ids));
  }
  function restoreWorkspace(value, ids) {
    if (
      !value ||
      !lines.includes(value.active) ||
      !value.names ||
      !lines.every(
        (k) => typeof value.names[k] === "string" && value.names[k].trim(),
      ) ||
      typeof value.sample !== "boolean" ||
      !validIds(value.watch, ids) ||
      !Array.isArray(value.branches?.A) ||
      (value.branches.B !== null && !Array.isArray(value.branches.B)) ||
      !value.branches[value.active]
    )
      throw Error(
        "Required team, branch or reserve data is missing or invalid.",
      );
    for (const k of lines)
      if (value.branches[k])
        engine.replay(value.bestOf, value.branches[k], ids);
    if (
      value.pools !== undefined &&
      (!value.pools ||
        typeof value.pools !== "object" ||
        Array.isArray(value.pools))
    )
      throw Error("Role pool data is invalid.");
    const pools = defaults(),
      missing = [];
    for (const role of roles) {
      if (value.pools?.[role] === undefined) missing.push(role);
      else if (validIds(value.pools[role], ids))
        pools[role] = value.pools[role];
      else
        throw Error("The saved " + role + " pool contains invalid champions.");
    }
    return { db: { ...value, pools }, missing };
  }
  const isReplayHash = (hash) => hash.startsWith("#cf");
  function pack(db, cursor) {
    // Consecutive setup changes can be undone independently, so keep every event.
    function token(e) {
      if (e.type === "move") return "+" + e.id;
      if (e.type === "result") return "=" + e.team;
      return "_" + e.blue + e.first;
    }
    const payload = {
      v: 1,
      p: "16.23.1",
      n: [db.names.A, db.names.B],
      b: db.bestOf,
      a: db.active,
      s: db.sample,
      w: db.watch,
      r: roles.map((r) => db.pools[r]),
      l: lines.map((k) => db.branches[k]?.map(token) ?? null),
      c: cursor,
    };
    const sources = [];
    for (const key of lines)
      db.branches[key]?.forEach((event, i) => {
        if (event.type === "result" && event.source) {
          const { series, match, patch } = event.source;
          sources.push([key, i, series, match, patch]);
        }
      });
    if (sources.length) payload.q = sources;
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    if (bytes.length > 65000)
      throw Error("Replay exceeds the link size limit. Export JSON instead.");
    return (
      "#cf1=" +
      btoa(String.fromCharCode(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "")
    );
  }
  function unpack(hash, ids) {
    if (/^#cf\d+(?:=|$)/.test(hash) && !/^#cf1(?:=|$)/.test(hash))
      throw Error(
        "Unsupported replay version. Ask the sender for a link from this release.",
      );
    if (!/^#cf1=[A-Za-z0-9_-]+$/.test(hash) || hash.length > 87000) fail();
    const value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(
          atob(hash.slice(5).replaceAll("-", "+").replaceAll("_", "/")),
          (c) => c.charCodeAt(0),
        ),
      ),
    );
    const { v, p, n, b, a, s, w, r, l, c } = value;
    if (v === undefined || p === undefined) fail();
    if (v !== 1 || p !== "16.23.1")
      throw Error(
        "Unsupported replay version or roster patch. Open the sender’s matching release.",
      );
    if (
      ![3, 5].includes(b) ||
      !lines.includes(a) ||
      typeof s !== "boolean" ||
      !Array.isArray(n) ||
      n.length !== 2 ||
      !n.every(
        (x) =>
          typeof x === "string" &&
          x.trim().length &&
          x.length <= 24 &&
          !/[\x00-\x1f\x7f]/.test(x),
      ) ||
      !validIds(w, ids) ||
      !Array.isArray(r) ||
      r.length !== roles.length ||
      !r.every((pool) => validIds(pool, ids)) ||
      !Array.isArray(l) ||
      l.length !== 2 ||
      !Array.isArray(l[0]) ||
      (l[1] !== null && !Array.isArray(l[1])) ||
      (a === "B" && !l[1])
    )
      fail();
    const branches = {};
    for (const [i, key] of lines.entries()) {
      if (l[i] === null) {
        branches[key] = null;
        continue;
      }
      branches[key] = l[i].map((t) => {
        if (typeof t !== "string") fail();
        if (t.startsWith("+") && ids.has(t.slice(1)))
          return { type: "move", id: t.slice(1) };
        if (/^=[AB]$/.test(t)) return { type: "result", team: t[1] };
        if (/^_[AB]{2}$/.test(t))
          return { type: "setup", blue: t[1], first: t[2] };
        return fail();
      });
      engine.replay(b, branches[key], ids);
    }
    if (value.q !== undefined) {
      if (!Array.isArray(value.q) || value.q.length > 10) fail();
      for (const row of value.q) {
        if (!Array.isArray(row) || row.length !== 5) fail();
        const [key, index, series, match, patch] = row;
        if (
          !lines.includes(key) ||
          !Number.isInteger(index) ||
          index < 0 ||
          ![series, match].every(
            (x) =>
              typeof x === "string" &&
              x.trim() &&
              x.length <= 128 &&
              !/[\x00-\x1f\x7f]/.test(x),
          ) ||
          typeof patch !== "string" ||
          !/^\d{1,10}(?:\.0+)?$/.test(patch)
        )
          fail();
        const event = branches[key]?.[index];
        if (event?.type !== "result" || event.source) fail();
        event.source = { series, match, patch };
      }
    }
    const active = engine.replay(b, branches[a], ids);
    if (
      !Array.isArray(c) ||
      c.length !== 3 ||
      !targets(b).includes(c[0]) ||
      !Number.isInteger(c[1]) ||
      !Number.isInteger(c[2]) ||
      c[1] < 1 ||
      c[1] > active.games.length ||
      c[2] < 0 ||
      c[2] > active.games[c[1] - 1].moves.length
    )
      fail();
    return {
      db: {
        names: { A: n[0], B: n[1] },
        bestOf: b,
        active: a,
        sample: s,
        watch: w,
        pools: Object.fromEntries(roles.map((role, i) => [role, r[i]])),
        branches,
      },
      cursor: c,
    };
  }
  return {
    roles,
    targets,
    defaults,
    opening,
    previewMove,
    legalRoleIds,
    scan,
    lineup,
    lineupText,
    delta,
    report,
    markdown,
    pack,
    unpack,
    validPools,
    restoreWorkspace,
    isReplayHash,
  };
})();
if (typeof module !== "undefined") module.exports = Brief;
