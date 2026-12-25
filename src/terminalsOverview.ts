/**
 * Terminals view: every running ticket, column and board terminal, grouped by board, with the
 * ones that need a person first. Pure helpers; TerminalsView.tsx renders them.
 */
import type { TerminalState, TerminalTail } from "./terminalState";
import type { Project, Task } from "./types";

type Board = Pick<Project, "id" | "name" | "hidden" | "closed">;

export interface TerminalRow {
  id: string;
  /** Null when the ticket was deleted while its terminal kept running. */
  task: Task | null;
  tail: TerminalTail;
}

export interface TerminalGroup<P extends Board = Board> {
  board: P | null;
  rows: TerminalRow[];
}

/** Only states that need a person rank; working and idle flip too often to reorder cards. */
const RANK: Partial<Record<TerminalState, number>> = { limit: 0, waiting: 1, plan: 2 };
const rank = (t: TerminalTail) => RANK[t.state] ?? 3;

/** A private board whose terminals stay out of sight: Underground, not shown, and not on screen. */
export function isPrivateBoard(board: Board | undefined, showUnderground: boolean, activeId: string | null): boolean {
  return Boolean(board?.hidden) && !showUnderground && board?.id !== activeId;
}

/**
 * Cards by board. `tasks` holds the tickets looked up so far (null: no such ticket); a terminal
 * whose ticket is not looked up yet waits, so a private one never flashes up.
 */
export function groupTerminals<P extends Board>(
  tails: Record<string, TerminalTail>,
  tasks: Record<string, Task | null>,
  projects: readonly P[],
  showUnderground: boolean,
  activeId: string | null,
): { groups: TerminalGroup<P>[]; privateCount: number } {
  const byId = new Map(projects.map(p => [p.id, p]));
  const groups = new Map<string, TerminalGroup<P>>();
  let privateCount = 0;
  for (const id of Object.keys(tails).sort()) {
    const task = tasks[id];
    if (task === undefined) continue;
    const board = task ? byId.get(task.projectId) : undefined;
    if (isPrivateBoard(board, showUnderground, activeId)) { privateCount += 1; continue; }
    const key = board?.id || "";
    if (!groups.has(key)) groups.set(key, { board: board || null, rows: [] });
    groups.get(key)!.rows.push({ id, task, tail: tails[id] });
  }
  const order = new Map(projects.map((p, i) => [p.id, i]));
  const place = (g: TerminalGroup<P>) => (g.board ? order.get(g.board.id)! : projects.length);
  const out = [...groups.values()];
  for (const g of out) g.rows.sort((a, b) => rank(a.tail) - rank(b.tail));
  out.sort((a, b) => rank(a.rows[0].tail) - rank(b.rows[0].tail) || place(a) - place(b));
  return { groups: out, privateCount };
}

/** Running terminals the Terminals button counts: all but those of private boards. */
export function visibleTerminalCount(ids: string[], boardOf: Record<string, string>, projects: readonly Board[], showUnderground: boolean, activeId: string | null): number {
  const byId = new Map(projects.map(p => [p.id, p]));
  return ids.filter(id => !isPrivateBoard(byId.get(boardOf[id]), showUnderground, activeId)).length;
}
