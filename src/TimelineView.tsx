// Continuously horizontally scrollable Gantt-style Project Timeline: per-project roadmap AND global "All" executive roadmap.
// Reuses plan_periods (optionally scoped to projectId) alongside Priority Board goals and tickets.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type { PeriodInput, PlanPeriod, PriorityGoal, Project, Task } from "./types";
import { ALL_PROJECTS_TAB, PERIOD_COLORS, addDays, isoDay, periodProgress, periodWhen } from "./calendarState";
import {
  barPixelGeometry,
  buildContinuousTimeline,
  computeInitialSpan,
  dateToX,
  ensureDateInSpan,
  expandTimelineSpan,
  formatSpanLabel,
  groupTimelinePeriods,
  TimelineSpan,
  TimelineZoom,
  visibleRangeLabel,
  xToDate,
} from "./timelineState";
import { openPeriods } from "./closedBoards";

interface Props {
  goals: PriorityGoal[];
  tasks: Task[];
  projects: Project[];
  /** Closed boards: their periods are left out. */
  closedIds: ReadonlySet<string>;
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  onOpenTask: (taskId: string) => void;
}

type Draft = PeriodInput & { id?: string };

const VIBRANT_PHASE_COLORS = ["#00A8D6", "#9BC53D", "#F5B82E", "#F97316", "#F43F5E", "#6366F1", "#14B8A6"];
const EDGE_EXPAND_PX = 320;

