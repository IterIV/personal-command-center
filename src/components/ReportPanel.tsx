import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarCheck,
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
import { EVENT_STATUS_LABEL } from '../selectors/dashboardSelectors';
import { addDays, formatCreatedAtVietnam, getWeekStartMonday } from '../utils/dateUtils';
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
          {report?.period.label} · {caption}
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

      {status === 'ready' && report !== null && <ReportBody report={report} />}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Body — three separated blocks (R06)
// ---------------------------------------------------------------------------

function ReportBody({ report }: { report: PeriodicReportDto }) {
  const { summary, byFolder, unassigned, details } = report.periodResults;
  const noHistory = 'Chưa có lịch sử';
  const unassignedTotal =
    unassigned.counts.completedTasksCount +
    unassigned.counts.completedSubtasksCount +
    unassigned.counts.completedEventsCount;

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
          <Stat icon={<CheckSquare className="w-4 h-4" />} label="Công việc" value={summary.completedTasksCount} testId="report-stat-tasks" />
          <Stat icon={<ListChecks className="w-4 h-4" />} label="Việc con" value={summary.completedSubtasksCount} testId="report-stat-subtasks" />
          <Stat icon={<CalendarCheck className="w-4 h-4" />} label="Sự kiện đã diễn ra" value={summary.completedEventsCount} testId="report-stat-events" />
        </div>
        <dl className="grid grid-cols-3 gap-2.5 text-[12.5px]">
          <MiniStat label="Sự kiện lên lịch" value={summary.scheduledEventsInPeriodCount} fallback={noHistory} testId="report-mini-scheduled" />
          <MiniStat label="Sự kiện đã hủy" value={summary.cancelledEventsInPeriodCount} fallback={noHistory} testId="report-mini-cancelled" />
          <MiniStat label="Xác nhận muộn" value={summary.lateConfirmedEventsCount} fallback={noHistory} testId="report-mini-late" />
        </dl>

        <div>
          <h3 className="text-[13.5px] font-semibold text-slate-900">Theo hồ sơ</h3>
          {byFolder.length === 0 && unassignedTotal === 0 ? (
            <p className="mt-1.5 text-[13px] text-slate-500">Không có kết quả nào trong kỳ này.</p>
          ) : (
            <ul className="mt-1.5 flex flex-col gap-1.5" data-testid="report-folder-tree">
              {byFolder.map((node) => (
                <li key={node.folderId ?? 'root'} className="rounded-xl border border-slate-200/85 px-3 py-2">
                  <FolderRowLine name={node.folderName} counts={node.totalCounts} typeLabel={node.folderType} />
                  {node.children.length > 0 && (
                    <ul className="mt-1 ml-3 pl-2.5 border-l border-slate-200 flex flex-col gap-0.5">
                      {node.children.map((child) => (
                        <li key={child.folderId ?? child.folderName}>
                          <FolderRowLine name={child.folderName} counts={child.counts} typeLabel={child.folderType} small />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {unassignedTotal > 0 && (
                <li className="rounded-xl border border-dashed border-slate-300 px-3 py-2">
                  <FolderRowLine name={(unassigned as FolderPeriodResultBucketDto).folderName} counts={unassigned.counts} typeLabel={null} />
                </li>
              )}
            </ul>
          )}
        </div>

        <Disclosure title="Công việc hoàn thành" count={details.completedTasks.length} testId="report-details-tasks">
          {details.completedTasks.map((t) => (
            <li key={t.id} className="py-2 flex flex-col gap-0.5">
              <span className="text-[13.5px] font-medium text-slate-900 break-words">{t.title}</span>
              <span className="text-[12px] text-slate-500 tabular-nums">
                {t.rootFolderName !== null ? `${t.rootFolderName}${t.folderName && t.folderName !== t.rootFolderName ? ` › ${t.folderName}` : ''}` : 'Không gắn hồ sơ'}
                {' · Hoàn thành '}
                {formatDmy(t.completedAt)}
                {t.completedAtTs !== null ? ` · xác nhận ${formatCreatedAtVietnam(t.completedAtTs)}` : ''}
              </span>
              <span className="flex flex-wrap gap-1.5">
                {t.businessYear !== t.resultYear && (
                  <Badge tone="blue">{`Năm gán ${t.businessYear} · kết quả ${t.resultYear}`}</Badge>
                )}
                {t.isRecompletion && <Badge tone="blue">Hoàn thành lại</Badge>}
                {t.isLegacyRecord && <Badge tone="amber">Dữ liệu cũ · không có giờ</Badge>}
              </span>
            </li>
          ))}
        </Disclosure>
        <Disclosure title="Việc con hoàn thành" count={details.completedSubtasks.length} testId="report-details-subtasks">
          {details.completedSubtasks.map((s) => (
            <li key={s.id} className="py-2 flex flex-col gap-0.5">
              <span className="text-[13.5px] font-medium text-slate-900 break-words">{s.title}</span>
              <span className="text-[12px] text-slate-500 tabular-nums">
                {s.parentTitleSnapshot ?? 'Công việc lớn'}
                {s.rootFolderName !== null ? ` · ${s.rootFolderName}` : ''}
                {' · Hoàn thành '}
                {formatDmy(s.completedAt)}
                {s.completedAtTs !== null ? ` · xác nhận ${formatCreatedAtVietnam(s.completedAtTs)}` : ''}
              </span>
              {(s.isRecompletion || s.businessYear !== s.resultYear) && (
                <span className="flex flex-wrap gap-1.5">
                  {s.businessYear !== s.resultYear && (
                    <Badge tone="blue">{`Năm gán ${s.businessYear} · kết quả ${s.resultYear}`}</Badge>
                  )}
                  {s.isRecompletion && <Badge tone="blue">Hoàn thành lại</Badge>}
                </span>
              )}
            </li>
          ))}
        </Disclosure>
        <Disclosure title="Sự kiện trong kỳ" count={details.events.length} testId="report-details-events">
          {details.events.map((e) => (
            <EventLine key={e.id} item={e} />
          ))}
        </Disclosure>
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
  tone?: 'default' | 'danger';
  testId: string;
}) {
  return (
    <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2.5 min-w-0">
      <p className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${tone === 'danger' ? 'text-red-700' : 'text-slate-600'}`}>
        <span aria-hidden="true">{icon}</span>
        <span>{label}</span>
      </p>
      <p data-testid={testId} className={`mt-1 text-[24px] leading-none font-bold tabular-nums ${tone === 'danger' ? 'text-red-700' : 'text-slate-900'}`}>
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
    <div className="min-w-0">
      <dt className="text-slate-500">{label}</dt>
      <dd data-testid={testId} className={`mt-0.5 font-semibold tabular-nums ${value === null ? 'text-slate-500 italic font-medium' : 'text-slate-900'}`}>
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

function FolderRowLine({
  name,
  counts,
  typeLabel,
  small = false,
}: {
  name: string;
  counts: ReportPeriodCountsDto;
  typeLabel: 'recurring' | 'thematic' | null;
  small?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 min-w-0">
      <span className={`inline-flex items-center gap-1.5 min-w-0 ${small ? 'text-[12.5px]' : 'text-[13.5px] font-semibold'} text-slate-900`}>
        <FolderClosed className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
        <span className="break-words min-w-0">{name}</span>
        {typeLabel !== null && !small && (
          <span className="text-[11px] font-medium text-slate-500">
            {typeLabel === 'recurring' ? 'Thường xuyên' : 'Chuyên đề'}
          </span>
        )}
      </span>
      <span className="text-[12px] text-slate-600 tabular-nums whitespace-nowrap">
        {counts.completedTasksCount} việc · {counts.completedSubtasksCount} việc con · {counts.completedEventsCount} sự kiện
      </span>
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
