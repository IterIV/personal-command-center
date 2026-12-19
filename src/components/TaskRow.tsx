import { Check } from 'lucide-react';
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
} from '../selectors/dashboardSelectors';
import type {
  IsoDateString,
  Task,
  TaskPriority,
  TaskStatus,
} from '../types/dashboard';
import { formatRelativeDueLabel } from '../utils/dateUtils';

interface TaskRowProps {
  task: Task;
  folderLabel: string;
  today: IsoDateString;
  isToggling?: boolean;
  onToggleComplete: (taskId: string) => void;
  onSelectTask: (taskId: string, triggerElement: HTMLButtonElement) => void;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  urgent: 'text-red-600 font-semibold',
  high: 'text-amber-700 font-semibold',
  normal: 'text-slate-600 font-medium',
  low: 'text-slate-500',
};

const STATUS_TEXT_CLASS: Record<TaskStatus, string> = {
  not_started: 'text-slate-600',
  in_progress: 'text-[#2563EB] font-medium',
  done: 'text-emerald-700 font-medium',
};

export function TaskRow({
  task,
  folderLabel,
  today,
  isToggling = false,
  onToggleComplete,
  onSelectTask,
}: TaskRowProps) {
  const isDone = task.status === 'done';
  const dueInfo = formatRelativeDueLabel(task.dueDate, today, isDone);

  const dueDateColorClass = isDone
    ? 'text-slate-500'
    : dueInfo.tone === 'none'
      ? 'text-slate-500 font-normal'
      : dueInfo.tone === 'overdue'
        ? 'text-red-600 font-semibold'
        : dueInfo.tone === 'today'
          ? 'text-[#2563EB] font-semibold'
          : dueInfo.tone === 'tomorrow' && task.priority === 'urgent'
            ? 'text-red-600 font-semibold'
            : dueInfo.tone === 'tomorrow' && task.priority === 'high'
              ? 'text-amber-700 font-semibold'
              : 'text-slate-600 font-medium';

  return (
    <li className="min-h-[56px] py-2 flex items-center gap-1.5 transition-colors hover:bg-slate-50/70 -mx-2 px-2 rounded-lg">
      <button
        type="button"
        onClick={() => onToggleComplete(task.id)}
        disabled={isToggling}
        aria-busy={isToggling}
        aria-label={
          isDone
            ? `Đánh dấu chưa hoàn thành: ${task.title}`
            : `Đánh dấu hoàn thành: ${task.title}`
        }
        aria-pressed={isDone}
        className="w-11 h-11 -ml-2 flex items-center justify-center shrink-0 rounded-lg disabled:opacity-55 disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-600"
      >
        <span
          className={`w-[19px] h-[19px] rounded-[5px] border flex items-center justify-center transition-colors ${
            isDone
              ? 'bg-emerald-700 border-emerald-700 text-white'
              : dueInfo.tone === 'overdue'
                ? 'border-red-500 bg-white'
                : 'border-slate-400 bg-white'
          }`}
        >
          {isDone && <Check className="w-3.5 h-3.5 stroke-[2.75]" aria-hidden="true" />}
        </span>
      </button>

      <button
        type="button"
        onClick={(event) => onSelectTask(task.id, event.currentTarget)}
        aria-label={`Xem chi tiết công việc: ${task.title}`}
        className="flex-1 min-w-0 min-h-[44px] flex items-center justify-between gap-2 text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
      >
        <div className="flex-1 min-w-0 py-0.5">
          <p
            className={`text-[14.5px] leading-[1.45] font-medium truncate ${
              isDone ? 'line-through text-slate-500' : 'text-slate-900'
            }`}
          >
            {task.title}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-[1.4] text-slate-600 min-w-0">
            <span className="truncate">{folderLabel}</span>
            <span className="text-slate-400 shrink-0" aria-hidden="true">
              ·
            </span>
            <span className={`whitespace-nowrap shrink-0 ${STATUS_TEXT_CLASS[task.status]}`}>
              {STATUS_LABEL[task.status]}
            </span>
          </div>
        </div>

        <div className="shrink-0 pl-2 text-right flex flex-col items-end justify-center gap-0.5">
          <span
            className={`text-[13px] leading-[1.4] tabular-nums whitespace-nowrap ${dueDateColorClass}`}
          >
            {dueInfo.text}
          </span>
          <span
            className={`text-[12px] leading-[1.4] whitespace-nowrap ${
              isDone ? 'text-slate-500' : PRIORITY_TEXT_CLASS[task.priority]
            }`}
          >
            {PRIORITY_LABEL[task.priority]}
          </span>
        </div>
      </button>
    </li>
  );
}
