/** Pure layout & date math for the Gantt-style Project Timeline view (per-project and global "All" vision). */
import type { PlanPeriod, Project, Task } from "./types";
import { ALL_PROJECTS_TAB, daysBetween, isoDay, parseDay, periodsForProject } from "./calendarState.ts";

export type TimelineZoom = "year" | "half" | "quarter";

export interface TimelineMonthTick {
  year: number;
  month: number; // 0-11
  label: string;
  startDate: string;
  endDate: string;
  leftPct: number;
  widthPct: number;
}

export interface TimelineWindow {
  startDate: string;
  endDate: string;
  totalDays: number;
  months: TimelineMonthTick[];
  heading: string;
}

export interface TimelineBarGeometry {
  visible: boolean;
  leftPct: number;
  widthPct: number;
  clippedLeft: boolean;
  clippedRight: boolean;
}

export interface TimelineGroup {
  key: string;
  projectId: string;
  label: string;
  isGlobal: boolean;
  periods: PlanPeriod[];
}

const SHORT_MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Builds the visible horizontal month axis for Year (12m), Half-Year (6m), or Quarter (3m) zoom. */
export function buildTimelineWindow(anchorYear: number, anchorMonth: number, zoom: TimelineZoom): TimelineWindow {
  const count = zoom === "year" ? 12 : zoom === "half" ? 6 : 3;
  const startMonth = zoom === "year" ? 0 : zoom === "half" ? (anchorMonth < 6 ? 0 : 6) : Math.floor(anchorMonth / 3) * 3;
  const start = new Date(anchorYear, startMonth, 1);
  const end = new Date(anchorYear, startMonth + count, 0); // last day of final month
  const startDate = isoDay(start);
  const endDate = isoDay(end);
  const totalDays = Math.max(1, daysBetween(startDate, endDate) + 1);

  const months: TimelineMonthTick[] = [];
  for (let i = 0; i < count; i++) {
    const mStart = new Date(anchorYear, startMonth + i, 1);
    const mEnd = new Date(anchorYear, startMonth + i + 1, 0);
    const ms = isoDay(mStart);
    const me = isoDay(mEnd);
    const offset = daysBetween(startDate, ms);
    const span = daysBetween(ms, me) + 1;
    months.push({
      year: mStart.getFullYear(),
      month: mStart.getMonth(),
      label: SHORT_MONTHS[mStart.getMonth()],
      startDate: ms,
      endDate: me,
      leftPct: (offset / totalDays) * 100,
      widthPct: (span / totalDays) * 100,
    });
  }

  const heading =
    zoom === "year"
      ? `${anchorYear}`
      : zoom === "half"
        ? `${startMonth === 0 ? "H1" : "H2"} ${anchorYear} (${SHORT_MONTHS[startMonth]}–${SHORT_MONTHS[startMonth + 5]})`
        : `Q${Math.floor(startMonth / 3) + 1} ${anchorYear} (${SHORT_MONTHS[startMonth]}–${SHORT_MONTHS[startMonth + 2]})`;

  return { startDate, endDate, totalDays, months, heading };
}

