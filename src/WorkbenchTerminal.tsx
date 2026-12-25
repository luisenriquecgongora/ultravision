import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import { api } from "./api";
import { acceptFileDrops } from "./terminalDrop";
import type { ShellProfile } from "./types";
import {
  chunksAfterSnapshot,
  clipboardKey,
  createTerminalWriter,
  createWheelAccumulator,
  pasteHasText,
  TERMINAL_OPTIONS,
  TerminalChunk,
  wheelCellCoords,
  wheelReportSequence,
} from "./terminalState";
import {
  clampWorkbenchHeight,
  closeWorkbenchTab,
  DEFAULT_WORKBENCH_HEIGHT,
  defaultTabTitle,
  isWorkbenchToggleShortcut,
  makeWorkbenchId,
  parseSavedWorkbenchHeight,
  reconcileWorkbenchTabs,
  serializeWorkbenchTabs,
  shortCwd,
  WORKBENCH_HEIGHT_KEY,
  WORKBENCH_OPEN_KEY,
  WORKBENCH_TABS_KEY,
  WorkbenchStatus,
  WorkbenchTab,
} from "./workbenchState";

/** Single mounted xterm.js instance for a Workbench tab. Stays mounted while minimized so shells never flicker or lose output. */
function WorkbenchTerminalSession({
  tab,
  active,
  panelOpen,
  projectId,
  clearSeq,
  onMeta,
}: {
  tab: WorkbenchTab;
  active: boolean;
  panelOpen: boolean;
  projectId: string | null;
  clearSeq: number;
  onMeta: (id: string, patch: { status?: WorkbenchStatus; cwd?: string }) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const onMetaRef = useRef(onMeta);
  onMetaRef.current = onMeta;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const sid = tab.id;
    const term = new Terminal(TERMINAL_OPTIONS);
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = "11";
    term.open(el);
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      term.loadAddon(webgl);
    } catch { /* DOM renderer fallback */ }
    fitRef.current = fit;
    termRef.current = term;
    try { fit.fit(); } catch { /* hidden initially */ }

    const writer = createTerminalWriter(data => api.terminalWrite(sid, data));
    let mouseEncoding: "default" | "sgr" | "sgr_pixels" = "default";
    const decset = term.parser.registerCsiHandler({ prefix: "?", final: "h" }, params => {
      for (const p of params) {
        const code = Array.isArray(p) ? p[0] : p;
        if (code === 1006) mouseEncoding = "sgr";
        else if (code === 1016) mouseEncoding = "sgr_pixels";
      }
      return false;
    });
    const decrst = term.parser.registerCsiHandler({ prefix: "?", final: "l" }, params => {
      for (const p of params) {
        const code = Array.isArray(p) ? p[0] : p;
        if (code === 1006 || code === 1016) mouseEncoding = "default";
      }
      return false;
    });
    const ris = term.parser.registerEscHandler({ final: "c" }, () => {
      mouseEncoding = "default";
      return false;
    });

    term.attachCustomKeyEventHandler(e => {
      // Allow Ctrl+` to bubble up so VS Code toggle shortcut always works even while focused in terminal.
      if (isWorkbenchToggleShortcut(e)) return false;
      return clipboardKey(e, term.hasSelection()) === null;
    });

    const wheelAcc = createWheelAccumulator();
    term.attachCustomWheelEventHandler(ev => {
      const mouseMode = term.modes.mouseTrackingMode;
      const altScreen = term.buffer.active.type === "alternate";
      if (mouseMode === "none" && !altScreen) return true;
      if (mouseMode !== "none" && mouseEncoding === "sgr_pixels") return true;
      if (ev.deltaY === 0) return false;
      const screen = term.element?.querySelector(".xterm-screen") ?? term.element;
      const rect = screen?.getBoundingClientRect();
      const { col, row } = rect
        ? wheelCellCoords(ev.clientX, ev.clientY, rect, term.cols, term.rows)
        : { col: 1, row: 1 };
      const steps = wheelAcc.consume(ev.deltaY, ev.deltaMode, term.rows);
      const seq = wheelReportSequence({
        steps,
        col,
        row,
        mouseMode,
        sgrMouse: mouseEncoding === "sgr",
        altScreen,
        appCursor: term.modes.applicationCursorKeysMode,
        shiftKey: ev.shiftKey,
        altKey: ev.altKey,
        ctrlKey: ev.ctrlKey,
      });
      if (seq === null) return true;
      if (seq) writer.send(seq);
      ev.preventDefault();
      ev.stopPropagation();
      return false;
    });

    const onPaste = (e: ClipboardEvent) => {
      if (e.clipboardData && !pasteHasText(Array.from(e.clipboardData.types))) {
        e.preventDefault();
        e.stopPropagation();
        writer.send("\x16");
      }
    };
    term.element?.addEventListener("paste", onPaste, true);

    const stopDrops = acceptFileDrops(el, {
      save: (name, data) => api.saveDroppedFile(sid, name, data),
      insert: text => { term.paste(text); term.focus(); },
      report: message => { if (message) term.write(`\r\n\x1b[31m[${message}]\x1b[0m\r\n`); },
    });

    let disposed = false;
    let snapshotEnd: number | null = null;
    const pending: TerminalChunk[] = [];
    const unlisten: Array<() => void> = [];

    listen<TerminalChunk>("terminal-output", e => {
      if (e.payload.taskId !== sid) return;
      if (snapshotEnd === null) pending.push(e.payload);
      else term.write(e.payload.data);
    }).then(u => (disposed ? u() : unlisten.push(u)));

    listen<{ taskId: string; code: number | null }>("terminal-exit", e => {
      if (e.payload.taskId !== sid) return;
      term.write(`\r\n\x1b[2m[process exited${e.payload.code === null ? "" : ` with code ${e.payload.code}`}]\x1b[0m\r\n`);
      onMetaRef.current(sid, { status: "exited" });
    }).then(u => (disposed ? u() : unlisten.push(u)));

    const input = term.onData(data => { writer.send(data); });
    const binary = term.onBinary(data => { writer.send(data); });
    const resized = term.onResize(({ cols, rows }) => {
      if (cols > 0 && rows > 0) api.terminalResize(sid, cols, rows).catch(() => {});
    });

    onMetaRef.current(sid, { status: "connecting" });
    api.workbenchTerminalOpen(sid, Math.max(40, term.cols), Math.max(10, term.rows), {
      cwd: tab.cwd || null,
      projectId,
      shellProfile: tab.shellProfile || null,
    })
      .then(snap => {
        if (disposed) return;
        if (snap.data) term.write(snap.data);
        for (const c of chunksAfterSnapshot(sid, snap.end, pending)) term.write(c.data);
        snapshotEnd = snap.end;
        onMetaRef.current(sid, { status: "running", cwd: snap.cwd });
        try { fit.fit(); } catch { /* ignore */ }
      })
      .catch(e => {
        if (disposed) return;
        term.write(`\r\n\x1b[31m[failed to start shell: ${String(e?.message || e)}]\x1b[0m\r\n`);
        onMetaRef.current(sid, { status: "error" });
      });

    const observer = new ResizeObserver(() => {
      try {
        if (el.offsetWidth > 0 && el.offsetHeight > 0) fit.fit();
      } catch { /* hidden */ }
    });
    observer.observe(el);

    return () => {
      disposed = true;
      stopDrops();
      writer.dispose();
      observer.disconnect();
      term.element?.removeEventListener("paste", onPaste, true);
      decset.dispose();
      decrst.dispose();
      ris.dispose();
      input.dispose();
      binary.dispose();
      resized.dispose();
      unlisten.forEach(u => u());
      fitRef.current = null;
      termRef.current = null;
      term.dispose();
    };
  }, [tab.id, tab.generation]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-fit and focus immediately whenever this tab becomes visible or the Workbench expands.
  useEffect(() => {
    if (!active || !panelOpen) return;
    const raf = requestAnimationFrame(() => {
      try { fitRef.current?.fit(); } catch { /* ignore */ }
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [active, panelOpen]);

  useEffect(() => {
    if (clearSeq > 0 && active) termRef.current?.clear();
  }, [clearSeq, active]);

  return (
    <div
      ref={host}
      className={`wb-term-host ${active ? "active" : ""}`}
      aria-hidden={!active}
    />
  );
}

export interface WorkbenchTerminalProps {
  activeProjectId: string | null;
  activeProjectName: string;
  projectPaths: string[];
}

/**
 * VS Code-style bottom Workbench terminal panel (independent of per-ticket terminals).
 * Minimizes/squishes down to a slim bottom bar with an Open button; expands with multi-tab
 * shells, shell profile picker, folder selector, drag-to-resize top handle, and maximize toggle.
 */
export function WorkbenchTerminal({
  activeProjectId,
  activeProjectName,
  projectPaths,
}: WorkbenchTerminalProps) {
  const [open, setOpen] = useState<boolean>(() => {
    try { return localStorage.getItem(WORKBENCH_OPEN_KEY) === "1"; } catch { return false; }
  });
  const [maximized, setMaximized] = useState(false);
  const [height, setHeight] = useState<number>(() => {
    try {
      return parseSavedWorkbenchHeight(localStorage.getItem(WORKBENCH_HEIGHT_KEY), window.innerHeight);
    } catch {
      return DEFAULT_WORKBENCH_HEIGHT;
    }
  });
  const [resizing, setResizing] = useState(false);
  const [tabs, setTabs] = useState<WorkbenchTab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<ShellProfile[]>([]);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [cwdMenuOpen, setCwdMenuOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [clearSeq, setClearSeq] = useState(0);
  const hydrated = useRef(false);

  const defaultCwd = projectPaths[0] || "";
  const defaultProfile = profiles[0] || { key: "default", label: "Shell", argv: [] };

  // Persist open state & height.
  useEffect(() => {
    try { localStorage.setItem(WORKBENCH_OPEN_KEY, open ? "1" : "0"); } catch { /* ignore */ }
  }, [open]);

  useEffect(() => {
    try { localStorage.setItem(WORKBENCH_HEIGHT_KEY, String(height)); } catch { /* ignore */ }
  }, [height]);

  useEffect(() => {
    if (!hydrated.current) return;
    try { localStorage.setItem(WORKBENCH_TABS_KEY, serializeWorkbenchTabs(tabs)); } catch { /* ignore */ }
  }, [tabs]);

  // Load shell profiles and reconnect any running daemon Workbench sessions once on mount.
  useEffect(() => {
    let live = true;
    api.listShellProfiles().then(ps => { if (live) setProfiles(ps); }).catch(() => {});
    api.workbenchTerminalList()
      .then(sessions => {
        if (!live) return;
        let savedRaw: string | null = null;
        try { savedRaw = localStorage.getItem(WORKBENCH_TABS_KEY); } catch { /* ignore */ }
        const initial = reconcileWorkbenchTabs(savedRaw, sessions);
        hydrated.current = true;
        if (initial.length > 0) {
          setTabs(initial);
          setActiveId(prev => prev ?? initial[0].id);
        }
      })
      .catch(() => {
        hydrated.current = true;
      });
    return () => { live = false; };
  }, []);

  const addTab = useCallback((opts?: { cwd?: string; profile?: ShellProfile }) => {
    const prof = opts?.profile || defaultProfile;
    const cwd = opts?.cwd ?? defaultCwd;
    setTabs(prev => {
      const id = makeWorkbenchId(prev);
      const title = defaultTabTitle(prof.label, prev);
      const next: WorkbenchTab = {
        id,
        title,
        cwd,
        shellProfile: prof.key,
        status: "connecting",
        generation: 0,
      };
      setActiveId(id);
      return [...prev, next];
    });
    setOpen(true);
    setProfileMenuOpen(false);
    setCwdMenuOpen(false);
  }, [defaultCwd, defaultProfile]);

  const handleOpen = useCallback(() => {
    setOpen(true);
    if (tabs.length === 0) {
      addTab();
    }
  }, [tabs.length, addTab]);

  const handleMinimize = useCallback(() => {
    setOpen(false);
    setMaximized(false);
    setProfileMenuOpen(false);
    setCwdMenuOpen(false);
  }, []);

  const toggleOpen = useCallback(() => {
    if (open) handleMinimize();
    else handleOpen();
  }, [open, handleMinimize, handleOpen]);

  // Global VS Code shortcut: Ctrl+` toggles Workbench open/minimized.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isWorkbenchToggleShortcut(e)) {
        e.preventDefault();
        toggleOpen();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [toggleOpen]);

  // Keep height clamped if window resizes.
  useEffect(() => {
    const onResize = () => setHeight(h => clampWorkbenchHeight(h, window.innerHeight));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    setMaximized(false);
    setResizing(true);
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: PointerEvent) => {
      const delta = startY - ev.clientY;
      setHeight(clampWorkbenchHeight(startH + delta, window.innerHeight));
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleTabMeta = useCallback((id: string, patch: { status?: WorkbenchStatus; cwd?: string }) => {
    setTabs(prev => prev.map(t => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  const killTab = async (id: string) => {
    await api.terminalClose(id).catch(() => {});
    setTabs(prev => {
      const res = closeWorkbenchTab(prev, activeId, id);
      setActiveId(res.activeId);
      if (res.tabs.length === 0) {
        setOpen(false);
        setMaximized(false);
      }
      return res.tabs;
    });
  };

  const restartTab = (id: string) => {
    setTabs(prev => prev.map(t => (t.id === id ? { ...t, generation: t.generation + 1, status: "connecting" } : t)));
  };

  const activeTab = useMemo(() => tabs.find(t => t.id === activeId) || tabs[0] || null, [tabs, activeId]);
  const runningCount = useMemo(() => tabs.filter(t => t.status === "running").length, [tabs]);
  const uniquePaths = useMemo(() => Array.from(new Set(projectPaths.filter(Boolean))), [projectPaths]);

  return (
    <section
      className={`workbench-dock ${open ? "open" : "minimized"} ${maximized ? "maximized" : ""} ${resizing ? "resizing" : ""}`}
      style={open && !maximized ? { height } : undefined}
      aria-label="Workbench Terminal"
    >
      {open && (
        <div
          className="workbench-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize Workbench terminal height"
          aria-valuenow={height}
          title="Drag to resize Workbench · double-click to reset height"
          onPointerDown={startResize}
          onDoubleClick={() => { setMaximized(false); setHeight(DEFAULT_WORKBENCH_HEIGHT); }}
        />
      )}

      {/* Persistent header / squished bottom bar */}
      <div
        className="workbench-bar"
        onClick={() => { if (!open) handleOpen(); }}
        title={!open ? "Click to open Workbench terminal (Ctrl+`)" : undefined}
      >
        <div className="workbench-bar-left" onClick={e => { if (open) e.stopPropagation(); }}>
          <button
            type="button"
            className="workbench-brand-btn"
            onClick={e => { e.stopPropagation(); toggleOpen(); }}
            title={open ? "Minimize Workbench to bottom bar (Ctrl+`)" : "Open Workbench terminal (Ctrl+`)"}
          >
            <span className="workbench-prompt-glyph" aria-hidden="true">&gt;_</span>
            <span className="workbench-title">WORKBENCH</span>
          </button>

          {open ? (
            <div className="workbench-tabs" role="tablist" aria-label="Workbench terminal sessions">
              {tabs.map(t => {
                const isActive = activeTab?.id === t.id;
                return (
                  <div
                    key={t.id}
                    role="tab"
                    aria-selected={isActive}
                    className={`wb-tab ${isActive ? "active" : ""} status-${t.status}`}
                    onClick={() => setActiveId(t.id)}
                    onDoubleClick={e => { e.stopPropagation(); setRenamingId(t.id); setRenameDraft(t.title); }}
                    title={`${t.title}${t.cwd ? `\n${t.cwd}` : ""}\nDouble-click to rename`}
                  >
                    <span className={`wb-dot status-${t.status}`} />
                    {renamingId === t.id ? (
                      <input
                        className="wb-tab-rename"
                        autoFocus
                        value={renameDraft}
                        size={Math.max(6, renameDraft.length + 1)}
                        onClick={e => e.stopPropagation()}
                        onChange={e => setRenameDraft(e.target.value)}
                        onKeyDown={e => {
                          e.stopPropagation();
                          if (e.key === "Enter") {
                            const next = renameDraft.trim();
                            if (next) setTabs(prev => prev.map(x => (x.id === t.id ? { ...x, title: next } : x)));
                            setRenamingId(null);
                          } else if (e.key === "Escape") {
                            setRenamingId(null);
                          }
                        }}
                        onBlur={() => {
                          const next = renameDraft.trim();
                          if (next) setTabs(prev => prev.map(x => (x.id === t.id ? { ...x, title: next } : x)));
                          setRenamingId(null);
                        }}
                      />
                    ) : (
                      <span className="wb-tab-label">{t.title}</span>
                    )}
                    <button
                      type="button"
                      className="wb-tab-close"
                      aria-label={`Close ${t.title}`}
                      title="Kill terminal"
                      onClick={e => { e.stopPropagation(); void killTab(t.id); }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}

              <div className="wb-new-group">
                <button
                  type="button"
                  className="wb-icon-btn"
                  title={`New terminal in ${shortCwd(defaultCwd) || activeProjectName || "home"}`}
                  onClick={() => addTab()}
                >
                  +
                </button>
                {profiles.length > 1 && (
                  <div className="wb-menu-wrap">
                    <button
                      type="button"
                      className="wb-icon-btn wb-caret-btn"
                      title="Launch profile (PowerShell, CMD, Git Bash…)"
                      aria-expanded={profileMenuOpen}
                      onClick={() => { setProfileMenuOpen(v => !v); setCwdMenuOpen(false); }}
                    >
                      ▾
                    </button>
                    {profileMenuOpen && (
                      <div className="wb-popover">
                        <div className="wb-popover-head">Shell profile</div>
                        {profiles.map(p => (
                          <button key={p.key} type="button" onClick={() => addTab({ profile: p })}>
                            <span>&gt;_ {p.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="workbench-minimized-meta">
              <span className="wb-status-pill">
                <span className={`wb-dot ${runningCount > 0 ? "status-running" : "status-idle"}`} />
                {runningCount > 0
                  ? `${runningCount} active${activeTab ? ` · ${activeTab.title}` : ""}`
                  : "Ready · Ctrl+`"}
              </span>
              {activeTab?.cwd && (
                <span className="mono muted wb-cwd-chip" title={activeTab.cwd}>
                  {shortCwd(activeTab.cwd)}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="workbench-bar-right" onClick={e => e.stopPropagation()}>
          {open && activeTab?.cwd && (
            <span className="mono muted wb-cwd-chip" title={activeTab.cwd}>
              📁 {shortCwd(activeTab.cwd)}
            </span>
          )}
          {open && uniquePaths.length > 1 && (
            <div className="wb-menu-wrap">
              <button
                type="button"
                className="wb-action-btn"
                title="Open a new terminal in another project folder"
                onClick={() => { setCwdMenuOpen(v => !v); setProfileMenuOpen(false); }}
              >
                📂 Folder ▾
              </button>
              {cwdMenuOpen && (
                <div className="wb-popover wb-popover-right">
                  <div className="wb-popover-head">New terminal in folder</div>
                  {uniquePaths.map(p => (
                    <button key={p} type="button" title={p} onClick={() => addTab({ cwd: p })}>
                      <span className="mono">{shortCwd(p)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {open && activeTab && (
            <>
              {activeTab.status === "exited" || activeTab.status === "error" ? (
                <button
                  type="button"
                  className="wb-action-btn"
                  title="Restart this terminal"
                  onClick={() => restartTab(activeTab.id)}
                >
                  ↺ Restart
                </button>
              ) : (
                <button
                  type="button"
                  className="wb-action-btn"
                  title="Clear terminal buffer"
                  onClick={() => setClearSeq(n => n + 1)}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="wb-icon-btn"
                title="Kill active terminal"
                aria-label="Kill active terminal"
                onClick={() => void killTab(activeTab.id)}
              >
                🗑
              </button>
              <button
                type="button"
                className="wb-icon-btn"
                title={maximized ? "Restore panel size" : "Maximize panel size"}
                aria-label={maximized ? "Restore panel size" : "Maximize panel size"}
                onClick={() => setMaximized(m => !m)}
              >
                {maximized ? "⌄" : "⌃"}
              </button>
              <button
                type="button"
                className="wb-toggle-btn"
                title="Minimize Workbench into bottom bar (Ctrl+`)"
                onClick={handleMinimize}
              >
                ▼ Minimize
              </button>
            </>
          )}
          {!open && (
            <>
              <button
                type="button"
                className="wb-icon-btn"
                title="New Workbench terminal"
                onClick={() => addTab()}
              >
                +
              </button>
              <button
                type="button"
                className="wb-toggle-btn open-cta"
                title="Open Workbench terminal (Ctrl+`)"
                onClick={handleOpen}
              >
                ▲ Open
              </button>
            </>
          )}
        </div>
      </div>

      {/* Terminal body: always kept mounted when tabs exist so minimizing never destroys sessions */}
      <div className="workbench-body" style={{ display: open ? "flex" : "none" }}>
        {tabs.map(t => (
          <WorkbenchTerminalSession
            key={`${t.id}:${t.generation}`}
            tab={t}
            active={activeTab?.id === t.id}
            panelOpen={open}
            projectId={activeProjectId}
            clearSeq={clearSeq}
            onMeta={handleTabMeta}
          />
        ))}
        {tabs.length === 0 && (
          <div className="wb-empty">
            <span>No Workbench terminal running.</span>
            <button type="button" className="primary" onClick={() => addTab()}>+ Open Terminal</button>
          </div>
        )}
      </div>
    </section>
  );
}
