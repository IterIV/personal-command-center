import assert from 'node:assert/strict';
import {
  buildAgendaItems,
  buildWeeklyCalendarDays,
  computeFolderProgress,
  computeKpiMetrics,
  computeTaskProgress,
  filterAndSortTaskDisplayUnits,
  groupSubtasksByTaskId,
} from '../../src/selectors/dashboardSelectors.ts';
import type { CalendarEvent, Folder, Task, TaskSubtask } from '../../src/types/dashboard.ts';

/**
 * Pure (no DB, no network) verification of the F07.3 selector contract:
 *  - §3.4 Leaf-Unit rule, R02 Parent Overdue Safeguard, R11 KPI / list / calendar parity
 *  - §3.2 HS-06 / 5A hierarchical folder progress
 * Runs the real selectors used by the dashboard; fixtures are synthetic.
 */

const TODAY = '2026-12-21'; // Monday
const WEEK_START = '2026-12-21';
const checks: Record<string, string> = {};

let seq = 0;
const iso = () => `2026-12-01T00:00:${String(seq++ % 60).padStart(2, '0')}.000Z`;

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id,
    title: `T-${id}`,
    status: 'in_progress',
    previousStatus: 'in_progress',
    priority: 'normal',
    dueDate: null,
    folderId: null,
    businessYear: 2026,
    notes: '',
    completedAt: null,
    completedAtTs: null,
    cancelledAt: null,
    createdAt: iso(),
    updatedAt: iso(),
    ...over,
  } as Task;
}

function sub(id: string, taskId: string, dueDate: string, status: TaskSubtask['status'] = 'open'): TaskSubtask {
  return {
    id,
    taskId,
    title: `S-${id}`,
    dueDate,
    status,
    completedAt: status === 'done' ? '2026-12-21T01:00:00.000Z' : null,
    cancelledAt: status === 'cancelled' ? '2026-12-21T01:00:00.000Z' : null,
    position: 0,
    notes: '',
    createdAt: iso(),
    updatedAt: iso(),
  } as TaskSubtask;
}

function folder(id: string, parentId: string | null, over: Partial<Folder> = {}): Folder {
  return {
    id,
    name: `F-${id}`,
    parentId,
    folderType: 'thematic',
    businessYear: 2026,
    status: 'active',
    dueDate: null,
    notes: '',
    completedAt: null,
    createdAt: iso(),
    updatedAt: iso(),
    ...over,
  } as Folder;
}

function listCount(
  tasks: Task[],
  subs: TaskSubtask[],
  tab: 'today' | 'upcoming' | 'all' | 'priority',
  kpi: 'due_today' | 'overdue' | null,
): number {
  return filterAndSortTaskDisplayUnits(tasks, subs, TODAY, tab, kpi, 'dueDate').length;
}

