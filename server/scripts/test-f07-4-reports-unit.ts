import assert from 'node:assert/strict';
import {
  computePeriodicReport,
  parseReportQuery,
  resolveReportPeriod,
  type JournalRow,
  type ReportComputeInput,
} from '../business/reports.ts';
import type { ReportQueryParams } from '../../src/types/report.ts';

/**
 * F07.4 — pure (no DB) regression for the report algorithm (§3.5.2) and query contract (§5.3).
 * Journal rows are synthetic and already limited to the cutoff, exactly like the SQL read does.
 * REP-04 boundary/ordering/year-crossing/unknown-vs-zero cases live here; DB-bound ones in test-f07-4-isolated.ts.
 */

const checks: Record<string, string> = {};
let seq = 0;

const F_ROOT = '00000000-0000-4000-8000-0000000000a1';
const F_CHILD = '00000000-0000-4000-8000-0000000000a2';
const MARKER_AT = '2026-12-01T03:00:00.000Z';

function row(partial: Partial<JournalRow> & Pick<JournalRow, 'entity_type' | 'entity_id' | 'next_status'>): JournalRow {
  seq += 1;
  return {
    id: seq,
    parent_entity_id: null,
    event_type: 'snapshot_updated',
    occurred_at: '2026-12-10T03:00:00.000Z',
    is_legacy: false,
    effective_date: null,
    completed_at_ts: null,
    event_completed_at: null,
    business_year: 2026,
    title_snapshot: 'x',
    parent_title_snapshot: null,
    parent_status_snapshot: null,
    folder_id_snapshot: null,
    folder_name_snapshot: null,
    root_folder_id_snapshot: null,
    root_folder_name_snapshot: null,
    folder_type_snapshot: null,
    previous_status: null,
    ...partial,
  };
}

function input(
  query: ReportQueryParams,
  journal: JournalRow[],
  over: Partial<ReportComputeInput> = {},
  today = '2027-02-01',
): ReportComputeInput {
  const period = resolveReportPeriod(query, today);
  return {
    period,
    query,
    asOfDate: today,
    reportAsOfTs: `${today}T05:00:00.000Z`,
    cutoffAt: `${today}T05:00:00.000Z`,
    isPastPeriod: false,
    historyStartAt: MARKER_AT,
    historyStartDate: '2026-12-01',
    preMarker: false,
    journal,
    current: { folders: [], tasks: [], subtasks: [], events: [] },
    ...over,
  };
}

function expectBadRequest(fn: () => unknown, label: string): void {
  assert.throws(fn, (err: unknown) => {
    const e = err as { statusCode?: number; code?: string };
    return e.statusCode === 400 && e.code === 'VALIDATION_ERROR';
  }, label);
}

