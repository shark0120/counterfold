# Counterfold

A draft room for League of Legends coaches preparing a best-of-three or best-of-five Fearless series. Release 2026.12.03-rc1.

## Try both decisions

Serve this directory with `python -m http.server 8000`, then open `http://localhost:8000/judge.html`. All runtime files ship here. The board works without signing in, an API key or an installation.

1. Choose **Compare both picks at G3 T7**. G1 and G2 contribute 20 shared Fearless locks. The coach chooses Bo3 and the blue-side assignments. In the hypothetical G3, picking Maokai leaves Rell available to Team B at T8. Picking Rell leaves zero legal champions in Team B’s configured Support pool.
2. Open either line's board, undo the last pick and read **Pressure scan** beside the draft. It plays every configured champion that is legal at T7 on a copy of the board and lists what each one removes. Rell comes first because it takes the Support pool from 1 to 0. Select a row to load that champion into the lock button.
3. Return to the judge page and choose **Inspect the G2 coach handoff**. In this separate synthetic example, Ember prefers banning LeBlanc to keep Azir available. Switch **Inspect position** from Mid to Bot and expand **Unavailable (4)**. The two picks in G1 carried forward, and two more happened in G2. Switch back to Mid or return to your own board. The handoff is read-only.

For an offline trial open `judge.html` directly. The G2 file chooser accepts `evidence/candidate-transfer/g2-mid.json`. Save a replay from the series brief to move your own decisions between browsers.

## Method and development

The engine replays ordered picks and bans. Previous picks lock a champion for both teams, and ordinary bans expire at game end. A role’s Pool Pressure is the share of its configured pool picked before the chosen game. Five-role assignment checks that each role can receive a distinct champion. Trial moves use separate copies of one pre-move board. Pressure scan runs that same trial for each option and orders the results by emptied roles, then by lost next-game lineup slots, then by the fewest champions left. It counts legal options in the pools the coach entered. It does not model player skill or predict wins. A missing role pool is reported separately. Results depend on the coach’s inputs.

PyCharm Open Source 2025.3.1 formatted the roster ingestion utility, and its bundled unittest runner ran Chromium workflows covering a five-game series, branches, export and recovery. Codex assisted with implementation and test development. GRID was optional and unused. A reduced copy of the captured formatter record contains the command and input/output hashes. [Formatter evidence](evidence/pycharm-format.json)

Run the included engine and data tests with `node --test tests/brief.test.cjs tests/draft.test.cjs`. This build uses original letter tiles in place of the offline development build’s portraits. [Original code license](LICENSE) · [Data sources and credits](ASSETS.md)