// ---------------------------------------------------------------------------
// R11 + §3.4: X/Y stability, KPI 1 == rows, Tab Hôm nay == Y
// ---------------------------------------------------------------------------
{
  const tasks = [
    task('p1', { dueDate: '2026-12-30' }), // subtasks on today (2 active + 1 cancelled)
    task('p2', { dueDate: TODAY }), // no subtask today -> parent is the unit
    task('p3', { dueDate: '2026-12-25' }), // subtask today shadows parent due elsewhere
    task('pc', { status: 'cancelled', dueDate: TODAY }), // cancelled parent: excluded
    task('pcs', { status: 'cancelled', dueDate: '2026-12-30' }), // cancelled parent with child due today
  ];
  const subs = [
    sub('s1', 'p1', TODAY),
    sub('s2', 'p1', TODAY),
    sub('s3', 'p1', TODAY, 'cancelled'),
    sub('s4', 'p3', TODAY),
    sub('s5', 'pcs', TODAY), // child of cancelled parent
    sub('s6', 'p2', '2026-12-26'), // p2 has a subtask elsewhere; p2.dueDate=today -> parent is today's unit
  ];
  const k0 = computeKpiMetrics(tasks, TODAY, subs);
  assert.equal(k0.totalDueToday, 4, 'Y = s1,s2,s4 + p2 (cancelled child/parent excluded)');
  assert.equal(k0.completedDueToday, 0);
  assert.equal(k0.dueToday, 4);
  assert.equal(listCount(tasks, subs, 'today', null), k0.dueToday, 'R16: Tab Hôm nay rows == open units (Y - X)');
  assert.equal(listCount(tasks, subs, 'today', 'due_today'), k0.dueToday, 'KPI 1 rows == Y - X');

  // Tick s1 only: Y invariant, X+1, dueToday-1, rows follow
  const ticked = subs.map((s) => (s.id === 's1' ? { ...s, status: 'done' as const, completedAt: '2026-12-21T02:00:00.000Z' } : s));
  const k1 = computeKpiMetrics(tasks, TODAY, ticked);
  assert.equal(k1.totalDueToday, k0.totalDueToday, 'Y invariant when only ticking');
  assert.equal(k1.completedDueToday, 1);
  assert.equal(k1.dueToday, k0.dueToday - 1);
  assert.equal(k1.completedDueToday + k1.dueToday, k1.totalDueToday, 'X + dueToday = Y');
  assert.equal(listCount(tasks, ticked, 'today', null), k1.dueToday, 'R16: ticked unit leaves the list');
  assert.equal(computeKpiMetrics(tasks, TODAY, ticked).totalDueToday, k0.totalDueToday, 'R16: KPI Y unchanged by hiding');
  assert.equal(listCount(tasks, ticked, 'today', 'due_today'), k1.dueToday);

  // Untick restores exactly
  const k2 = computeKpiMetrics(tasks, TODAY, subs);
  assert.deepEqual(k2, k0, 'untick restores KPI exactly');

  // Tick the parent's only remaining unit (p2 done) keeps Y
  const p2Done = tasks.map((t) => (t.id === 'p2' ? { ...t, status: 'done' as const, completedAt: TODAY } : t));
  const k3 = computeKpiMetrics(p2Done, TODAY, subs);
  assert.equal(k3.totalDueToday, k0.totalDueToday);
  assert.equal(k3.completedDueToday, 1);

  // Y may change on add / cancel / restore / due-date edit
  const added = [...subs, sub('s7', 'p1', TODAY)];
  assert.equal(computeKpiMetrics(tasks, TODAY, added).totalDueToday, k0.totalDueToday + 1, 'add -> Y+1');
  const cancelled = subs.map((s) => (s.id === 's2' ? { ...s, status: 'cancelled' as const } : s));
  assert.equal(computeKpiMetrics(tasks, TODAY, cancelled).totalDueToday, k0.totalDueToday - 1, 'cancel -> Y-1');
  const restored = cancelled.map((s) => (s.id === 's2' ? { ...s, status: 'open' as const } : s));
  assert.equal(computeKpiMetrics(tasks, TODAY, restored).totalDueToday, k0.totalDueToday, 'restore -> Y back');
  const moved = subs.map((s) => (s.id === 's2' ? { ...s, dueDate: '2026-12-27' } : s));
  assert.equal(computeKpiMetrics(tasks, TODAY, moved).totalDueToday, k0.totalDueToday - 1, 'edit due -> Y-1');

  // Parent cancelled (T7) removes parent + all children from every set
  const cancelP1 = tasks.map((t) => (t.id === 'p1' ? { ...t, status: 'cancelled' as const } : t));
  const k4 = computeKpiMetrics(cancelP1, TODAY, subs);
  assert.equal(k4.totalDueToday, k0.totalDueToday - 2, 'T7: children of cancelled parent leave U_today');
  assert.equal(listCount(cancelP1, subs, 'today', null), k4.dueToday);

  // R16 regression: hiding completed rows must not alter any KPI number or the unit sets.
  const everyDone = tasks.map((t) => (t.status === 'cancelled' ? t : { ...t, status: 'done' as const, completedAt: TODAY }));
  const allSubsDone = subs.map((s2) => (s2.status === 'cancelled' ? s2 : { ...s2, status: 'done' as const, completedAt: '2026-12-21T02:00:00.000Z' }));
  const kDone = computeKpiMetrics(everyDone, TODAY, allSubsDone);
  assert.equal(kDone.dueToday, 0);
  assert.equal(kDone.completedDueToday, kDone.totalDueToday);
  assert.equal(kDone.totalDueToday, k0.totalDueToday, 'Y stable when everything is done');
  assert.equal(listCount(everyDone, allSubsDone, 'today', null), 0, 'R16: no completed rows in Hôm nay');
  assert.equal(listCount(everyDone, allSubsDone, 'all', null), everyDone.filter((t) => t.status !== 'cancelled').length, 'R16: Tất cả still lists completed tasks');
  checks['R11_X_Y_STABILITY_AND_KPI1_TAB_PARITY'] = 'PASS';
  checks['R16_COMPLETED_HIDDEN_FROM_TODAY_KPI_UNCHANGED'] = 'PASS';
}

