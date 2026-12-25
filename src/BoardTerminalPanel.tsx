import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { boardBrief, boardSummary } from "./boardBrief";
import type { PullRequest } from "./cardSignals";
import { GateRow } from "./ColumnPanel";
import { TerminalPanel } from "./TerminalPanel";
import type { TerminalTail } from "./terminalState";
import type { Project, ProjectStatus, Task, TaskApproval } from "./types";

/**
 * Board panel (the ⌨ Board button): in place of one ticket, the board's column counts, the
 * tickets that need a person, and one terminal whose agent coordinates the whole board.
 */
export function BoardTerminalPanel({ project, statuses, tickets, approvals, prs, tails, terminalIds, onClose, onOpenTicket, onOpenColumn, onDecided, onRunningChange }: {
  project: Project;
  statuses: ProjectStatus[];
  tickets: Task[];
  approvals: TaskApproval[];
  prs: Record<string, PullRequest>;
  tails: Record<string, TerminalTail>;
  /** Running terminals on this board, column terminals and the board's own included. */
  terminalIds: string[];
  onClose: () => void;
  onOpenTicket: (id: string) => void;
  onOpenColumn: (statusKey: string) => void;
  onDecided: (ap: TaskApproval, decision: "approved" | "rejected") => Promise<void>;
  onRunningChange: (taskId: string, alive: boolean) => void;
}) {
  const [boardTicket, setBoardTicket] = useState<Task | null>(null);
  const [error, setError] = useState("");
  const summary = useMemo(
    () => boardSummary(statuses, tickets, approvals, prs, tails, terminalIds.filter(id => id !== boardTicket?.id)),
    [statuses, tickets, approvals, prs, tails, terminalIds, boardTicket?.id],
  );

  useEffect(() => {
    let live = true;
    setBoardTicket(null);
    setError("");
    api.boardTicket(project.id)
      .then(t => { if (live) setBoardTicket(t); })
      .catch(e => { if (live) setError(String(e?.message || e)); });
    return () => { live = false; };
  }, [project.id]);

  return (
    <div className="column-panel">
      <div className="detail-head stacked">
        <div>
          <div className="mono muted" style={{ fontSize: 11, marginBottom: 4 }}>{boardTicket?.id || "board"} · whole board</div>
          <h2 style={{ margin: 0, fontSize: 16 }}>{project.name}</h2>
        </div>
        <div className="detail-actions">
          <button className="ghost" onClick={onClose} aria-label="Close board panel">✕</button>
        </div>
      </div>

      <div className="column-stats">
        {summary.columns.map(({ status, count }) => (
          <button key={status.key} type="button" className="pill board-column-count" title={`Open the ${status.label} column panel`} onClick={() => onOpenColumn(status.key)}>
            <span className="status-dot" style={{ background: status.color }} /> {status.label} {count}
          </button>
        ))}
      </div>
      <div className="column-stats">
        <span className="pill">{summary.running.length} other terminal{summary.running.length === 1 ? "" : "s"} running</span>
        {summary.pendingGates > 0 && <span className="pill column-stat-gate">{summary.pendingGates} gate{summary.pendingGates === 1 ? "" : "s"} waiting</span>}
        {summary.failing > 0 && <span className="pill column-stat-fail">{summary.failing} CI failing</span>}
        {summary.blocked > 0 && <span className="pill">{summary.blocked} blocked</span>}
      </div>
      {error && <div className="trash-error" style={{ margin: 0 }}>{error}</div>}

      <div className="section-title">Needs attention</div>
      {summary.attention.length === 0
        ? <div className="muted">Nothing needs you on this board.</div>
        : (
          <ul className="column-list board-attention">
            {summary.attention.map(({ task, pending, reasons }) => (
              <li key={task.id} className={pending.length ? "has-gate" : ""}>
                <div className="column-row-main">
                  <button type="button" className="column-row-id mono" title="Open the ticket" onClick={() => onOpenTicket(task.id)}>{task.id}</button>
                  <span className="column-row-title" title={task.title}>{task.title}</span>
                  <span className="board-reason">{reasons.join(" · ")}</span>
                </div>
                {pending.map(ap => <GateRow key={ap.id} approval={ap} onDecided={onDecided} onError={setError} />)}
              </li>
            ))}
          </ul>
        )}

      <div className="column-terminal">
        <div className="section-title">Board terminal</div>
        <p className="muted column-terminal-hint">
          Start an agent here to coordinate the board: it reports what needs you, suggests what to do next, and organizes tickets when you agree. It is told not to write code or merge.
        </p>
        {boardTicket
          ? <TerminalPanel key={boardTicket.id} task={boardTicket} onRunningChange={onRunningChange} buildPrompt={() => boardBrief(boardTicket, summary, project)} />
          : !error && <div className="muted">Opening the board terminal…</div>}
      </div>
    </div>
  );
}
