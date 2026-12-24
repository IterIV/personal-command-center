import type { Pool } from 'pg';
import {
  addDays,
  getWeekStartMonday,
  isValidIsoDateString,
} from '../../src/utils/dateUtils.ts';
import {
  businessYearOf,
  formatBusinessYearLabel,
  formatReportingMonthLabel,
  reportingMonthOf,
  reportingMonthRange,
} from '../../src/utils/businessCalendar.ts';
import {
  buildOverdueUnits,
  computeFolderProgress,
  filterDataByBusinessYear,
  groupSubtasksByTaskId,
  isFolderInClosedScope,
} from '../../src/selectors/dashboardSelectors.ts';
import type { Folder, Task, TaskSubtask } from '../../src/types/dashboard.ts';
import type {
  FolderCurrentProgressNodeDto,
  FolderPeriodResultBucketDto,
  FolderPeriodResultNodeDto,
  PeriodicReportDto,
  ReportActiveTaskDto,
  ReportCompletedSubtaskDto,
  ReportCompletedTaskDto,
  ReportEventItemDto,
  ReportFolderTypeFilter,
  ReportLateConfirmedResultDto,
  ReportOverdueLeafDto,
  ReportPeriodCountsDto,
  ReportPeriodDto,
  ReportQueryParams,
} from '../../src/types/report.ts';
import { REPORT_LEGACY_NOTICE } from '../../src/types/report.ts';
import { BusinessError } from './repository.ts';
import type {
  CalendarEventDto,
  FolderDto,
  TaskDto,
  TaskSubtaskDto,
} from './types.ts';

// ---------------------------------------------------------------------------
// 1. Query parsing & period resolution (§3.5.2 D, §5.3) — pure functions
// ---------------------------------------------------------------------------

const ALLOWED_QUERY_KEYS = new Set([
  'periodType',
  'from',
  'to',
  'businessYear',
  'yearMode',
  'folderId',
  'folderType',
  'includeCompletedFolders',
]);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CUSTOM_RANGE_DAYS = 1827;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const VN_OFFSET_MS = 7 * 3600 * 1000;

function badRequest(message: string): BusinessError {
  return new BusinessError(400, 'VALIDATION_ERROR', message);
}

function isYearNumber(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_YEAR && value <= MAX_YEAR;
}

export function parseReportQuery(raw: Record<string, unknown>): ReportQueryParams {
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      throw badRequest(`Tham số báo cáo không được hỗ trợ: ${key}.`);
    }
  }
  const single = (key: string): string | undefined => {
    const value = raw[key];
    if (value === undefined) {
      return undefined;
    }
    if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
      throw badRequest(`Tham số ${key} không hợp lệ.`);
    }
    return value;
  };

  const periodType = single('periodType');
  if (
    periodType !== 'week' &&
    periodType !== 'month' &&
    periodType !== 'year' &&
    periodType !== 'custom'
  ) {
    throw badRequest('periodType phải là week, month, year hoặc custom.');
  }
  const params: ReportQueryParams = { periodType };

  for (const key of ['from', 'to'] as const) {
    const value = single(key);
    if (value !== undefined) {
      if (!isValidIsoDateString(value)) {
        throw badRequest(`${key} phải có định dạng YYYY-MM-DD hợp lệ.`);
      }
      if (!isYearNumber(Number(value.slice(0, 4)))) {
        throw badRequest(`${key} nằm ngoài phạm vi năm cho phép.`);
      }
      params[key] = value;
    }
  }

  const businessYear = single('businessYear');
  if (businessYear !== undefined) {
    if (!/^\d{4}$/.test(businessYear) || !isYearNumber(Number(businessYear))) {
      throw badRequest('businessYear phải là năm hợp lệ (2000–2100).');
    }
    params.businessYear = Number(businessYear);
  }

  const yearMode = single('yearMode');
  if (yearMode !== undefined) {
    if (yearMode !== 'business' && yearMode !== 'calendar') {
      throw badRequest('yearMode phải là business hoặc calendar.');
    }
    params.yearMode = yearMode;
  }

  const folderId = single('folderId');
  if (folderId !== undefined) {
    if (!UUID_REGEX.test(folderId)) {
      throw badRequest('folderId phải là UUID hợp lệ.');
    }
    params.folderId = folderId.toLowerCase();
  }

  const folderType = single('folderType');
  if (folderType !== undefined) {
    if (
      folderType !== 'all' &&
      folderType !== 'recurring' &&
      folderType !== 'thematic'
    ) {
      throw badRequest('folderType phải là all, recurring hoặc thematic.');
    }
    params.folderType = folderType;
  }

  const includeCompleted = single('includeCompletedFolders');
  if (includeCompleted !== undefined) {
    if (includeCompleted !== 'true' && includeCompleted !== 'false') {
      throw badRequest('includeCompletedFolders phải là true hoặc false.');
    }
    params.includeCompletedFolders = includeCompleted === 'true';
  }

  return params;
}

