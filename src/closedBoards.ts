/**
 * Closed boards: put away, not deleted. A closed board leaves the tabs, HQ tower, Calendar,
 * Timeline and ticket search until it is opened again from the File menu. Separate from the
 * Underground (underground.ts), which hides private boards behind one switch.
 */
import type { PlanPeriod, Project } from "./types";

type Closable = Pick<Project, "id" | "closed">;

export function openBoards<P extends Closable>(projects: readonly P[]): P[] {
  return projects.filter(p => !p.closed);
}

/** The board to show after closing `id`: its neighbour in the tabs, else any open board. */
export function boardAfterClosing<P extends Closable>(tabs: readonly P[], projects: readonly P[], id: string): P | null {
  const at = tabs.findIndex(p => p.id === id);
  return (at >= 0 && (tabs[at + 1] || tabs[at - 1])) || openBoards(projects).find(p => p.id !== id) || null;
}

/** Calendar and timeline periods, without those that belong to a closed board. */
export function openPeriods<T extends Pick<PlanPeriod, "projectId">>(periods: readonly T[], closedIds: ReadonlySet<string>): T[] {
  return periods.filter(p => !p.projectId || !closedIds.has(p.projectId));
}
