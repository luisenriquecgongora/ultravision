/**
 * What every board tab shows, open or not: how many terminals run on the board and one dot for
 * the most urgent thing on it. Pure helpers; BoardTabSignal.tsx polls and renders them.
 */
import { featureEnabled } from "./boardPresets.ts";
import { attentionSummary, type TerminalTail } from "./terminalState.ts";

/** Answer of the `board_signals` command (db::BoardSignals). */
export interface BoardSignals {
  latestEvent: number;
  boards: { projectId: string; pendingGates: number; newUpdates: number }[];
  terminalBoards: Record<string, string>;
}

export const EMPTY_SIGNALS: BoardSignals = { latestEvent: 0, boards: [], terminalBoards: {} };

/** Most urgent first: a usage limit, then something waiting on the person, then unseen updates. */
export type TabDot = "limit" | "needs" | "updates";

export interface TabSignal {
  /** Running terminals, or null when the board has terminals switched off and none runs. */
  terminals: number | null;
  working: boolean;
  dot: TabDot | null;
  /** The breakdown in words, for the tooltip and screen readers. */
  summary: string;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Tickets of this board with a running terminal, column terminals included. */
export function terminalsOnBoard(signals: BoardSignals, projectId: string | undefined): string[] {
  return Object.keys(signals.terminalBoards).filter(id => signals.terminalBoards[id] === projectId);
}

export function tabSignal(
  project: { id: string; disabledFeatures?: string[] },
  signals: BoardSignals,
  tails: Record<string, TerminalTail>,
): TabSignal {
  const live = terminalsOnBoard(signals, project.id).filter(id => tails[id]);
  const states = attentionSummary(tails, live);
  const board = signals.boards.find(b => b.projectId === project.id);
  const gates = featureEnabled(project, "gates") ? board?.pendingGates || 0 : 0;
  const updates = board?.newUpdates || 0;
  const terminals = live.length || featureEnabled(project, "terminal") ? live.length : null;
  const dot: TabDot | null = states.limit ? "limit" : states.waiting || states.plan || gates ? "needs" : updates ? "updates" : null;
  const parts = [
    terminals !== null && (terminals ? `${plural(terminals, "terminal")} running` : "No terminals running"),
    states.limit && `${states.limit} at a usage limit`,
    states.waiting && `${states.waiting} waiting for your answer`,
    states.plan && `${plural(states.plan, "plan")} to review`,
    gates && `${plural(gates, "gate")} waiting for approval`,
    states.working && `${states.working} working`,
    states.idle && `${states.idle} idle`,
    updates && plural(updates, "new update"),
  ];
  return { terminals, working: states.working > 0, dot, summary: parts.filter(Boolean).join(" · ") };
}

const VIEWED_KEY = "jefecito.boardViewed";

/** Last event id seen on each board, on this device. */
export function loadViewed(store: Pick<Storage, "getItem">): Record<string, number> {
  try {
    const raw = JSON.parse(store.getItem(VIEWED_KEY) || "{}");
    return Object.fromEntries(Object.entries(raw || {}).filter((e): e is [string, number] => Number.isInteger(e[1])));
  } catch { return {}; }
}

export function saveViewed(store: Pick<Storage, "setItem">, viewed: Record<string, number>): void {
  try { store.setItem(VIEWED_KEY, JSON.stringify(viewed)); } catch { /* storage full or blocked: marks last until restart */ }
}

/**
 * Marks after a poll: the board on screen is seen up to now, and a board without a mark starts
 * at now, so old history never shows as new. Returns the same object when nothing changed.
 */
export function advanceViewed(viewed: Record<string, number>, signals: BoardSignals, onScreen: string | undefined): Record<string, number> {
  const move = signals.boards.filter(b => viewed[b.projectId] === undefined || (b.projectId === onScreen && viewed[b.projectId] !== signals.latestEvent));
  return move.length ? { ...viewed, ...Object.fromEntries(move.map(b => [b.projectId, signals.latestEvent])) } : viewed;
}