// ---------------------------------------------------------------------------
// R11 calendar vs agenda parity, every day of the week, both scopes
// ---------------------------------------------------------------------------
{
  const tasks = [
    task('a', { dueDate: '2026-12-23' }),
    task('b', { dueDate: '2026-12-24' }),
    task('c', { dueDate: '2026-12-22' }),
    task('x', { status: 'cancelled', dueDate: '2026-12-22' }),
  ];
  const subs = [
    sub('a1', 'a', '2026-12-22'),
    sub('a2', 'a', '2026-12-22', 'done'),
    sub('a3', 'a', '2026-12-26'),
    sub('a4', 'a', '2026-12-23', 'cancelled'),
    sub('b1', 'b', '2026-12-25'),
    sub('x1', 'x', '2026-12-22'),
  ];
  const events: CalendarEvent[] = [];
  const days = buildWeeklyCalendarDays(WEEK_START, TODAY, TODAY, tasks, events, subs);
  const weekAgenda = buildAgendaItems(tasks, events, {}, TODAY, TODAY, WEEK_START, 'full_week', subs);
  let totalUnits = 0;
  for (const day of days) {
    const dayAgenda = buildAgendaItems(tasks, events, {}, TODAY, day.date, WEEK_START, 'selected_day', subs);
    const taskRows = dayAgenda.filter((i) => i.kind !== 'event').length;
    assert.equal(day.taskCount, taskRows, `calendar dot ${day.date} == agenda rows`);
    assert.equal(weekAgenda.filter((i) => i.kind !== 'event' && i.date === day.date).length, taskRows);
    totalUnits += day.taskCount;
  }
  // Expected: 22 -> a1,a2 + c(parent), 23 -> a(parent? a has subs on 22/26 only; a.due 23 -> parent unit),
  // 24 -> b (b has sub on 25 only; b.due 24 -> parent), 25 -> b1, 26 -> a3
  assert.equal(totalUnits, 7);
  const agenda22 = buildAgendaItems(tasks, events, {}, TODAY, '2026-12-22', WEEK_START, 'selected_day', subs);
  const subItem = agenda22.find((i) => i.kind === 'subtask');
  assert.ok(subItem && subItem.parentTaskId === 'a', 'subtask agenda row opens its parent drawer');
  assert.ok(subItem.subtitle.startsWith('Thuộc: '));
  checks['R11_CALENDAR_AGENDA_PARITY'] = 'PASS';
}

