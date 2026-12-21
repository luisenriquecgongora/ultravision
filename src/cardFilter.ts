// Which kinds of ticket the board shows: epics, tasks and subtasks, ticked per board.
// A subtask is a ticket whose parent is a task; a ticket under an epic is a task.

export type CardKind = "epic" | "task" | "subtask";
export type ShowKinds = Record<CardKind, boolean>;

export const SHOW_ALL: ShowKinds = { epic: true, task: true, subtask: true };
export const CARD_KINDS: { key: CardKind; label: string }[] = [
  { key: "epic", label: "Epics" },
  { key: "task", label: "Tasks" },
  { key: "subtask", label: "Subtasks" },
];

interface Ticket {
  id: string;
  kind?: string;
  parentId?: string | null;
  status?: string;
  title?: string;
  preferredHarness?: string;
}

/** Recommended-agent filter value (board, list, and HQ 3D view). */
export type AgentFilter = "all" | "emiliano" | "claude" | "agy" | "codex" | "opencode" | "grok" | "unassigned";

export const AGENT_FILTER_OPTIONS: { key: AgentFilter; label: string; shortLabel: string }[] = [
  { key: "all", label: "All agents", shortLabel: "All" },
  { key: "emiliano", label: "🦙 Emiliano (Local)", shortLabel: "Emiliano" },
  { key: "claude", label: "⚡ Claude", shortLabel: "Claude" },
  { key: "agy", label: "⚡ Antigravity", shortLabel: "Antigravity" },
  { key: "codex", label: "⚡ Codex", shortLabel: "Codex" },
  { key: "opencode", label: "⚡ OpenCode", shortLabel: "OpenCode" },
  { key: "grok", label: "⚡ Grok", shortLabel: "Grok" },
  { key: "unassigned", label: "No recommended agent", shortLabel: "Unassigned" },
];

/** Normalizes legacy/synonym harness names (`local`, `ollama`, `antigravity`, `claude-code`) into canonical keys. */
export function normalizeAgentKey(raw: string | null | undefined): string {
  const s = (raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s === "local" || s === "ollama" || s === "emiliano" || s === "emiliano (local)") return "emiliano";
  if (s === "claude" || s === "claude-code") return "claude";
  if (s === "agy" || s === "antigravity") return "agy";
  if (s === "codex" || s === "openai-codex") return "codex";
  if (s === "opencode") return "opencode";
  if (s === "grok") return "grok";
  return s;
}

/** Filters tickets by recommended agent (`preferredHarness`), or unassigned when `filter === "unassigned"`. */
export function filterByAgent<T extends { preferredHarness?: string }>(tasks: T[], filter: AgentFilter): T[] {
  if (filter === "all") return tasks;
  if (filter === "unassigned") return tasks.filter(t => !normalizeAgentKey(t.preferredHarness));
  return tasks.filter(t => normalizeAgentKey(t.preferredHarness) === filter);
}

/** Counts tickets per canonical recommended agent key (plus `unassigned`). */
export function agentCounts(tasks: readonly { preferredHarness?: string }[]): Record<string, number> {
  const counts: Record<string, number> = { all: tasks.length, unassigned: 0 };
  for (const t of tasks) {
    const k = normalizeAgentKey(t.preferredHarness);
    if (!k) counts.unassigned = (counts.unassigned || 0) + 1;
    else counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}

export function cardKind(t: Ticket, byId: Map<string, Ticket>): CardKind {
  if (t.kind === "epic") return "epic";
  const parent = t.parentId ? byId.get(t.parentId) : undefined;
  return parent && parent.kind !== "epic" ? "subtask" : "task";
}

export function byIdMap<T extends Ticket>(all: T[]): Map<string, T> {
  return new Map(all.map(t => [t.id, t]));
}

/** Tickets whose kind is ticked; with everything ticked, the same list. */
export function filterByKind<T extends Ticket>(tasks: T[], all: Ticket[], show: ShowKinds): T[] {
  if (show.epic && show.task && show.subtask) return tasks;
  const byId = byIdMap(all);
  return tasks.filter(t => show[cardKind(t, byId)]);
}

/** A task's subtasks and how many of them are done, for the chip on its card. */
export function subtasksOf<T extends Ticket>(parentId: string, all: T[], isDone: (status: string) => boolean): { items: T[]; done: number } {
  const items = all.filter(t => t.parentId === parentId && t.kind !== "epic");
  return { items, done: items.filter(t => isDone(t.status || "")).length };
}

/** "in: <parent title>" for a card, shortened, instead of a bare parent id. */
export function parentLabel(t: Ticket, byId: Map<string, Ticket>, max = 32): string | null {
  if (!t.parentId) return null;
  const title = byId.get(t.parentId)?.title?.trim();
  if (!title) return `in: ${t.parentId}`;
  return `in: ${title.length > max ? title.slice(0, max - 1).trimEnd() + "…" : title}`;
}

const storageKey = (projectId: string) => `jefecito.show-kinds.${projectId}`;

export function loadShowKinds(projectId: string, storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): ShowKinds {
  try {
    const raw = storage?.getItem(storageKey(projectId));
    const v = raw ? JSON.parse(raw) : {};
    return {
      epic: v.epic !== false,
      task: v.task !== false,
      subtask: v.subtask !== false,
    };
  } catch {
    return { ...SHOW_ALL };
  }
}

export function saveShowKinds(projectId: string, show: ShowKinds, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(storageKey(projectId), JSON.stringify(show)); } catch { /* not saved: defaults next time */ }
}

/**
 * "Top level only": the overview of all top-level work. Keeps epics and tasks that stand alone,
 * hides every ticket whose parent is on the board (tasks inside an epic, subtasks).
 */
export function filterTopLevel<T extends Ticket>(tasks: T[], all: Ticket[], on: boolean): T[] {
  if (!on) return tasks;
  const byId = byIdMap(all);
  return tasks.filter(t => !t.parentId || !byId.has(t.parentId));
}

const topKey = (projectId: string) => `jefecito.top-level-only.${projectId}`;

export function loadTopLevelOnly(projectId: string, storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): boolean {
  try { return storage?.getItem(topKey(projectId)) === "1"; } catch { return false; }
}

export function saveTopLevelOnly(projectId: string, on: boolean, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(topKey(projectId), on ? "1" : "0"); } catch { /* not saved: off next time */ }
}