// ---------------------------------------------------------------------------
// Query contract (§3.5.2 D, §5.3, R13)
// ---------------------------------------------------------------------------
{
  const week = resolveReportPeriod(parseReportQuery({ periodType: 'week', from: '2026-12-23' }), '2026-12-21');
  assert.equal(week.fromDate, '2026-12-21'); // Monday-start
  assert.equal(week.toDate, '2026-12-27');
  const month = resolveReportPeriod(parseReportQuery({ periodType: 'month', from: '2028-02-10' }), '2026-12-21');
  assert.equal(month.fromDate, '2028-01-15'); // R15: reporting month 15th–14th
  assert.equal(month.toDate, '2028-02-14');
  assert.equal(month.period.label, 'Tháng 02/2028 (15/01 – 14/02)');
  const monthBoundary = resolveReportPeriod(parseReportQuery({ periodType: 'month', from: '2026-12-15' }), '2026-12-21');
  assert.equal(monthBoundary.fromDate, '2026-12-15');
  assert.equal(monthBoundary.toDate, '2027-01-14');
  const monthEnd = resolveReportPeriod(parseReportQuery({ periodType: 'month', from: '2026-12-14' }), '2026-12-21');
  assert.equal(monthEnd.fromDate, '2026-11-15');
  assert.equal(monthEnd.toDate, '2026-12-14');
  const biz = resolveReportPeriod(parseReportQuery({ periodType: 'year', businessYear: '2026' }), '2026-12-21');
  assert.equal(biz.period.filterKind, 'business_year');
  assert.equal(biz.period.fromDate, null);
  assert.equal(biz.period.toDate, null);
  assert.equal(biz.period.yearMode, 'business');
  const bizDefault = resolveReportPeriod(parseReportQuery({ periodType: 'year' }), '2026-12-21');
  assert.equal(bizDefault.businessYear, 2027); // R14: 21/12/2026 ∈ business year 2027
  assert.equal(bizDefault.period.label, 'Năm nghiệp vụ 2027 (15/12/2026 – 14/12/2027)');
  assert.equal(
    resolveReportPeriod(parseReportQuery({ periodType: 'year' }), '2026-12-14').businessYear,
    2026,
  );
  const cal = resolveReportPeriod(parseReportQuery({ periodType: 'year', yearMode: 'calendar', businessYear: '2025' }), '2026-12-21');
  assert.equal(cal.period.filterKind, 'date_range');
  assert.equal(cal.fromDate, '2025-01-01');
  assert.equal(cal.toDate, '2025-12-31');
  assert.equal(cal.period.yearMode, 'calendar');
  const custom = resolveReportPeriod(parseReportQuery({ periodType: 'custom', from: '2026-01-01', to: '2026-01-31' }), '2026-12-21');
  assert.equal(custom.period.periodType, 'custom');
  checks['REP_QUERY_PERIOD_RESOLUTION_AND_R13_SHAPE'] = 'PASS';

  const bad: Array<[string, Record<string, unknown>]> = [
    ['missing periodType', {}],
    ['unknown periodType', { periodType: 'day' }],
    ['unknown key', { periodType: 'week', evil: '1' }],
    ['array value', { periodType: ['week', 'month'] }],
    ['bad date', { periodType: 'custom', from: '2026-02-30', to: '2026-03-01' }],
    ['custom missing to', { periodType: 'custom', from: '2026-01-01' }],
    ['custom from>to', { periodType: 'custom', from: '2026-02-01', to: '2026-01-01' }],
    ['custom > 1827 days', { periodType: 'custom', from: '2020-01-01', to: '2025-02-01' }],
    ['week with businessYear', { periodType: 'week', businessYear: '2026' }],
    ['week with yearMode', { periodType: 'week', yearMode: 'calendar' }],
    ['week with wrong to', { periodType: 'week', from: '2026-12-21', to: '2026-12-26' }],
    ['month with calendar-month to', { periodType: 'month', from: '2026-12-21', to: '2026-12-31' }],
    ['business year with from/to', { periodType: 'year', yearMode: 'business', from: '2026-01-01', to: '2026-12-31' }],
    ['calendar year with to', { periodType: 'year', yearMode: 'calendar', to: '2026-12-31' }],
    ['calendar from outside year', { periodType: 'year', yearMode: 'calendar', businessYear: '2026', from: '2025-05-05' }],
    ['bad year', { periodType: 'year', businessYear: '1999' }],
    ['bad yearMode', { periodType: 'year', yearMode: 'fiscal' }],
    ['bad folderId', { periodType: 'week', folderId: 'not-a-uuid' }],
    ['bad folderType', { periodType: 'week', folderType: 'other' }],
    ['bad includeCompletedFolders', { periodType: 'week', includeCompletedFolders: 'yes' }],
  ];
  for (const [label, q] of bad) {
    expectBadRequest(() => resolveReportPeriod(parseReportQuery(q), '2026-12-21'), label);
  }
  const maxOk = resolveReportPeriod(parseReportQuery({ periodType: 'custom', from: '2020-01-01', to: '2024-12-31' }), '2026-12-21');
  assert.equal(maxOk.fromDate, '2020-01-01'); // 1827 days exactly is allowed
  checks['REP_QUERY_VALIDATION_400_MATRIX'] = 'PASS';
}

