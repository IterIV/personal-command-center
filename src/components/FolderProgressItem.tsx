import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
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
  const { folder, completedCount, totalCount, percentage, children } = item;
  const hasChildren = children.length > 0;
  const isComplete = totalCount > 0 && completedCount === totalCount;

  return (
    <div className={isChild ? 'pt-2' : ''}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={(event) => onSelectFolder(folder.id, event.currentTarget)}
          aria-label={`Mở chi tiết hồ sơ: ${folder.name}`}
          className="group flex-1 min-w-0 min-h-[44px] -my-2 py-2 flex items-center justify-between gap-2 text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <span
            className={`truncate group-hover:text-[#2563EB] transition-colors ${
              isChild
                ? 'text-[12.5px] font-medium text-slate-700'
                : 'text-[13.5px] font-semibold text-slate-900'
            }`}
          >
            {folder.name}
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
          className={`h-full rounded-full transition-all duration-200 ${
            isComplete ? 'bg-emerald-600' : 'bg-[#2563EB]'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] tabular-nums">
        <span className="text-slate-500">
          {completedCount}/{totalCount} hoàn thành
        </span>
        <span
          className={`font-semibold ${
            isComplete ? 'text-emerald-600' : 'text-slate-700'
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
