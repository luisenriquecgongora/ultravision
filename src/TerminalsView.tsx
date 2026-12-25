import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { TerminalPanel } from "./TerminalPanel";
import { groupTerminals } from "./terminalsOverview";
import { attentionSummary, liveStatus, type TerminalTail } from "./terminalState";
import type { Project, Task } from "./types";

/**
 * Terminals workspace view: a live card per running terminal on every board, and the real
 * terminal of the card you click beside them.
 */
export function TerminalsView({ projects, tails, showUnderground, activeProjectId, onOpenTask, onOpenBoard, onRunningChange }: {
  projects: Project[];
  tails: Record<string, TerminalTail>;
  showUnderground: boolean;
  activeProjectId: string | null;
  onOpenTask: (taskId: string) => void;
  onOpenBoard: (projectId: string) => void;
  onRunningChange: (taskId: string, alive: boolean) => void;
}) {
  const [tasks, setTasks] = useState<Record<string, Task | null>>({});
  const [selected, setSelected] = useState<Task | null>(null);
  const ids = Object.keys(tails).sort().join(",");

  // Tickets come from every board, so look them up by id; again now and then for renames and moves.
  useEffect(() => {
    let live = true;
    const load = async () => {
      const found = await Promise.all((ids ? ids.split(",") : []).map(async id => {
        // A failed lookup stays unknown (the next one retries); only a missing ticket is null.
        try { return [[id, await api.getTask(id)] as const]; } catch { return []; }
      }));
      if (live) setTasks(prev => ({ ...prev, ...Object.fromEntries(found.flat()) }));
    };
    void load();
    const timer = setInterval(load, 15_000);
    return () => { live = false; clearInterval(timer); };
  }, [ids]);

  const { groups, privateCount } = useMemo(
    () => groupTerminals(tails, tasks, projects, showUnderground, activeProjectId),
    [tails, tasks, projects, showUnderground, activeProjectId],
  );
  const shown = groups.flatMap(g => g.rows.map(r => r.id));
  const counts = attentionSummary(tails, shown);
  const needYou = counts.limit + counts.waiting + counts.plan;
  const selectedBoard = projects.find(p => p.id === selected?.projectId);

  return (
    <div className={`terminals-view ${selected ? "with-terminal" : ""}`}>
      <div className="terminals-cards">
        <div className="terminals-head">
          <strong>Open terminals</strong>
          <span className="pill">{shown.length} running</span>
          {needYou > 0 && <span className="pill column-stat-gate">{needYou} need{needYou === 1 ? "s" : ""} you</span>}
          {counts.working > 0 && <span className="pill">{counts.working} working</span>}
        </div>
        {privateCount > 0 && <div className="muted terminals-note">{privateCount} more on Underground boards. Show the Underground (⛏ in the tab bar) to see {privateCount === 1 ? "it" : "them"}.</div>}
        {shown.length === 0 && <div className="muted terminals-empty">No terminals are running. Open one from a ticket, a column (⌨) or the ⌨ Board button.</div>}
        {groups.map(({ board, rows }) => (
          <section key={board?.id || "none"}>
            <h3 className="terminals-board">
              {board?.name || "Deleted tickets"} <span className="muted">{rows.length}</span>
              {board?.closed && <span className="pill">closed board</span>}
            </h3>
            <div className="terminals-grid">
              {rows.map(({ id, task, tail }) => {
                const status = liveStatus(tail);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`terminal-card ${selected?.id === id ? "active" : ""}`}
                    aria-pressed={selected?.id === id}
                    disabled={!task}
                    title={task ? "Open this terminal" : "Its ticket was deleted: restore it from the Trash to open the terminal"}
                    onClick={() => setSelected(task)}
                  >
                    <span className="terminal-card-head">
                      <span className="mono muted">{id}</span>
                      <span className={`live-badge ${status.tone}`} title={status.title}>{status.label}</span>
                    </span>
                    <span className="terminal-card-title">{task?.title || "Deleted ticket"}</span>
                    <span className="terminal-card-lines mono">{tail.lines.join("\n") || "No output yet"}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {selected && (
        <aside className="terminals-focus" aria-label={`Terminal of ${selected.id}`}>
          <div className="terminals-head">
            <span className="mono muted">{selected.id}</span>
            <strong className="terminals-focus-title" title={selected.title}>{selected.title}</strong>
            {selectedBoard && (selected.kind === "column"
              ? <button className="ghost" onClick={() => onOpenBoard(selectedBoard.id)}>Go to board</button>
              : <button className="ghost" onClick={() => onOpenTask(selected.id)}>Open ticket</button>)}
            <button className="ghost" onClick={() => setSelected(null)} aria-label="Close this terminal view" title="Back to the cards. The terminal keeps running.">✕</button>
          </div>
          <TerminalPanel key={selected.id} task={selected} onRunningChange={onRunningChange} />
        </aside>
      )}
    </div>
  );
}
