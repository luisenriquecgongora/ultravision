import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP_MENUS } from "../src/appMenu.ts";

const actions = APP_MENUS.flatMap(m => m.items).flatMap(i => (i === "separator" ? [] : [i]));

test("the drawn menus offer exactly what the native menus do", () => {
  const rust = readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8");
  const native = [...rust.matchAll(/\.text\("([a-z_]+)", "([^"]+)"\)/g)].map(m => `${m[1]}: ${m[2]}`);
  assert.deepEqual(actions.filter(a => a.action !== "quit").map(a => `${a.action}: ${a.label}`), native);
});

test("every menu action is handled", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  for (const { action } of actions) assert.ok(app.includes(`a === "${action}"`), action);
});