// ---------------------------------------------------------------------------
// REP-04: 00:00 Asia/Ho_Chi_Minh boundary (completed_at_ts decides the VN calendar date)
// ---------------------------------------------------------------------------
{
  const lastSecondPrevDay = row({
    entity_type: 'task', entity_id: 't-boundary-a', event_type: 'completed', next_status: 'done',
    completed_at_ts: '2026-12-20T16:59:59.999Z', // 23:59:59.999 VN Sunday 20/12
    effective_date: '2026-12-20', title_snapshot: 'Hết Chủ nhật',
  });
  const firstSecondNextDay = row({
    entity_type: 'task', entity_id: 't-boundary-b', event_type: 'completed', next_status: 'done',
    completed_at_ts: '2026-12-20T17:00:00.000Z', // 00:00:00 VN Monday 21/12
    effective_date: '2026-12-21', title_snapshot: 'Đầu Thứ hai',
  });
  const prevWeek = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-14', to: '2026-12-20' }, [lastSecondPrevDay, firstSecondNextDay]));
  const nextWeek = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-21', to: '2026-12-27' }, [lastSecondPrevDay, firstSecondNextDay]));
  assert.deepEqual(prevWeek.periodResults.details.completedTasks.map((t) => t.id), ['t-boundary-a']);
  assert.deepEqual(nextWeek.periodResults.details.completedTasks.map((t) => t.id), ['t-boundary-b']);
  checks['REP-04_VN_MIDNIGHT_BOUNDARY'] = 'PASS';
}

// ---------------------------------------------------------------------------
// REP-04: identical timestamps resolved by identity id (§3.5.1); reopen/complete orderings
// ---------------------------------------------------------------------------
{
  const ts = '2026-12-12T03:00:00.000Z';
  const base = { entity_type: 'task' as const, entity_id: 't-order', occurred_at: ts, title_snapshot: 'Thứ tự', completed_at_ts: ts, effective_date: '2026-12-12' };
  const completedThenReopened = [
    row({ ...base, event_type: 'completed', next_status: 'done' }),
    row({ ...base, event_type: 'reopened', next_status: 'in_progress', completed_at_ts: null, effective_date: null }),
  ];
  const reopenedThenCompleted = [
    row({ ...base, event_type: 'reopened', next_status: 'in_progress', completed_at_ts: null, effective_date: null }),
    row({ ...base, event_type: 'completed', next_status: 'done' }),
  ];
  const q: ReportQueryParams = { periodType: 'custom', from: '2026-12-07', to: '2026-12-13' };
  assert.equal(computePeriodicReport(input(q, completedThenReopened)).periodResults.summary.completedTasksCount, 0);
  assert.equal(computePeriodicReport(input(q, reopenedThenCompleted)).periodResults.summary.completedTasksCount, 1);
  checks['REP-04_SAME_TIMESTAMP_IDENTITY_ORDER'] = 'PASS';
}

// ---------------------------------------------------------------------------
// REP-04: complete / reopen / complete across periods; merged period counts once
// ---------------------------------------------------------------------------
{
  const mk = (id: string, ev: string, status: string, at: string, doneTs: string | null) =>
    row({
      entity_type: 'task', entity_id: id, event_type: ev, next_status: status, occurred_at: at,
      completed_at_ts: doneTs, effective_date: doneTs ? doneTs.slice(0, 10) : null, title_snapshot: 'Lặp',
    });
  const a = mk('t-re', 'completed', 'done', '2026-12-03T03:00:00.000Z', '2026-12-03T03:00:00.000Z');
  const b = mk('t-re', 'reopened', 'in_progress', '2026-12-10T03:00:00.000Z', null);
  const c = mk('t-re', 'completed', 'done', '2026-12-17T03:00:00.000Z', '2026-12-17T03:00:00.000Z');
  // Journal handed over = rows before each cutoff
  const p1 = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-01', to: '2026-12-07' }, [a]));
  const p2 = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-08', to: '2026-12-14' }, [a, b]));
  const p3 = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-15', to: '2026-12-21' }, [a, b, c]));
  const merged = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-01', to: '2026-12-21' }, [a, b, c]));
  assert.equal(p1.periodResults.summary.completedTasksCount, 1);
  assert.equal(p1.periodResults.details.completedTasks[0].isRecompletion, false);
  assert.equal(p2.periodResults.summary.completedTasksCount, 0, 'reopened in period and not re-completed → not counted');
  assert.equal(p3.periodResults.summary.completedTasksCount, 1);
  assert.equal(p3.periodResults.details.completedTasks[0].isRecompletion, true);
  assert.equal(merged.periodResults.summary.completedTasksCount, 1, 'merged period counts one object once');
  assert.equal(merged.periodResults.details.completedTasks[0].completedAt, '2026-12-17');
  checks['REP-04_RECOMPLETION_ACROSS_AND_MERGED_PERIODS'] = 'PASS';
}

