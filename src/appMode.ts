import type { BoardFeature } from "./boardPresets";

/**
 * App-wide mode, separate from a board's own feature switches (boardPresets.ts).
 * - Light: simple personal/team task lists (no repos, terminals, agents or gates).
 * - Business: operations, initiatives, roadmaps, timelines, briefs and client work (no developer git/code/gates chrome).
 * - Advanced: everything the board itself allows, including Git, delivery, terminals, Workbench and live coding agents.
 */
export type AppMode = "light" | "business" | "advanced";

export const APP_MODE_KEY = "jefecito.appMode";

export const APP_MODES: { key: AppMode; label: string; hint: string }[] = [
  { key: "light", label: "Light", hint: "Task management only: hides repos, Git, terminals, agents and gates" },
  { key: "business", label: "Business", hint: "Business management: initiatives, roadmaps, timelines, briefs & operations without code chrome" },
  { key: "advanced", label: "Advanced", hint: "Everything the board allows: Git, delivery, Workbench, terminals, live agents and gates" },
];

/** Features Light mode switches off on every board, on top of the board's own choices. Images (Screens) stay: anyone may attach them. */
export const LIGHT_HIDDEN_FEATURES: BoardFeature[] = ["git", "terminal", "gates"];

/** Features Business mode switches off: keeps Initiatives (Epics), Plans/Briefs, Calendar, Timeline, Screens and Drawing Boards; hides code/dev chrome. */
export const BUSINESS_HIDDEN_FEATURES: BoardFeature[] = ["git", "terminal", "gates"];

/** First run on this device: no mode was ever chosen, so the app asks before showing the board. */
export function needsModeChoice(raw: string | null | undefined): boolean {
  return raw !== "light" && raw !== "business" && raw !== "advanced";
}

/** The first-run question, in plain words for people who do not code. */
export const MODE_CHOICES: { key: AppMode; title: string; body: string; examples: string }[] = [
  { key: "light", title: "Just tasks", body: "A simple board for your tasks: columns, cards, plans, updates and images. No code, repos or terminals.", examples: "To-do lists, studies, content calendars, team chores" },
  { key: "business", title: "Business management", body: "Run operations, client delivery, OKRs, project timelines, initiatives, briefs and visual boards without developer clutter.", examples: "Company operations, launches, agencies, sales & client pipelines" },
  { key: "advanced", title: "Engineering & coding agents", body: "Everything in UltraVision, plus Git, delivery, Workbench terminal, per-ticket terminals, live agent status and approval gates.", examples: "Software projects worked on with Claude, Codex, Antigravity or Emiliano" },
];

/** Unknown or missing values keep today's behaviour: Advanced. */
export function parseAppMode(raw: string | null | undefined): AppMode {
  if (raw === "light") return "light";
  if (raw === "business") return "business";
  return "advanced";
}

/** The board as the current mode shows it: its disabled features plus the ones the mode hides. */
export function withAppMode<T extends { disabledFeatures?: string[] }>(project: T | null | undefined, mode: AppMode): { disabledFeatures: string[] } {
  const own = project?.disabledFeatures || [];
  if (mode === "advanced") return { disabledFeatures: own };
  const hidden = mode === "business" ? BUSINESS_HIDDEN_FEATURES : LIGHT_HIDDEN_FEATURES;
  return { disabledFeatures: Array.from(new Set([...own, ...hidden])) };
}

/** The mode a board fits: Business preset suggests Business; other non-Git boards suggest Light; the rest Advanced. */
export function suggestedMode(project: { boardPreset?: string; key?: string; disabledFeatures?: string[] } | null | undefined): AppMode {
  if (project?.boardPreset === "business" || project?.key === "business") return "business";
  return (project?.disabledFeatures || []).includes("git") ? "light" : "advanced";
}

/** Words that change with the mode: Light talks about tasks; Business talks about operations/initiatives; Advanced keeps engineering terms. */
export function modeCopy(mode: AppMode): { subtitle: string; searchPlaceholder: string } {
  if (mode === "light") return { subtitle: "task board", searchPlaceholder: "Search tasks...  (Ctrl+K)" };
  if (mode === "business") return { subtitle: "business hub", searchPlaceholder: "Search initiatives, deliverables, owners...  (Ctrl+K)" };
  return { subtitle: "command board", searchPlaceholder: "Search tasks, id, repo...  (Ctrl+K)" };
}

/** Mode-adapted left-rail scope labels so Business mode uses executive/operations vocabulary. */
export function modeScopeLabel(mode: AppMode, scope: string, fallback: string): string {
  if (mode !== "business") return fallback;
  switch (scope) {
    case "inbox": return "Triage";
    case "now": return "Active";
    case "epics": return "Initiatives";
    case "tasks": return "Operations";
    default: return fallback;
  }
}

/** Developer-only chrome outside the feature list (repo filter, Paths button, Workbench terminal). */
export function showsDevChrome(mode: AppMode): boolean {
  return mode === "advanced";
}
