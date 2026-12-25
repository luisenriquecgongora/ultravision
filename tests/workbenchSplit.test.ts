import test from "node:test";
import assert from "node:assert/strict";
import { groupsFor, isSplitShortcut, layoutOf, leaves, paneAfterClose, parseSavedLayout, resizeSplit, splitPane, type SplitNode } from "../src/workbenchSplit.ts";

// a | b over c
const tree = splitPane(splitPane("a", "a", "b", "right"), "b", "c", "down");

test("a pane splits right and down, inside other splits too", () => {
  assert.deepEqual(leaves(tree), ["a", "b", "c"]);
  assert.deepEqual(layoutOf(tree).panes, {
    a: { left: 0, top: 0, width: 0.5, height: 1 },
    b: { left: 0.5, top: 0, width: 0.5, height: 0.5 },
    c: { left: 0.5, top: 0.5, width: 0.5, height: 0.5 },
  });
  assert.deepEqual(layoutOf(tree).dividers.map(d => [d.path, d.dir, d.at]), [["", "right", 0.5], ["1", "down", 0.5]]);
});

test("dragging a border changes only that split and keeps both sides usable", () => {
  const inner = resizeSplit(tree, "1", 0.8);
  assert.equal(layoutOf(inner).panes.b.height, 0.8);
  assert.equal(layoutOf(inner).panes.a.width, 0.5);
  assert.equal(layoutOf(resizeSplit(tree, "", 5)).panes.a.width, 0.9);
  assert.equal(layoutOf(resizeSplit(tree, "", NaN)).panes.a.width, 0.5);
});

test("closed terminals leave their split, new ones get their own tab, none shows twice", () => {
  assert.deepEqual(groupsFor([tree], ["a", "c", "x"]), [{ dir: "right", ratio: 0.5, first: "a", second: "c" }, "x"]);
  assert.deepEqual(groupsFor([tree, "a"], ["a"]), ["a"]);
  assert.deepEqual(groupsFor([], ["a", "b"]), ["a", "b"]);
});

test("closing a pane moves to a neighbour in the same group", () => {
  assert.equal(paneAfterClose([tree, "x"], "b"), "a");
  assert.equal(paneAfterClose([tree, "x"], "a"), "b");
  assert.equal(paneAfterClose([tree, "x"], "x"), null);
});

test("a saved layout survives a restart and damaged data does not break the Workbench", () => {
  assert.deepEqual(parseSavedLayout(JSON.stringify([tree, "x"])), [tree, "x"]);
  for (const bad of [null, "", "{", "5", '{"dir":"right"}']) assert.deepEqual(parseSavedLayout(bad), []);
  const half: SplitNode[] = parseSavedLayout('[{"dir":"right","ratio":0.5,"first":"a"},{"dir":"up","first":"a","second":"b"},{"dir":"down","ratio":"x","first":"c","second":"d"}]');
  assert.deepEqual(half, ["a", { dir: "down", ratio: 0.5, first: "c", second: "d" }]);
});

test("Ctrl+Shift+5 splits", () => {
  const key = { code: "Digit5", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true };
  assert.equal(isSplitShortcut(key), true);
  assert.equal(isSplitShortcut({ ...key, shiftKey: false }), false);
});
