import assert from 'node:assert/strict';
import {
  buildAgendaItems,
  buildCalendarTaskEntries,
  buildOverdueBacklogItems,
  buildOverdueUnits,
  buildWeeklyCalendarDays,
  computeKpiMetrics,
  getSubtaskCompletionDate,
  groupSubtasksByTaskId,
} from '../../src/selectors/dashboardSelectors.ts';
import type { CalendarEvent, Task, TaskSubtask } from '../../src/types/dashboard.ts';
import { businessYearOf, reportingMonthOf } from '../../src/utils/businessCalendar.ts';
import {
  classifyCompletionTiming,
  describeCompletionTiming,
  validateCompletionDate,
} from '../../src/utils/completionTiming.ts';

/**
 * Pure (no DB, no network) verification of F08: completion-date semantics (R17),
 * the four exclusive calendar categories + overdue backlog (R18) and KPI parity.
 */

const TODAY = '2026-12-23'; // Wednesday
const WEEK = '2026-12-21'; // Monday
const checks: Record<string, string> = {};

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
    createdAt: '2026-12-01T00:00:00.000Z',
    ...over,
  } as Task;
}
function sub(id: string, taskId: string, over: Partial<TaskSubtask> = {}): TaskSubtask {
  return {
    id,
    taskId,
    title: `S-${id}`,
    dueDate: null,
    status: 'open',
    completedAt: null,
    completedOn: null,
    cancelledAt: null,
    position: 0,
    notes: '',
    createdAt: `2026-12-01T00:00:0${id.length % 10}.000Z`,
    ...over,
  } as TaskSubtask;
}
const done = (date: string, ts = `${date}T05:00:00.000Z`): Partial<Task> => ({
  status: 'done',
  completedAt: date,
  completedAtTs: ts,
});

// --- R17.6 classification ----------------------------------------------------------------------
{
  assert.equal(classifyCompletionTiming(null, '2026-12-20'), 'no_deadline');
  assert.equal(classifyCompletionTiming('2026-12-20', '2026-12-19'), 'early');
  assert.equal(classifyCompletionTiming('2026-12-20', '2026-12-20'), 'on_time');
  assert.equal(classifyCompletionTiming('2026-12-20', '2026-12-21'), 'late');
  assert.equal(describeCompletionTiming('2026-12-14', '2026-12-17'), 'Trễ hạn 3 ngày');
  assert.equal(describeCompletionTiming('2026-12-14', '2026-12-13'), 'Sớm hạn 1 ngày');
  assert.equal(describeCompletionTiming('2026-12-14', '2026-12-14'), 'Đúng hạn');
  assert.equal(describeCompletionTiming(null, '2026-12-14'), 'Không có hạn');
  // leap-year / month boundary arithmetic
  assert.equal(describeCompletionTiming('2028-02-28', '2028-03-01'), 'Trễ hạn 2 ngày');
  checks['R17_6_COMPLETION_TIMING_CLASSIFICATION'] = 'PASS';
}

// --- R17.2 client-side date validation (server remains authoritative) ---------------------------
{
  assert.equal(validateCompletionDate('2026-12-23', TODAY), null);
  assert.equal(validateCompletionDate('2026-12-14', TODAY), null);
  assert.match(validateCompletionDate('2026-12-24', TODAY) ?? '', /tương lai/);
  assert.match(validateCompletionDate('', TODAY) ?? '', /chọn/);
  assert.match(validateCompletionDate('2026-02-30', TODAY) ?? '', /không hợp lệ/);
  checks['R17_2_COMPLETION_DATE_VALIDATION_REJECTS_FUTURE'] = 'PASS';
}

// --- R14/R15 boundaries used by the result year -------------------------------------------------
{
  assert.equal(businessYearOf('2026-12-14'), 2026);
  assert.equal(businessYearOf('2026-12-15'), 2027);
  assert.deepEqual(reportingMonthOf('2026-12-14'), { year: 2026, month: 12 });
  assert.deepEqual(reportingMonthOf('2026-12-15'), { year: 2027, month: 1 });
  assert.deepEqual(reportingMonthOf('2027-01-14'), { year: 2027, month: 1 });
  assert.deepEqual(reportingMonthOf('2027-01-15'), { year: 2027, month: 2 });
  checks['R14_R15_DATE_BOUNDARIES_14_15'] = 'PASS';
}

