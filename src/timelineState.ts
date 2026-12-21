/** Pure layout & date math for the continuous horizontally scrollable Gantt Project Timeline view. */
import type { PlanPeriod, Project, Task } from "./types";
import { ALL_PROJECTS_TAB, addDays, daysBetween, isoDay, parseDay, periodsForProject } from "./calendarState.ts";

export type TimelineZoom = "month" | "quarter" | "half" | "year";

export const ZOOM_PX_PER_DAY: Record<TimelineZoom, number> = {
  month: 26,
  quarter: 10,
  half: 5.5,
  year: 3.2,
};

export interface TimelineSpan {
  startYear: number;
  startMonth: number; // 0-11
  monthCount: number;
}

export interface ContinuousMonthTick {
  year: number;
  month: number; // 0-11
  label: string;
  fullLabel: string;
  isYearStart: boolean;
  startDate: string;
  endDate: string;
  leftPx: number;
  widthPx: number;
}

export interface ContinuousWeekTick {
  date: string;
  label: string;
  leftPx: number;
}

export interface ContinuousTimeline {
  startDate: string;
  endDate: string;
  totalDays: number;
  pxPerDay: number;
  totalWidthPx: number;
  months: ContinuousMonthTick[];
  weeks: ContinuousWeekTick[];
}

export interface TimelineBarPixels {
  leftPx: number;
  widthPx: number;
  rawWidthPx: number;
}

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

function monthIndex(year: number, month: number): number {
  return year * 12 + month;
}

function fromMonthIndex(idx: number): { year: number; month: number } {
  const year = Math.floor(idx / 12);
  const month = ((idx % 12) + 12) % 12;
  return { year, month };
}

/**
 * Computes an initial continuous multi-year span covering `today` and all visible periods
 * with generous lookback/lookahead padding so users can scroll across month & year boundaries.
 */
export function computeInitialSpan(
  today: string,
  periods: Pick<PlanPeriod, "startDate" | "endDate">[],
  padBeforeMonths = 12,
  padAfterMonths = 18,
): TimelineSpan {
  const t = parseDay(today);
  let minIdx = monthIndex(t.getFullYear(), t.getMonth()) - padBeforeMonths;
  let maxIdx = monthIndex(t.getFullYear(), t.getMonth()) + padAfterMonths;

  for (const p of periods) {
    if (p.startDate) {
      const s = parseDay(p.startDate);
      minIdx = Math.min(minIdx, monthIndex(s.getFullYear(), s.getMonth()) - 4);
    }
    if (p.endDate) {
      const e = parseDay(p.endDate);
      maxIdx = Math.max(maxIdx, monthIndex(e.getFullYear(), e.getMonth()) + 6);
    }
  }

  const start = fromMonthIndex(minIdx);
  const monthCount = Math.max(24, maxIdx - minIdx + 1);
  return { startYear: start.year, startMonth: start.month, monthCount };
}

/** Extends a continuous timeline span smoothly to the left or right by `addMonths`. */
export function expandTimelineSpan(
  span: TimelineSpan,
  direction: "left" | "right",
  addMonths = 12,
): { span: TimelineSpan; addedDays: number } {
  const oldStart = isoDay(new Date(span.startYear, span.startMonth, 1));
  if (direction === "left") {
    const startIdx = monthIndex(span.startYear, span.startMonth) - addMonths;
    const nextStart = fromMonthIndex(startIdx);
    const newStart = isoDay(new Date(nextStart.year, nextStart.month, 1));
    const addedDays = Math.max(0, daysBetween(newStart, oldStart));
    return {
      span: { startYear: nextStart.year, startMonth: nextStart.month, monthCount: span.monthCount + addMonths },
      addedDays,
    };
  }
  const oldEnd = isoDay(new Date(span.startYear, span.startMonth + span.monthCount, 0));
  const newEnd = isoDay(new Date(span.startYear, span.startMonth + span.monthCount + addMonths, 0));
  return {
    span: { ...span, monthCount: span.monthCount + addMonths },
    addedDays: Math.max(0, daysBetween(oldEnd, newEnd)),
  };
}

/** Ensures a given date falls inside the span (expanding left/right if needed). */
export function ensureDateInSpan(span: TimelineSpan, date: string, padMonths = 6): TimelineSpan {
  const d = parseDay(date);
  const targetIdx = monthIndex(d.getFullYear(), d.getMonth());
  const startIdx = monthIndex(span.startYear, span.startMonth);
  const endIdx = startIdx + span.monthCount - 1;
  if (targetIdx >= startIdx && targetIdx <= endIdx) return span;
  const newStartIdx = Math.min(startIdx, targetIdx - padMonths);
  const newEndIdx = Math.max(endIdx, targetIdx + padMonths);
  const nextStart = fromMonthIndex(newStartIdx);
  return {
    startYear: nextStart.year,
    startMonth: nextStart.month,
    monthCount: Math.max(span.monthCount, newEndIdx - newStartIdx + 1),
  };
}