/** Shifts the timeline anchor forward or backward by one window unit. */
export function shiftTimelineAnchor(
  anchorYear: number,
  anchorMonth: number,
  zoom: TimelineZoom,
  dir: -1 | 1,
): { year: number; month: number } {
  const step = zoom === "year" ? 12 : zoom === "half" ? 6 : 3;
  const d = new Date(anchorYear, anchorMonth + dir * step, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/** Computes percentage left & width of a period bar inside [winStart..winEnd]. */
export function barGeometry(
  startDate: string,
  endDate: string,
  winStart: string,
  winEnd: string,
): TimelineBarGeometry {
  if (endDate < winStart || startDate > winEnd) {
    return { visible: false, leftPct: 0, widthPct: 0, clippedLeft: false, clippedRight: false };
  }
  const totalDays = Math.max(1, daysBetween(winStart, winEnd) + 1);
  const clippedLeft = startDate < winStart;
  const clippedRight = endDate > winEnd;
  const effStart = clippedLeft ? winStart : startDate;
  const effEnd = clippedRight ? winEnd : endDate;
  const offset = Math.max(0, daysBetween(winStart, effStart));
  const span = Math.max(1, daysBetween(effStart, effEnd) + 1);
  return {
    visible: true,
    leftPct: (offset / totalDays) * 100,
    widthPct: Math.min(100 - (offset / totalDays) * 100, (span / totalDays) * 100),
    clippedLeft,
    clippedRight,
  };
}

/** Percentage offset of `today` inside the visible window, or null when outside. */
export function todayMarkerPct(today: string, winStart: string, winEnd: string): number | null {
  if (today < winStart || today > winEnd) return null;
  const totalDays = Math.max(1, daysBetween(winStart, winEnd) + 1);
  const offset = daysBetween(winStart, today);
  return ((offset + 0.5) / totalDays) * 100;
}

/** Crisp date range label inside each bar, e.g. "JAN - APR", "15 MAR - AUG", "15 OCT - DEC". */
export function formatSpanLabel(startDate: string, endDate: string): string {
  const s = parseDay(startDate);
  const e = parseDay(endDate);
  const sDay = s.getDate();
  const eDay = e.getDate();
  const lastDayOfEndMonth = new Date(e.getFullYear(), e.getMonth() + 1, 0).getDate();
  const sPart = sDay === 1 ? SHORT_MONTHS[s.getMonth()] : `${sDay} ${SHORT_MONTHS[s.getMonth()]}`;
  const ePart =
    eDay === lastDayOfEndMonth || eDay === 1
      ? SHORT_MONTHS[e.getMonth()]
      : `${eDay} ${SHORT_MONTHS[e.getMonth()]}`;
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth() && sDay === eDay) {
    return `${sDay} ${SHORT_MONTHS[s.getMonth()]}`;
  }
  return `${sPart} - ${ePart}`;
}

/**
 * Groups periods for the Project Timeline:
 * - Single project selected: one group for that project's phases.
 * - ALL_PROJECTS_TAB selected: global cross-project group first (if any), followed by each project's phases.
 */
export function groupTimelinePeriods(
  periods: PlanPeriod[],
  projects: Pick<Project, "id" | "name">[],
  tasks: Pick<Task, "id" | "projectId">[],
  selectedProjectId: string,
): TimelineGroup[] {
  const sortChrono = (list: PlanPeriod[]) =>
    [...list].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate) || a.title.localeCompare(b.title));

  if (selectedProjectId && selectedProjectId !== ALL_PROJECTS_TAB) {
    const proj = projects.find(p => p.id === selectedProjectId);
    const scoped = sortChrono(periodsForProject(periods, tasks, selectedProjectId));
    return [{
      key: selectedProjectId,
      projectId: selectedProjectId,
      label: proj?.name || "Project",
      isGlobal: false,
      periods: scoped,
    }];
  }

  // Global "All" view: infer project for legacy periods only if all linked tasks belong to one project.
  const taskProj = new Map(tasks.map(t => [t.id, t.projectId]));
  const byProject = new Map<string, PlanPeriod[]>();
  const globalOnes: PlanPeriod[] = [];

  for (const p of periods) {
    let pid = p.projectId || "";
    if (!pid && p.taskIds.length > 0) {
      const linkedProjects = new Set(p.taskIds.map(tid => taskProj.get(tid)).filter((x): x is string => Boolean(x)));
      if (linkedProjects.size === 1) pid = Array.from(linkedProjects)[0];
    }
    if (!pid) {
      globalOnes.push(p);
    } else {
      const arr = byProject.get(pid) || [];
      arr.push(p);
      byProject.set(pid, arr);
    }
  }

  const groups: TimelineGroup[] = [];
  if (globalOnes.length > 0) {
    groups.push({
      key: "__global__",
      projectId: "",
      label: "Global & Cross-Project",
      isGlobal: true,
      periods: sortChrono(globalOnes),
    });
  }
  for (const proj of projects) {
    const items = byProject.get(proj.id);
    if (items && items.length > 0) {
      groups.push({
        key: proj.id,
        projectId: proj.id,
        label: proj.name,
        isGlobal: false,
        periods: sortChrono(items),
      });
    }
  }
  // Include any periods tagged with a project id not in visible projects list.
  for (const [pid, items] of byProject.entries()) {
    if (!projects.some(p => p.id === pid)) {
      groups.push({
        key: pid,
        projectId: pid,
        label: pid,
        isGlobal: false,
        periods: sortChrono(items),
      });
    }
  }
  return groups;
}
