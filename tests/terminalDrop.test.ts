import test from "node:test";
import assert from "node:assert/strict";
import { dragHasFiles, dropProblem, droppedPathsText, MAX_DROP_BYTES } from "../src/terminalDrop.ts";

test("only file drags count, not cards, tabs or text", () => {
  assert.equal(dragHasFiles(["Files"]), true);
  assert.equal(dragHasFiles(["text/task-id", "text/plain"]), false);
  assert.equal(dragHasFiles(undefined), false);
});

test("paths are typed with a space after, quoted when needed, and never with Enter", () => {
  assert.equal(droppedPathsText(["C:\\d\\a.png"]), "C:\\d\\a.png ");
  assert.equal(droppedPathsText(["C:\\My Files\\a.png", "/home/x/żółw.txt"]), '"C:\\My Files\\a.png" /home/x/żółw.txt ');
  assert.doesNotMatch(droppedPathsText(["/a", "/b"]), /[\r\n]/);
});

test("folders and very large files are refused with a way out", () => {
  assert.match(dropProblem("src", 0, true)!, /folder.*paste/);
  assert.match(dropProblem("movie.mp4", MAX_DROP_BYTES + 1, false)!, /50 MB.*paste/);
  assert.equal(dropProblem("a.png", 10, false), null);
});