/** Builds a continuous pixel-based horizontal timeline spanning every month in `span`. */
export function buildContinuousTimeline(span: TimelineSpan, zoom: TimelineZoom): ContinuousTimeline {
  const pxPerDay = ZOOM_PX_PER_DAY[zoom];
  const start = new Date(span.startYear, span.startMonth, 1);
  const end = new Date(span.startYear, span.startMonth + span.monthCount, 0);
  const startDate = isoDay(start);
  const endDate = isoDay(end);
  const totalDays = Math.max(1, daysBetween(startDate, endDate) + 1);
  const totalWidthPx = Math.round(totalDays * pxPerDay);

  const months: ContinuousMonthTick[] = [];
  for (let i = 0; i < span.monthCount; i++) {
    const mStart = new Date(span.startYear, span.startMonth + i, 1);
    const mEnd = new Date(span.startYear, span.startMonth + i + 1, 0);
    const ms = isoDay(mStart);
    const me = isoDay(mEnd);
    const offsetDays = daysBetween(startDate, ms);
    const spanDays = daysBetween(ms, me) + 1;
    const yr = mStart.getFullYear();
    const mo = mStart.getMonth();
    months.push({
      year: yr,
      month: mo,
      label: SHORT_MONTHS[mo],
      fullLabel: `${SHORT_MONTHS[mo]} ${yr}`,
      isYearStart: mo === 0,
      startDate: ms,
      endDate: me,
      leftPx: offsetDays * pxPerDay,
      widthPx: spanDays * pxPerDay,
    });
  }

  const weeks: ContinuousWeekTick[] = [];
  if (zoom === "month") {
    // Emit Monday ticks for fine-grained weekly landmarks when zoomed into Month scale.
    const firstDow = start.getDay(); // 0=Sun..6=Sat
    const daysToMonday = (8 - firstDow) % 7;
    let cursor = addDays(startDate, daysToMonday);
    while (cursor <= endDate) {
      const cd = parseDay(cursor);
      weeks.push({
        date: cursor,
        label: String(cd.getDate()),
        leftPx: daysBetween(startDate, cursor) * pxPerDay,
      });
      cursor = addDays(cursor, 7);
    }
  }

  return { startDate, endDate, totalDays, pxPerDay, totalWidthPx, months, weeks };
}

/** Converts an ISO date (`YYYY-MM-DD`) to its horizontal pixel coordinate from `rangeStart`. */
export function dateToX(date: string, rangeStart: string, pxPerDay: number): number {
  return daysBetween(rangeStart, date) * pxPerDay;
}

/** Converts a horizontal pixel coordinate back to an ISO date (`YYYY-MM-DD`). */
export function xToDate(x: number, rangeStart: string, pxPerDay: number): string {
  const days = Math.round(x / Math.max(0.1, pxPerDay));
  return addDays(rangeStart, days);
}

/** Pixel position and width of a period bar on the continuous timeline canvas. */
export function barPixelGeometry(
  startDate: string,
  endDate: string,
  rangeStart: string,
  pxPerDay: number,
  minWidthPx = 28,
): TimelineBarPixels {
  const leftPx = dateToX(startDate, rangeStart, pxPerDay);
  const spanDays = Math.max(1, daysBetween(startDate, endDate) + 1);
  const rawWidthPx = spanDays * pxPerDay;
  return {
    leftPx,
    rawWidthPx,
    widthPx: Math.max(rawWidthPx, minWidthPx),
  };
}

/** Formats a readable toolbar heading for the currently visible horizontal scroll viewport. */
export function visibleRangeLabel(
  scrollLeft: number,
  viewportWidth: number,
  rangeStart: string,
  pxPerDay: number,
): string {
  const leftDate = parseDay(xToDate(Math.max(0, scrollLeft), rangeStart, pxPerDay));
  const rightDate = parseDay(xToDate(Math.max(0, scrollLeft + Math.max(1, viewportWidth)), rangeStart, pxPerDay));
  const sMo = SHORT_MONTHS[leftDate.getMonth()];
  const eMo = SHORT_MONTHS[rightDate.getMonth()];
  const sYr = leftDate.getFullYear();
  const eYr = rightDate.getFullYear();
  if (sYr === eYr && leftDate.getMonth() === rightDate.getMonth()) {
    return `${sMo} ${sYr}`;
  }
  if (sYr === eYr) {
    return `${sMo} – ${eMo} ${sYr}`;
  }
  return `${sMo} ${sYr} – ${eMo} ${eYr}`;
}

/** Builds a discrete horizontal month axis (retained for compatibility with fixed-window helpers). */
export function buildTimelineWindow(anchorYear: number, anchorMonth: number, zoom: TimelineZoom): TimelineWindow {
  const count = zoom === "year" ? 12 : zoom === "half" ? 6 : zoom === "quarter" ? 3 : 1;
  const startMonth =
    zoom === "year"
      ? 0
      : zoom === "half"
        ? anchorMonth < 6 ? 0 : 6
        : zoom === "quarter"
          ? Math.floor(anchorMonth / 3) * 3
          : anchorMonth;
  const start = new Date(anchorYear, startMonth, 1);
  const end = new Date(anchorYear, startMonth + count, 0);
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
        : zoom === "quarter"
          ? `Q${Math.floor(startMonth / 3) + 1} ${anchorYear} (${SHORT_MONTHS[startMonth]}–${SHORT_MONTHS[startMonth + 2]})`
          : `${SHORT_MONTHS[startMonth]} ${anchorYear}`;

  return { startDate, endDate, totalDays, months, heading };
}

/** Shifts a discrete timeline anchor forward or backward by one window unit. */
export function shiftTimelineAnchor(
  anchorYear: number,
  anchorMonth: number,
  zoom: TimelineZoom,
  dir: -1 | 1,
): { year: number; month: number } {
  const step = zoom === "year" ? 12 : zoom === "half" ? 6 : zoom === "quarter" ? 3 : 1;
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