// ---------------------------------------------------------------------------
// R02: Parent Overdue Safeguard + KPI 3 == rows; no double count
// ---------------------------------------------------------------------------
{
  const tasks = [
    task('o1', { dueDate: '2026-12-10' }), // overdue parent, all subtasks future -> +1 parent (R02)
    task('o2', { dueDate: '2026-12-10' }), // overdue parent AND overdue open subtask -> subtask only
    task('o3', { dueDate: '2026-12-30' }), // not overdue parent, overdue subtask -> subtask
    task('o4', { dueDate: '2026-12-10' }), // overdue parent, only overdue sub is DONE -> parent safeguard
    task('o5', { dueDate: '2026-12-10', status: 'done', completedAt: '2026-12-11' }), // done parent excluded
    task('o6', { dueDate: '2026-12-10', status: 'cancelled' }), // cancelled parent excluded
    task('o7', { dueDate: null }), // no due, no subs: not overdue
  ];
  const subs = [
    sub('o1a', 'o1', '2026-12-28'),
    sub('o2a', 'o2', '2026-12-15'),
    sub('o2b', 'o2', '2026-12-16'),
    sub('o3a', 'o3', '2026-12-18'),
    sub('o4a', 'o4', '2026-12-15', 'done'),
    sub('o4b', 'o4', '2026-12-28'),
    sub('o6a', 'o6', '2026-12-15'),
    sub('o3c', 'o3', '2026-12-17', 'cancelled'),
  ];
  const kpi = computeKpiMetrics(tasks, TODAY, subs);
  // o1 -> parent (1); o2 -> 2 subtasks (2); o3 -> 1 subtask (1); o4 -> parent safeguard (1) = 5
  assert.equal(kpi.overdue, 5, 'KPI 3 counts leaf units with R02 safeguard, no double count');
  const rows = filterAndSortTaskDisplayUnits(tasks, subs, TODAY, 'all', 'overdue', 'dueDate');
  assert.equal(rows.length, kpi.overdue, 'KPI 3 rows == KPI 3 number');
  const safeguards = rows.filter((r) => r.isParentOverdueSafeguard).map((r) => r.task.id).sort();
  assert.deepEqual(safeguards, ['o1', 'o4'], 'R02 safeguard rows flagged');
  assert.equal(rows.filter((r) => r.task.id === 'o2').length, 2, 'o2 contributes its subtasks only');
  assert.equal(rows.some((r) => r.task.id === 'o2' && r.kind === 'task'), false, 'no parent double count');
  assert.equal(rows.some((r) => r.task.id === 'o5' || r.task.id === 'o6' || r.task.id === 'o7'), false);
  // Ticking the only overdue subtask of o3 removes it; parent o3 not overdue -> contributes nothing
  const tick = subs.map((s) => (s.id === 'o3a' ? { ...s, status: 'done' as const } : s));
  assert.equal(computeKpiMetrics(tasks, TODAY, tick).overdue, 4);
  // Upcoming bucket: tab rows use the same leaf rule
  const upcomingTasks = [task('u1', { dueDate: '2026-12-24' }), task('u2', { dueDate: '2026-12-24' })];
  const upcomingSubs = [sub('u2a', 'u2', '2026-12-23'), sub('u2b', 'u2', '2026-12-31')];
  assert.equal(listCount(upcomingTasks, upcomingSubs, 'upcoming', null), 2, 'u1 parent + u2a (u2b beyond today+7); u2 parent shadowed');
  checks['R02_PARENT_OVERDUE_SAFEGUARD_AND_KPI3_PARITY'] = 'PASS';
}

// ---------------------------------------------------------------------------
// §3.3 progress formula (R03) used by X/Y subtask display
// ---------------------------------------------------------------------------
{
  const t = task('pp');
  const make = (statuses: TaskSubtask['status'][]) => statuses.map((s, i) => sub(`pp${i}`, 'pp', TODAY, s));
  assert.equal(computeTaskProgress(t, make(['done', 'open', 'open'])).percentage, 33);
  assert.equal(computeTaskProgress(t, make(['done', 'done', 'open'])).percentage, 67);
  assert.equal(computeTaskProgress(t, make(['done', 'cancelled', 'open'])).percentage, 50, 'cancelled leaves denominator');
  assert.equal(computeTaskProgress(t, make(['cancelled', 'cancelled'])).percentage, 0, 'R03: all cancelled -> 0%');
  assert.equal(computeTaskProgress(task('pp', { status: 'done' }), []).percentage, 100);
  assert.equal(computeTaskProgress(task('pp', { status: 'cancelled' }), make(['done'])).percentage, 0, 'cancelled parent N/A -> 0');
  assert.equal(computeTaskProgress(t, make(['done', 'open'])).hasOpenSubtasks, true);
  assert.ok(groupSubtasksByTaskId(make(['open'])).has('pp'));
  checks['R03_PROGRESS_FORMULA'] = 'PASS';
}