// ---------------------------------------------------------------------------
// REP-04 / R13: business year 2026 completed in 2027; calendar views
// ---------------------------------------------------------------------------
{
  const t = row({
    entity_type: 'task', entity_id: 't-cross-year', event_type: 'completed', next_status: 'done', business_year: 2026,
    occurred_at: '2027-01-08T03:00:00.000Z', completed_at_ts: '2027-01-08T03:00:00.000Z', effective_date: '2027-01-08', title_snapshot: 'Tổng kết 2026',
  });
  const open2026 = row({ entity_type: 'task', entity_id: 't-open', event_type: 'created', next_status: 'in_progress', business_year: 2026, title_snapshot: 'Chưa xong' });
  const other = row({
    entity_type: 'task', entity_id: 't-2027', event_type: 'completed', next_status: 'done', business_year: 2027,
    completed_at_ts: '2027-01-09T03:00:00.000Z', effective_date: '2027-01-09', occurred_at: '2027-01-09T03:00:00.000Z', title_snapshot: 'Việc 2027',
  });
  const journal = [open2026, t, other];
  // F08 R17.7: completed results are placed by ACTUAL completion date (08/01/2027 → business
  // year 2027); the assigned business_year (2026) is preserved on the item, never reclassified.
  const biz = computePeriodicReport(input({ periodType: 'year', yearMode: 'business', businessYear: 2027 }, journal));
  assert.deepEqual(biz.periodResults.details.completedTasks.map((x) => x.id).sort(), ['t-2027', 't-cross-year']);
  const crossItem = biz.periodResults.details.completedTasks.find((x) => x.id === 't-cross-year');
  assert.equal(crossItem?.businessYear, 2026);
  assert.equal(crossItem?.resultYear, 2027);
  assert.equal(biz.period.filterKind, 'business_year');
  const biz2026 = computePeriodicReport(input({ periodType: 'year', yearMode: 'business', businessYear: 2026 }, journal));
  assert.equal(biz2026.periodResults.summary.completedTasksCount, 0);
  const cal2027 = computePeriodicReport(input({ periodType: 'year', yearMode: 'calendar', businessYear: 2027 }, journal));
  assert.deepEqual(cal2027.periodResults.details.completedTasks.map((x) => x.id).sort(), ['t-2027', 't-cross-year']);
  const cal2026 = computePeriodicReport(input({ periodType: 'year', yearMode: 'calendar', businessYear: 2026 }, journal));
  assert.equal(cal2026.periodResults.summary.completedTasksCount, 0);
  checks['REP-04_R13_F08_RESULT_YEAR_BY_ACTUAL_COMPLETION_DATE'] = 'PASS';
}

