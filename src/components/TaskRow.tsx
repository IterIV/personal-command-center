import { PendingSpinner } from './PendingSpinner';
import { Check } from 'lucide-react';
import {
  computeTaskProgress,
  PRIORITY_LABEL,
  STATUS_LABEL,
} from '../selectors/dashboardSelectors';
import type {
  IsoDateString,
  SubtaskStatus,
  Task,
  TaskDisplayUnit,
  TaskPriority,
  TaskStatus,
  TaskSubtask,
} from '../types/dashboard';
import { formatRelativeDueLabel, formatShortDayMonth } from '../utils/dateUtils';

interface TaskRowProps {
  task: Task;
  folderLabel: string;
  today: IsoDateString;
  subtasks?: TaskSubtask[];
  isToggling?: boolean;
  /** `folder`: inside the folder drawer — no folder name, no strike-through, due and done dates labelled. */
  variant?: 'folder';
  onToggleComplete: (taskId: string) => void;
  onSelectTask: (taskId: string, triggerElement: HTMLButtonElement) => void;
}

interface SubtaskRowProps {
  unit: TaskDisplayUnit;
  today: IsoDateString;
  isUpdating: boolean;
  onToggleSubtask: (subtaskId: string, nextStatus: SubtaskStatus) => void;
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
  cancelled: 'text-slate-500 font-medium',
};

type DueTone = ReturnType<typeof formatRelativeDueLabel>['tone'];

function getDueDateColorClass(tone: DueTone, priority: TaskPriority, isDone: boolean): string {
  if (isDone) return 'text-slate-500';
  if (tone === 'none') return 'text-slate-500 font-normal';
  if (tone === 'overdue') return 'text-red-600 font-semibold';
  if (tone === 'today') return 'text-[#2563EB] font-semibold';
  if (tone === 'tomorrow' && priority === 'urgent') return 'text-red-600 font-semibold';
  if (tone === 'tomorrow' && priority === 'high') return 'text-amber-700 font-semibold';
  return 'text-slate-600 font-medium';
}

