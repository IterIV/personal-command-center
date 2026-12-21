import { ArrowUpDown, X } from 'lucide-react';
import { KPI_FILTER_LABEL } from '../selectors/dashboardSelectors';
import type {
  IsoDateString,
  KpiFilterKey,
  SubtaskStatus,
  Task,
  TaskDisplayUnit,
  TaskFilterTab,
  TaskSortOption,
  TaskSubtask,
} from '../types/dashboard';
import { TaskFilters } from './TaskFilters';
import { SubtaskRow, TaskRow } from './TaskRow';

interface TaskPanelProps {
  units: TaskDisplayUnit[];
  subtasksByTaskId: Map<string, TaskSubtask[]>;
  totalTaskCount?: number;
  folderLabelMap: Record<string, string>;
  today: IsoDateString;
  activeTab: TaskFilterTab;
  activeKpiFilter: KpiFilterKey | null;
  sortBy: TaskSortOption;
  togglingTaskIds?: ReadonlySet<string>;
  subtaskInFlightIds?: ReadonlySet<string>;
  onSelectTab: (tab: TaskFilterTab) => void;
  onClearKpiFilter: () => void;
  onChangeSort: (sort: TaskSortOption) => void;
  onToggleTaskComplete: (taskId: string) => void;
  onToggleSubtask: (subtaskId: string, nextStatus: SubtaskStatus) => void;
  onSelectTask: (taskId: string, triggerElement: HTMLButtonElement) => void;
}

export function TaskPanel({
  units,
  subtasksByTaskId,
  totalTaskCount,
  folderLabelMap,
  today,
  activeTab,
  activeKpiFilter,
  sortBy,
  togglingTaskIds,
  subtaskInFlightIds,
  onSelectTab,
  onClearKpiFilter,
  onChangeSort,
  onToggleTaskComplete,
  onToggleSubtask,
  onSelectTask,
}: TaskPanelProps) {
  const handleToggleSort = () => {
    onChangeSort(sortBy === 'priority' ? 'dueDate' : 'priority');
  };

  // R16: these lists hide completed units, so an empty list means "nothing left".
  const hidesCompleted =
    activeKpiFilter !== null
      ? activeKpiFilter !== 'completed_week'
      : activeTab === 'today' || activeTab === 'upcoming' || activeTab === 'priority';

  return (
    <section
      aria-label="Danh sách công việc"
      className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 flex flex-col min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">
            Công việc
          </h2>
          <span className="text-[12.5px] font-medium text-slate-400 tabular-nums">
            {units.length} mục
          </span>
        </div>

        <button
          type="button"
          onClick={handleToggleSort}
          aria-label={`Đổi thứ tự sắp xếp, hiện tại theo ${
            sortBy === 'priority' ? 'Ưu tiên' : 'Thời hạn'
          }`}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 -mr-2 rounded-xl text-[13px] font-medium text-slate-600 hover:bg-slate-50 active:bg-slate-100 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
          <span>{sortBy === 'priority' ? 'Ưu tiên' : 'Thời hạn'}</span>
        </button>
      </div>

      <div className="mt-2.5">
        <TaskFilters
          activeTab={activeTab}
          hasKpiOverride={activeKpiFilter !== null}
          onSelectTab={onSelectTab}
        />
      </div>

      {activeKpiFilter !== null && (
        <div className="mt-2.5 px-3 py-2 rounded-xl bg-blue-50/70 border border-blue-200/70 flex items-center justify-between gap-2">
          <p className="text-[12.5px] text-slate-700 truncate">
            Đang lọc theo chỉ số:{' '}
            <span className="font-semibold text-[#2563EB]">
              {KPI_FILTER_LABEL[activeKpiFilter]}
            </span>
          </p>
          <button
            type="button"
            onClick={onClearKpiFilter}
            className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] -my-2 -mr-1.5 px-2.5 rounded-lg text-[12px] font-semibold text-[#2563EB] hover:bg-blue-100/70 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bỏ lọc</span>
          </button>
        </div>
      )}

      {units.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-[14px] font-medium text-slate-600">
            {totalTaskCount === 0
              ? 'Chưa có công việc nào.'
              : hidesCompleted
                ? 'Không còn việc đến hạn.'
                : 'Không có công việc phù hợp với bộ lọc hiện tại.'}
          </p>
          <p className="mt-1 text-[12.5px] text-slate-400">
            {totalTaskCount === 0
              ? 'Nhấn Tạo mới ở góc trên để thêm công việc đầu tiên.'
              : hidesCompleted
                ? 'Mục đã hoàn thành được ẩn ở danh sách này; xem ở tab Tất cả.'
                : 'Chọn tab khác hoặc bỏ lọc chỉ số để xem toàn bộ danh sách.'}
          </p>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {units.map((unit) => {
            const task = unit.task;
            const folderLabel =
              task.folderId !== null
                ? (folderLabelMap[task.folderId] ?? 'Công việc độc lập')
                : 'Công việc độc lập';
            if (unit.kind === 'subtask' && unit.subtask !== undefined) {
              return (
                <SubtaskRow
                  key={unit.unitKey}
                  unit={unit}
                  today={today}
                  isUpdating={subtaskInFlightIds?.has(unit.subtask.id) ?? false}
                  onToggleSubtask={onToggleSubtask}
                  onSelectTask={onSelectTask}
                />
              );
            }
            return (
              <TaskRow
                key={unit.unitKey}
                task={task}
                folderLabel={folderLabel}
                today={today}
                subtasks={subtasksByTaskId.get(task.id) ?? []}
                isToggling={togglingTaskIds?.has(task.id) ?? false}
                onToggleComplete={onToggleTaskComplete}
                onSelectTask={onSelectTask}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}