// ---------------------------------------------------------------------------
// REP-03 (algorithm part): subtask counts follow the parent snapshot; cancelled parent excluded
// ---------------------------------------------------------------------------
{
  const sub = (parentStatus: string, year = 2026, parentTitle = 'Cha') =>
    row({
      entity_type: 'subtask', entity_id: 's1', parent_entity_id: 'p1', event_type: 'snapshot_updated', next_status: 'done',
      business_year: year, completed_at_ts: '2026-12-15T03:00:00.000Z', effective_date: '2026-12-15',
      title_snapshot: 'Con', parent_title_snapshot: parentTitle, parent_status_snapshot: parentStatus,
      folder_id_snapshot: F_ROOT, folder_name_snapshot: 'Hồ sơ A', root_folder_id_snapshot: F_ROOT, root_folder_name_snapshot: 'Hồ sơ A', folder_type_snapshot: 'thematic',
    });
  const parentCancelledSnap = row({ entity_type: 'task', entity_id: 'p1', event_type: 'cancelled', next_status: 'cancelled', title_snapshot: 'Cha' });
  const q: ReportQueryParams = { periodType: 'custom', from: '2026-12-14', to: '2026-12-20' };
  assert.equal(computePeriodicReport(input(q, [sub('in_progress')])).periodResults.summary.completedSubtasksCount, 1);
  assert.equal(computePeriodicReport(input(q, [sub('cancelled')])).periodResults.summary.completedSubtasksCount, 0);
  assert.equal(computePeriodicReport(input(q, [sub('in_progress'), parentCancelledSnap])).periodResults.summary.completedSubtasksCount, 0, 'latest parent snapshot wins over child snapshot field');
  const renamed = computePeriodicReport(input(q, [sub('in_progress', 2026, 'Cha đổi tên')]));
  assert.equal(renamed.periodResults.details.completedSubtasks[0].parentTitleSnapshot, 'Cha đổi tên');
  // business-year mode follows propagated year of the child's latest snapshot
  const y2027 = sub('in_progress', 2027);
  assert.equal(computePeriodicReport(input({ periodType: 'year', yearMode: 'business', businessYear: 2026 }, [y2027])).periodResults.summary.completedSubtasksCount, 0);
  assert.equal(computePeriodicReport(input({ periodType: 'year', yearMode: 'business', businessYear: 2027 }, [y2027])).periodResults.summary.completedSubtasksCount, 1);
  checks['REP-03_SUBTASK_FOLLOWS_PARENT_SNAPSHOT'] = 'PASS';
}

