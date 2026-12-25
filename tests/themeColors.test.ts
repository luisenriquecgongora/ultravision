import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
/** Near-white: such a background stays light in dark mode, under text that turned light too. */
const isLight = (hex: string) => {
  const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join("") : hex.slice(1);
  return [0, 2, 4].every(i => parseInt(h.slice(i, i + 2), 16) >= 0xe0);
};
const lightBackgrounds = (line: string) =>
  [...line.matchAll(/background(?:-color)?: ?([^;}]*)/g)].flatMap(m => m[1].replace(/var\([^)]*\)/g, "").match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || []).filter(isLight);

test("components take light backgrounds from theme tokens, not fixed colors", () => {
  for (const file of readdirSync(new URL("../src/", import.meta.url)).filter(f => f.endsWith(".tsx"))) {
    const bad = read(file).split("\n").flatMap((line, i) =>
      [...line.matchAll(/\bbackground(?:Color)?: ?"(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})"/g)].filter(m => isLight(m[1])).map(m => `${file}:${i + 1} ${m[1]}`));
    assert.deepEqual(bad, [], "use a token from styles.css such as var(--surface) or var(--warn-bg)");
  }
});

test("a stylesheet rule with a fixed light background has a dark version", () => {
  const css = read("styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].trim(), body: m[2] }));
  const dark = rules.filter(r => r.selector.includes('data-theme="dark"')).flatMap(r => r.selector.split(",").map(s => s.trim().replace(':root[data-theme="dark"] ', "")));
  const bad = rules
    .filter(r => !r.selector.includes("data-theme") && lightBackgrounds(r.body).length)
    .flatMap(r => r.selector.split(",").map(s => s.trim()))
    .filter(s => !dark.includes(s));
  assert.deepEqual(bad, [], "use a theme token, or add a :root[data-theme=\"dark\"] rule");
});

test("every theme token has a dark value", () => {
  const css = read("styles.css");
  const block = (head: string) => css.slice(css.indexOf(head), css.indexOf("}", css.indexOf(head)));
  const names = (s: string) => [...s.matchAll(/--([\w-]+):/g)].map(m => m[1]);
  const darkNames = names(block(':root[data-theme="dark"] {'));
  assert.deepEqual(names(block(":root {")).filter(n => !darkNames.includes(n) && !["mono", "sans", "radius"].includes(n)), []);
});
