import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderClosed,
  Info,
  ListChecks,
  RefreshCw,
} from 'lucide-react';
import { fetchPeriodicReportApi } from '../services/dashboardApi';
import type {
  FolderCurrentProgressNodeDto,
  FolderPeriodResultBucketDto,
  PeriodicReportDto,
  ReportEventItemDto,
  ReportFolderTypeFilter,
  ReportPeriodCountsDto,
  ReportPeriodType,
  ReportQueryParams,
} from '../types/report';
import type { IsoDateString, Task, TaskSubtask } from '../types/dashboard';
import { EVENT_STATUS_LABEL, getSubtaskCompletionDate } from '../selectors/dashboardSelectors';
import { classifyCompletionTiming, describeCompletionTiming } from '../utils/completionTiming';
import {
  addDays,
  formatCreatedAtVietnam,
  getTodayIsoInVietnam,
  getWeekStartMonday,
} from '../utils/dateUtils';
import {
  businessYearOf,
  formatBusinessYearLabel,
  formatReportingMonthLabel,
  reportingMonthOf,
  reportingMonthRange,
  shiftReportingMonth,
} from '../utils/businessCalendar';

const MAX_CUSTOM_RANGE_DAYS = 1827;

interface ReportPanelProps {
  today: string;
  folderOptions: Array<{ id: string; label: string }>;
  /** Current dataset, only used to look up deadlines of completed items. */
  tasks: Task[];
  subtasks: TaskSubtask[];
  /** Changes whenever the dashboard dataset is refreshed so the report re-reads the server. */
  refreshToken: number;
  onSessionExpired?: () => void;
}

type YearMode = 'business' | 'calendar';

const PERIOD_TABS: Array<{ key: ReportPeriodType; label: string }> = [
  { key: 'week', label: 'Tuần' },
  { key: 'month', label: 'Tháng' },
  { key: 'year', label: 'Năm' },
  { key: 'custom', label: 'Tùy chọn' },
];

function formatDmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** R15: move by whole reporting months (15th–14th); returns the period's last day. */
function shiftMonth(anchor: string, delta: number): string {
  return reportingMonthRange(shiftReportingMonth(reportingMonthOf(anchor), delta)).to;
}

function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

const BTN_FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';