// ---------------------------------------------------------------------------
// REP-02 / §3.5.2 A: events, late confirmation, unknown-vs-zero (§3.5.2 C)
// ---------------------------------------------------------------------------
{
  const ev = (id: string, date: string, status: string, confirmed: string | null, at = '2026-12-20T03:00:00.000Z') =>
    row({
      entity_type: 'event', entity_id: id, event_type: status === 'scheduled' ? 'created' : 'completed', next_status: status,
      effective_date: date, event_completed_at: confirmed, occurred_at: at, title_snapshot: `Sự kiện ${id}`,
    });
  const onTime = ev('e-on', '2026-12-15', 'completed', '2026-12-15T10:00:00.000Z');
  const late = ev('e-late', '2026-12-10', 'completed', '2026-12-16T10:00:00.000Z');
  const sched = ev('e-sch', '2026-12-16', 'scheduled', null);
  const canc = ev('e-can', '2026-12-17', 'cancelled', null);
  const journal = [onTime, late, sched, canc];

  const periodB = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-14', to: '2026-12-20' }, journal));
  assert.equal(periodB.periodResults.summary.completedEventsCount, 1, 'late-confirmed event is excluded from completedEventsCount');
  assert.deepEqual(periodB.periodResults.details.lateConfirmedEvents.map((e) => e.id), ['e-late']);
  assert.equal(periodB.periodResults.summary.lateConfirmedEventsCount, 1);
  assert.equal(periodB.periodResults.summary.scheduledEventsInPeriodCount, 1);
  assert.equal(periodB.periodResults.summary.cancelledEventsInPeriodCount, 1);

  const merged = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-08', to: '2026-12-20' }, journal));
  assert.equal(merged.periodResults.summary.completedEventsCount, 2, 'merged period counts both once');
  assert.equal(merged.periodResults.summary.lateConfirmedEventsCount, 0, 'no duplicate in late list');

  // §3.5.2 A: confirmation after cutoff A → at cutoff A the event is still scheduled (journal handed over excludes the later row)
  const cutoffA = computePeriodicReport(input({ periodType: 'custom', from: '2026-12-08', to: '2026-12-12' }, [ev('e-late', '2026-12-10', 'scheduled', null, '2026-12-01T03:00:00.000Z')]));
  assert.equal(cutoffA.periodResults.summary.completedEventsCount, 0);
  assert.equal(cutoffA.periodResults.summary.scheduledEventsInPeriodCount, 1);

  // Unknown ≠ 0: period that starts before the history marker date
  const crossing = computePeriodicReport(input({ periodType: 'custom', from: '2026-11-20', to: '2026-12-20' }, journal));
  assert.equal(crossing.periodResults.summary.scheduledEventsInPeriodCount, null);
  assert.equal(crossing.periodResults.summary.cancelledEventsInPeriodCount, null);
  assert.equal(crossing.periodResults.summary.lateConfirmedEventsCount, 0, 'late is computable for periods cutting across the marker');
  assert.ok(crossing.historyCoverage.legacyNotice !== null, 'legacy notice shown when period precedes marker date');

  // Period fully before the marker: baseline-only → totals not provable
  const baseEvent = row({
    entity_type: 'event', entity_id: 'e-old', event_type: 'baseline', is_legacy: true, next_status: 'completed',
    effective_date: '2026-11-10', event_completed_at: null, occurred_at: MARKER_AT, title_snapshot: 'Sự kiện cũ',
  });
  const baseTask = row({
    entity_type: 'task', entity_id: 't-old', event_type: 'baseline', is_legacy: true, next_status: 'done',
    effective_date: '2026-11-11', completed_at_ts: null, occurred_at: MARKER_AT, title_snapshot: 'Việc cũ',
    folder_id_snapshot: F_CHILD, folder_name_snapshot: 'Con cũ', root_folder_id_snapshot: F_ROOT, root_folder_name_snapshot: 'Gốc cũ', folder_type_snapshot: 'thematic',
  });
  const pre = computePeriodicReport(input({ periodType: 'custom', from: '2026-11-09', to: '2026-11-15' }, [baseEvent, baseTask], { preMarker: true }));
  assert.equal(pre.periodResults.summary.scheduledEventsInPeriodCount, null);
  assert.equal(pre.periodResults.summary.cancelledEventsInPeriodCount, null);
  assert.equal(pre.periodResults.summary.lateConfirmedEventsCount, null);
  assert.equal(pre.periodResults.summary.completedTasksCount, 1);
  assert.equal(pre.periodResults.details.completedTasks[0].isLegacyRecord, true);
  assert.equal(pre.periodResults.details.completedTasks[0].completedAtTs, null, 'R05: no fabricated timestamp');
  assert.equal(pre.periodResults.details.completedTasks[0].completedAt, '2026-11-11');
  assert.equal(pre.periodResults.summary.completedEventsCount, 1);
  assert.equal(pre.periodResults.details.events[0].isLegacyRecord, true);
  assert.equal(pre.historyCoverage.includesLegacyBaseline, true);
  assert.equal(pre.historyCoverage.legacyNotice?.startsWith('Dữ liệu trước ngày bắt đầu nhật ký'), true);
  checks['REP-02_EVENTS_LATE_CONFIRMATION_AND_UNKNOWN_NOT_ZERO'] = 'PASS';
}