export function TaskRow({
  task,
  folderLabel,
  today,
  subtasks = [],
  isToggling = false,
  variant,
  onToggleComplete,
  onSelectTask,
}: TaskRowProps) {
  const isDone = task.status === 'done';
  const dueInfo = formatRelativeDueLabel(task.dueDate, today, isDone);
  const progress = computeTaskProgress(task, subtasks);
  const hasSubtaskProgress = progress.activeCount > 0;
  // R08: a parent with open checklist items is completed through its detail drawer, never by a quick tick.
  const mustOpenToComplete = !isDone && progress.hasOpenSubtasks;

  const dueDateColorClass = getDueDateColorClass(dueInfo.tone, task.priority, isDone);
  const inFolder = variant === 'folder';
  const doneOn = inFolder && isDone ? task.completedAt : null;
  const dueText = !inFolder
    ? dueInfo.text
    : dueInfo.tone === 'default'
      ? `Hạn ${dueInfo.text}`
      : dueInfo.tone === 'today' || dueInfo.tone === 'tomorrow'
        ? `Hạn ${dueInfo.text.toLowerCase()}`
        : dueInfo.text;

  return (
    <li className="min-h-[56px] py-2 flex items-center gap-1.5 transition-colors hover:bg-slate-50/70 -mx-2 px-2 rounded-lg">
      <button
        type="button"
        onClick={(event) =>
          mustOpenToComplete
            ? onSelectTask(task.id, event.currentTarget)
            : onToggleComplete(task.id)
        }
        disabled={isToggling}
        aria-busy={isToggling}
        aria-label={
          mustOpenToComplete
            ? `Mở công việc để xác nhận việc con: ${task.title}`
            : isDone
              ? `Đánh dấu chưa hoàn thành: ${task.title}`
              : `Đánh dấu hoàn thành: ${task.title}`
        }
        aria-pressed={isDone}
        className={`w-11 h-11 -ml-2 flex items-center justify-center shrink-0 rounded-lg ${isToggling ? 'opacity-100' : 'disabled:opacity-55'} disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-600`}
      >
        {isToggling ? (
          <PendingSpinner />
        ) : (
        <span
          className={`w-[19px] h-[19px] rounded-[5px] border flex items-center justify-center transition-colors ${
            isDone
              ? 'bg-emerald-700 border-emerald-700 text-white'
              : mustOpenToComplete
                ? 'border-slate-300 bg-slate-100'
                : dueInfo.tone === 'overdue'
                  ? 'border-red-500 bg-white'
                  : 'border-slate-400 bg-white'
          }`}
        >
          {isDone && <Check className="w-3.5 h-3.5 stroke-[2.75]" aria-hidden="true" />}
        </span>
        )}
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
              isDone && !inFolder ? 'line-through text-slate-500' : 'text-slate-900'
            }`}
          >
            {task.title}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-[1.4] text-slate-600 min-w-0">
            {!inFolder && (
              <>
                <span className="truncate">{folderLabel}</span>
                <span className="text-slate-400 shrink-0" aria-hidden="true">
                  ·
                </span>
              </>
            )}
            <span className={`whitespace-nowrap shrink-0 ${STATUS_TEXT_CLASS[task.status]}`}>
              {STATUS_LABEL[task.status]}
            </span>
          </div>
          {hasSubtaskProgress && (
            <div className="mt-1.5 flex items-center gap-2 min-w-0">
              <span className="text-[12px] leading-[1.4] font-medium text-slate-600 tabular-nums whitespace-nowrap">
                {progress.doneCount}/{progress.activeCount} việc con · {progress.percentage}%
              </span>
              <span
                className="h-1.5 flex-1 min-w-[48px] max-w-[160px] rounded-full bg-slate-200 overflow-hidden"
                aria-hidden="true"
              >
                <span
                  className="block h-full rounded-full bg-emerald-700 transition-[width] duration-[350ms]"
                  style={{ width: `${progress.percentage}%` }}
                />
              </span>
            </div>
          )}
        </div>

        <div className="shrink-0 pl-2 text-right flex flex-col items-end justify-center gap-0.5">
          {doneOn !== null && (
            <span className="text-[13px] leading-[1.4] font-medium tabular-nums whitespace-nowrap text-emerald-700">
              Xong {formatShortDayMonth(doneOn)}
            </span>
          )}
          <span
            className={`text-[13px] leading-[1.4] tabular-nums whitespace-nowrap ${dueDateColorClass}`}
          >
            {dueText}
          </span>
          {!(inFolder && isDone) && (
            <span
              className={`text-[12px] leading-[1.4] whitespace-nowrap ${
                isDone ? 'text-slate-500' : PRIORITY_TEXT_CLASS[task.priority]
              }`}
            >
              {PRIORITY_LABEL[task.priority]}
            </span>
          )}
        </div>
      </button>
    </li>
  );
}

export function SubtaskRow({
  unit,
  today,
  isUpdating,
  onToggleSubtask,
  onSelectTask,
}: SubtaskRowProps) {
  const subtask = unit.subtask;
  if (subtask === undefined) {
    return null;
  }
  const isDone = subtask.status === 'done';
  const dueInfo = formatRelativeDueLabel(subtask.dueDate, today, isDone);
  const dueDateColorClass = getDueDateColorClass(dueInfo.tone, unit.task.priority, isDone);

  return (
    <li
      data-testid="subtask-unit-row"
      className="min-h-[56px] py-2 flex items-center gap-1.5 transition-colors hover:bg-slate-50/70 -mx-2 px-2 rounded-lg"
    >
      <button
        type="button"
        onClick={() => onToggleSubtask(subtask.id, isDone ? 'open' : 'done')}
        disabled={isUpdating}
        aria-busy={isUpdating}
        aria-label={
          isDone ? `Mở lại việc con: ${subtask.title}` : `Hoàn thành việc con: ${subtask.title}`
        }
        aria-pressed={isDone}
        className={`w-11 h-11 -ml-2 flex items-center justify-center shrink-0 rounded-lg ${isUpdating ? 'opacity-100' : 'disabled:opacity-55'} disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-600`}
      >
        {isUpdating ? (
          <PendingSpinner />
        ) : (
        <span
          className={`w-[19px] h-[19px] rounded-[5px] border flex items-center justify-center transition-colors ${
            isDone ? 'bg-emerald-700 border-emerald-700 text-white' : 'border-slate-400 bg-white'
          }`}
        >
          {isDone && <Check className="w-3.5 h-3.5 stroke-[2.75]" aria-hidden="true" />}
        </span>
        )}
      </button>

      <button
        type="button"
        onClick={(event) => onSelectTask(unit.task.id, event.currentTarget)}
        aria-label={`Mở công việc cha của việc con: ${subtask.title}`}
        className="flex-1 min-w-0 min-h-[44px] flex items-center justify-between gap-2 text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
      >
        <div className="flex-1 min-w-0 py-0.5">
          <p
            className={`text-[14.5px] leading-[1.45] font-medium truncate ${
              isDone ? 'line-through text-slate-500' : 'text-slate-900'
            }`}
          >
            {subtask.title}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-[1.4] text-slate-600 min-w-0">
            <span className="truncate">Việc con · {unit.task.title}</span>
          </div>
        </div>

        <div className="shrink-0 pl-2 text-right flex flex-col items-end justify-center gap-0.5">
          <span
            className={`text-[13px] leading-[1.4] tabular-nums whitespace-nowrap ${dueDateColorClass}`}
          >
            {dueInfo.text}
          </span>
        </div>
      </button>
    </li>
  );
}
