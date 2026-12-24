import { PendingSpinner } from './PendingSpinner';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Ban, Check, ChevronDown, Lock, Plus, RotateCcw } from 'lucide-react';
import { computeTaskProgress, getSubtaskCompletionDate } from '../selectors/dashboardSelectors';
import { describeCompletionTiming } from '../utils/completionTiming';
import { useCompletionDialog } from './CompletionDateDialog';
import { generateClientRequestId } from '../services/dashboardApi';
import type {
  IsoDateString,
  MutationResult,
  SubtaskStatus,
  Task,
  TaskSubtask,
} from '../types/dashboard';
import {
  formatFullDate,
  formatRelativeDueLabel,
  isValidIsoDateString,
} from '../utils/dateUtils';

interface TaskChecklistProps {
  task: Task;
  subtasks: TaskSubtask[];
  today: IsoDateString;
  /** True when the parent is done, cancelled or lives in a closed folder: subtask edits are blocked (R04, R09). */
  isLocked: boolean;
  lockMessage: string;
  inFlightIds: ReadonlySet<string>;
  onCreateSubtask: (
    taskId: string,
    input: { title: string; dueDate: IsoDateString | null; notes: string },
    clientRequestId: string,
  ) => Promise<MutationResult>;
  onUpdateSubtaskStatus: (
    subtaskId: string,
    status: SubtaskStatus,
    completedOn?: string,
  ) => Promise<MutationResult>;
  onReopenTask?: () => void;
}