// --- R17 actual completion date of a subtask ----------------------------------------------------
{
  const manual = sub('a', 't', { status: 'done', completedOn: '2026-12-14', completedAt: '2026-12-22T03:00:00.000Z' });
  assert.equal(getSubtaskCompletionDate(manual), '2026-12-14', 'completedOn is authoritative over the confirmation time');
  const legacy = sub('b', 't', { status: 'done', completedOn: null, completedAt: '2026-12-22T18:30:00.000Z' });
  assert.equal(getSubtaskCompletionDate(legacy), '2026-12-23', 'legacy row falls back to the VN date of the confirmation');
  assert.equal(getSubtaskCompletionDate(sub('c', 't')), null);
  checks['R17_SUBTASK_ACTUAL_DATE_FALLBACK'] = 'PASS';
}

// --- R18 calendar: four exclusive categories, no carry-forward, Leaf-Unit ----------------------
const tOverdue = task('over', { dueDate: '2026-12-21' }); // Mon, open → red on Mon only
const tPending = task('pend', { dueDate: '2026-12-24' }); // Thu, open → orange on Thu
const tDoneLate = task('dlate', { dueDate: '2026-12-21', ...done('2026-12-23') }); // due Mon, done Wed → green on Wed only
const tDoneCrossYear = task('dxy', { dueDate: '2026-12-14', ...done('2026-12-15') }); // previous week, green 15/12
const tParent = task('par', { dueDate: '2026-12-20' }); // overdue parent that has an overdue sub → safeguard
const sOver = sub('so', 'par', { dueDate: '2026-12-21' });
const sFut = sub('sf', 'par', { dueDate: '2026-12-25' });
const sNoDue = sub('sn', 'par'); // undated, open → in no calendar category
const tOld = task('old', { dueDate: '2026-12-10' }); // backlog (before the displayed week)
const tCancelled = task('canc', { status: 'cancelled', dueDate: '2026-12-22' });
const tSubDone = task('pdone', { dueDate: '2026-12-22', ...done('2026-12-23') }); // auto-completed parent
const sDoneOn = sub('sd', 'pdone', { dueDate: '2026-12-22', status: 'done', completedOn: '2026-12-23', completedAt: '2026-12-23T04:00:00.000Z' });
const tasks = [tOverdue, tPending, tDoneLate, tDoneCrossYear, tParent, tOld, tCancelled, tSubDone];
const subs = [sOver, sFut, sNoDue, sDoneOn];
const events: CalendarEvent[] = [
  { id: 'e1', title: 'Họp', date: '2026-12-22', isAllDay: true, startTime: null, endTime: null, location: '', notes: '', status: 'scheduled', businessYear: 2026, cancelledAt: null, createdAt: '2026-12-01T00:00:00.000Z', folderId: null } as CalendarEvent,
];

