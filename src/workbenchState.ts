/** Pure state helpers for the VS Code-style bottom Workbench terminal panel. */

export const WORKBENCH_OPEN_KEY = "ultravision.workbench.open";
export const WORKBENCH_HEIGHT_KEY = "ultravision.workbench.height";
export const WORKBENCH_TABS_KEY = "ultravision.workbench.tabs";

export const DEFAULT_WORKBENCH_HEIGHT = 280;
export const MIN_WORKBENCH_HEIGHT = 140;
export const MAX_WORKBENCH_RATIO = 0.78;
export const MINIMIZED_BAR_HEIGHT = 30;

export type WorkbenchStatus = "connecting" | "running" | "exited" | "error";

export interface WorkbenchTab {
  id: string;
  title: string;
  cwd: string;
  shellProfile: string;
  status: WorkbenchStatus;
  generation: number;
}

export interface PersistedWorkbenchTab {
  id: string;
  title: string;
  cwd: string;
  shellProfile?: string;
}

/** Clamps the dragged workbench height to a comfortable range inside the current window. */
export function clampWorkbenchHeight(height: number, viewportHeight: number): number {
  const max = Math.max(MIN_WORKBENCH_HEIGHT, Math.floor(viewportHeight * MAX_WORKBENCH_RATIO));
  if (!Number.isFinite(height)) return Math.min(DEFAULT_WORKBENCH_HEIGHT, max);
  return Math.max(MIN_WORKBENCH_HEIGHT, Math.min(max, Math.round(height)));
}

/** Parses a stored workbench height from localStorage, falling back to DEFAULT_WORKBENCH_HEIGHT. */
export function parseSavedWorkbenchHeight(raw: string | null | undefined, viewportHeight: number): number {
  if (!raw) return clampWorkbenchHeight(DEFAULT_WORKBENCH_HEIGHT, viewportHeight);
  const n = Number(raw);
  return Number.isFinite(n) && n > 0
    ? clampWorkbenchHeight(n, viewportHeight)
    : clampWorkbenchHeight(DEFAULT_WORKBENCH_HEIGHT, viewportHeight);
}

/** Generates a daemon-safe workbench session id (`wb-<slug>`). */
export function makeWorkbenchId(existing: { id: string }[], seed?: number): string {
  const used = new Set(existing.map(t => t.id));
  const base = (seed ?? Date.now()).toString(36).replace(/[^a-z0-9]/gi, "").slice(-6) || "term";
  let n = existing.length + 1;
  let candidate = `wb-${n}-${base}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `wb-${n}-${base}`;
  }
  return candidate;
}

/** Readable default tab title based on shell profile and count (e.g. "PowerShell 1", "Git Bash 2"). */
export function defaultTabTitle(shellLabel: string, existing: { title: string }[]): string {
  const clean = shellLabel.trim() || "Shell";
  const taken = new Set(existing.map(t => t.title.toLowerCase()));
  if (!taken.has(clean.toLowerCase())) return clean;
  let i = 2;
  while (taken.has(`${clean} ${i}`.toLowerCase())) i += 1;
  return `${clean} ${i}`;
}

/** Shortens a working directory path to its last two segments for compact display in the bottom bar. */
export function shortCwd(cwd: string | null | undefined): string {
  const raw = (cwd || "").trim().replace(/[\\/]+$/, "");
  if (!raw) return "";
  const parts = raw.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 2) return raw;
  return `…/${parts.slice(-2).join("/")}`;
}

/** Serializes tabs for localStorage persistence (excluding transient status/generation). */
export function serializeWorkbenchTabs(tabs: WorkbenchTab[]): string {
  const slim: PersistedWorkbenchTab[] = tabs.map(t => ({
    id: t.id,
    title: t.title,
    cwd: t.cwd,
    shellProfile: t.shellProfile,
  }));
  return JSON.stringify(slim);
}

/** Restores saved tabs from localStorage, merging any live `wb-*` sessions still running in the daemon. */
export function reconcileWorkbenchTabs(
  savedRaw: string | null | undefined,
  daemonSessions: { id: string; cwd: string }[],
): WorkbenchTab[] {
  const saved: PersistedWorkbenchTab[] = [];
  if (savedRaw) {
    try {
      const parsed = JSON.parse(savedRaw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.id === "string" && item.id.startsWith("wb-")) {
            saved.push({
              id: item.id,
              title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : "Shell",
              cwd: typeof item.cwd === "string" ? item.cwd : "",
              shellProfile: typeof item.shellProfile === "string" ? item.shellProfile : "default",
            });
          }
        }
      }
    } catch { /* ignore malformed storage */ }
  }
  const byId = new Map<string, WorkbenchTab>();
  // Live daemon sessions come first so running shells survive restarts even if localStorage was cleared.
  for (const live of daemonSessions) {
    if (!live.id.startsWith("wb-")) continue;
    const prev = saved.find(s => s.id === live.id);
    byId.set(live.id, {
      id: live.id,
      title: prev?.title || defaultTabTitle("Shell", Array.from(byId.values())),
      cwd: live.cwd || prev?.cwd || "",
      shellProfile: prev?.shellProfile || "default",
      status: "connecting",
      generation: 0,
    });
  }
  // Keep saved tabs only if there were live daemon sessions or the user had explicit saved tabs.
  for (const s of saved) {
    if (!byId.has(s.id) && daemonSessions.length === 0) {
      byId.set(s.id, {
        id: s.id,
        title: s.title,
        cwd: s.cwd,
        shellProfile: s.shellProfile || "default",
        status: "connecting",
        generation: 0,
      });
    }
  }
  return Array.from(byId.values());
}

/** True when a keydown event is VS Code's Toggle Terminal shortcut (Ctrl+` / Cmd+` or Ctrl+J). */
export function isWorkbenchToggleShortcut(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): boolean {
  if (e.altKey || e.shiftKey) return false;
  if (!(e.ctrlKey || e.metaKey)) return false;
  return e.key === "`" || e.code === "Backquote";
}

/** Removes a tab and picks the next active tab id cleanly. */
export function closeWorkbenchTab(
  tabs: WorkbenchTab[],
  activeId: string | null,
  closingId: string,
): { tabs: WorkbenchTab[]; activeId: string | null } {
  const idx = tabs.findIndex(t => t.id === closingId);
  if (idx === -1) return { tabs, activeId };
  const next = tabs.filter(t => t.id !== closingId);
  if (activeId !== closingId) return { tabs: next, activeId };
  if (next.length === 0) return { tabs: next, activeId: null };
  const pick = next[Math.min(idx, next.length - 1)];
  return { tabs: next, activeId: pick.id };
}
