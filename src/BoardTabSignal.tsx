import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { advanceViewed, EMPTY_SIGNALS, loadViewed, saveViewed, tabSignal, type BoardSignals, type TabSignal } from "./boardSignals";
import type { TerminalTail } from "./terminalState";
import type { Project } from "./types";

const POLL_MS = 5000;

/** Polls every board's signals; `onScreen` is the board the person is looking at, if any. */
export function useBoardSignals(projects: Project[], tails: Record<string, TerminalTail>, onScreen: string | undefined) {
  const [signals, setSignals] = useState<BoardSignals>(EMPTY_SIGNALS);
  const viewed = useRef<Record<string, number> | null>(null);
  // Refetch at once when a terminal starts or stops, not on every line it prints.
  const terminalKey = Object.keys(tails).sort().join(",");

  useEffect(() => {
    let live = true;
    const load = async () => {
      const marks = viewed.current ?? (viewed.current = loadViewed(localStorage));
      try {
        const next = await api.boardSignals(marks, terminalKey ? terminalKey.split(",") : []);
        if (!live) return;
        const looking = document.hasFocus() ? onScreen : undefined;
        // From the current marks, not the ones sent: another poll may have moved them meanwhile.
        const moved = advanceViewed(viewed.current, next, looking);
        if (moved !== viewed.current) { viewed.current = moved; saveViewed(localStorage, moved); }
        const shown = { ...next, boards: next.boards.map(b => (b.projectId === looking ? { ...b, newUpdates: 0 } : b)) };
        // latestEvent moves with any click anywhere; only what the tabs show is worth a render.
        setSignals(prev => (JSON.stringify([prev.boards, prev.terminalBoards]) === JSON.stringify([shown.boards, shown.terminalBoards]) ? prev : shown));
      } catch { /* keep the last signals; the next poll retries */ }
    };
    void load();
    const timer = setInterval(load, POLL_MS);
    window.addEventListener("focus", load);
    return () => { live = false; clearInterval(timer); window.removeEventListener("focus", load); };
  }, [terminalKey, onScreen]);

  const tabs = useMemo(
    () => Object.fromEntries(projects.map(p => [p.id, tabSignal(p, signals, tails)])) as Record<string, TabSignal>,
    [projects, signals, tails],
  );
  return { signals, tabs };
}

/** A board tab's running-terminal count and attention dot. The tab's tooltip carries the words. */
export function BoardTabSignal({ signal }: { signal: TabSignal | undefined }) {
  if (!signal || (signal.terminals === null && !signal.dot)) return null;
  return (
    <span className="tab-signal" role="img" aria-label={signal.summary}>
      {signal.terminals !== null && <span className={`tab-signal-count ${signal.working ? "working" : signal.terminals ? "" : "none"}`}>⌨ {signal.terminals}</span>}
      {signal.dot && <span className={`tab-signal-dot ${signal.dot}`}>{signal.dot === "limit" ? "!" : signal.dot === "needs" ? "?" : ""}</span>}
    </span>
  );
}
