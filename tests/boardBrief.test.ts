import test from "node:test";
import assert from "node:assert/strict";
import { BOARD_PANEL_KEY, boardBrief, boardSummary } from "../src/boardBrief.ts";
import { briefForOtherTicket } from "../src/terminalState.ts";

const col = (key: string, label: string, extra = {}): any => ({ key, label, color: "#000", description: "", position: 0, isDone: false, isCancelled: false, wipLimit: 0, ...extra });
const t = (id: string, title: string, status: string, extra = {}): any => ({ id, title, status, branch: "", projectId: "PRJ-1", archivedAt: null, ...extra });
const pr = (n: number, checks: string | null, state = "OPEN"): any => ({ repo: "web", number: n, title: "", state, draft: false, url: `https://x/${n}`, branch: "b", checks, updatedAt: "" });
const gate = (id: string, taskId: string, status = "pending"): any => ({ id, taskId, status, gateKey: "merge_prod", targetBranch: "main", summary: "ok" });
const tail = (state: string, harness: string | null = "Claude"): any => ({ lines: [], state, quietSecs: 0, harness });

const statuses = [col("ready", "Ready"), col("wait", "Blocked by others"), col("review", "Review"), col("done", "Done", { isDone: true })];
const tickets = [
  t("JEF-AAAAAAAA", "Quiet", "ready"),
  t("JEF-BBBBBBBB", "Stuck", "wait"),
  t("JEF-CCCCCCCC", "Red build", "review"),
  t("JEF-DDDDDDDD", "Asks to merge", "review"),
  t("JEF-EEEEEEEE", "Asks a question", "ready"),
  t("JEF-FFFFFFFF", "Finished, old red build", "done"),
  t("JEF-ABABABAB", "Archived", "done", { archivedAt: "2026-01-01" }),
];
const prs = { "JEF-CCCCCCCC": pr(3, "FAILURE"), "JEF-DDDDDDDD": pr(4, "SUCCESS"), "JEF-FFFFFFFF": pr(5, "FAILURE", "MERGED") };
const approvals = [gate("APR-1", "JEF-DDDDDDDD"), gate("APR-2", "JEF-AAAAAAAA", "approved")];
const tails = { "JEF-EEEEEEEE": tail("waiting"), "JEF-AAAAAAAA": tail("working"), "JEF-C0100001": tail("idle", null) };
const summary = () => boardSummary(statuses, tickets, approvals, prs, tails, [...Object.keys(tails), "JEF-DEADDEAD"]);

test("the board summary counts columns and lists what needs a person, most urgent first", () => {
  const s = summary();
  assert.deepEqual(s.columns.map(c => c.count), [2, 1, 2, 1], "archived tickets are not counted");
  assert.equal(s.total, 6);
  assert.deepEqual(s.attention.map(r => r.task.title), ["Asks a question", "Asks to merge", "Red build", "Stuck"]);
  assert.deepEqual([s.pendingGates, s.blocked, s.failing], [1, 1, 1], "finished tickets do not count as failing");
  assert.deepEqual(s.running.map(r => r.id), Object.keys(tails), "a terminal without output is not running");
  assert.equal(s.running.find(r => r.id === "JEF-C0100001")!.title, "column terminal");
});

test("the board brief reports the board and keeps the agent to coordinating", () => {
  const own = t("JEF-B0A2D001", "Board · Web", "ready");
  const text = boardBrief(own, summary(), { id: "PRJ-1", name: "Web" } as any);
  assert.ok(text.includes("- Blocked by others [wait]: 1"), "column keys are there for `ultravision status`");
  assert.ok(text.includes("gate waiting (merge_prod -> main)  https://x/4"));
  assert.ok(text.includes("JEF-EEEEEEEE: Asks a question (Claude, waiting for an answer)"));
  assert.ok(text.includes("JEF-C0100001: column terminal (idle)"));
  assert.ok(!text.includes("JEF-ABABABAB") && !text.includes("Finished, old red build"));
  for (const rule of ["Do not edit code, commit, push or merge", "only after the person agrees", "Never approve or reject a gate yourself", "Do not start other agents"]) assert.ok(text.includes(rule), rule);
  assert.deepEqual(briefForOtherTicket(text, own.id), [], "the terminal accepts it: it names its own ticket");
});

test("a quiet board says so, and the panel key is no column key", () => {
  const s = boardSummary(statuses, [], [], {}, {}, []);
  const text = boardBrief(t("JEF-B0A2D001", "Board", "ready"), s, { id: "PRJ-1", name: "Web" } as any);
  assert.ok(text.includes("Needs attention: nothing right now.") && text.includes("running on this board: none."));
  assert.ok(!statuses.some(c => c.key === BOARD_PANEL_KEY));
});
