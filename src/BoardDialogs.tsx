import { useState, type ReactNode } from "react";
import type { Project } from "./types";

/** Dialogs for closing a board and opening it again (closedBoards.ts). */
export function BoardDialog({ label, onCancel, children }: { label: string; onCancel: () => void; children: ReactNode }) {
  return (
    <div className="palette-overlay" style={{ zIndex: 70 }} onClick={onCancel} onKeyDown={e => { if (e.key === "Escape") onCancel(); }}>
      <div className="modal board-dialog" role="dialog" aria-modal="true" aria-label={label} onClick={e => e.stopPropagation()}>
        <strong>{label}</strong>
        {children}
      </div>
    </div>
  );
}

/** Asked only when the board still has terminals running. */
export function CloseBoardDialog({ board, running, onConfirm, onCancel }: {
  board: Project;
  running: number;
  onConfirm: (stopTerminals: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const confirm = async (stop: boolean) => { setBusy(true); try { await onConfirm(stop); } finally { setBusy(false); } };
  const them = running === 1 ? "it" : "them";
  return (
    <BoardDialog label={`Close ${board.name}?`} onCancel={onCancel}>
      <p>{running} terminal{running === 1 ? " is" : "s are"} still running on this board. If you keep {them} running, you can find {them} in the Terminals view.</p>
      <p className="muted">Closing deletes nothing. Open the board again from File &gt; Open Closed Board.</p>
      <div className="board-dialog-actions">
        <button className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>
        <button disabled={busy} onClick={() => confirm(true)}>Stop {them} and close</button>
        <button className="primary" autoFocus disabled={busy} onClick={() => confirm(false)}>Keep running and close</button>
      </div>
    </BoardDialog>
  );
}

/** File > Open Closed Board. Private (Underground) boards are listed only while the Underground is shown. */
export function OpenBoardDialog({ boards, showUnderground, onOpen, onCancel }: {
  boards: Project[];
  showUnderground: boolean;
  onOpen: (id: string) => void;
  onCancel: () => void;
}) {
  const listed = boards.filter(b => showUnderground || !b.hidden);
  const kept = boards.length - listed.length;
  return (
    <BoardDialog label="Open a closed board" onCancel={onCancel}>
      {listed.length === 0
        ? <p className="muted">No closed boards. To close one, right-click its tab and choose Close board.</p>
        : (
          <ul className="board-dialog-list">
            {listed.map((b, i) => (
              <li key={b.id}><button type="button" autoFocus={i === 0} onClick={() => onOpen(b.id)}>{b.hidden ? "⛏" : "📁"} {b.name}</button></li>
            ))}
          </ul>
        )}
      {kept > 0 && <p className="muted">{kept} closed private board{kept === 1 ? " is" : "s are"} not listed. Show the Underground (⛏ in the tab bar) first.</p>}
      <div className="board-dialog-actions"><button className="ghost" onClick={onCancel}>Cancel</button></div>
    </BoardDialog>
  );
}

/** Asked when a pinned ticket or a terminal leads to a closed board. */
export function ReopenBoardDialog({ board, onConfirm, onCancel }: { board: Project; onConfirm: () => void; onCancel: () => void }) {
  return (
    <BoardDialog label={`Open ${board.name} again?`} onCancel={onCancel}>
      <p>This ticket is on a closed board. Opening the board brings its tab back.</p>
      <div className="board-dialog-actions">
        <button className="ghost" onClick={onCancel}>Cancel</button>
        <button className="primary" autoFocus onClick={onConfirm}>Open board</button>
      </div>
    </BoardDialog>
  );
}