export function ReportPanel({
  today,
  folderOptions,
  tasks,
  subtasks,
  refreshToken,
  onSessionExpired,
}: ReportPanelProps) {
  const [periodType, setPeriodType] = useState<ReportPeriodType>('week');
  const [anchor, setAnchor] = useState<string>(today);
  const [year, setYear] = useState<number>(businessYearOf(today));
  const [yearMode, setYearMode] = useState<YearMode>('business');
  const [customFrom, setCustomFrom] = useState<string>(addDays(today, -6));
  const [customTo, setCustomTo] = useState<string>(today);
  const [folderType, setFolderType] = useState<ReportFolderTypeFilter>('all');
  const [folderId, setFolderId] = useState<string>('');
  const [includeCompleted, setIncludeCompleted] = useState<boolean>(true);

  const [report, setReport] = useState<PeriodicReportDto | null>(null);
  const [fetchStatus, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const sessionExpiredRef = useRef(onSessionExpired);
  sessionExpiredRef.current = onSessionExpired;

  const customError = useMemo((): string | null => {
    if (periodType !== 'custom') {
      return null;
    }
    if (customFrom === '' || customTo === '') {
      return 'Chọn đủ ngày bắt đầu và ngày kết thúc.';
    }
    if (customFrom > customTo) {
      return 'Ngày bắt đầu không được sau ngày kết thúc.';
    }
    if (diffDays(customFrom, customTo) + 1 > MAX_CUSTOM_RANGE_DAYS) {
      return `Khoảng tùy chọn tối đa ${MAX_CUSTOM_RANGE_DAYS} ngày.`;
    }
    return null;
  }, [periodType, customFrom, customTo]);

  const query = useMemo((): ReportQueryParams | null => {
    if (customError !== null) {
      return null;
    }
    const base: ReportQueryParams = { periodType };
    if (periodType === 'week' || periodType === 'month') {
      base.from = anchor;
    } else if (periodType === 'custom') {
      base.from = customFrom;
      base.to = customTo;
    } else {
      base.yearMode = yearMode;
      base.businessYear = year;
    }
    if (folderType !== 'all') {
      base.folderType = folderType;
    }
    if (folderId !== '') {
      base.folderId = folderId;
    }
    if (!includeCompleted) {
      base.includeCompletedFolders = false;
    }
    return base;
  }, [
    customError,
    periodType,
    anchor,
    customFrom,
    customTo,
    year,
    yearMode,
    folderType,
    folderId,
    includeCompleted,
  ]);

  const queryKey = query === null ? null : JSON.stringify(query);
  // An invalid custom range never shows stale numbers from the previous period.
  const status: 'idle' | 'loading' | 'ready' | 'error' = query === null ? 'idle' : fetchStatus;

  useEffect(() => {
    if (query === null) {
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    void (async () => {
      try {
        const result = await fetchPeriodicReportApi(query, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        if (result.ok) {
          setReport(result.data);
          setStatus('ready');
          return;
        }
        if (result.kind === 'unauthorized') {
          sessionExpiredRef.current?.();
        }
        setErrorMessage(result.message);
        setStatus('error');
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setErrorMessage('Không thể tải báo cáo. Vui lòng thử lại.');
        setStatus('error');
      }
    })();
    return () => controller.abort();
    // `query` is fully described by `queryKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, refreshToken, retryNonce]);

  const handlePrev = useCallback(() => {
    if (periodType === 'week') setAnchor((a) => addDays(a, -7));
    else if (periodType === 'month') setAnchor((a) => shiftMonth(a, -1));
    else if (periodType === 'year') setYear((y) => Math.max(2000, y - 1));
  }, [periodType]);

  const handleNext = useCallback(() => {
    if (periodType === 'week') setAnchor((a) => addDays(a, 7));
    else if (periodType === 'month') setAnchor((a) => shiftMonth(a, 1));
    else if (periodType === 'year') setYear((y) => Math.min(2100, y + 1));
  }, [periodType]);

  const handleCurrent = useCallback(() => {
    setAnchor(today);
    setYear(yearMode === 'business' ? businessYearOf(today) : Number(today.slice(0, 4)));
  }, [today, yearMode]);

  const localLabel = useMemo((): string => {
    if (periodType === 'week') {
      const start = getWeekStartMonday(anchor);
      return `Tuần ${formatDmy(start).slice(0, 5)} – ${formatDmy(addDays(start, 6))}`;
    }
    if (periodType === 'month') {
      return formatReportingMonthLabel(reportingMonthOf(anchor));
    }
    if (periodType === 'year') {
      return yearMode === 'business' ? formatBusinessYearLabel(year) : `Năm dương lịch ${year}`;
    }
    return customError === null ? `${formatDmy(customFrom)} – ${formatDmy(customTo)}` : 'Kỳ tùy chọn';
  }, [periodType, anchor, year, yearMode, customFrom, customTo, customError]);

  const caption = useMemo((): string | null => {
    if (report === null) return null;
    if (report.period.filterKind === 'business_year') {
      return `Lũy kế tính đến ${formatDmy(report.asOfDate)} · không lọc theo ngày hoàn thành`;
    }
    return report.period.isPastPeriod
      ? 'Kết quả tại cuối kỳ'
      : `Kỳ đang diễn ra · tính đến ${formatDmy(report.asOfDate)}`;
  }, [report]);

  const showsNavigator = periodType !== 'custom';

  return (
    <section aria-label="Báo cáo định kỳ" data-testid="report-panel" className="flex flex-col gap-3.5 min-w-0">
      {/* ---------------- Filter bar ---------------- */}
      <div className="bg-white rounded-2xl border border-slate-200/85 p-3.5 sm:p-4 flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <div role="group" aria-label="Loại kỳ báo cáo" className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
            {PERIOD_TABS.map((tab) => {
              const active = periodType === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={active}
                  data-testid={`report-period-${tab.key}`}
                  onClick={() => setPeriodType(tab.key)}
                  className={`min-h-[44px] min-w-[64px] px-3.5 rounded-lg text-[13.5px] font-semibold transition-colors ${BTN_FOCUS} ${
                    active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {periodType === 'year' && (
            <div role="group" aria-label="Kiểu năm" className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
              {(
                [
                  { key: 'business', label: 'Năm nghiệp vụ' },
                  { key: 'calendar', label: 'Năm dương lịch' },
                ] as const
              ).map((mode) => {
                const active = yearMode === mode.key;
                return (
                  <button
                    key={mode.key}
                    type="button"
                    aria-pressed={active}
                    data-testid={`report-year-mode-${mode.key}`}
                    onClick={() => setYearMode(mode.key)}
                    className={`min-h-[44px] px-3 rounded-lg text-[13px] font-semibold transition-colors ${BTN_FOCUS} ${
                      active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          )}

          {showsNavigator && (
            <div className="inline-flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                aria-label="Kỳ trước"
                onClick={handlePrev}
                className={`w-11 h-11 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 ${BTN_FOCUS}`}
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
              <span
                data-testid="report-period-label"
                className="px-1.5 text-[14px] font-semibold text-slate-900 tabular-nums text-center min-w-[150px]"
              >
                {report !== null && status === 'ready' ? report.period.label : localLabel}
              </span>
              <button
                type="button"
                aria-label="Kỳ sau"
                onClick={handleNext}
                className={`w-11 h-11 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 ${BTN_FOCUS}`}
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleCurrent}
                className={`min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap ${BTN_FOCUS}`}
              >
                {periodType === 'year' ? 'Năm nay' : periodType === 'month' ? 'Tháng này' : 'Tuần này'}
              </button>
            </div>
          )}

          {periodType === 'custom' && (
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
                Từ ngày
                <input
                  type="date"
                  value={customFrom}
                  max={customTo || undefined}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  data-testid="report-custom-from"
                  className="pcc-native-dt-input min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-[16px] font-medium text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
                Đến ngày
                <input
                  type="date"
                  value={customTo}
                  min={customFrom || undefined}
                  onChange={(e) => setCustomTo(e.target.value)}
                  data-testid="report-custom-to"
                  className="pcc-native-dt-input min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-[16px] font-medium text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </label>
            </div>
          )}
        </div>

        {customError !== null && (
          <p role="alert" className="text-[13px] font-medium text-red-700">
            {customError}
          </p>
        )}

        <div className="flex flex-wrap items-end gap-2.5 pt-0.5">
          <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
            Loại hồ sơ
            <select
              value={folderType}
              onChange={(e) => setFolderType(e.target.value as ReportFolderTypeFilter)}
              data-testid="report-folder-type"
              className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-[16px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">Tất cả</option>
              <option value="recurring">Thường xuyên</option>
              <option value="thematic">Chuyên đề</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600 min-w-0">
            Hồ sơ
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              data-testid="report-folder-id"
              className="min-h-[44px] max-w-[260px] px-3 rounded-lg border border-slate-300 bg-white text-[16px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Tất cả hồ sơ</option>
              {folderOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            role="switch"
            aria-checked={includeCompleted}
            data-testid="report-include-completed"
            onClick={() => setIncludeCompleted((v) => !v)}
            className={`min-h-[44px] px-3 rounded-lg border text-[13px] font-semibold transition-colors ${BTN_FOCUS} ${
              includeCompleted
                ? 'bg-blue-50 border-blue-200 text-blue-800'
                : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            Gồm hồ sơ đã kết thúc
          </button>
        </div>
      </div>

      {/* ---------------- Status / content ---------------- */}
      {caption !== null && status === 'ready' && (
        <p
          data-testid="report-caption"
          className="px-1 text-[13px] font-semibold text-slate-700 tabular-nums"
        >
          {showsNavigator ? '' : `${report?.period.label} · `}
          {caption}
        </p>
      )}

      {status === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-white border border-slate-200/85 px-5 py-8 flex items-center justify-center gap-2.5 text-[14px] font-medium text-slate-600"
        >
          <RefreshCw className="w-4 h-4 animate-spin text-[#2563EB]" aria-hidden="true" />
          Đang tải báo cáo...
        </div>
      )}

      {status === 'error' && (
        <div
          role="alert"
          className="rounded-2xl bg-white border border-red-200/90 px-5 py-8 flex flex-col items-center text-center"
        >
          <AlertCircle className="w-6 h-6 text-red-600" aria-hidden="true" />
          <p className="mt-2.5 text-[15px] font-semibold text-slate-900">Không thể tải báo cáo</p>
          <p className="mt-1 max-w-[460px] text-[13px] text-slate-600">{errorMessage}</p>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className={`mt-4 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[13.5px] font-semibold ${BTN_FOCUS}`}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Thử lại
          </button>
        </div>
      )}

      {status === 'ready' && report !== null && <ReportBody report={report} tasks={tasks} subtasks={subtasks} />}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Body — three separated blocks (R06)
// ---------------------------------------------------------------------------

function ReportBody({
  report,
  tasks,
  subtasks,
}: {
  report: PeriodicReportDto;
  tasks: Task[];
  subtasks: TaskSubtask[];
}) {
  const { summary, byFolder, unassigned, details } = report.periodResults;
  const noHistory = 'Chưa có lịch sử';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] gap-3.5 items-start">
      {/* Block 1 */}
      <section
        aria-label="Kết quả hoàn thành trong kỳ"
        data-testid="report-block-period-results"
        className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 min-w-0 flex flex-col gap-3.5"
      >
        <header>
          <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">
            Kết quả hoàn thành trong kỳ
          </h2>
          <p className="mt-0.5 text-[12.5px] text-slate-500">
            {report.period.filterKind === 'business_year'
              ? 'Tất cả mục thuộc năm nghiệp vụ, tính theo trạng thái hiện hành.'
              : 'Trạng thái tại cuối kỳ; thao tác về sau không làm đổi kết quả đã chốt.'}
          </p>
        </header>

        {report.historyCoverage.legacyNotice !== null && (
          <div
            role="note"
            data-testid="report-legacy-notice"
            className="rounded-xl bg-amber-50/90 border border-amber-200/90 px-3 py-2.5 flex gap-2 text-[12.5px] leading-relaxed text-amber-950"
          >
            <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{report.historyCoverage.legacyNotice}</span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2.5">
          <Stat icon={<CheckSquare className="w-4 h-4" />} label="Công việc" value={summary.completedTasksCount} tone="done" testId="report-stat-tasks" />
          <Stat icon={<ListChecks className="w-4 h-4" />} label="Việc con" value={summary.completedSubtasksCount} tone="done" testId="report-stat-subtasks" />
          <Stat icon={<CalendarCheck className="w-4 h-4" />} label="Sự kiện đã diễn ra" value={summary.completedEventsCount} tone="event" testId="report-stat-events" />
        </div>
        <dl className="-mt-1 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[12.5px]">
          <MiniStat label="Sự kiện lên lịch" value={summary.scheduledEventsInPeriodCount} fallback={noHistory} testId="report-mini-scheduled" />
          <MiniStat label="Sự kiện đã hủy" value={summary.cancelledEventsInPeriodCount} fallback={noHistory} testId="report-mini-cancelled" />
          <MiniStat label="Xác nhận muộn" value={summary.lateConfirmedEventsCount} fallback={noHistory} testId="report-mini-late" />
        </dl>

        <FolderResultTable byFolder={byFolder} unassigned={unassigned} total={summary} />

        <ResultTabs details={details} tasks={tasks} subtasks={subtasks} />
        {(details.lateConfirmedResults ?? []).length > 0 && (
          <Disclosure
            title="Việc xác nhận muộn (hoàn thành trước kỳ)"
            count={(details.lateConfirmedResults ?? []).length}
            testId="report-details-late-results"
          >
            {(details.lateConfirmedResults ?? []).map((r) => (
              <li key={`${r.kind}:${r.id}`} className="py-2 flex flex-col gap-0.5">
                <span className="text-[13.5px] font-medium text-slate-900 break-words">{r.title}</span>
                <span className="text-[12px] text-slate-500 tabular-nums">
                  Hoàn thành {formatDmy(r.completedAt)} · xác nhận {formatCreatedAtVietnam(r.confirmedAt)}
                  {' · '}
                  {r.kind === 'subtask' ? 'Việc con' : 'Công việc'} (không cộng vào số đếm kỳ này)
                </span>
              </li>
            ))}
          </Disclosure>
        )}
        {summary.lateConfirmedEventsCount !== null && (
          <Disclosure
            title="Sự kiện xác nhận muộn"
            count={details.lateConfirmedEvents.length}
            testId="report-details-late"
          >
            {details.lateConfirmedEvents.map((e) => (
              <EventLine key={e.id} item={e} showConfirmation />
            ))}
          </Disclosure>
        )}
      </section>

      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Block 2 */}
        <section
          aria-label="Đang thực hiện và quá hạn"
          data-testid="report-block-active-work"
          className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 min-w-0 flex flex-col gap-3"
        >
          <header>
            <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">Đang thực hiện &amp; Quá hạn</h2>
            <p className="mt-0.5 text-[12.5px] font-medium text-slate-500 tabular-nums">
              Tính đến {formatDmy(report.activeWorkSnapshot.asOfDate)}
            </p>
          </header>
          <div className="grid grid-cols-2 gap-2.5">
            <Stat icon={<Clock className="w-4 h-4" />} label="Đang thực hiện" value={report.activeWorkSnapshot.inProgressTasksCount} testId="report-stat-inprogress" />
            <Stat icon={<AlertTriangle className="w-4 h-4" />} label="Quá hạn" value={report.activeWorkSnapshot.openOverdueLeafCount} tone="danger" testId="report-stat-overdue" />
          </div>
          <Disclosure title="Việc quá hạn" count={report.activeWorkSnapshot.overdueLeafItems.length} testId="report-details-overdue">
            {report.activeWorkSnapshot.overdueLeafItems.map((item) => (
              <li key={item.unitKey} className="py-2 flex flex-col gap-0.5">
                <span className="text-[13.5px] font-medium text-slate-900 break-words">{item.title}</span>
                <span className="text-[12px] text-red-700 tabular-nums">
                  Quá hạn {formatDmy(item.dueDate).slice(0, 5)}
                  {item.parentTitle !== null ? ` · ${item.parentTitle}` : ''}
                  {item.isParentOverdueSafeguard ? ' · hạn công việc lớn' : ''}
                </span>
              </li>
            ))}
          </Disclosure>
          <Disclosure title="Công việc đang thực hiện" count={report.activeWorkSnapshot.inProgressTasks.length} testId="report-details-inprogress">
            {report.activeWorkSnapshot.inProgressTasks.map((task) => (
              <li key={task.id} className="py-2 flex flex-col gap-0.5">
                <span className="text-[13.5px] font-medium text-slate-900 break-words">{task.title}</span>
                <span className="text-[12px] text-slate-500 tabular-nums">
                  {task.folderName ?? 'Không gắn hồ sơ'}
                  {task.dueDate !== null ? ` · hạn ${formatDmy(task.dueDate).slice(0, 5)}` : ''}
                </span>
              </li>
            ))}
          </Disclosure>
        </section>

        {/* Block 3 */}
        <section
          aria-label="Tiến độ hiện tại theo hồ sơ"
          data-testid="report-block-folder-progress"
          className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 min-w-0 flex flex-col gap-3"
        >
          <header>
            <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">Tiến độ hiện tại theo hồ sơ</h2>
            <p className="mt-0.5 text-[12.5px] font-medium text-slate-500 tabular-nums">
              Tiến độ hiện tại · {formatDmy(report.currentFolderProgress.asOfDate)}
            </p>
          </header>
          {report.currentFolderProgress.nodes.length === 0 ? (
            <p className="text-[13px] text-slate-500">Không có hồ sơ trong phạm vi này.</p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {report.currentFolderProgress.nodes.map((node) => (
                <ProgressNode key={node.folderId} node={node} depth={0} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

function Stat({
  icon,
  label,
  value,
  tone = 'default',
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone?: 'default' | 'danger' | 'done' | 'event';
  testId: string;
}) {
  const color = { default: 'text-slate-900', danger: 'text-red-700', done: 'text-emerald-700', event: 'text-[#2563EB]' }[tone];
  const isPeriodKpi = tone === 'done' || tone === 'event';
  return (
    <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2.5 min-w-0">
      <p className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${tone === 'danger' ? 'text-red-700' : 'text-slate-600'}`}>
        <span aria-hidden="true" className={isPeriodKpi ? color : undefined}>{icon}</span>
        <span>{label}</span>
      </p>
      <p data-testid={testId} className={`mt-1 leading-none font-bold tabular-nums ${isPeriodKpi ? 'text-[32px]' : 'text-[24px]'} ${isPeriodKpi && value === 0 ? 'text-slate-700' : color}`}>
        {value}
      </p>
    </div>
  );
}

function MiniStat({
  label,
  value,
  fallback,
  testId,
}: {
  label: string;
  value: number | null;
  fallback: string;
  testId: string;
}) {
  return (
    <div className="inline-flex items-baseline gap-1.5">
      <dt className="text-slate-500">{label}</dt>
      <dd data-testid={testId} className={`tabular-nums ${value === null ? 'text-slate-500 font-medium' : 'text-slate-900 font-semibold'}`}>
        {value === null ? fallback : value}
      </dd>
    </div>
  );
}

function Badge({ tone, children }: { tone: 'blue' | 'amber'; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${
        tone === 'blue' ? 'bg-blue-50 text-blue-800' : 'bg-amber-50 text-amber-900'
      }`}
    >
      {children}
    </span>
  );
}

const COUNT_KEYS = ['completedTasksCount', 'completedSubtasksCount', 'completedEventsCount'] as const;

function sumCounts(c: ReportPeriodCountsDto): number {
  return c.completedTasksCount + c.completedSubtasksCount + c.completedEventsCount;
}

/** Folders with more results first, then by name. */
function byResults(
  a: { folderName: string; counts: ReportPeriodCountsDto },
  b: { folderName: string; counts: ReportPeriodCountsDto },
): number {
  return sumCounts(b.counts) - sumCounts(a.counts) || a.folderName.localeCompare(b.folderName, 'vi');
}

function CountCells({ counts, strong = false }: { counts: ReportPeriodCountsDto; strong?: boolean }) {
  return (
    <>
      {COUNT_KEYS.map((key) => (
        <td
          key={key}
          className={`px-2 py-1.5 text-right tabular-nums ${
            counts[key] === 0 ? 'font-normal text-slate-500' : strong ? 'font-semibold text-slate-900' : 'text-slate-900'
          }`}
        >
          {counts[key]}
        </td>
      ))}
    </>
  );
}

function FolderResultTable({
  byFolder,
  unassigned,
  total,
}: {
  byFolder: PeriodicReportDto['periodResults']['byFolder'];
  unassigned: FolderPeriodResultBucketDto;
  total: ReportPeriodCountsDto;
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const roots = byFolder
    .map((node) => ({ node, folderName: node.folderName, counts: node.totalCounts }))
    .sort(byResults);
  const expandable = byFolder.filter((n) => n.children.length > 0).map((n) => n.folderId as string);
  const allCollapsed = expandable.length > 0 && expandable.every((id) => collapsed.has(id));
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div>
      <div className="flex items-center justify-between gap-2 min-h-[44px]">
        <h3 className="text-[13.5px] font-semibold text-slate-900">Theo hồ sơ</h3>
        {expandable.length > 0 && (
          <button
            type="button"
            onClick={() => setCollapsed(new Set(allCollapsed ? [] : expandable))}
            className={`min-h-[44px] px-2.5 rounded-lg text-[12.5px] font-semibold text-[#2563EB] hover:bg-blue-50 ${BTN_FOCUS}`}
          >
            {allCollapsed ? 'Mở tất cả' : 'Thu gọn tất cả'}
          </button>
        )}
      </div>
      {byFolder.length === 0 && sumCounts(unassigned.counts) === 0 ? (
        <p className="text-[13px] text-slate-500">Không có kết quả nào trong kỳ này.</p>
      ) : (
        <table className="w-full table-fixed text-[13px]" data-testid="report-folder-tree">
          <thead>
            <tr className="border-b border-slate-200 text-[12px] text-slate-600">
              <th scope="col" className="py-1.5 text-left font-medium">Hồ sơ</th>
              <th scope="col" className="w-[76px] px-2 py-1.5 text-right font-medium">Công việc</th>
              <th scope="col" className="w-[68px] px-2 py-1.5 text-right font-medium">Việc con</th>
              <th scope="col" className="w-[68px] px-2 py-1.5 text-right font-medium">Sự kiện</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {roots.map(({ node }) => {
              const id = node.folderId as string;
              const hasChildren = node.children.length > 0;
              const open = hasChildren && !collapsed.has(id);
              const name = (
                <span className="min-w-0 break-words">
                  <span className="font-semibold text-slate-900">{node.folderName}</span>
                  {node.folderType !== null && (
                    <span className="ml-1.5 text-[11px] font-medium text-slate-500">
                      {node.folderType === 'recurring' ? 'Thường xuyên' : 'Chuyên đề'}
                    </span>
                  )}
                </span>
              );
              return (
                <Fragment key={id}>
                  <tr>
                    <th scope="row" className="text-left font-normal">
                      {hasChildren ? (
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => toggle(id)}
                          className={`w-full min-h-[44px] flex items-center gap-1.5 text-left rounded-lg ${BTN_FOCUS}`}
                        >
                          {open ? (
                            <ChevronDown className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
                          )}
                          {name}
                        </button>
                      ) : (
                        <span className="flex py-1.5 pl-[22px]">{name}</span>
                      )}
                    </th>
                    <CountCells counts={node.totalCounts} strong />
                  </tr>
                  {open && sumCounts(node.counts) > 0 && (
                    <tr>
                      <th scope="row" className="py-1.5 pl-[38px] text-left font-normal text-slate-600">
                        Trực tiếp tại hồ sơ
                      </th>
                      <CountCells counts={node.counts} />
                    </tr>
                  )}
                  {open &&
                    [...node.children].sort(byResults).map((child) => (
                      <tr key={child.folderId ?? child.folderName}>
                        <th scope="row" className="py-1.5 pl-[38px] text-left font-normal text-slate-700 break-words">
                          {child.folderName}
                        </th>
                        <CountCells counts={child.counts} />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
            {sumCounts(unassigned.counts) > 0 && (
              <tr>
                <th scope="row" className="py-1.5 pl-[22px] text-left font-normal text-slate-600">
                  {unassigned.folderName}
                </th>
                <CountCells counts={unassigned.counts} />
              </tr>
            )}
          </tbody>
          <tfoot data-testid="report-folder-total">
            <tr className="border-t-2 border-slate-300">
              <th scope="row" className="py-1.5 pl-[22px] text-left font-semibold text-slate-900">Tổng cộng</th>
              <CountCells counts={total} strong />
            </tr>
          </tfoot>
        </table>
      )}
    </div>
  );
}

type ResultTab = 'tasks' | 'subtasks' | 'events';

function folderPath(root: string | null, folder: string | null): string {
  if (root === null) return 'Không gắn hồ sơ';
  return folder !== null && folder !== root ? `${root} › ${folder}` : root;
}

/** Confirmation instant, shown only when it falls on another day than the completion itself. */
function lateConfirmationNote(confirmedAt: string | null, date: IsoDateString): string {
  return confirmedAt !== null && getTodayIsoInVietnam(new Date(confirmedAt)) !== date
    ? ` · xác nhận ${formatCreatedAtVietnam(confirmedAt)}`
    : '';
}

function DoneRow({
  title,
  meta,
  timing,
  children,
}: {
  title: string;
  meta: string;
  timing?: { late: boolean; label: string };
  children?: React.ReactNode;
}) {
  return (
    <li className="py-2 flex items-start gap-2">
      <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
        <span className="text-[13.5px] font-medium text-slate-900 break-words">{title}</span>
        <span className="text-[12px] text-slate-500 tabular-nums">{meta}</span>
        {children}
      </div>
      {timing !== undefined && (
        <span
          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ${
            timing.late ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {timing.label}
        </span>
      )}
    </li>
  );
}

/** `due === undefined` means the deadline at completion time is unknown. */
function deadline(due: IsoDateString | null | undefined, completedOn: IsoDateString) {
  if (due === undefined) return { text: 'Hạn — · ', timing: undefined };
  return {
    text: due === null ? '' : `Hạn ${formatDmy(due)} · `,
    timing: {
      late: classifyCompletionTiming(due, completedOn) === 'late',
      label: describeCompletionTiming(due, completedOn),
    },
  };
}

function ResultTabs({
  details,
  tasks,
  subtasks,
}: {
  details: PeriodicReportDto['periodResults']['details'];
  tasks: Task[];
  subtasks: TaskSubtask[];
}) {
  const [tab, setTab] = useState<ResultTab>('tasks');
  const doneEvents = details.events.filter((e) => e.status === 'completed');
  const otherEvents = details.events.filter((e) => e.status !== 'completed');
  const tabs: Array<{ key: ResultTab; label: string; count: number }> = [
    { key: 'tasks', label: 'Công việc', count: details.completedTasks.length },
    { key: 'subtasks', label: 'Việc con', count: details.completedSubtasks.length },
    { key: 'events', label: 'Sự kiện', count: doneEvents.length },
  ];
  // The report API carries no deadline: only trust the current one while the item is
  // still done on the same date, so a reopened item never rewrites an old period.
  const taskDue = new Map(tasks.filter((t) => t.status === 'done').map((t) => [`${t.id}:${t.completedAt}`, t.dueDate]));
  const subtaskDue = new Map(subtasks.filter((s) => s.status === 'done').map((s) => [`${s.id}:${getSubtaskCompletionDate(s)}`, s.dueDate]));

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const index = tabs.findIndex((t) => t.key === tab);
    const next = tabs[(index + step + tabs.length) % tabs.length].key;
    setTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`#report-tab-${next}`)?.focus();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div role="tablist" aria-label="Chi tiết kết quả" onKeyDown={onKeyDown} className="grid grid-cols-3 rounded-xl bg-slate-100 p-1 gap-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            id={`report-tab-${t.key}`}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            aria-controls="report-result-panel"
            tabIndex={tab === t.key ? 0 : -1}
            data-testid={`report-details-${t.key}`}
            onClick={() => setTab(t.key)}
            className={`min-h-[44px] px-2 rounded-lg text-[13px] font-semibold tabular-nums transition-colors ${BTN_FOCUS} ${
              tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>
      <div id="report-result-panel" role="tabpanel" aria-labelledby={`report-tab-${tab}`} className="px-1">
        {tabs.find((t) => t.key === tab)?.count === 0 ? (
          <p className="py-2 text-[13px] text-slate-500">Không có mục nào.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {tab === 'tasks' &&
              details.completedTasks.map((t) => {
                const due = deadline(taskDue.get(`${t.id}:${t.completedAt}`), t.completedAt);
                return (
                  <DoneRow
                    key={t.id}
                    title={t.title}
                    timing={due.timing}
                    meta={`${folderPath(t.rootFolderName, t.folderName)} · ${due.text}Xong ${formatDmy(t.completedAt)}${lateConfirmationNote(t.completedAtTs, t.completedAt)}`}
                  >
                    {(t.isRecompletion || t.isLegacyRecord || t.businessYear !== t.resultYear) && (
                      <span className="flex flex-wrap gap-1.5">
                        {t.businessYear !== t.resultYear && (
                          <Badge tone="blue">{`Năm gán ${t.businessYear} · kết quả ${t.resultYear}`}</Badge>
                        )}
                        {t.isRecompletion && <Badge tone="blue">Hoàn thành lại</Badge>}
                        {t.isLegacyRecord && <Badge tone="amber">Dữ liệu cũ · không có giờ</Badge>}
                      </span>
                    )}
                  </DoneRow>
                );
              })}
            {tab === 'subtasks' &&
              details.completedSubtasks.map((s) => {
                const due = deadline(subtaskDue.get(`${s.id}:${s.completedAt}`), s.completedAt);
                return (
                  <DoneRow
                    key={s.id}
                    title={s.title}
                    timing={due.timing}
                    meta={`${s.parentTitleSnapshot ?? 'Công việc lớn'} · ${folderPath(s.rootFolderName, s.folderName)} · ${due.text}Xong ${formatDmy(s.completedAt)}${lateConfirmationNote(s.completedAtTs, s.completedAt)}`}
                  >
                    {(s.isRecompletion || s.businessYear !== s.resultYear) && (
                      <span className="flex flex-wrap gap-1.5">
                        {s.businessYear !== s.resultYear && (
                          <Badge tone="blue">{`Năm gán ${s.businessYear} · kết quả ${s.resultYear}`}</Badge>
                        )}
                        {s.isRecompletion && <Badge tone="blue">Hoàn thành lại</Badge>}
                      </span>
                    )}
                  </DoneRow>
                );
              })}
            {tab === 'events' &&
              doneEvents.map((e) => (
                <DoneRow
                  key={e.id}
                  title={e.title}
                  meta={`${folderPath(e.rootFolderName, e.folderName)} · Diễn ra ${formatDmy(e.eventDate)}${lateConfirmationNote(e.confirmedAt, e.eventDate)}`}
                >
                  {e.isLegacyRecord && (
                    <span className="flex">
                      <Badge tone="amber">Dữ liệu cũ · không có mốc xác nhận</Badge>
                    </span>
                  )}
                </DoneRow>
              ))}
          </ul>
        )}
        {tab === 'events' && otherEvents.length > 0 && (
          <Disclosure title="Sự kiện lên lịch và đã hủy" count={otherEvents.length} testId="report-details-other-events">
            {otherEvents.map((e) => (
              <EventLine key={e.id} item={e} />
            ))}
          </Disclosure>
        )}
      </div>
    </div>
  );
}

function EventLine({ item, showConfirmation = false }: { item: ReportEventItemDto; showConfirmation?: boolean }) {
  return (
    <li className="py-2 flex flex-col gap-0.5">
      <span className="text-[13.5px] font-medium text-slate-900 break-words">{item.title}</span>
      <span className="text-[12px] text-slate-500 tabular-nums">
        {EVENT_STATUS_LABEL[item.status]} · diễn ra {formatDmy(item.eventDate)}
        {showConfirmation && item.confirmedAt !== null ? ` · xác nhận ${formatCreatedAtVietnam(item.confirmedAt)}` : ''}
        {item.rootFolderName !== null ? ` · ${item.rootFolderName}` : ''}
      </span>
      {item.isLegacyRecord && (
        <span className="flex gap-1.5">
          <Badge tone="amber">Dữ liệu cũ · không có mốc xác nhận</Badge>
        </span>
      )}
    </li>
  );
}

function Disclosure({
  title,
  count,
  testId,
  children,
}: {
  title: string;
  count: number;
  testId: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-slate-200/80 pt-1" data-testid={testId}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`w-full min-h-[44px] flex items-center justify-between gap-2 text-left rounded-lg px-1 ${BTN_FOCUS}`}
      >
        <span className="text-[13.5px] font-semibold text-slate-900">
          {title} <span className="text-slate-500 font-medium tabular-nums">({count})</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-500 transition-transform duration-[350ms] ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open &&
        (count === 0 ? (
          <p className="px-1 pb-2 text-[13px] text-slate-500">Không có mục nào.</p>
        ) : (
          <ul className="px-1 divide-y divide-slate-100">{children}</ul>
        ))}
    </div>
  );
}

function ProgressNode({ node, depth }: { node: FolderCurrentProgressNodeDto; depth: number }) {
  return (
    <li className={depth > 0 ? 'ml-3 pl-2.5 border-l border-slate-200' : ''}>
      <div className="flex items-baseline justify-between gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 min-w-0 text-[13.5px] font-semibold text-slate-900">
          <FolderClosed className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          <span className="break-words min-w-0">{node.folderName}</span>
          {node.status === 'completed' && (
            <span className="text-[11px] font-medium text-slate-500">Đã kết thúc</span>
          )}
        </span>
        <span className="text-[12.5px] font-semibold text-slate-700 tabular-nums whitespace-nowrap">
          {node.completedCount}/{node.totalCount} · {node.percentage}%
        </span>
      </div>
      <div
        className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={node.percentage}
        aria-label={`Tiến độ ${node.folderName}`}
      >
        <div
          className="h-full rounded-full bg-[#2563EB] transition-[width] duration-[350ms] ease-out"
          style={{ width: `${node.percentage}%` }}
        />
      </div>
      <p className="mt-1 text-[12px] text-slate-500 tabular-nums">
        {node.completedSubtaskCount}/{node.activeSubtaskCount} việc con · {node.completedEventCount}/{node.activeEventCount} sự kiện
        {node.overdueCount > 0 ? ` · ${node.overdueCount} quá hạn` : ''}
      </p>
      {node.children.length > 0 && (
        <ul className="mt-2 flex flex-col gap-2.5">
          {node.children.map((child) => (
            <ProgressNode key={child.folderId} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}