{
  const byTask = groupSubtasksByTaskId(subs);
  const entries = buildCalendarTaskEntries(tasks, byTask, TODAY);
  const keyCount = new Map<string, number>();
  for (const e of entries) keyCount.set(`${e.unit.unitKey}`, (keyCount.get(`${e.unit.unitKey}`) ?? 0) + 1);
  for (const [key, n] of keyCount) assert.equal(n, 1, `${key} appears exactly once (exclusive category + single date)`);
  const at = (key: string) => entries.find((e) => e.unit.unitKey === key);

  assert.deepEqual([at('task:over')?.category, at('task:over')?.date], ['overdue', '2026-12-21']);
  assert.deepEqual([at('task:pend')?.category, at('task:pend')?.date], ['pending', '2026-12-24']);
  assert.deepEqual([at('task:dlate')?.category, at('task:dlate')?.date], ['done', '2026-12-23'], 'green on the ACTUAL completion day, not the due day');
  assert.deepEqual([at('task:dxy')?.category, at('task:dxy')?.date], ['done', '2026-12-15']);
  assert.deepEqual([at('subtask:so')?.category, at('subtask:so')?.date], ['overdue', '2026-12-21']);
  assert.deepEqual([at('subtask:sf')?.category, at('subtask:sf')?.date], ['pending', '2026-12-25']);
  assert.equal(at('subtask:sn'), undefined, 'undated open subtask has no calendar entry');
  assert.equal(at('task:canc'), undefined, 'cancelled work is not shown');
  assert.equal(at('task:par'), undefined, 'Leaf-Unit R02: parent hidden while one of its subtasks is overdue');
  assert.deepEqual([at('subtask:sd')?.category, at('subtask:sd')?.date], ['done', '2026-12-23']);
  assert.equal(at('task:pdone'), undefined, 'parent hidden on a date occupied by its own subtask entry (no double listing)');

  const days = buildWeeklyCalendarDays(WEEK, TODAY, TODAY, tasks, events, subs);
  const day = (d: string) => days.find((x) => x.date === d)!;
  // Mon: red (task over + sub so). No carry-forward onto Tue/Wed.
  assert.equal(day('2026-12-21').overdueTaskCount, 2);
  assert.equal(day('2026-12-22').overdueTaskCount, 0, 'overdue is NOT carried forward to Tuesday');
  assert.equal(day('2026-12-23').overdueTaskCount, 0, 'nor to today');
  assert.equal(day('2026-12-22').eventCount, 1, 'blue: events by event date');
  assert.equal(day('2026-12-24').pendingTaskCount, 1, 'orange by due date');
  assert.equal(day('2026-12-25').pendingTaskCount, 1);
  assert.equal(day('2026-12-23').completedTaskCount, 2, 'green by actual completion date (task + subtask)');
  assert.equal(day('2026-12-21').completedTaskCount, 0, 'green is not placed on the due date');
  for (const d of days) {
    assert.equal(d.taskCount, d.overdueTaskCount + d.pendingTaskCount + d.completedTaskCount);
    assert.equal(d.totalCount, d.taskCount + d.eventCount);
  }
  checks['R18_FOUR_EXCLUSIVE_CATEGORIES_NO_CARRY_FORWARD_LEAF_UNIT'] = 'PASS';

  // Agenda items carry the category and match the week counts.
  const week = buildAgendaItems(tasks, events, {}, TODAY, TODAY, WEEK, 'full_week', subs);
  const cats = (c: string) => week.filter((i) => i.category === c).length;
  assert.equal(cats('event'), 1);
  assert.equal(cats('overdue'), days.reduce((n, d) => n + d.overdueTaskCount, 0));
  assert.equal(cats('pending'), days.reduce((n, d) => n + d.pendingTaskCount, 0));
  assert.equal(cats('done'), days.reduce((n, d) => n + d.completedTaskCount, 0));
  checks['R18_AGENDA_PARITY_WITH_DAY_COUNTS'] = 'PASS';

  // Backlog tab: overdue Leaf-Units whose ORIGINAL due date precedes the displayed week.
  const backlog = buildOverdueBacklogItems(tasks, subs, {}, TODAY, WEEK);
  assert.deepEqual(backlog.map((i) => i.id), ['old']);
  assert.equal(backlog[0].date, '2026-12-10');
  const backlogNextWeek = buildOverdueBacklogItems(tasks, subs, {}, TODAY, '2026-12-28');
  assert.deepEqual(
    backlogNextWeek.map((i) => i.id).sort(),
    ['old', 'over', 'so'].sort(),
    'viewing a later week moves the earlier red items into the backlog',
  );
  checks['R18_OVERDUE_BACKLOG_TAB'] = 'PASS';

  // KPI parity (R11): total red entries == KPI "Quá hạn" (Leaf-Unit R02), numbers unchanged.
  const kpi = computeKpiMetrics(tasks, TODAY, subs);
  const redTotal = entries.filter((e) => e.category === 'overdue').length;
  assert.equal(kpi.overdue, redTotal, 'KPI overdue === number of red Leaf-Units');
  assert.equal(kpi.overdue, buildOverdueUnits(tasks, byTask, TODAY).length);
  // completed this week counts by ACTUAL date: dlate + pdone (both 12-23); dxy (12-15) is last week
  assert.equal(kpi.completedThisWeek, 2);
  assert.equal(kpi.completedSubtasksThisWeek, 1);
  checks['R11_KPI_PARITY_AND_COMPLETED_BY_ACTUAL_DATE'] = 'PASS';
}

console.log(JSON.stringify({ verdict: 'PASS', checks }, null, 2));
