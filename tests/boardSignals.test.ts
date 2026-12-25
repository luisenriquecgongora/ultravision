import test from "node:test";
import assert from "node:assert/strict";
import { advanceViewed, loadViewed, saveViewed, tabSignal, terminalsOnBoard, type BoardSignals } from "../src/boardSignals.ts";
import type { TerminalState, TerminalTail } from "../src/terminalState.ts";

const tail = (state: TerminalState): TerminalTail => ({ lines: [], state, quietSecs: 0, harness: "Claude" });
const signals = (pendingGates = 0, newUpdates = 0): BoardSignals => ({
  latestEvent: 50,
  boards: [{ projectId: "A", pendingGates, newUpdates }, { projectId: "B", pendingGates: 0, newUpdates: 0 }],
  terminalBoards: { "A-1": "A", "A-COL": "A", "B-1": "B" },
});

test("each board counts its own terminals, column terminals included", () => {
  const tails = { "A-1": tail("working"), "A-COL": tail("idle"), "B-1": tail("idle") };
  assert.deepEqual(terminalsOnBoard(signals(), "A"), ["A-1", "A-COL"]);
  const a = tabSignal({ id: "A" }, signals(), tails);
  assert.deepEqual([a.terminals, a.working, a.dot], [2, true, null], "working alone is not a call for attention");
  assert.equal(a.summary, "2 terminals running · 1 working · 1 idle");
  assert.equal(tabSignal({ id: "B" }, signals(), tails).terminals, 1);
  const none = tabSignal({ id: "A" }, signals(), {});
  assert.deepEqual([none.terminals, none.summary], [0, "No terminals running"], "a stopped terminal drops out at once");
});

test("one dot, the most urgent: limit, then waiting on the person, then updates", () => {
  const dot = (tails: Record<string, TerminalTail>, s: BoardSignals) => tabSignal({ id: "A" }, s, tails).dot;
  assert.equal(dot({ "A-1": tail("limit"), "A-COL": tail("waiting") }, signals(1, 3)), "limit");
  assert.equal(dot({ "A-1": tail("waiting") }, signals(0, 3)), "needs");
  assert.equal(dot({ "A-1": tail("plan") }, signals()), "needs");
  assert.equal(dot({}, signals(1, 3)), "needs", "a waiting gate needs no terminal");
  assert.equal(dot({ "A-1": tail("working") }, signals(0, 3)), "updates");
  assert.equal(dot({ "A-1": tail("idle"), "B-1": tail("limit") }, signals()), null, "another board's limit is not ours");
  assert.equal(tabSignal({ id: "A" }, signals(1, 2), {}).summary, "No terminals running · 1 gate waiting for approval · 2 new updates");
});

test("a board with terminals or gates switched off stays quiet about them", () => {
  const off = { id: "A", disabledFeatures: ["terminal", "gates"] };
  const s = tabSignal(off, signals(2, 0), {});
  assert.deepEqual([s.terminals, s.dot, s.summary], [null, null, ""]);
  assert.equal(tabSignal(off, signals(), { "A-1": tail("idle") }).terminals, 1, "one that still runs is shown");
});

test("marks: a new board starts at now, the board on screen follows, others keep theirs", () => {
  assert.deepEqual(advanceViewed({ A: 10 }, signals(), undefined), { A: 10, B: 50 });
  assert.deepEqual(advanceViewed({ A: 10, B: 20 }, signals(), "A"), { A: 50, B: 20 });
  const same = { A: 50, B: 20 };
  assert.equal(advanceViewed(same, signals(), "A"), same, "nothing moved: same object, no write");
});

test("marks survive a restart and bad stored data", () => {
  let raw: string | null = null;
  const store = { getItem: () => raw, setItem: (_k: string, v: string) => { raw = v; } };
  assert.deepEqual(loadViewed(store), {});
  saveViewed(store, { A: 7 });
  assert.deepEqual(loadViewed(store), { A: 7 });
  raw = "{broken";
  assert.deepEqual(loadViewed(store), {});
  raw = '{"A":"x","B":3}';
  assert.deepEqual(loadViewed(store), { B: 3 });
});
