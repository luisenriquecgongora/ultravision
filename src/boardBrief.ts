/**
 * Board terminal (⌨ Board above the columns): one agent that coordinates the whole board. It
 * reads the state, suggests what to do next and organizes tickets; it writes no code and merges
 * nothing. Pure text and summary helpers, tested on their own; BoardTerminalPanel.tsx renders them.
 */
import type { PullRequest } from "./cardSignals";
import type { TerminalState, TerminalTail } from "./terminalState";
import type { Project, ProjectStatus, Task, TaskApproval } from "./types";
import { isBlockedStatus, isTerminalStatus } from "./viewState.ts";

/** The column panel's key for the whole board. Column keys never contain "*". */
export const BOARD_PANEL_KEY = "*board*";

export interface AttentionRow {
  task: Task;
  pr: PullRequest | undefined;
  /** Gates waiting on a person for this ticket. */
  pending: TaskApproval[];
  /** Why the ticket is listed, most urgent first. */
  reasons: string[];
}

export interface BoardSummary {
  columns: { status: ProjectStatus; count: number }[];
  /** Tickets on the board, archived ones left out. */
  total: number;
  attention: AttentionRow[];
  pendingGates: number;
  blocked: number;
  failing: number;
  running: { id: string; title: string; state: TerminalState; harness: string | null }[];
}

const STATE_TEXT: Record<TerminalState, string> = {
  limit: "at a usage limit",
  waiting: "waiting for an answer",
  plan: "plan to review",
  working: "working",
  idle: "idle",
};

/** Terminal states a person has to act on. */
const NEEDS_PERSON: TerminalState[] = ["limit", "waiting", "plan"];

/**
 * The board at a glance. `terminalIds` are its running terminals, column terminals included;
 * leave the board's own out. Finished tickets need attention only for a gate or a terminal.
 */
export function boardSummary(
  statuses: ProjectStatus[],
  tasks: Task[],
  approvals: TaskApproval[],
  prs: Record<string, PullRequest>,
  tails: Record<string, TerminalTail>,
  terminalIds: string[],
): BoardSummary {
  const byKey = new Map(statuses.map(s => [s.key, s]));
  const byId = new Map(tasks.map(t => [t.id, t]));
  const onBoard = tasks.filter(t => !t.archivedAt);
  const live = new Set(terminalIds.filter(id => tails[id]));
  const isBlocked = (t: Task) => isBlockedStatus(t.status, byKey.get(t.status));
  const isFailing = (t: Task) => !isTerminalStatus(byKey.get(t.status)) && prs[t.id]?.state === "OPEN" && prs[t.id]?.checks === "FAILURE";

  const ranked = onBoard.flatMap(task => {
    const pending = approvals.filter(a => a.taskId === task.id && a.status === "pending");
    const state = live.has(task.id) ? tails[task.id].state : null;
    // The position in this list is the urgency.
    const all = [
      state && NEEDS_PERSON.includes(state) && `terminal ${STATE_TEXT[state]}`,
      pending.length > 0 && "gate waiting",
      isFailing(task) && "CI failing",
      isBlocked(task) && "blocked",
    ];
    const reasons = all.filter((r): r is string => Boolean(r));
    return reasons.length ? [{ rank: all.findIndex(Boolean), row: { task, pr: prs[task.id], pending, reasons } }] : [];
  });
  ranked.sort((a, b) => a.rank - b.rank);
  const attention = ranked.map(r => r.row);

  return {
    columns: statuses.map(status => ({ status, count: onBoard.filter(t => t.status === status.key).length })),
    total: onBoard.length,
    attention,
    pendingGates: attention.reduce((n, r) => n + r.pending.length, 0),
    blocked: onBoard.filter(isBlocked).length,
    failing: onBoard.filter(isFailing).length,
    running: [...live].map(id => ({ id, title: byId.get(id)?.title || "column terminal", state: tails[id].state, harness: tails[id].harness })),
  };
}

/**
 * The board agent's brief. It names the board ticket (the terminal's own ticket), so the terminal
 * accepts it. It is a snapshot: the agent is told how to read the board again.
 */
export function boardBrief(boardTicket: Task, summary: BoardSummary, project: Project): string {
  const lines = [
    `UltraVision board terminal ${boardTicket.id}: the whole board ${project.name} (${project.id}).`,
    "You coordinate this board: say how it stands, suggest what to do next, and keep its tickets in order. You do not write code.",
    "",
    `Columns (${summary.total} ticket${summary.total === 1 ? "" : "s"}):`,
    ...summary.columns.map(c => `- ${c.status.label} [${c.status.key}]: ${c.count}`),
    "",
    summary.attention.length ? "Needs attention:" : "Needs attention: nothing right now.",
  ];
  for (const r of summary.attention) {
    const gates = r.pending.map(a => `${a.gateKey} -> ${a.targetBranch || "?"}`).join(", ");
    lines.push(`- ${r.task.id}: ${r.task.title}`, `    ${r.reasons.join(", ")}${gates ? ` (${gates})` : ""}${r.pr ? `  ${r.pr.url}` : ""}`);
  }
  lines.push(
    "",
    summary.running.length ? "Other terminals running on this board:" : "Other terminals running on this board: none.",
    ...summary.running.map(r => `- ${r.id}: ${r.title} (${r.harness ? `${r.harness}, ` : ""}${STATE_TEXT[r.state]})`),
    "",
    "This is a snapshot from when you were started. Read the board again before you act:",
    `- every ticket:  ultravision list --project ${project.id} --format text`,
    "- one ticket:  ultravision show <ID>  (plan:  ultravision plan <ID> --raw;  steps:  ultravision step list <ID>)",
    "",
    "Start with a short report: what needs the person first, what is stuck and why, and the 3 tickets to do next with a reason for each. Then wait for the person.",
    "",
    "When the person agrees to a change, make it with:",
    `- new ticket:  ultravision add "title" --project ${project.id} --description "..." --acceptance "..."`,
    '- change column:  ultravision status <ID> <column key> --note "why"',
    "- group under an epic:  ultravision move <ID> --parent <EPIC ID>",
    '- leave a note:  ultravision note <ID> --append --note "..."',
    "",
    "Rules:",
    "- Suggest first: change tickets only after the person agrees in this terminal.",
    "- Do not edit code, commit, push or merge. Work on a ticket belongs in that ticket's own terminal; tell the person which one to open.",
    "- Do not start other agents or terminals.",
    "- Never approve or reject a gate yourself: approvals come only from the person in the app.",
    "- Never delete or archive a ticket, and never mark one done; suggest it instead.",
    "- Another agent may be working on a ticket with a running terminal: do not change that ticket's column.",
  );
  return lines.join("\n");
}
