import test from "node:test";
import assert from "node:assert/strict";
import { parseWorkspaceView } from "../src/calendarState.ts";
import { groupTerminals, visibleTerminalCount } from "../src/terminalsOverview.ts";

const tail = (state: string): any => ({ lines: [], state, quietSecs: 0, harness: "Claude" });
const task = (id: string, projectId: string): any => ({ id, projectId, title: id });
const boards = [{ id: "A", name: "A" }, { id: "B", name: "B", closed: true }, { id: "H", name: "H", hidden: true }];
const tails = { a1: tail("idle"), a2: tail("working"), b1: tail("working"), b2: tail("waiting"), h1: tail("limit"), gone: tail("idle"), late: tail("limit") };
const tasks = { a1: task("a1", "A"), a2: task("a2", "A"), b1: task("b1", "B"), b2: task("b2", "B"), h1: task("h1", "H"), gone: null };

test("terminals group by board, boards and cards that need a person first", () => {
  const { groups, privateCount } = groupTerminals(tails, tasks, boards, false, "A");
  assert.deepEqual(groups.map(g => [g.board?.id ?? null, g.rows.map(r => r.id)]), [["B", ["b2", "b1"]], ["A", ["a1", "a2"]], [null, ["gone"]]]);
  assert.equal(groups[0].board?.closed, true, "closed boards' terminals show");
  assert.equal(privateCount, 1, "private ones are only counted; `late` waits for its ticket");
});

test("private terminals show with the Underground on, or on the board on screen", () => {
  assert.equal(groupTerminals(tails, tasks, boards, true, "A").groups[0].board?.id, "H");
  assert.equal(groupTerminals(tails, tasks, boards, false, "H").privateCount, 0);
});

test("the button count leaves private terminals out", () => {
  const boardOf = { a1: "A", b1: "B", h1: "H" };
  assert.equal(visibleTerminalCount(["a1", "b1", "h1"], boardOf, boards, false, "A"), 2);
  assert.equal(visibleTerminalCount(["a1", "b1", "h1"], boardOf, boards, true, "A"), 3);
  assert.equal(parseWorkspaceView("terminals"), "terminals");
});
