// Gantt-style Project Timeline: per-project roadmap AND global "All" executive roadmap.
// Reuses plan_periods (now optionally scoped to projectId) alongside Priority Board goals and tickets.
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { PeriodInput, PlanPeriod, PriorityGoal, Project, Task } from "./types";
import { ALL_PROJECTS_TAB, PERIOD_COLORS, addDays, isoDay, periodProgress, periodWhen } from "./calendarState";
import {
  barGeometry,
  buildTimelineWindow,
  formatSpanLabel,
  groupTimelinePeriods,
  shiftTimelineAnchor,
  TimelineZoom,
  todayMarkerPct,
} from "./timelineState";

interface Props {
  goals: PriorityGoal[];
  tasks: Task[];
  projects: Project[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  onOpenTask: (taskId: string) => void;
}

type Draft = PeriodInput & { id?: string };

const VIBRANT_PHASE_COLORS = ["#00A8D6", "#9BC53D", "#F5B82E", "#F97316", "#F43F5E", "#6366F1", "#14B8A6"];

export default function TimelineView({
  goals,
  tasks,
  projects,
  selectedProjectId,
  onSelectProject,
  onOpenTask,
}: Props) {
  const today = isoDay(new Date());
  const [periods, setPeriods] = useState<PlanPeriod[]>([]);
  const [zoom, setZoom] = useState<TimelineZoom>("year");
  const [anchor, setAnchor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [ticketQuery, setTicketQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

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

  const win = useMemo(() => buildTimelineWindow(anchor.year, anchor.month, zoom), [anchor, zoom]);
  const todayPct = useMemo(() => todayMarkerPct(today, win.startDate, win.endDate), [today, win]);
  const groups = useMemo(
    () => groupTimelinePeriods(periods, projects, tasks, selectedProjectId),
    [periods, projects, tasks, selectedProjectId],
  );
  const visiblePeriods = useMemo(() => groups.flatMap(g => g.periods), [groups]);
  const selected = useMemo(
    () => periods.find(p => p.id === selectedId) || null,
    [periods, selectedId],
  );

  // Top phase overview cards (matching the RESEARCH / DESIGN / DEVELOP / MARKETING / LAUNCH header row).
  const headerPhases = useMemo(() => {
    const inWin = visiblePeriods.filter(p => p.endDate >= win.startDate && p.startDate <= win.endDate);
    return (inWin.length > 0 ? inWin : visiblePeriods).slice(0, 6);
  }, [visiblePeriods, win]);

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
      if (saved) setSelectedId(saved.id);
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
              <button type="button" className={zoom === "quarter" ? "active" : ""} onClick={() => setZoom("quarter")}>Quarter</button>
              <button type="button" className={zoom === "half" ? "active" : ""} onClick={() => setZoom("half")}>6 Months</button>
              <button type="button" className={zoom === "year" ? "active" : ""} onClick={() => setZoom("year")}>Year</button>
            </div>
            <button type="button" className="ghost" aria-label="Previous range" onClick={() => setAnchor(a => shiftTimelineAnchor(a.year, a.month, zoom, -1))}>◀</button>
            <button type="button" className="ghost" onClick={() => { const d = new Date(); setAnchor({ year: d.getFullYear(), month: d.getMonth() }); }}>Today</button>
            <button type="button" className="ghost" aria-label="Next range" onClick={() => setAnchor(a => shiftTimelineAnchor(a.year, a.month, zoom, 1))}>▶</button>
            <strong className="mono" style={{ minWidth: 96, textAlign: "center" }}>{win.heading}</strong>
            <button type="button" className="primary" onClick={() => newPhase()}>+ New phase</button>
          </div>
        </div>

        {/* Phase overview cards row (Research / Design / Develop / Marketing / Launch style) */}
        {headerPhases.length > 0 && (
          <div className="tl-phase-cards">
            {headerPhases.map(p => {
              const prog = periodProgress(p, tasks, projects);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`tl-phase-card ${selectedId === p.id ? "active" : ""}`}
                  onClick={() => { setSelectedId(p.id); setDraft(null); }}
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

        {/* Main Gantt chart area */}
        <div className="tl-board">
          {visiblePeriods.length === 0 ? (
            <div className="tl-empty">
              <h3>No timeline phases yet{activeProject ? ` for ${activeProject.name}` : ""}</h3>
              <p className="muted">
                Map out phases like Research, Design, Develop, Marketing, and Launch across the year, link tickets and goals to each bar, or switch to the <strong>All</strong> tab for a global multi-project vision.
              </p>
              <button type="button" className="primary" onClick={() => newPhase()}>+ Create first phase</button>
            </div>
          ) : (
            <div className="tl-gantt">
              <div className="tl-grid-bg" aria-hidden="true">
                {win.months.map(m => (
                  <div
                    key={`${m.year}-${m.month}`}
                    className="tl-grid-col"
                    style={{ left: `${m.leftPct}%`, width: `${m.widthPct}%` }}
                  />
                ))}
                {todayPct !== null && (
                  <div className="tl-today-line" style={{ left: `${todayPct}%` }} title={`Today (${today})`}>
                    <span className="tl-today-tag">TODAY</span>
                  </div>
                )}
              </div>

              <div className="tl-rows">
                {groups.map(group => (
                  <div key={group.key} className="tl-group">
                    {isGlobalView && (
                      <div className="tl-group-bar">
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
                    )}

                    {group.periods.map(p => {
                      const geom = barGeometry(p.startDate, p.endDate, win.startDate, win.endDate);
                      const prog = periodProgress(p, tasks, projects);
                      const spanText = formatSpanLabel(p.startDate, p.endDate);
                      return (
                        <div key={p.id} className={`tl-track ${selectedId === p.id ? "selected" : ""}`}>
                          {geom.visible ? (
                            <button
                              type="button"
                              className={`tl-bar ${selectedId === p.id ? "active" : ""} ${geom.clippedLeft ? "clip-left" : ""} ${geom.clippedRight ? "clip-right" : ""}`}
                              style={{
                                left: `${geom.leftPct}%`,
                                width: `${Math.max(geom.widthPct, 4)}%`,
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
                                <span className="tl-bar-dates">{spanText}</span>
                                {prog.total > 0 && <span className="tl-bar-pct">{prog.pct}%</span>}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="tl-offscreen-chip"
                              onClick={() => {
                                setSelectedId(p.id);
                                const d = new Date(`${p.startDate}T00:00:00`);
                                setAnchor({ year: d.getFullYear(), month: d.getMonth() });
                              }}
                            >
                              <span className="cal-swatch" style={{ background: p.color }} />
                              <span>{p.title}</span>
                              <small className="muted">({p.startDate} → {p.endDate}) · Jump →</small>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* Bottom month axis matching the reference timeline */}
              <div className="tl-axis">
                {win.months.map(m => (
                  <div
                    key={`axis-${m.year}-${m.month}`}
                    className="tl-axis-tick"
                    style={{ left: `${m.leftPct}%`, width: `${m.widthPct}%` }}
                  >
                    <span>{m.label}</span>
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
            <p>Click any timeline bar to inspect its goals and tickets, or press <strong>+ New phase</strong> to schedule a milestone.</p>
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