// ---------------------------------------------------------------------------
// §3.5.2 A: folder tree from snapshots — names at cutoff, each item once, filters
// ---------------------------------------------------------------------------
{
  const folderRoot = row({
    entity_type: 'folder', entity_id: F_ROOT, event_type: 'snapshot_updated', next_status: 'active',
    title_snapshot: 'Gốc (tên mới)', folder_id_snapshot: F_ROOT, root_folder_id_snapshot: F_ROOT, folder_type_snapshot: 'thematic', business_year: 2026,
  });
  const taskIn = (id: string, folder: string | null, rootName: string | null) =>
    row({
      entity_type: 'task', entity_id: id, event_type: 'completed', next_status: 'done', title_snapshot: id,
      completed_at_ts: '2026-12-15T03:00:00.000Z', effective_date: '2026-12-15',
      folder_id_snapshot: folder, folder_name_snapshot: folder === F_CHILD ? 'Con' : rootName,
      root_folder_id_snapshot: folder === null ? null : F_ROOT, root_folder_name_snapshot: rootName, folder_type_snapshot: folder === null ? null : 'thematic',
    });
  const journal = [folderRoot, taskIn('t-direct', F_ROOT, 'Gốc (tên cũ)'), taskIn('t-child', F_CHILD, 'Gốc (tên cũ)'), taskIn('t-none', null, null)];
  const q: ReportQueryParams = { periodType: 'custom', from: '2026-12-14', to: '2026-12-20' };
  const r = computePeriodicReport(input(q, journal));
  assert.equal(r.periodResults.byFolder.length, 1);
  const node = r.periodResults.byFolder[0];
  assert.equal(node.folderName, 'Gốc (tên mới)', 'group name comes from the folder snapshot at cutoff');
  assert.equal(node.counts.completedTasksCount, 1);
  assert.equal(node.children.length, 1);
  assert.equal(node.children[0].counts.completedTasksCount, 1);
  assert.equal(node.totalCounts.completedTasksCount, 2);
  assert.equal(r.periodResults.unassigned.counts.completedTasksCount, 1);
  assert.equal(
    node.totalCounts.completedTasksCount + r.periodResults.unassigned.counts.completedTasksCount,
    r.periodResults.summary.completedTasksCount,
    'tree + unassigned = summary (no double count)',
  );
  const onlyChild = computePeriodicReport(input({ ...q, folderId: F_CHILD }, journal));
  assert.deepEqual(onlyChild.periodResults.details.completedTasks.map((t) => t.id), ['t-child']);
  const recurringOnly = computePeriodicReport(input({ ...q, folderType: 'recurring' }, journal));
  assert.equal(recurringOnly.periodResults.summary.completedTasksCount, 0);
  const closedRoot = row({ entity_type: 'folder', entity_id: F_ROOT, event_type: 'completed', next_status: 'completed', title_snapshot: 'Gốc đóng', folder_type_snapshot: 'thematic' });
  const noCompleted = computePeriodicReport(input({ ...q, includeCompletedFolders: false }, [...journal, closedRoot]));
  assert.deepEqual(noCompleted.periodResults.details.completedTasks.map((t) => t.id), ['t-none']);
  checks['REP_FOLDER_TREE_SNAPSHOT_NAMES_AND_FILTERS'] = 'PASS';
}

// ---------------------------------------------------------------------------
// R06: three blocks never mix (current blocks independent of the historic period)
// ---------------------------------------------------------------------------
{
  const cur = {
    folders: [], subtasks: [], events: [],
    tasks: [{
      id: 'cur-1', title: 'Quá hạn', folderId: null, status: 'in_progress', previousStatus: 'in_progress', priority: 'normal',
      businessYear: 2027, dueDate: '2027-01-10', completedAt: null, completedAtTs: null, cancelledAt: null, notes: '', createdAt: '', updatedAt: '',
    }],
  } as unknown as ReportComputeInput['current'];
  const oldPeriod = computePeriodicReport(input({ periodType: 'custom', from: '2026-01-01', to: '2026-01-07' }, [], { current: cur }));
  const newPeriod = computePeriodicReport(input({ periodType: 'custom', from: '2027-01-25', to: '2027-01-31' }, [], { current: cur }));
  assert.equal(oldPeriod.activeWorkSnapshot.openOverdueLeafCount, 1, 'date_range never becomes a due_date filter');
  assert.deepEqual(oldPeriod.activeWorkSnapshot, newPeriod.activeWorkSnapshot);
  assert.deepEqual(oldPeriod.currentFolderProgress, newPeriod.currentFolderProgress);
  assert.equal(oldPeriod.periodResults.summary.completedTasksCount, 0);
  assert.ok(!('percentage' in oldPeriod.periodResults), 'periodResults carries no current progress');
  const y2026 = computePeriodicReport(input({ periodType: 'year', yearMode: 'business', businessYear: 2026 }, [], { current: cur }));
  assert.equal(y2026.activeWorkSnapshot.openOverdueLeafCount, 0, 'business_year applies year Y to the active snapshot');
  checks['REP-04_THREE_BLOCKS_DO_NOT_MIX'] = 'PASS';
}

console.log(JSON.stringify({ verdict: 'PASS', checks }, null, 2));
