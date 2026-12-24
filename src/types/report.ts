/**
 * Periodic report contract (F07.4 — FINAL v1.1 §3.5.2 & §5.3).
 * Single source of truth shared (type-only) by the Express API and the React UI.
 */
import type {
  EventStatus,
  FolderType,
  IsoDateString,
  TaskPriority,
} from './dashboard';

export type ReportPeriodType = 'week' | 'month' | 'year' | 'custom';
export type ReportFolderTypeFilter = 'all' | 'recurring' | 'thematic';

/** Normalised, validated query (all optional values resolved by the server). */
export interface ReportQueryParams {
  periodType: ReportPeriodType;
  from?: IsoDateString;
  to?: IsoDateString;
  businessYear?: number;
  yearMode?: 'business' | 'calendar';
  folderId?: string;
  folderType?: ReportFolderTypeFilter;
  includeCompletedFolders?: boolean;
}

export type ReportPeriodDto =
  | {
      filterKind: 'date_range';
      periodType: ReportPeriodType;
      yearMode: 'calendar' | null;
      businessYear: null;
      fromDate: IsoDateString;
      toDate: IsoDateString;
      isPastPeriod: boolean;
      label: string;
    }
  | {
      filterKind: 'business_year';
      periodType: 'year';
      yearMode: 'business';
      businessYear: number;
      fromDate: null;
      toDate: null;
      isPastPeriod: boolean;
      label: string;
    };

export interface ReportHistoryCoverageDto {
  historyStartAt: string;
  historyStartDate: IsoDateString;
  includesLegacyBaseline: boolean;
  legacyNotice: string | null;
}

export interface ReportPeriodCountsDto {
  completedTasksCount: number;
  completedSubtasksCount: number;
  completedEventsCount: number;
}

export interface ReportPeriodSummaryDto extends ReportPeriodCountsDto {
  scheduledEventsInPeriodCount: number | null;
  cancelledEventsInPeriodCount: number | null;
  lateConfirmedEventsCount: number | null;
}

export interface FolderPeriodResultBucketDto {
  folderId: string | null;
  folderName: string;
  folderType: FolderType | null;
  counts: ReportPeriodCountsDto;
}

export interface FolderPeriodResultNodeDto extends FolderPeriodResultBucketDto {
  /** Direct + children, each item counted once by ID. */
  totalCounts: ReportPeriodCountsDto;
  children: FolderPeriodResultBucketDto[];
}

export interface ReportCompletedTaskDto {
  id: string;
  title: string;
  folderName: string | null;
  rootFolderName: string | null;
  /** Assigned business year (preserved; never reclassified). */
  businessYear: number;
  /** F08 R17.7: business year of the ACTUAL completion date. */
  resultYear: number;
  /** Actual completion calendar date (Asia/Ho_Chi_Minh, F08 R17). */
  completedAt: IsoDateString;
  /** Exact completion instant, null for legacy DATE-only records (R05). */
  completedAtTs: string | null;
  isRecompletion: boolean;
  isLegacyRecord: boolean;
}

export interface ReportCompletedSubtaskDto {
  id: string;
  taskId: string;
  title: string;
  parentTitleSnapshot: string | null;
  folderName: string | null;
  rootFolderName: string | null;
  businessYear: number;
  resultYear: number;
  completedAt: IsoDateString;
  completedAtTs: string | null;
  isRecompletion: boolean;
}

/** F08 R17.8: result whose actual completion date precedes the period but was confirmed inside it. */
export interface ReportLateConfirmedResultDto {
  kind: 'task' | 'subtask';
  id: string;
  title: string;
  folderName: string | null;
  rootFolderName: string | null;
  businessYear: number;
  resultYear: number;
  /** Actual completion date (before the period start). */
  completedAt: IsoDateString;
  /** Server confirmation instant (inside the period). */
  confirmedAt: string;
}

export interface ReportEventItemDto {
  id: string;
  title: string;
  eventDate: IsoDateString;
  status: EventStatus;
  /** Confirmation instant of `completed`, null when unknown (legacy) or not completed. */
  confirmedAt: string | null;
  folderName: string | null;
  rootFolderName: string | null;
  businessYear: number;
  isLegacyRecord: boolean;
}

export interface ReportActiveTaskDto {
  id: string;
  title: string;
  folderName: string | null;
  dueDate: IsoDateString | null;
  priority: TaskPriority;
}

export interface ReportOverdueLeafDto {
  unitKey: string;
  kind: 'task' | 'subtask';
  taskId: string;
  title: string;
  parentTitle: string | null;
  folderName: string | null;
  dueDate: IsoDateString;
  isParentOverdueSafeguard: boolean;
}

export interface FolderCurrentProgressNodeDto {
  folderId: string;
  folderName: string;
  folderType: FolderType;
  businessYear: number | null;
  status: 'active' | 'completed';
  completedCount: number;
  totalCount: number;
  overdueCount: number;
  percentage: number;
  completedSubtaskCount: number;
  activeSubtaskCount: number;
  completedEventCount: number;
  activeEventCount: number;
  children: FolderCurrentProgressNodeDto[];
}

export interface PeriodicReportDto {
  period: ReportPeriodDto;
  asOfDate: IsoDateString;
  reportAsOfTs: string;
  cutoffAt: string;
  historyCoverage: ReportHistoryCoverageDto;
  periodResults: {
    summary: ReportPeriodSummaryDto;
    byFolder: FolderPeriodResultNodeDto[];
    unassigned: FolderPeriodResultBucketDto;
    details: {
      completedTasks: ReportCompletedTaskDto[];
      completedSubtasks: ReportCompletedSubtaskDto[];
      events: ReportEventItemDto[];
      lateConfirmedEvents: ReportEventItemDto[];
      lateConfirmedResults: ReportLateConfirmedResultDto[];
    };
  };
  activeWorkSnapshot: {
    asOfDate: IsoDateString;
    inProgressTasksCount: number;
    openOverdueLeafCount: number;
    inProgressTasks: ReportActiveTaskDto[];
    overdueLeafItems: ReportOverdueLeafDto[];
  };
  currentFolderProgress: {
    asOfDate: IsoDateString;
    nodes: FolderCurrentProgressNodeDto[];
  };
}

export const REPORT_LEGACY_NOTICE =
  'Dữ liệu trước ngày bắt đầu nhật ký là ảnh chụp thông tin còn lưu tại thời điểm nâng cấp; lịch sử trạng thái, phân loại và giờ hoàn thành có thể chưa đầy đủ.';