export interface ResolvedReportPeriod {
  period: Omit<ReportPeriodDto, 'isPastPeriod'>;
  /** Inclusive calendar bounds for date_range; null for business_year. */
  fromDate: string | null;
  toDate: string | null;
  businessYear: number | null;
}

function formatDmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function formatDm(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function resolveReportPeriod(
  query: ReportQueryParams,
  today: string,
): ResolvedReportPeriod {
  const { periodType } = query;
  const forbid = (cond: boolean, message: string): void => {
    if (cond) {
      throw badRequest(message);
    }
  };

  if (periodType === 'week' || periodType === 'month') {
    forbid(
      query.businessYear !== undefined || query.yearMode !== undefined,
      'businessYear/yearMode chỉ dùng cho báo cáo năm.',
    );
    const anchor = query.from ?? today;
    let fromDate: string;
    let toDate: string;
    let monthLabel = '';
    if (periodType === 'week') {
      fromDate = getWeekStartMonday(anchor);
      toDate = addDays(fromDate, 6);
    } else {
      // R15: reporting month = [15 of previous month, 14 of current month].
      const reportingMonth = reportingMonthOf(anchor);
      ({ from: fromDate, to: toDate } = reportingMonthRange(reportingMonth));
      monthLabel = formatReportingMonthLabel(reportingMonth);
    }
    forbid(
      query.to !== undefined && query.to !== toDate,
      'to không khớp với kỳ báo cáo được chọn.',
    );
    return {
      fromDate,
      toDate,
      businessYear: null,
      period: {
        filterKind: 'date_range',
        periodType,
        yearMode: null,
        businessYear: null,
        fromDate,
        toDate,
        label:
          periodType === 'week'
            ? `Tuần ${formatDm(fromDate)} – ${formatDmy(toDate)}`
            : monthLabel,
      },
    };
  }

  if (periodType === 'custom') {
    forbid(
      query.businessYear !== undefined || query.yearMode !== undefined,
      'businessYear/yearMode chỉ dùng cho báo cáo năm.',
    );
    forbid(
      query.from === undefined || query.to === undefined,
      'Kỳ tùy chọn yêu cầu cả from và to.',
    );
    const fromDate = query.from as string;
    const toDate = query.to as string;
    forbid(fromDate > toDate, 'from không được sau to.');
    forbid(
      diffDays(fromDate, toDate) + 1 > MAX_CUSTOM_RANGE_DAYS,
      `Khoảng tùy chọn tối đa ${MAX_CUSTOM_RANGE_DAYS} ngày.`,
    );
    return {
      fromDate,
      toDate,
      businessYear: null,
      period: {
        filterKind: 'date_range',
        periodType: 'custom',
        yearMode: null,
        businessYear: null,
        fromDate,
        toDate,
        label: `${formatDmy(fromDate)} – ${formatDmy(toDate)}`,
      },
    };
  }

  // periodType === 'year'
  const yearMode = query.yearMode ?? 'business';
  if (yearMode === 'business') {
    forbid(
      query.from !== undefined || query.to !== undefined,
      'Báo cáo năm nghiệp vụ không dùng from/to (R13).',
    );
    const year = query.businessYear ?? businessYearOf(today);
    return {
      fromDate: null,
      toDate: null,
      businessYear: year,
      period: {
        filterKind: 'business_year',
        periodType: 'year',
        yearMode: 'business',
        businessYear: year,
        fromDate: null,
        toDate: null,
        label: formatBusinessYearLabel(year),
      },
    };
  }

  forbid(query.to !== undefined, 'Báo cáo năm dương lịch không dùng to.');
  const year =
    query.businessYear ??
    (query.from !== undefined ? Number(query.from.slice(0, 4)) : Number(today.slice(0, 4)));
  forbid(
    query.from !== undefined && Number(query.from.slice(0, 4)) !== year,
    'from không thuộc năm dương lịch được chọn.',
  );
  const fromDate = `${year}-01-01`;
  const toDate = `${year}-12-31`;
  return {
    fromDate,
    toDate,
    businessYear: null,
    period: {
      filterKind: 'date_range',
      periodType: 'year',
      yearMode: 'calendar',
      businessYear: null,
      fromDate,
      toDate,
      label: `Năm dương lịch ${year}`,
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Journal reading model & pure computation (§3.5.2 A–D)
// ---------------------------------------------------------------------------

export interface JournalRow {
  id: number;
  entity_type: 'folder' | 'task' | 'subtask' | 'event';
  entity_id: string;
  parent_entity_id: string | null;
  event_type: string;
  occurred_at: string;
  is_legacy: boolean;
  effective_date: string | null;
  completed_at_ts: string | null;
  event_completed_at: string | null;
  business_year: number | null;
  title_snapshot: string;
  parent_title_snapshot: string | null;
  parent_status_snapshot: string | null;
  folder_id_snapshot: string | null;
  folder_name_snapshot: string | null;
  root_folder_id_snapshot: string | null;
  root_folder_name_snapshot: string | null;
  folder_type_snapshot: 'recurring' | 'thematic' | null;
  previous_status: string | null;
  next_status: string;
}

export interface ReportComputeInput {
  period: ResolvedReportPeriod;
  query: ReportQueryParams;
  asOfDate: string;
  reportAsOfTs: string;
  cutoffAt: string;
  isPastPeriod: boolean;
  historyStartAt: string;
  historyStartDate: string;
  /** true when cutoff <= marker (date_range only): baseline rows are the only source. */
  preMarker: boolean;
  /** Journal rows already limited to the cutoff (or baseline-only when preMarker), ordered (occurred_at, id). */
  journal: JournalRow[];
  current: {
    folders: FolderDto[];
    tasks: TaskDto[];
    subtasks: TaskSubtaskDto[];
    events: CalendarEventDto[];
  };
}

function vnDateOf(ts: string): string {
  return new Date(Date.parse(ts) + VN_OFFSET_MS).toISOString().slice(0, 10);
}

function emptyCounts(): ReportPeriodCountsDto {
  return { completedTasksCount: 0, completedSubtasksCount: 0, completedEventsCount: 0 };
}

function addCounts(a: ReportPeriodCountsDto, b: ReportPeriodCountsDto): ReportPeriodCountsDto {
  return {
    completedTasksCount: a.completedTasksCount + b.completedTasksCount,
    completedSubtasksCount: a.completedSubtasksCount + b.completedSubtasksCount,
    completedEventsCount: a.completedEventsCount + b.completedEventsCount,
  };
}

function latestPerEntity(rows: JournalRow[]): Map<string, JournalRow> {
  const map = new Map<string, JournalRow>();
  for (const row of rows) {
    map.set(`${row.entity_type}:${row.entity_id}`, row); // rows ascending → last wins
  }
  return map;
}

/**
 * F08 R17: the completion DATE is the actual date (journal effective_date); the exact
 * confirmation instant (completed_at_ts) is only a fallback for rows without one.
 */
function completionDateOf(row: JournalRow): string | null {
  if (row.effective_date !== null) {
    return row.effective_date;
  }
  if (row.completed_at_ts !== null) {
    return vnDateOf(row.completed_at_ts);
  }
  return null;
}

function isCompletionRow(row: JournalRow): boolean {
  return (
    row.next_status === 'done' &&
    (row.event_type === 'completed' || row.event_type === 'baseline')
  );
}

export function computePeriodicReport(input: ReportComputeInput): PeriodicReportDto {
  const { period, query, journal } = input;
  const isBusinessMode = period.period.filterKind === 'business_year';
  const fromDate = period.fromDate;
  const toDate = period.toDate;
  const businessYear = period.businessYear;
  const includeCompleted = query.includeCompletedFolders ?? true;
  const folderTypeFilter: ReportFolderTypeFilter = query.folderType ?? 'all';

  const snaps = latestPerEntity(journal);
  const folderSnaps = new Map<string, JournalRow>();
  for (const [key, row] of snaps) {
    if (key.startsWith('folder:')) {
      folderSnaps.set(row.entity_id, row);
    }
  }
  const taskSnaps = new Map<string, JournalRow>();
  for (const [key, row] of snaps) {
    if (key.startsWith('task:')) {
      taskSnaps.set(row.entity_id, row);
    }
  }

  const folderName = (id: string | null, fallback: string | null): string | null => {
    if (id === null) {
      return null;
    }
    return folderSnaps.get(id)?.title_snapshot ?? fallback;
  };

  const passesFolderFilter = (row: JournalRow): boolean => {
    if (query.folderId !== undefined) {
      if (
        row.folder_id_snapshot !== query.folderId &&
        row.root_folder_id_snapshot !== query.folderId
      ) {
        return false;
      }
    }
    if (folderTypeFilter !== 'all' && row.folder_type_snapshot !== folderTypeFilter) {
      return false;
    }
    if (!includeCompleted) {
      const direct = row.folder_id_snapshot ? folderSnaps.get(row.folder_id_snapshot) : undefined;
      const root = row.root_folder_id_snapshot
        ? folderSnaps.get(row.root_folder_id_snapshot)
        : undefined;
      if (direct?.next_status === 'completed' || root?.next_status === 'completed') {
        return false;
      }
    }
    return true;
  };

  // Earlier-completion detection (isRecompletion)
  const completionRowsByEntity = new Map<string, JournalRow[]>();
  for (const row of journal) {
    if (isCompletionRow(row)) {
      const key = `${row.entity_type}:${row.entity_id}`;
      const list = completionRowsByEntity.get(key) ?? [];
      list.push(row);
      completionRowsByEntity.set(key, list);
    }
  }
  const periodStartTs =
    fromDate === null ? null : new Date(`${fromDate}T00:00:00+07:00`).getTime();
  const hasEarlierCompletion = (row: JournalRow): boolean => {
    const list = completionRowsByEntity.get(`${row.entity_type}:${row.entity_id}`) ?? [];
    if (isBusinessMode || periodStartTs === null) {
      return list.length > 1;
    }
    return list.some((r) => Date.parse(r.occurred_at) < periodStartTs);
  };

  const inRange = (date: string | null): boolean => {
    if (date === null) {
      return false;
    }
    if (isBusinessMode) {
      return true;
    }
    return date >= (fromDate as string) && date <= (toDate as string);
  };
  const yearOk = (row: JournalRow): boolean =>
    !isBusinessMode || row.business_year === businessYear;

  const completedTasks: ReportCompletedTaskDto[] = [];
  const completedSubtasks: ReportCompletedSubtaskDto[] = [];
  const eventItems: ReportEventItemDto[] = [];
  const lateConfirmed: ReportEventItemDto[] = [];
  const lateConfirmedResults: ReportLateConfirmedResultDto[] = [];
  let scheduledCount = 0;
  let cancelledCount = 0;
  let completedEventsCount = 0;
  let legacyResultCounted = false;

  // Per-folder buckets
  interface Placement {
    rootId: string | null;
    folderId: string | null;
    rootName: string | null;
    folderNm: string | null;
    folderType: 'recurring' | 'thematic' | null;
  }
  const placements: Array<{ place: Placement; kind: keyof ReportPeriodCountsDto }> = [];
  const placementOf = (row: JournalRow): Placement => ({
    rootId: row.root_folder_id_snapshot,
    folderId: row.folder_id_snapshot,
    rootName: folderName(row.root_folder_id_snapshot, row.root_folder_name_snapshot),
    folderNm: folderName(row.folder_id_snapshot, row.folder_name_snapshot),
    folderType: row.folder_type_snapshot,
  });

  // F08 R17.7: completed tasks/subtasks are placed by their ACTUAL completion date.
  const resultInRange = (date: string | null): boolean => {
    if (date === null) {
      return false;
    }
    return isBusinessMode ? businessYearOf(date) === businessYear : inRange(date);
  };
  const noteLateResult = (
    row: JournalRow,
    kind: 'task' | 'subtask',
    place: Placement,
    date: string | null,
  ): void => {
    if (
      isBusinessMode ||
      row.completed_at_ts === null ||
      date === null ||
      date >= (fromDate as string) ||
      !inRange(vnDateOf(row.completed_at_ts))
    ) {
      return;
    }
    lateConfirmedResults.push({
      kind,
      id: row.entity_id,
      title: row.title_snapshot,
      folderName: place.folderNm,
      rootFolderName: place.rootName,
      businessYear: row.business_year as number,
      resultYear: businessYearOf(date),
      completedAt: date,
      confirmedAt: row.completed_at_ts,
    });
  };

  for (const row of snaps.values()) {
    if (row.entity_type === 'folder' || !passesFolderFilter(row)) {
      continue;
    }
    const isResultRow =
      (row.entity_type === 'task' || row.entity_type === 'subtask') &&
      row.next_status === 'done';
    if (!isResultRow && !yearOk(row)) {
      continue;
    }
    const place = placementOf(row);

    if (row.entity_type === 'task' && row.next_status === 'done') {
      const date = completionDateOf(row);
      if (!resultInRange(date)) {
        noteLateResult(row, 'task', place, date);
        continue;
      }
      completedTasks.push({
        id: row.entity_id,
        title: row.title_snapshot,
        folderName: place.folderNm,
        rootFolderName: place.rootName,
        businessYear: row.business_year as number,
        resultYear: businessYearOf(date as string),
        completedAt: date as string,
        completedAtTs: row.completed_at_ts,
        isRecompletion: hasEarlierCompletion(row),
        isLegacyRecord: row.completed_at_ts === null,
      });
      if (row.completed_at_ts === null) {
        legacyResultCounted = true;
      }
      placements.push({ place, kind: 'completedTasksCount' });
    } else if (row.entity_type === 'subtask' && row.next_status === 'done') {
      const parentSnap =
        row.parent_entity_id === null ? undefined : taskSnaps.get(row.parent_entity_id);
      const parentStatus = parentSnap?.next_status ?? row.parent_status_snapshot;
      if (parentStatus === 'cancelled') {
        continue;
      }
      const date = completionDateOf(row);
      if (!resultInRange(date)) {
        noteLateResult(row, 'subtask', place, date);
        continue;
      }
      completedSubtasks.push({
        id: row.entity_id,
        taskId: row.parent_entity_id as string,
        title: row.title_snapshot,
        parentTitleSnapshot: row.parent_title_snapshot,
        folderName: place.folderNm,
        rootFolderName: place.rootName,
        businessYear: row.business_year as number,
        resultYear: businessYearOf(date as string),
        completedAt: date as string,
        completedAtTs: row.completed_at_ts,
        isRecompletion: hasEarlierCompletion(row),
      });
      placements.push({ place, kind: 'completedSubtasksCount' });
    } else if (row.entity_type === 'event') {
      const eventDate = row.effective_date;
      const status = row.next_status as 'scheduled' | 'completed' | 'cancelled';
      const item: ReportEventItemDto = {
        id: row.entity_id,
        title: row.title_snapshot,
        eventDate: eventDate as string,
        status,
        confirmedAt: status === 'completed' ? row.event_completed_at : null,
        folderName: place.folderNm,
        rootFolderName: place.rootName,
        businessYear: row.business_year as number,
        isLegacyRecord: status === 'completed' && row.event_completed_at === null,
      };
      if (inRange(eventDate)) {
        eventItems.push(item);
        if (status === 'completed') {
          completedEventsCount += 1;
          if (item.isLegacyRecord) {
            legacyResultCounted = true;
          }
          placements.push({ place, kind: 'completedEventsCount' });
        } else if (status === 'scheduled') {
          scheduledCount += 1;
        } else {
          cancelledCount += 1;
        }
      } else if (
        !isBusinessMode &&
        status === 'completed' &&
        row.event_completed_at !== null &&
        eventDate !== null &&
        eventDate < (fromDate as string) &&
        inRange(vnDateOf(row.event_completed_at))
      ) {
        lateConfirmed.push(item);
      }
    }
  }

  completedTasks.sort(
    (a, b) => a.completedAt.localeCompare(b.completedAt) || a.title.localeCompare(b.title, 'vi'),
  );
  completedSubtasks.sort(
    (a, b) => a.completedAt.localeCompare(b.completedAt) || a.title.localeCompare(b.title, 'vi'),
  );
  eventItems.sort(
    (a, b) => a.eventDate.localeCompare(b.eventDate) || a.title.localeCompare(b.title, 'vi'),
  );
  lateConfirmedResults.sort(
    (a, b) => a.completedAt.localeCompare(b.completedAt) || a.title.localeCompare(b.title, 'vi'),
  );
  lateConfirmed.sort(
    (a, b) => a.eventDate.localeCompare(b.eventDate) || a.title.localeCompare(b.title, 'vi'),
  );

  // Two-level folder tree from snapshots — each item counted once by ID.
  const rootNodes = new Map<string, FolderPeriodResultNodeDto>();
  const unassigned: FolderPeriodResultBucketDto = {
    folderId: null,
    folderName: 'Không gắn hồ sơ',
    folderType: null,
    counts: emptyCounts(),
  };
  const ensureRoot = (place: Placement): FolderPeriodResultNodeDto => {
    const id = place.rootId as string;
    let node = rootNodes.get(id);
    if (node === undefined) {
      const rootSnap = folderSnaps.get(id);
      node = {
        folderId: id,
        folderName: place.rootName ?? 'Hồ sơ',
        folderType:
          (rootSnap?.folder_type_snapshot as 'recurring' | 'thematic' | null) ??
          place.folderType,
        counts: emptyCounts(),
        totalCounts: emptyCounts(),
        children: [],
      };
      rootNodes.set(id, node);
    }
    return node;
  };
  for (const { place, kind } of placements) {
    if (place.rootId === null) {
      unassigned.counts[kind] += 1;
      continue;
    }
    const root = ensureRoot(place);
    root.totalCounts[kind] += 1;
    if (place.folderId === place.rootId || place.folderId === null) {
      root.counts[kind] += 1;
    } else {
      let child = root.children.find((c) => c.folderId === place.folderId);
      if (child === undefined) {
        child = {
          folderId: place.folderId,
          folderName: place.folderNm ?? 'Hồ sơ con',
          folderType: place.folderType,
          counts: emptyCounts(),
        };
        root.children.push(child);
      }
      child.counts[kind] += 1;
    }
  }
  const byFolder = [...rootNodes.values()]
    .map((node) => ({
      ...node,
      totalCounts: addCounts(node.counts, node.children.reduce((acc, c) => addCounts(acc, c.counts), emptyCounts())),
      children: node.children.sort((a, b) => a.folderName.localeCompare(b.folderName, 'vi')),
    }))
    .sort((a, b) => a.folderName.localeCompare(b.folderName, 'vi'));

  // Unknown-vs-zero rules (§3.5.2 C)
  const periodStartsBeforeHistory =
    fromDate !== null && fromDate < input.historyStartDate;
  const scheduledCancelledKnown =
    isBusinessMode || (!input.preMarker && !periodStartsBeforeHistory);
  const lateKnown = isBusinessMode || !input.preMarker;

  const usesBaseline = isBusinessMode ? legacyResultCounted : input.preMarker || legacyResultCounted;
  const showNotice =
    legacyResultCounted ||
    input.preMarker ||
    (!isBusinessMode && periodStartsBeforeHistory);

  // Block 2 & 3 — current state at asOfDate (never derived from the journal).
  const todayIso = input.asOfDate;
  const scoped = scopeCurrentData(input);
  const subtasksByTask = groupSubtasksByTaskId(scoped.subtasks);
  const folderLabel = new Map<string, string>(scoped.allFolders.map((f) => [f.id, f.name]));
  const inProgress: ReportActiveTaskDto[] = scoped.tasks
    .filter((t) => t.status === 'in_progress')
    .map((t) => ({
      id: t.id,
      title: t.title,
      folderName: t.folderId === null ? null : (folderLabel.get(t.folderId) ?? null),
      dueDate: t.dueDate,
      priority: t.priority,
    }))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.title.localeCompare(b.title, 'vi'));
  const overdueUnits = buildOverdueUnits(scoped.tasks, subtasksByTask, todayIso);
  const overdueItems: ReportOverdueLeafDto[] = overdueUnits
    .map((u) => ({
      unitKey: u.unitKey,
      kind: u.kind,
      taskId: u.task.id,
      title: u.kind === 'subtask' ? (u.subtask as TaskSubtask).title : u.task.title,
      parentTitle: u.kind === 'subtask' ? u.task.title : null,
      folderName: u.task.folderId === null ? null : (folderLabel.get(u.task.folderId) ?? null),
      dueDate: u.dueDate as string,
      isParentOverdueSafeguard: u.isParentOverdueSafeguard,
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title, 'vi'));

  const progress = computeFolderProgress(
    scoped.folders,
    scoped.tasks,
    scoped.events,
    todayIso,
    scoped.subtasks,
  );
  const toNode = (p: (typeof progress)[number]): FolderCurrentProgressNodeDto => ({
    folderId: p.folder.id,
    folderName: p.folder.name,
    folderType: p.folder.folderType,
    businessYear: p.folder.businessYear,
    status: p.folder.status,
    completedCount: p.completedCount,
    totalCount: p.totalCount,
    overdueCount: p.overdueCount,
    percentage: p.percentage,
    completedSubtaskCount: p.completedSubtaskCount,
    activeSubtaskCount: p.activeSubtaskCount,
    completedEventCount: p.completedEventCount,
    activeEventCount: p.activeEventCount,
    children: p.children.map(toNode),
  });

  return {
    period: { ...period.period, isPastPeriod: input.isPastPeriod } as ReportPeriodDto,
    asOfDate: input.asOfDate,
    reportAsOfTs: input.reportAsOfTs,
    cutoffAt: input.cutoffAt,
    historyCoverage: {
      historyStartAt: input.historyStartAt,
      historyStartDate: input.historyStartDate,
      includesLegacyBaseline: usesBaseline,
      legacyNotice: showNotice ? REPORT_LEGACY_NOTICE : null,
    },
    periodResults: {
      summary: {
        completedTasksCount: completedTasks.length,
        completedSubtasksCount: completedSubtasks.length,
        completedEventsCount,
        scheduledEventsInPeriodCount: scheduledCancelledKnown ? scheduledCount : null,
        cancelledEventsInPeriodCount: scheduledCancelledKnown ? cancelledCount : null,
        lateConfirmedEventsCount: lateKnown ? lateConfirmed.length : null,
      },
      byFolder,
      unassigned,
      details: {
        completedTasks,
        completedSubtasks,
        events: eventItems,
        lateConfirmedEvents: lateKnown ? lateConfirmed : [],
        lateConfirmedResults: lateKnown ? lateConfirmedResults : [],
      },
    },
    activeWorkSnapshot: {
      asOfDate: input.asOfDate,
      inProgressTasksCount: inProgress.length,
      openOverdueLeafCount: overdueItems.length,
      inProgressTasks: inProgress,
      overdueLeafItems: overdueItems,
    },
    currentFolderProgress: {
      asOfDate: input.asOfDate,
      nodes: progress.map(toNode),
    },
  };
}

/** Applies Business-Year (business mode only) and folder-scope filters to the CURRENT dataset. */
function scopeCurrentData(input: ReportComputeInput): {
  folders: Folder[];
  allFolders: Folder[];
  tasks: Task[];
  subtasks: TaskSubtask[];
  events: ReportComputeInput['current']['events'];
} {
  const { query, period } = input;
  const includeCompleted = query.includeCompletedFolders ?? true;
  const folderTypeFilter = query.folderType ?? 'all';
  const allFolders = input.current.folders as Folder[];
  const selectedYear = period.businessYear ?? 'all';
  const byYear = filterDataByBusinessYear(
    allFolders,
    input.current.tasks as Task[],
    input.current.events as never,
    selectedYear,
  );

  const passingFolderIds = new Set<string>();
  const byId = new Map(allFolders.map((f) => [f.id, f]));
  for (const folder of byYear.folders) {
    if (folderTypeFilter !== 'all' && folder.folderType !== folderTypeFilter) {
      continue;
    }
    if (
      query.folderId !== undefined &&
      folder.id !== query.folderId &&
      folder.parentId !== query.folderId
    ) {
      continue;
    }
    if (!includeCompleted && isFolderInClosedScope(allFolders, folder.id)) {
      continue;
    }
    passingFolderIds.add(folder.id);
  }
  const restrictive =
    query.folderId !== undefined || folderTypeFilter !== 'all' || !includeCompleted;
  const taskOk = (folderId: string | null): boolean => {
    if (folderId === null) {
      return !restrictive;
    }
    return passingFolderIds.has(folderId) || (!restrictive && byId.has(folderId));
  };

  const tasks = byYear.tasks.filter((t) => taskOk(t.folderId));
  const taskIds = new Set(tasks.map((t) => t.id));
  const folders = byYear.folders
    .filter((f) => passingFolderIds.has(f.id))
    .map((f) =>
      f.parentId !== null && !passingFolderIds.has(f.parentId) ? { ...f, parentId: null } : f,
    );
  return {
    folders,
    allFolders,
    tasks,
    subtasks: (input.current.subtasks as TaskSubtask[]).filter((s) => taskIds.has(s.taskId)),
    events: byYear.events.filter((e) => taskOk(e.folderId)) as never,
  };
}

// ---------------------------------------------------------------------------
// 3. Database read — one REPEATABLE READ READ ONLY transaction (§3.5.2 D)
// ---------------------------------------------------------------------------

function toMicroIso(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 23)}000Z`;
}

const JOURNAL_COLUMNS = `id, entity_type, entity_id, parent_entity_id, event_type, occurred_at,
  is_legacy, effective_date, completed_at_ts, event_completed_at, business_year,
  title_snapshot, parent_title_snapshot, parent_status_snapshot, folder_id_snapshot,
  folder_name_snapshot, root_folder_id_snapshot, root_folder_name_snapshot,
  folder_type_snapshot, previous_status, next_status`;

export async function fetchPeriodicReport(
  pool: Pool,
  query: ReportQueryParams,
): Promise<PeriodicReportDto> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '10000ms'");

    // First statement fixes the snapshot; the single clock read is reportAsOfTs.
    const clockRes = await client.query<{
      as_of: string;
      as_of_us: string;
      today: string;
    }>(
      `SELECT clock_timestamp() AS as_of,
              to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS as_of_us,
              to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS today`,
    );
    const { as_of: reportAsOfTs, as_of_us: asOfUs, today } = clockRes.rows[0];

    const period = resolveReportPeriod(query, today);

    const markerRes = await client.query<{ occurred_at: string; at_us: string; vn_date: string }>(
      `SELECT occurred_at,
              to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_us,
              to_char(occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS vn_date
         FROM public.work_lifecycle_events
        WHERE event_type = 'history_started'`,
    );
    if (markerRes.rows.length !== 1) {
      throw new BusinessError(
        503,
        'SERVICE_UNAVAILABLE',
        'Nhật ký vòng đời chưa được khởi tạo (thiếu marker history_started).',
      );
    }
    const marker = markerRes.rows[0];

    const isBusinessMode = period.period.filterKind === 'business_year';
    let periodEndUs: string | null = null;
    if (!isBusinessMode) {
      const periodEndMs = new Date(
        `${addDays(period.toDate as string, 1)}T00:00:00+07:00`,
      ).getTime();
      periodEndUs = toMicroIso(periodEndMs);
    }
    const useAsOf = isBusinessMode || (periodEndUs as string) > asOfUs;
    const cutoffUs = useAsOf ? asOfUs : (periodEndUs as string);
    const cutoffAt = useAsOf
      ? new Date(reportAsOfTs).toISOString()
      : new Date(`${addDays(period.toDate as string, 1)}T00:00:00+07:00`).toISOString();
    const preMarker = !isBusinessMode && cutoffUs <= marker.at_us;

    const journalRes = preMarker
      ? await client.query<JournalRow & { id: string }>(
          `SELECT ${JOURNAL_COLUMNS}
             FROM public.work_lifecycle_events
            WHERE event_type = 'baseline'
            ORDER BY occurred_at ASC, id ASC`,
        )
      : await client.query<JournalRow & { id: string }>(
          `SELECT ${JOURNAL_COLUMNS}
             FROM public.work_lifecycle_events
            WHERE entity_type <> 'system'
              AND occurred_at ${useAsOf ? '<=' : '<'} $1::timestamptz
            ORDER BY occurred_at ASC, id ASC`,
          [cutoffUs],
        );

    const folders = await client.query(
        `SELECT id, name, parent_id AS "parentId", folder_type AS "folderType",
                business_year AS "businessYear", status, completed_at AS "completedAt",
                due_date AS "dueDate", notes, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM public.folders ORDER BY created_at ASC, id ASC`,
    );
    const tasks = await client.query(
        `SELECT id, title, folder_id AS "folderId", status, previous_status AS "previousStatus",
                priority, business_year AS "businessYear", due_date AS "dueDate",
                completed_at AS "completedAt", completed_at_ts AS "completedAtTs",
                cancelled_at AS "cancelledAt", notes, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM public.tasks ORDER BY created_at DESC, id DESC`,
    );
    const subtasks = await client.query(
        `SELECT id, task_id AS "taskId", title, due_date AS "dueDate", status,
                completed_at AS "completedAt", cancelled_at AS "cancelledAt", position, notes,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM public.task_subtasks ORDER BY task_id ASC, position ASC, created_at ASC, id ASC`,
    );
    const events = await client.query(
        `SELECT id, title, event_date AS "date", is_all_day AS "isAllDay", start_time AS "startTime",
                end_time AS "endTime", location, notes, status, folder_id AS "folderId",
                business_year AS "businessYear", cancelled_at AS "cancelledAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM public.events ORDER BY event_date ASC, created_at ASC, id ASC`,
    );

    await client.query('COMMIT');

    const normalise = <T extends { businessYear?: unknown }>(rows: T[]): T[] =>
      rows.map((r) =>
        r.businessYear === undefined || r.businessYear === null
          ? r
          : { ...r, businessYear: Number(r.businessYear) },
      );

    return computePeriodicReport({
      period,
      query,
      asOfDate: today,
      reportAsOfTs: new Date(reportAsOfTs).toISOString(),
      cutoffAt,
      isPastPeriod: !isBusinessMode && !useAsOf,
      historyStartAt: new Date(marker.occurred_at).toISOString(),
      historyStartDate: marker.vn_date,
      preMarker,
      journal: journalRes.rows.map((r) => ({
        ...r,
        id: Number(r.id),
        business_year: r.business_year === null ? null : Number(r.business_year),
      })),
      current: {
        folders: normalise(folders.rows) as FolderDto[],
        tasks: normalise(tasks.rows) as TaskDto[],
        subtasks: subtasks.rows.map((r) => ({ ...r, position: Number(r.position) })) as TaskSubtaskDto[],
        events: normalise(events.rows) as CalendarEventDto[],
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
