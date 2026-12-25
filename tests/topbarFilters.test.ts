import test from "node:test";
import assert from "node:assert/strict";
import { activeFilterCount } from "../src/topbarFilters.ts";

test("only filters that hide tickets are counted", () => {
  assert.equal(activeFilterCount("all", "all", "all"), 0);
  assert.equal(activeFilterCount("C:/repo", "all", "__standalone__"), 2);
});
