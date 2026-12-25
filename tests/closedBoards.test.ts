import test from "node:test";
import assert from "node:assert/strict";
import { boardAfterClosing, openBoards, openPeriods } from "../src/closedBoards.ts";
import { searchImportableTickets } from "../src/priorityBoard.ts";
import { shownProjects } from "../src/underground.ts";

const A = { id: "A" }, B = { id: "B" }, C = { id: "C", closed: true }, H = { id: "H", hidden: true }, HC = { id: "HC", hidden: true, closed: true };

test("closed boards leave the tabs, even with the Underground shown", () => {
  assert.deepEqual(openBoards([A, C, B]), [A, B]);
  assert.deepEqual(shownProjects([A, C, H, HC], false, "A"), [A]);
  assert.deepEqual(shownProjects([A, C, H, HC], true, "A"), [A, H]);
});

test("closing a board moves to its neighbour, else to any other open board", () => {
  assert.equal(boardAfterClosing([A, B], [A, B, C], "A")?.id, "B");
  assert.equal(boardAfterClosing([A, B], [A, B, C], "B")?.id, "A");
  assert.equal(boardAfterClosing([A], [C, A, H], "A")?.id, "H", "never a closed one");
  assert.equal(boardAfterClosing([A], [A, C], "A"), null);
});

test("periods of closed boards are left out, global ones stay", () => {
  const periods = [{ projectId: "A" }, { projectId: "C" }, { projectId: "" }];
  assert.deepEqual(openPeriods(periods, new Set(["C"])), [periods[0], periods[2]]);
});

test("the ticket search skips tickets on closed boards", () => {
  const statuses = [{ key: "ready", label: "Ready" }];
  const projects: any = [{ id: "A", name: "Open", statuses }, { id: "C", name: "Shut", statuses, closed: true }];
  const tasks: any = [{ id: "T-1", title: "x", status: "ready", projectId: "A" }, { id: "T-2", title: "x", status: "ready", projectId: "C" }];
  assert.deepEqual(searchImportableTickets(tasks, projects, new Set(), "x").map(r => r.task.id), ["T-1"]);
});