export function TaskChecklist({
  task,
  subtasks,
  today,
  isLocked,
  lockMessage,
  inFlightIds,
  onCreateSubtask,
  onUpdateSubtaskStatus,
  onReopenTask,
}: TaskChecklistProps) {
  const progress = computeTaskProgress(task, subtasks);
  const activeSubtasks = subtasks
    .filter((item) => item.status !== 'cancelled')
    .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
  const cancelledSubtasks = subtasks.filter((item) => item.status === 'cancelled');

  const [showForm, setShowForm] = useState(false);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState<string>(task.dueDate ?? today);
  const [formError, setFormError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string>(generateClientRequestId());
  const isCreatingRef = useRef(false);

  const completion = useCompletionDialog();
  const trimmedTitle = title.trim();
  // F08 R17.5: the deadline is optional; only a non-empty value must be a valid date.
  const isDueDateValid = dueDate.length === 0 || isValidIsoDateString(dueDate);
  const parentDueDate = task.dueDate;

  useEffect(() => {
    if (showForm) {
      titleInputRef.current?.focus({ preventScroll: false });
    }
  }, [showForm]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isCreatingRef.current || isLocked) {
      return;
    }
    if (trimmedTitle.length === 0) {
      setFormError('Vui lòng nhập tên công việc con.');
      return;
    }
    if (!isDueDateValid) {
      setFormError('Hạn công việc con không hợp lệ.');
      return;
    }

    setFormError(null);
    isCreatingRef.current = true;
    setIsCreating(true);
    const result = await onCreateSubtask(
      task.id,
      { title: trimmedTitle, dueDate: dueDate.length === 0 ? null : dueDate, notes: '' },
      clientRequestIdRef.current,
    );
    isCreatingRef.current = false;
    setIsCreating(false);

    if (result.ok) {
      // Fresh idempotency key only after a confirmed create (a retry before that reuses the same key).
      clientRequestIdRef.current = generateClientRequestId();
      setTitle('');
      setDueDate(parentDueDate ?? today);
      titleInputRef.current?.focus();
    } else {
      setFormError(result.error);
    }
  };

  const runStatusChange = async (
    subtaskId: string,
    nextStatus: SubtaskStatus,
    completedOn?: string,
  ): Promise<boolean> => {
    setRowError(null);
    const result = await onUpdateSubtaskStatus(subtaskId, nextStatus, completedOn);
    if (!result.ok) {
      setRowError(result.error);
    }
    return result.ok;
  };

  const handleToggle = async (subtask: TaskSubtask) => {
    if (subtask.status === 'done') {
      await runStatusChange(subtask.id, 'open');
      return;
    }
    // F08 R17.2: completing asks for the actual completion date first (Hôm nay / chọn ngày).
    const choice = await completion.ask({
      title: subtask.title,
      dueDate: subtask.dueDate,
      today,
    });
    if (choice === null) {
      return;
    }
    await runStatusChange(subtask.id, 'done', choice.completedOn);
  };

  const handleConfirmCancel = async (subtask: TaskSubtask) => {
    await runStatusChange(subtask.id, 'cancelled');
    setConfirmCancelId(null);
  };

  const renderDue = (subtask: TaskSubtask) => {
    const isDone = subtask.status === 'done';
    if (isDone) {
      return null;
    }
    const info = formatRelativeDueLabel(subtask.dueDate, today, isDone);
    const toneClass =
      info.tone === 'overdue'
        ? 'text-red-600 font-semibold'
        : info.tone === 'today'
          ? 'text-[#2563EB] font-semibold'
          : 'text-slate-600 font-medium';
    return (
      <span className={`text-[12.5px] leading-[1.4] tabular-nums whitespace-nowrap shrink-0 ${toneClass}`}>
        {info.text}
      </span>
    );
  };

  // The deadline shows once: on the right for open items; done items state it via the timing text.
  const renderSubLine = (subtask: TaskSubtask) => {
    const completedOn = subtask.status === 'done' ? getSubtaskCompletionDate(subtask) : null;
    if (completedOn !== null) {
      return (
        <p className="text-[12px] leading-[1.4] text-slate-500">
          Xong {formatFullDate(completedOn)} · {describeCompletionTiming(subtask.dueDate, completedOn)}
        </p>
      );
    }
    const isAboveParent =
      parentDueDate !== null && subtask.dueDate !== null && subtask.dueDate > parentDueDate;
    return isAboveParent ? (
      <p className="text-[12px] leading-[1.4] text-amber-700 font-medium">Vượt hạn công việc lớn</p>
    ) : null;
  };

  return (
    <section aria-labelledby="task-checklist-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3
          id="task-checklist-heading"
          className="text-[14px] font-semibold leading-[1.4] text-slate-800"
        >
          Việc con
        </h3>
        {progress.activeCount > 0 && (
          <span
            data-testid="task-checklist-progress"
            className="text-[12.5px] font-medium text-slate-600 tabular-nums"
          >
            {progress.doneCount}/{progress.activeCount} · {progress.percentage}%
          </span>
        )}
      </div>

      {progress.activeCount > 0 && (
        <div
          className="h-1.5 rounded-full bg-slate-200 overflow-hidden"
          role="presentation"
        >
          <div
            className="h-full rounded-full bg-emerald-700 transition-[width] duration-[350ms]"
            style={{ width: `${progress.percentage}%` }}
          />
        </div>
      )}

      {isLocked && (
        <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2 text-[13px] leading-relaxed text-slate-700">
          <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-2">
            <p>{lockMessage}</p>
            {onReopenTask !== undefined && task.status === 'done' && (
              <button
                type="button"
                onClick={onReopenTask}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                Mở lại công việc
              </button>
            )}
          </div>
        </div>
      )}

      {rowError !== null && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
        >
          {rowError}
        </div>
      )}

      {activeSubtasks.length === 0 ? (
        <p className="text-[13.5px] leading-[1.5] text-slate-500">
          Chưa có việc con. Thêm việc con để theo dõi tiến độ từng bước.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {activeSubtasks.map((subtask) => {
            const isDone = subtask.status === 'done';
            const isUpdating = inFlightIds.has(subtask.id);
            return (
              <li key={subtask.id} className="px-2.5 py-1.5 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => void handleToggle(subtask)}
                  disabled={isLocked || isUpdating}
                  aria-busy={isUpdating}
                  aria-pressed={isDone}
                  aria-label={
                    isDone
                      ? `Mở lại việc con: ${subtask.title}`
                      : `Hoàn thành việc con: ${subtask.title}`
                  }
                  className={`w-11 h-11 -ml-1 flex items-center justify-center shrink-0 rounded-lg ${isUpdating ? 'opacity-100' : 'disabled:opacity-55'} disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-600`}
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
                <div className="flex-1 min-w-0 py-1">
                  <p
                    className={`text-[14.5px] leading-[1.45] font-medium break-words ${
                      isDone ? 'line-through text-slate-500' : 'text-slate-900'
                    }`}
                  >
                    {subtask.title}
                  </p>
                  {renderSubLine(subtask)}
                </div>
                {renderDue(subtask)}
                {!isLocked && (
                  <button
                    type="button"
                    onClick={() => setConfirmCancelId(subtask.id)}
                    disabled={isUpdating}
                    aria-label={`Hủy việc con: ${subtask.title}`}
                    className="w-11 h-11 -mr-1 flex items-center justify-center shrink-0 rounded-lg text-red-700 hover:bg-red-50 hover:text-red-800 disabled:opacity-55 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-red-700"
                  >
                    <Ban className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                </div>
                {confirmCancelId === subtask.id && !isLocked && (
                  <div
                    role="group"
                    aria-label="Xác nhận hủy việc con"
                    className="mt-1.5 mb-1 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <p className="text-[13px] leading-[1.45] text-slate-700">
                      Hủy việc con này? Việc con bị hủy không tính vào tiến độ và có thể khôi phục.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(null)}
                        className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                      >
                        Giữ lại
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConfirmCancel(subtask)}
                        disabled={isUpdating}
                        className="min-h-[44px] px-3.5 rounded-xl bg-red-700 text-[13px] font-semibold text-white hover:bg-red-800 disabled:opacity-55 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                      >
                        Hủy việc con
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {cancelledSubtasks.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={() => setShowCancelled((prev) => !prev)}
            aria-expanded={showCancelled}
            className="w-full min-h-[44px] px-3 flex items-center justify-between gap-2 text-[13px] font-semibold text-slate-600 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <span>Đã hủy ({cancelledSubtasks.length})</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${showCancelled ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {showCancelled && (
            <ul className="divide-y divide-slate-200 border-t border-slate-200">
              {cancelledSubtasks.map((subtask) => {
                const isUpdating = inFlightIds.has(subtask.id);
                return (
                  <li key={subtask.id} className="flex items-center gap-2 px-3 py-2 min-w-0">
                    <p className="flex-1 min-w-0 text-[13.5px] text-slate-500 line-through break-words">
                      {subtask.title}
                    </p>
                    <button
                      type="button"
                      onClick={() => void runStatusChange(subtask.id, 'open')}
                      disabled={isLocked || isUpdating}
                      className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Khôi phục</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {!isLocked && !showForm && (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-slate-50 text-[14px] font-semibold text-slate-700 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Thêm việc con</span>
        </button>
      )}

      {!isLocked && showForm && (
        <form
          onSubmit={handleCreate}
          noValidate
          aria-label="Thêm việc con"
          className="rounded-xl border border-dashed border-slate-300 bg-white p-3 space-y-2.5"
        >
          {formError !== null && (
            <div
              role="alert"
              className="px-3 py-2 rounded-lg bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
            >
              {formError}
            </div>
          )}
          <label className="block">
            <span className="text-[13px] font-medium text-slate-700">Tên việc con</span>
            <input
              ref={titleInputRef}
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={300}
              disabled={isCreating}
              placeholder="Ví dụ: Gửi bản dự thảo"
              className="mt-1 w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-[16px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
            />
          </label>
          <label className="block">
            <span className="text-[13px] font-medium text-slate-700">
              Hạn <span className="text-slate-500 font-normal">(không bắt buộc)</span>
            </span>
            <input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              disabled={isCreating}
              aria-invalid={!isDueDateValid}
              className="pcc-native-dt-input mt-1 w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-[16px] tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
            />
          </label>
          {dueDate.length > 0 && (
            <button
              type="button"
              onClick={() => setDueDate('')}
              disabled={isCreating}
              className="min-h-[44px] px-3 -mt-1 rounded-lg text-[13px] font-medium text-slate-600 hover:bg-slate-50 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              Bỏ hạn
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setFormError(null);
              }}
              disabled={isCreating}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[14px] font-semibold text-slate-700 disabled:opacity-50 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isCreating}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-200 disabled:text-slate-600 disabled:cursor-not-allowed text-[14px] font-semibold text-white pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{isCreating ? 'Đang thêm...' : 'Thêm'}</span>
            </button>
          </div>
        </form>
      )}
      {completion.dialog}
    </section>
  );
}
