import test from "node:test";
import assert from "node:assert/strict";
import { updateOffer } from "../src/updateCheck.ts";

const info = { current: "0.24.0", latest: "0.25.0", available: true, canInstall: true, releasePage: "https://example.test" };

test("nothing is offered without a newer release", () => {
  assert.equal(updateOffer(null), null);
  assert.equal(updateOffer({ ...info, latest: "0.24.0", available: false }), null);
});

test("an installed copy updates itself, others get the release page", () => {
  assert.equal(updateOffer(info)?.label, "⬆ Update now");
  assert.equal(updateOffer({ ...info, canInstall: false })?.label, "⬆ Get update");
  assert.match(updateOffer(info)!.title, /0\.25\.0.*0\.24\.0/);
});