export default function TimelineView({
  goals,
  tasks,
  projects,
  closedIds,
  selectedProjectId,
  onSelectProject,
  onOpenTask,
}: Props) {
  const today = isoDay(new Date());
  const [allPeriods, setPeriods] = useState<PlanPeriod[]>([]);
  const periods = useMemo(() => openPeriods(allPeriods, closedIds), [allPeriods, closedIds]);
  const [zoom, setZoom] = useState<TimelineZoom>("quarter");
  const [span, setSpan] = useState<TimelineSpan>(() => computeInitialSpan(today, []));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [ticketQuery, setTicketQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rangeHeading, setRangeHeading] = useState("");
  const [panning, setPanning] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const didInitScroll = useRef(false);
  const pendingScrollAdjust = useRef<{ kind: "delta"; deltaPx: number } | { kind: "centerDate"; date: string } | { kind: "toDate"; date: string; alignRatio: number; smooth: boolean } | null>(null);
  const dragState = useRef<{ startX: number; startScrollLeft: number } | null>(null);
  const expandingRef = useRef(false);

  const isGlobalView = selectedProjectId === ALL_PROJECTS_TAB;
  const activeProject = useMemo(
    () => (isGlobalView ? null : projects.find(p => p.id === selectedProjectId) || null),
    [projects, selectedProjectId, isGlobalView],
  );

  const load = useCallback(() => {
    api.listPeriods().then(setPeriods).catch(e => setErr(String(e?.message || e)));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setConfirmDelete(false); setTicketQuery(""); }, [selectedId]);

  const groups = useMemo(
    () => groupTimelinePeriods(periods, projects, tasks, selectedProjectId),
    [periods, projects, tasks, selectedProjectId],
  );
  const visiblePeriods = useMemo(() => groups.flatMap(g => g.periods), [groups]);

  // Ensure loaded periods fit inside the continuous span without shifting the user's current scroll position.
  useEffect(() => {
    if (visiblePeriods.length === 0) return;
    setSpan(prev => {
      let next = prev;
      for (const p of visiblePeriods) {
        next = ensureDateInSpan(next, p.startDate, 4);
        next = ensureDateInSpan(next, p.endDate, 6);
      }
      if (next.startYear === prev.startYear && next.startMonth === prev.startMonth && next.monthCount === prev.monthCount) {
        return prev;
      }
      if (next.startYear !== prev.startYear || next.startMonth !== prev.startMonth) {
        const prevStart = isoDay(new Date(prev.startYear, prev.startMonth, 1));
        const nextStart = isoDay(new Date(next.startYear, next.startMonth, 1));
        const addedPx = dateToX(prevStart, nextStart, timeline.pxPerDay);
        if (didInitScroll.current && addedPx > 0) {
          pendingScrollAdjust.current = { kind: "delta", deltaPx: addedPx };
        }
      }
      return next;
    });
  }, [visiblePeriods]); // eslint-disable-line react-hooks/exhaustive-deps

  const timeline = useMemo(() => buildContinuousTimeline(span, zoom), [span, zoom]);
  const todayX = useMemo(
    () => dateToX(today, timeline.startDate, timeline.pxPerDay) + timeline.pxPerDay * 0.5,
    [today, timeline],
  );

  const selected = useMemo(
    () => periods.find(p => p.id === selectedId) || null,
    [periods, selectedId],
  );

  const headerPhases = useMemo(() => visiblePeriods.slice(0, 8), [visiblePeriods]);

  const updateHeadingFromDom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setRangeHeading(visibleRangeLabel(el.scrollLeft, el.clientWidth, timeline.startDate, timeline.pxPerDay));
  }, [timeline.startDate, timeline.pxPerDay]);

  // Apply scroll adjustments synchronously before paint (for zoom preservation & left-edge expansion).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const adj = pendingScrollAdjust.current;
    if (adj) {
      pendingScrollAdjust.current = null;
      if (adj.kind === "delta") {
        el.scrollLeft += adj.deltaPx;
      } else if (adj.kind === "centerDate") {
        const x = dateToX(adj.date, timeline.startDate, timeline.pxPerDay);
        el.scrollLeft = Math.max(0, x - el.clientWidth / 2);
      } else if (adj.kind === "toDate") {
        const x = dateToX(adj.date, timeline.startDate, timeline.pxPerDay);
        const target = Math.max(0, x - el.clientWidth * adj.alignRatio);
        if (adj.smooth) el.scrollTo({ left: target, behavior: "smooth" });
        else el.scrollLeft = target;
      }
      expandingRef.current = false;
      updateHeadingFromDom();
      return;
    }
    if (!didInitScroll.current && visiblePeriods.length > 0 && el.clientWidth > 0) {
      didInitScroll.current = true;
      el.scrollLeft = Math.max(0, todayX - el.clientWidth * 0.28);
      updateHeadingFromDom();
    } else {
      updateHeadingFromDom();
    }
  }, [timeline, todayX, visiblePeriods.length, updateHeadingFromDom]);

  // Re-initialize scroll to Today if user creates their very first phase.
  useEffect(() => {
    if (visiblePeriods.length === 0) {
      didInitScroll.current = false;
    }
  }, [visiblePeriods.length]);

  const scrollToDate = useCallback(
    (date: string, alignRatio = 0.28, smooth = true) => {
      const el = scrollRef.current;
      const expanded = ensureDateInSpan(span, date, 6);
      const changed =
        expanded.startYear !== span.startYear ||
        expanded.startMonth !== span.startMonth ||
        expanded.monthCount !== span.monthCount;
      if (changed) {
        pendingScrollAdjust.current = { kind: "toDate", date, alignRatio, smooth };
        setSpan(expanded);
        return;
      }
      if (!el) return;
      const x = dateToX(date, timeline.startDate, timeline.pxPerDay);
      const target = Math.max(0, x - el.clientWidth * alignRatio);
      el.scrollTo({ left: target, behavior: smooth ? "smooth" : "auto" });
    },
    [span, timeline.startDate, timeline.pxPerDay],
  );

  const changeZoom = (nextZoom: TimelineZoom) => {
    if (nextZoom === zoom) return;
    const el = scrollRef.current;
    if (el && el.clientWidth > 0) {
      const centerDate = xToDate(el.scrollLeft + el.clientWidth / 2, timeline.startDate, timeline.pxPerDay);
      pendingScrollAdjust.current = { kind: "centerDate", date: centerDate };
    }
    setZoom(nextZoom);
  };

  const panByViewport = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateHeadingFromDom();
    if (expandingRef.current) return;
    if (el.scrollLeft < EDGE_EXPAND_PX) {
      expandingRef.current = true;
      setSpan(prev => {
        const res = expandTimelineSpan(prev, "left", 12);
        pendingScrollAdjust.current = { kind: "delta", deltaPx: res.addedDays * timeline.pxPerDay };
        return res.span;
      });
    } else if (el.scrollLeft + el.clientWidth > timeline.totalWidthPx - EDGE_EXPAND_PX) {
      expandingRef.current = true;
      setSpan(prev => expandTimelineSpan(prev, "right", 12).span);
      requestAnimationFrame(() => { expandingRef.current = false; });
    }
  }, [timeline.pxPerDay, timeline.totalWidthPx, updateHeadingFromDom]);

  // Translate vertical mouse wheel into smooth horizontal scroll when Shift is held or when no vertical scroll is needed.
  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // native horizontal trackpad swipe
    const hasVerticalOverflow = el.scrollHeight > el.clientHeight + 2;
    if (e.shiftKey || !hasVerticalOverflow) {
      if (e.deltaY !== 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    }
  }, []);

  const handlePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, input, select, textarea, a")) return;
    const el = scrollRef.current;
    if (!el) return;
    dragState.current = { startX: e.clientX, startScrollLeft: el.scrollLeft };
    setPanning(true);
  };

  useEffect(() => {
    if (!panning) return;
    const onMove = (e: MouseEvent) => {
      const d = dragState.current;
      const el = scrollRef.current;
      if (!d || !el) return;
      el.scrollLeft = d.startScrollLeft - (e.clientX - d.startX);
    };
    const onUp = () => {
      dragState.current = null;
      setPanning(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [panning]);

  const projectName = (id: string | null | undefined) => projects.find(p => p.id === id)?.name || "Global";
  const statusOf = (t: Task) => projects.find(p => p.id === t.projectId)?.statuses.find(s => s.key === t.status);

  const newPhase = (forProjectId?: string) => {
    setSelectedId(null);
    const defaultPid = forProjectId !== undefined ? forProjectId : (isGlobalView ? "" : selectedProjectId);
    setDraft({
      title: "",
      startDate: today,
      endDate: addDays(today, 45),
      color: VIBRANT_PHASE_COLORS[periods.length % VIBRANT_PHASE_COLORS.length] || PERIOD_COLORS[0],
      note: "",
      projectId: defaultPid,
    });
  };

  const save = async () => {
    if (!draft) return;
    setErr("");
    try {
      const input: PeriodInput = {
        title: draft.title,
        startDate: draft.startDate,
        endDate: draft.endDate,
        color: draft.color,
        note: draft.note,
        projectId: draft.projectId ?? "",
      };
      const saved = draft.id ? await api.updatePeriod(draft.id, input) : await api.createPeriod(input);
      await load();
      setDraft(null);
      if (saved) {
        setSelectedId(saved.id);
        scrollToDate(saved.startDate, 0.2);
      }
    } catch (e: any) { setErr(String(e?.message || e)); }
  };

  const link = async (kind: "goal" | "task", itemId: string, on: boolean) => {
    if (!selected) return;
    try { await api.setPeriodLink(selected.id, kind, itemId, on); await load(); } catch (e: any) { setErr(String(e?.message || e)); }
  };

  const remove = async () => {
    if (!selected) return;
    try { await api.deletePeriod(selected.id); setSelectedId(null); await load(); } catch (e: any) { setErr(String(e?.message || e)); }
  };

  const ticketMatches = useMemo(() => {
    const q = ticketQuery.trim().toLowerCase();
    if (!q || !selected) return [];
    return tasks
      .filter(t => !selected.taskIds.includes(t.id) && !statusOf(t)?.isDone && !statusOf(t)?.isCancelled)
      .filter(t => !selected.projectId || t.projectId === selected.projectId)
      .filter(t => t.id.toLowerCase().includes(q) || t.title.toLowerCase().includes(q))
      .slice(0, 8);
  }, [ticketQuery, selected, tasks, projects]); // eslint-disable-line

  return (
    <div className="timeline-view">
      <div className="timeline-canvas">
        <div className="timeline-toolbar">
          <div className="timeline-toolbar-left">
            <h2 className="timeline-heading">PROJECT TIMELINE</h2>
            <span className={`pill ${isGlobalView ? "tl-global-pill" : ""}`}>
              {isGlobalView ? "🌐 All Projects (Global)" : `📁 ${activeProject?.name || "Project"}`}
            </span>
            <span className="muted" style={{ fontSize: 11 }}>
              {visiblePeriods.length} phase{visiblePeriods.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="timeline-toolbar-right">
            <div className="seg-toggle" role="group" aria-label="Timeline zoom">
              <button type="button" className={zoom === "month" ? "active" : ""} onClick={() => changeZoom("month")}>Month</button>
              <button type="button" className={zoom === "quarter" ? "active" : ""} onClick={() => changeZoom("quarter")}>Quarter</button>
              <button type="button" className={zoom === "half" ? "active" : ""} onClick={() => changeZoom("half")}>6 Months</button>
              <button type="button" className={zoom === "year" ? "active" : ""} onClick={() => changeZoom("year")}>Year</button>
            </div>
            <button type="button" className="ghost" aria-label="Scroll earlier" onClick={() => panByViewport(-1)}>◀</button>
            <button type="button" className="ghost" onClick={() => scrollToDate(today, 0.28)}>Today</button>
            <button type="button" className="ghost" aria-label="Scroll later" onClick={() => panByViewport(1)}>▶</button>
            <strong className="mono tl-range-label">{rangeHeading || today.slice(0, 4)}</strong>
            <button type="button" className="primary" onClick={() => newPhase()}>+ New phase</button>
          </div>
        </div>

        {/* Phase overview cards row — clicking any card smoothly scrolls right to its bar */}
        {headerPhases.length > 0 && (
          <div className="tl-phase-cards">
            {headerPhases.map(p => {
              const prog = periodProgress(p, tasks, projects);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`tl-phase-card ${selectedId === p.id ? "active" : ""}`}
                  onClick={() => {
                    setSelectedId(p.id);
                    setDraft(null);
                    scrollToDate(p.startDate, 0.18);
                  }}
                >
                  <div className="tl-phase-card-head">
                    <span className="tl-phase-dot" style={{ background: p.color }} />
                    <span className="tl-phase-title" style={{ color: p.color }}>{p.title}</span>
                  </div>
                  <div className="tl-phase-sub">
                    <span>{formatSpanLabel(p.startDate, p.endDate)}</span>
                    {isGlobalView && p.projectId && <span className="muted"> · {projectName(p.projectId)}</span>}
                  </div>
                  {p.note && <p className="tl-phase-note">{p.note}</p>}
                  {prog.total > 0 && (
                    <div className="tl-phase-prog">
                      <span className="cal-progress"><span style={{ width: `${prog.pct}%`, background: p.color }} /></span>
                      <small className="muted">{prog.done}/{prog.total}</small>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Continuously horizontally scrollable Gantt chart area */}
        <div
          ref={scrollRef}
          className={`tl-board tl-scroll ${panning ? "panning" : ""}`}
          onScroll={handleScroll}
          onWheel={handleWheel}
          onMouseDown={handlePointerDown}
          title="Drag background, swipe, or scroll horizontally across months and years"
        >
          {visiblePeriods.length === 0 ? (
            <div className="tl-empty">
              <h3>No timeline phases yet{activeProject ? ` for ${activeProject.name}` : ""}</h3>
              <p className="muted">
                Map out phases like Research, Design, Develop, Marketing, and Launch along a continuous multi-year timeline, link tickets and goals to each bar, or switch to the <strong>All</strong> tab for a global multi-project vision.
              </p>
              <button type="button" className="primary" onClick={() => newPhase()}>+ Create first phase</button>
            </div>
          ) : (
            <div className="tl-gantt tl-gantt-continuous" style={{ width: `${timeline.totalWidthPx}px` }}>
              {/* Sticky top continuous Year + Month ruler */}
              <div className="tl-axis tl-axis-top">
                {timeline.months.map((m, i) => (
                  <div
                    key={`top-${m.year}-${m.month}`}
                    className={`tl-axis-tick ${m.isYearStart ? "year-start" : ""}`}
                    style={{ left: `${m.leftPx}px`, width: `${m.widthPx}px` }}
                  >
                    {(m.isYearStart || i === 0) && <span className="tl-year-badge">{m.year}</span>}
                    <span>{m.label}</span>
                  </div>
                ))}
                {zoom === "month" && timeline.weeks.map(w => (
                  <div
                    key={`wk-lbl-${w.date}`}
                    className="tl-week-tick"
                    style={{ left: `${w.leftPx}px` }}
                  >
                    {w.label}
                  </div>
                ))}
                <div className="tl-today-pin" style={{ left: `${todayX}px` }} title={`Today (${today})`}>
                  TODAY
                </div>
              </div>

              {/* Continuous grid columns & Today vertical line */}
              <div className="tl-grid-bg" aria-hidden="true">
                {timeline.months.map(m => (
                  <div
                    key={`${m.year}-${m.month}`}
                    className={`tl-grid-col ${m.isYearStart ? "year-start" : ""}`}
                    style={{ left: `${m.leftPx}px`, width: `${m.widthPx}px` }}
                  />
                ))}
                {zoom === "month" && timeline.weeks.map(w => (
                  <div
                    key={`wk-${w.date}`}
                    className="tl-week-line"
                    style={{ left: `${w.leftPx}px` }}
                  />
                ))}
                <div className="tl-today-line" style={{ left: `${todayX}px` }} title={`Today (${today})`} />
              </div>

              <div className="tl-rows">
                {groups.map(group => (
                  <div key={group.key} className="tl-group">
                    {isGlobalView && (
                      <div className="tl-group-bar">
                        <div className="tl-group-bar-inner">
                          <div className="tl-group-title">
                            <span>{group.isGlobal ? "🌐" : "📁"} {group.label}</span>
                            <span className="pill">{group.periods.length}</span>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            {!group.isGlobal && (
                              <button
                                type="button"
                                className="ghost"
                                style={{ padding: "2px 8px", fontSize: 11 }}
                                onClick={() => onSelectProject(group.projectId)}
                              >
                                Focus project →
                              </button>
                            )}
                            <button
                              type="button"
                              className="ghost"
                              style={{ padding: "2px 8px", fontSize: 11 }}
                              onClick={() => newPhase(group.projectId)}
                            >
                              + Phase
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {group.periods.map(p => {
                      const geom = barPixelGeometry(p.startDate, p.endDate, timeline.startDate, timeline.pxPerDay, 32);
                      const prog = periodProgress(p, tasks, projects);
                      const spanText = formatSpanLabel(p.startDate, p.endDate);
                      const compactBar = geom.widthPx < 130;
                      return (
                        <div key={p.id} className={`tl-track ${selectedId === p.id ? "selected" : ""}`}>
                          <button
                            type="button"
                            className={`tl-bar ${selectedId === p.id ? "active" : ""} ${compactBar ? "compact" : ""}`}
                            style={{
                              left: `${geom.leftPx}px`,
                              width: `${geom.widthPx}px`,
                              background: p.color,
                            }}
                            onClick={() => { setSelectedId(p.id); setDraft(null); }}
                            title={`${p.title}\n${p.startDate} → ${p.endDate}${prog.total ? `\n${prog.done}/${prog.total} tickets done (${prog.pct}%)` : ""}`}
                          >
                            {prog.total > 0 && (
                              <span className="tl-bar-done-fill" style={{ width: `${prog.pct}%` }} />
                            )}
                            <span className="tl-bar-content">
                              <strong>{p.title}</strong>
                              {!compactBar && <span className="tl-bar-dates">{spanText}</span>}
                              {prog.total > 0 && <span className="tl-bar-pct">{prog.pct}%</span>}
                            </span>
                          </button>
                          {compactBar && (
                            <span
                              className="tl-bar-outside-label"
                              style={{ left: `${geom.leftPx + geom.widthPx + 8}px` }}
                              onClick={() => { setSelectedId(p.id); setDraft(null); }}
                            >
                              <strong>{p.title}</strong> <span className="muted mono">{spanText}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right inspector drawer */}
      <aside className="cal-detail tl-detail">
        {err && <div className="cal-err">{err}</div>}
        {draft ? (
          <div className="cal-form">
            <h3>{draft.id ? "Edit phase" : "New timeline phase"}</h3>
            <label>
              Phase title
              <input
                autoFocus
                value={draft.title}
                placeholder="Research, Design, Develop, Launch…"
                onChange={e => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <label>
              Project scope
              <select
                value={draft.projectId || ""}
                onChange={e => setDraft({ ...draft, projectId: e.target.value })}
              >
                <option value="">🌐 Global (All projects)</option>
                {projects.map(p => (
                  <option key={p.id} value={p.id}>📁 {p.name}</option>
                ))}
              </select>
            </label>
            <div className="cal-form-dates">
              <label>From<input type="date" value={draft.startDate} onChange={e => setDraft({ ...draft, startDate: e.target.value })} /></label>
              <label>To<input type="date" value={draft.endDate} onChange={e => setDraft({ ...draft, endDate: e.target.value })} /></label>
            </div>
            <div className="cal-colors">
              {VIBRANT_PHASE_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  className={draft.color === c ? "active" : ""}
                  style={{ background: c }}
                  onClick={() => setDraft({ ...draft, color: c })}
                />
              ))}
            </div>
            <label>
              Summary / deliverables
              <textarea
                rows={3}
                value={draft.note || ""}
                placeholder="Key milestones, outcomes, or owners for this phase"
                onChange={e => setDraft({ ...draft, note: e.target.value })}
              />
            </label>
            <div className="cal-form-actions">
              <button type="button" className="ghost" onClick={() => setDraft(null)}>Cancel</button>
              <button type="button" className="primary" disabled={!draft.title.trim()} onClick={save}>Save phase</button>
            </div>
          </div>
        ) : selected ? (() => {
          const prog = periodProgress(selected, tasks, projects);
          const linked = selected.taskIds.map(id => tasks.find(t => t.id === id)).filter((t): t is Task => !!t);
          return (
            <div className="cal-period">
              <div className="cal-period-head">
                <span className="cal-swatch big" style={{ background: selected.color }} />
                <div>
                  <h3>{selected.title}</h3>
                  <small className="muted">
                    {selected.projectId ? `📁 ${projectName(selected.projectId)}` : "🌐 Global"} · {selected.startDate} → {selected.endDate} · {periodWhen(selected, today)}
                  </small>
                </div>
              </div>
              {selected.note && <p className="cal-note">{selected.note}</p>}
              <div className="cal-stat">
                <span className="cal-progress big"><span style={{ width: `${prog.pct}%`, background: selected.color }} /></span>
                <small>{prog.done}/{prog.total} tickets done</small>
              </div>

              <div className="cal-section-head">Goals</div>
              {goals.length === 0 && <p className="muted cal-empty">Add goals on the Priority Board to connect them here.</p>}
              <div className="cal-goals">
                {goals.map(g => {
                  const on = selected.goalIds.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className={`cal-goal ${on ? "on" : ""}`}
                      style={on ? { borderColor: g.color, background: `${g.color}22` } : undefined}
                      onClick={() => link("goal", g.id, !on)}
                    >
                      <span className="cal-swatch" style={{ background: g.color }} /> {g.title}
                    </button>
                  );
                })}
              </div>

              <div className="cal-section-head">Tickets</div>
              <input
                className="cal-ticket-search"
                placeholder={selected.projectId ? `Add a ${projectName(selected.projectId)} ticket…` : "Add a ticket from any project…"}
                value={ticketQuery}
                onChange={e => setTicketQuery(e.target.value)}
              />
              {ticketMatches.length > 0 && (
                <div className="cal-ticket-matches">
                  {ticketMatches.map(t => (
                    <button key={t.id} type="button" onClick={() => { link("task", t.id, true); setTicketQuery(""); }}>
                      <span className="mono">{t.id}</span> {t.title} <small className="muted">{projectName(t.projectId)}</small>
                    </button>
                  ))}
                </div>
              )}
              <div className="cal-tickets">
                {linked.length === 0 && <p className="muted cal-empty">No tickets linked yet.</p>}
                {linked.map(t => {
                  const st = statusOf(t);
                  return (
                    <div key={t.id} className={`cal-ticket ${st?.isDone ? "done" : ""}`}>
                      <button type="button" className="cal-ticket-open" onClick={() => onOpenTask(t.id)} title="Open on its board">
                        <span className="mono">{t.id}</span>
                        <span className="cal-ticket-title">{t.title}</span>
                        <small className="muted">{projectName(t.projectId)}</small>
                      </button>
                      <span className="pill" style={st ? { borderColor: st.color, color: st.color } : undefined}>{st?.label || t.status}</span>
                      <button type="button" className="ghost cal-x" aria-label={`Remove ${t.id}`} onClick={() => link("task", t.id, false)}>✕</button>
                    </div>
                  );
                })}
              </div>

              <div className="cal-form-actions">
                {confirmDelete
                  ? <><button type="button" className="ghost" onClick={() => setConfirmDelete(false)}>Keep</button><button type="button" className="danger" onClick={remove}>Delete phase</button></>
                  : <button type="button" className="ghost" onClick={() => setConfirmDelete(true)}>Delete…</button>}
                <button
                  type="button"
                  className="ghost"
                  onClick={() => setDraft({
                    id: selected.id,
                    title: selected.title,
                    startDate: selected.startDate,
                    endDate: selected.endDate,
                    color: selected.color,
                    note: selected.note,
                    projectId: selected.projectId || "",
                  })}
                >
                  Edit
                </button>
              </div>
            </div>
          );
        })() : (
          <div className="cal-hint muted">
            <p>Scroll or drag horizontally to explore across months and years. Click any timeline bar to inspect its goals and tickets, or press <strong>+ New phase</strong> to schedule a milestone.</p>
            {!isGlobalView && (
              <p style={{ marginTop: 10 }}>
                Switch to the <strong>🌐 All</strong> project tab at the top to see every project&apos;s timeline together.
              </p>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
