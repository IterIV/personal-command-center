import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight } from 'lucide-react';
import { FOLDER_TYPE_LABEL } from '../selectors/dashboardSelectors';
import type { FolderProgress } from '../types/dashboard';
import { formatShortDayMonth } from '../utils/dateUtils';

interface FolderProgressItemProps {
  item: FolderProgress;
  isChild?: boolean;
  onSelectFolder: (folderId: string, triggerElement: HTMLButtonElement) => void;
}

export function FolderProgressItem({
  item,
  isChild = false,
  onSelectFolder,
}: FolderProgressItemProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const {
    folder,
    completedCount,
    totalCount,
    percentage,
    completedEventCount,
    activeEventCount,
    completedSubtaskCount,
    activeSubtaskCount,
    children,
  } = item;
  const hasChildren = children.length > 0;
  const isComplete =
    folder.status === 'completed' ||
    (totalCount > 0 && completedCount === totalCount);

  const typeBadgeText =
    folder.folderType === 'recurring'
      ? FOLDER_TYPE_LABEL.recurring
      : folder.businessYear !== null
        ? `${FOLDER_TYPE_LABEL.thematic} · ${folder.businessYear}`
        : `${FOLDER_TYPE_LABEL.thematic} · Liên năm`;

  return (
    <div className={isChild ? 'pt-2' : ''}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={(event) => onSelectFolder(folder.id, event.currentTarget)}
          aria-label={`Mở chi tiết hồ sơ: ${folder.name}`}
          className="group flex-1 min-w-0 min-h-[44px] -my-2 py-2 flex items-center justify-between gap-2 text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <span className="min-w-0 flex-1">
            <span
              className={`block truncate group-hover:text-[#2563EB] transition-colors ${
                isChild
                  ? 'text-[12.5px] font-medium text-slate-700'
                  : 'text-[13.5px] font-semibold text-slate-900'
              }`}
            >
              {folder.name}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold leading-tight border ${
                  folder.folderType === 'thematic'
                    ? 'bg-blue-50/80 text-[#2563EB] border-blue-200/80'
                    : 'bg-slate-50 text-slate-600 border-slate-200/90'
                }`}
              >
                {typeBadgeText}
              </span>
              {folder.status === 'completed' && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold leading-tight bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Đã kết thúc</span>
                </span>
              )}
            </span>
          </span>
          {folder.dueDate !== null && (
            <span className="text-[11.5px] text-slate-400 tabular-nums whitespace-nowrap shrink-0">
              Hạn {formatShortDayMonth(folder.dueDate)}
            </span>
          )}
        </button>

        {hasChildren && (
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            aria-label={
              isExpanded
                ? `Thu gọn hồ sơ con của ${folder.name}`
                : `Xem ${children.length} hồ sơ con của ${folder.name}`
            }
            className="inline-flex items-center gap-0.5 min-h-[44px] -my-2 px-1.5 -mr-1.5 rounded-lg text-[11.5px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <span className="tabular-nums">{children.length} con</span>
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <div
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Tiến độ ${folder.name}: ${percentage}%`}
        className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden"
      >
        <div
          className={`h-full rounded-full pcc-progress-bar ${
            isComplete ? 'bg-emerald-600' : 'bg-[#2563EB]'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] tabular-nums">
        <span className="text-slate-500 truncate">
          {completedCount}/{totalCount} công việc
          {activeSubtaskCount > 0 && (
            <span className="text-slate-400">
              {' '}
              · {completedSubtaskCount}/{activeSubtaskCount} việc con
            </span>
          )}
          {activeEventCount > 0 && (
            <span className="text-slate-400">
              {' '}
              · {completedEventCount}/{activeEventCount} sự kiện
            </span>
          )}
        </span>
        <span
          className={`font-semibold shrink-0 ${
            isComplete ? 'text-emerald-700' : 'text-slate-700'
          }`}
        >
          {percentage}%
        </span>
      </div>

      {hasChildren && isExpanded && (
        <div className="mt-2.5 pl-3 border-l border-slate-200 space-y-2">
          {children.map((child) => (
            <FolderProgressItem
              key={child.folder.id}
              item={child}
              isChild
              onSelectFolder={onSelectFolder}
            />
          ))}
        </div>
      )}
    </div>
  );
}
