import test from "node:test";
import assert from "node:assert/strict";
import { BOARD_PINS_KEY, groupBoardTabs, loadBoardPins, saveBoardPins, setBoardPin } from "../src/boardPins.ts";

test("pins partition visible boards without revealing hidden or deleted boards", () => {
  const visible = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  assert.deepEqual(groupBoardTabs(visible, { a: "right", c: "left", d: "left", hidden: "right" }), {
    left: [visible[2], visible[3]], none: [visible[1]], right: [visible[0]],
  });
  assert.deepEqual(visible.map(b => b.id), ["a", "b", "c", "d"]);
});

test("moving and unpinning boards persists across reload without changing the prior state", () => {
  const initial = { a: "left" } as const;
  const moved = setBoardPin(initial, "a", "right");
  assert.deepEqual(initial, { a: "left" });
  const storage = new Map<string, string>();
  saveBoardPins(moved, { setItem: (key, value) => { storage.set(key, value); } });
  assert.deepEqual(loadBoardPins({ getItem: key => storage.get(key) || null }), { a: "right" });
  saveBoardPins(setBoardPin(moved, "a", null), { setItem: (key, value) => { storage.set(key, value); } });
  assert.equal(storage.get(BOARD_PINS_KEY), "{}");
});

test("malformed or unavailable storage falls back to unpinned boards", () => {
  for (const value of ["bad JSON", "null", "[]", "42"]) {
    assert.deepEqual(loadBoardPins({ getItem: () => value }), {});
  }
  assert.deepEqual(loadBoardPins({ getItem: () => '{"a":"left","b":"wrong","c":"right"}' }), { a: "left", c: "right" });
  assert.deepEqual(loadBoardPins({ getItem: () => { throw new Error("unavailable"); } }), {});
});
