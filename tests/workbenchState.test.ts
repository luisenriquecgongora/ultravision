import test from "node:test";
import assert from "node:assert/strict";
import {
  clampWorkbenchHeight,
  closeWorkbenchTab,
  DEFAULT_WORKBENCH_HEIGHT,
  defaultTabTitle,
  isWorkbenchToggleShortcut,
  makeWorkbenchId,
  MIN_WORKBENCH_HEIGHT,
  parseSavedWorkbenchHeight,
  reconcileWorkbenchTabs,
  serializeWorkbenchTabs,
  shortCwd,
  type WorkbenchTab,
} from "../src/workbenchState.ts";

test("clampWorkbenchHeight respects min and 78% viewport cap", () => {
  assert.equal(clampWorkbenchHeight(40, 1000), MIN_WORKBENCH_HEIGHT);
  assert.equal(clampWorkbenchHeight(950, 1000), 780);
  assert.equal(clampWorkbenchHeight(320, 1000), 320);
  assert.equal(parseSavedWorkbenchHeight(null, 1000), DEFAULT_WORKBENCH_HEIGHT);
  assert.equal(parseSavedWorkbenchHeight("bad", 1000), DEFAULT_WORKBENCH_HEIGHT);
  assert.equal(parseSavedWorkbenchHeight("410", 1000), 410);
});

test("makeWorkbenchId always starts with wb- and stays unique", () => {
  const existing = [{ id: "wb-1-abc" }];
  const id = makeWorkbenchId(existing, 123456);
  assert.ok(id.startsWith("wb-"));
  assert.notEqual(id, "wb-1-abc");
});

test("defaultTabTitle numbers duplicates cleanly", () => {
  assert.equal(defaultTabTitle("PowerShell 7", []), "PowerShell 7");
  assert.equal(defaultTabTitle("PowerShell 7", [{ title: "PowerShell 7" }]), "PowerShell 7 2");
  assert.equal(
    defaultTabTitle("PowerShell 7", [{ title: "PowerShell 7" }, { title: "PowerShell 7 2" }]),
    "PowerShell 7 3",
  );
});

test("reconcileWorkbenchTabs prefers live daemon sessions and preserves saved titles", () => {
  const saved: WorkbenchTab[] = [
    { id: "wb-1-a", title: "API Server", cwd: "/repo/api", shellProfile: "pwsh", status: "running", generation: 0 },
    { id: "wb-2-b", title: "Stale", cwd: "/repo/old", shellProfile: "cmd", status: "exited", generation: 0 },
  ];
  const raw = serializeWorkbenchTabs(saved);
  const reconciled = reconcileWorkbenchTabs(raw, [
    { id: "wb-1-a", cwd: "/repo/api-live" },
    { id: "wb-3-c", cwd: "/repo/web" },
  ]);
  assert.equal(reconciled.length, 2);
  assert.equal(reconciled[0].id, "wb-1-a");
  assert.equal(reconciled[0].title, "API Server");
  assert.equal(reconciled[0].cwd, "/repo/api-live");
  assert.equal(reconciled[1].id, "wb-3-c");
});

test("closeWorkbenchTab selects neighboring tab or null when empty", () => {
  const mk = (id: string): WorkbenchTab => ({ id, title: id, cwd: "", shellProfile: "default", status: "running", generation: 0 });
  const tabs = [mk("wb-1"), mk("wb-2"), mk("wb-3")];
  const r1 = closeWorkbenchTab(tabs, "wb-2", "wb-2");
  assert.deepEqual(r1.tabs.map(t => t.id), ["wb-1", "wb-3"]);
  assert.equal(r1.activeId, "wb-3");
  const r2 = closeWorkbenchTab([mk("wb-1")], "wb-1", "wb-1");
  assert.deepEqual(r2, { tabs: [], activeId: null });
});

test("shortCwd compacts deep paths and shortcut matches Ctrl+Backquote", () => {
  assert.equal(shortCwd("C:\\Users\\artlu\\OracliomNew\\Oracliom\\jefecito"), "…/Oracliom/jefecito");
  assert.equal(shortCwd("/repo"), "/repo");
  assert.equal(isWorkbenchToggleShortcut({ key: "`", code: "Backquote", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }), true);
  assert.equal(isWorkbenchToggleShortcut({ key: "`", code: "Backquote", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }), false);
});