// ---------------------------------------------------------------------------
// HS-06 / 5A hierarchical aggregation (dedup, cancelled exclusion, sub-counters)
// ---------------------------------------------------------------------------
{
  const root = folder('root', null);
  const childA = folder('childA', 'root');
  const childB = folder('childB', 'root');
  const other = folder('other', null);
  const folders = [root, childA, childB, other];
  const tasks = [
    task('t0', { folderId: 'root', status: 'done', completedAt: '2026-12-10' }),
    task('t1', { folderId: 'childA', status: 'done', completedAt: '2026-12-11' }),
    task('t2', { folderId: 'childA', dueDate: '2026-12-10' }), // overdue open
    task('t3', { folderId: 'childB' }),
    task('t4', { folderId: 'childB', status: 'cancelled' }), // excluded from N_task
    task('t5', { folderId: 'other', status: 'done', completedAt: '2026-12-12' }),
  ];
  const subs = [
    sub('x1', 't2', TODAY, 'done'),
    sub('x2', 't2', TODAY),
    sub('x3', 't2', TODAY, 'cancelled'), // excluded from active
    sub('x4', 't3', TODAY),
    sub('x5', 't4', TODAY, 'done'), // child of cancelled task: excluded
    sub('x6', 't0', TODAY, 'done'),
  ];
  const events: CalendarEvent[] = [
    { id: 'e1', folderId: 'childA', status: 'completed' } as CalendarEvent,
    { id: 'e2', folderId: 'childB', status: 'scheduled' } as CalendarEvent,
    { id: 'e3', folderId: 'childB', status: 'cancelled' } as CalendarEvent,
    { id: 'e4', folderId: 'root', status: 'scheduled' } as CalendarEvent,
  ];
  const tree = computeFolderProgress(folders, tasks, events, TODAY, subs);
  const r = tree.find((n) => n.folder.id === 'root')!;
  const ca = r.children.find((n) => n.folder.id === 'childA')!;
  const cb = r.children.find((n) => n.folder.id === 'childB')!;
  const o = tree.find((n) => n.folder.id === 'other')!;
  // Root = t0,t1,t2,t3 (t4 cancelled excluded) => 2/4 = 50%
  assert.equal(r.totalCount, 4);
  assert.equal(r.completedCount, 2);
  assert.equal(r.percentage, 50);
  // Children are not double counted into siblings; root counts each task once
  assert.equal(ca.totalCount, 2);
  assert.equal(ca.completedCount, 1);
  assert.equal(ca.percentage, 50);
  assert.equal(cb.totalCount, 1);
  assert.equal(cb.percentage, 0);
  assert.equal(ca.overdueCount, 1);
  assert.equal(r.totalCount, 1 + ca.totalCount + cb.totalCount, 'root = direct + children, deduplicated');
  // Sub counters are separate (do not mix denominators): root active subs = x1,x2,x4,x6 (x3 cancelled, x5 cancelled parent)
  assert.equal(r.activeSubtaskCount, 4);
  assert.equal(r.completedSubtaskCount, 2);
  assert.equal(ca.activeSubtaskCount, 2);
  assert.equal(ca.completedSubtaskCount, 1);
  // 5A is task-based: subtasks never enter the folder percentage
  assert.equal(r.percentage, Math.round((r.completedCount / r.totalCount) * 100));
  // Events: cancelled excluded, counters separate
  assert.equal(r.activeEventCount, 3);
  assert.equal(r.completedEventCount, 1);
  assert.equal(cb.activeEventCount, 1);
  // Unrelated root isolated; empty folder -> 0
  assert.equal(o.totalCount, 1);
  assert.equal(o.percentage, 100);
  const emptyTree = computeFolderProgress([folder('z', null)], [], [], TODAY, []);
  assert.equal(emptyTree[0].percentage, 0, 'N_task = 0 -> 0%');
  // Cancelling a done parent task removes it from numerator AND denominator
  const cancelT0 = tasks.map((t) => (t.id === 't0' ? { ...t, status: 'cancelled' as const } : t));
  const r2 = computeFolderProgress(folders, cancelT0, events, TODAY, subs).find((n) => n.folder.id === 'root')!;
  assert.equal(r2.totalCount, 3);
  assert.equal(r2.completedCount, 1);
  assert.equal(r2.percentage, 33);
  checks['HS-06_5A_HIERARCHY_AGGREGATION'] = 'PASS';
}

console.log(JSON.stringify({ status: 'ALL_F07_3_SELECTOR_TESTS_PASSED', checks }, null, 2));
