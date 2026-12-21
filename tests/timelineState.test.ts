import test from "node:test";
import assert from "node:assert/strict";
import { ALL_PROJECTS_TAB, parseWorkspaceView, periodsForProject } from "../src/calendarState.ts";
import {
  barGeometry,
  barPixelGeometry,
  buildContinuousTimeline,
  buildTimelineWindow,
  computeInitialSpan,
  dateToX,
  ensureDateInSpan,
  expandTimelineSpan,
  formatSpanLabel,
  groupTimelinePeriods,
  shiftTimelineAnchor,
  todayMarkerPct,
  visibleRangeLabel,
  xToDate,
  ZOOM_PX_PER_DAY,
} from "../src/timelineState.ts";

const per = (id: string, projectId: string, startDate: string, endDate: string, taskIds: string[] = []) => ({
  id,
  projectId,
  title: id,
  startDate,
  endDate,
  color: "#00A8D6",
  note: "",
  goalIds: [],
  taskIds,
  createdAt: "",
  updatedAt: "",
});

test("parseWorkspaceView recognizes timeline and periodsForProject scopes by project or All", () => {
  assert.equal(parseWorkspaceView("timeline"), "timeline");
  assert.equal(parseWorkspaceView("calendar"), "calendar");
  assert.equal(parseWorkspaceView("boards"), "boards");

  const periods = [
    per("P1", "PRJ-A", "2026-01-01", "2026-03-31"),
    per("P2", "PRJ-B", "2026-04-01", "2026-06-30"),
    per("P3", "", "2026-02-01", "2026-05-01", ["A-1"]),
  ];
  const tasks = [{ id: "A-1", projectId: "PRJ-A" }];
  assert.equal(periodsForProject(periods, tasks, ALL_PROJECTS_TAB).length, 3);
  assert.deepEqual(
    periodsForProject(periods, tasks, "PRJ-A").map(p => p.id),
    ["P1", "P3"],
  );
  assert.deepEqual(
    periodsForProject(periods, tasks, "PRJ-B").map(p => p.id),
    ["P2"],
  );
});

test("buildTimelineWindow builds 12/6/3 month windows and shifts cleanly", () => {
  const y = buildTimelineWindow(2026, 4, "year");
  assert.equal(y.months.length, 12);
  assert.equal(y.startDate, "2026-01-01");
  assert.equal(y.endDate, "2026-12-31");
  assert.equal(y.heading, "2026");

  const q = buildTimelineWindow(2026, 4, "quarter");
  assert.equal(q.months.length, 3);
  assert.equal(q.startDate, "2026-04-01");
  assert.equal(q.endDate, "2026-06-30");

  assert.deepEqual(shiftTimelineAnchor(2026, 0, "year", 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftTimelineAnchor(2026, 0, "quarter", -1), { year: 2025, month: 9 });
});

test("barGeometry clips overlapping ranges and formats readable span labels", () => {
  const g = barGeometry("2026-01-01", "2026-04-30", "2026-01-01", "2026-12-31");
  assert.equal(g.visible, true);
  assert.equal(g.leftPct, 0);
  assert.ok(g.widthPct > 30 && g.widthPct < 35);

  const outside = barGeometry("2025-01-01", "2025-06-01", "2026-01-01", "2026-12-31");
  assert.equal(outside.visible, false);

  assert.equal(formatSpanLabel("2026-01-01", "2026-04-30"), "JAN - APR");
  assert.equal(formatSpanLabel("2026-03-15", "2026-08-31"), "15 MAR - AUG");
  assert.ok(todayMarkerPct("2026-07-01", "2026-01-01", "2026-12-31")! > 45);
  assert.equal(todayMarkerPct("2025-07-01", "2026-01-01", "2026-12-31"), null);
});

test("groupTimelinePeriods splits by project in All mode and narrows to one in project mode", () => {
  const projects = [{ id: "PRJ-A", name: "Alpha" }, { id: "PRJ-B", name: "Beta" }];
  const periods = [
    per("G1", "", "2026-01-01", "2026-12-31"),
    per("A1", "PRJ-A", "2026-02-01", "2026-05-01"),
    per("B1", "PRJ-B", "2026-03-01", "2026-08-01"),
  ];
  const allGroups = groupTimelinePeriods(periods, projects, [], ALL_PROJECTS_TAB);
  assert.deepEqual(allGroups.map(g => g.label), ["Global & Cross-Project", "Alpha", "Beta"]);

  const single = groupTimelinePeriods(periods, projects, [], "PRJ-A");
  assert.equal(single.length, 1);
  assert.deepEqual(single[0].periods.map(p => p.id), ["A1"]);
});

test("computeInitialSpan & buildContinuousTimeline span seamlessly across Dec 2026 -> Jan 2027", () => {
  const periods = [
    per("P-DEC", "", "2026-12-21", "2026-12-31"),
    per("P-JAN", "", "2027-01-01", "2027-01-16"),
  ];
  const span = computeInitialSpan("2026-12-21", periods);
  assert.ok(span.monthCount >= 31);
  const tl = buildContinuousTimeline(span, "quarter");
  assert.equal(tl.pxPerDay, ZOOM_PX_PER_DAY.quarter);
  assert.ok(tl.totalWidthPx > 9000);

  const decTick = tl.months.find(m => m.year === 2026 && m.month === 11);
  const janTick = tl.months.find(m => m.year === 2027 && m.month === 0);
  assert.ok(decTick && janTick);
  assert.equal(janTick.isYearStart, true);
  assert.equal(Math.round(decTick.leftPx + decTick.widthPx), Math.round(janTick.leftPx));

  const decBar = barPixelGeometry("2026-12-21", "2026-12-31", tl.startDate, tl.pxPerDay);
  const janBar = barPixelGeometry("2027-01-01", "2027-01-16", tl.startDate, tl.pxPerDay);
  assert.equal(Math.round(decBar.leftPx + decBar.rawWidthPx), Math.round(janBar.leftPx));

  // Single-day milestone respects minimum clickable width
  const oneDay = barPixelGeometry("2026-12-31", "2026-12-31", tl.startDate, ZOOM_PX_PER_DAY.year, 32);
  assert.equal(oneDay.widthPx, 32);
});

test("dateToX/xToDate round-trip, month zoom emits weekly ticks, and expandTimelineSpan preserves continuity", () => {
  const span = { startYear: 2026, startMonth: 0, monthCount: 12 };
  const monthTl = buildContinuousTimeline(span, "month");
  assert.ok(monthTl.weeks.length >= 50);

  const x = dateToX("2026-07-15", monthTl.startDate, monthTl.pxPerDay);
  assert.equal(xToDate(x, monthTl.startDate, monthTl.pxPerDay), "2026-07-15");

  const leftExp = expandTimelineSpan(span, "left", 12);
  assert.equal(leftExp.span.startYear, 2025);
  assert.equal(leftExp.span.monthCount, 24);
  assert.equal(leftExp.addedDays, 365);

  const rightExp = expandTimelineSpan(span, "right", 6);
  assert.equal(rightExp.span.monthCount, 18);
  assert.ok(rightExp.addedDays >= 180);

  const ensured = ensureDateInSpan(span, "2028-03-10", 3);
  assert.ok(ensured.monthCount > span.monthCount);

  const lbl = visibleRangeLabel(dateToX("2026-12-05", monthTl.startDate, 10), 600, monthTl.startDate, 10);
  assert.equal(lbl, "DEC 2026 – FEB 2027");
});
