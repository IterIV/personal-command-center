import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationEvent, FormEvent } from 'react';
import {
  Calendar,
  CheckCircle2,
  FolderClosed,
  Lock,
  MapPin,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import { EVENT_STATUS_LABEL } from '../selectors/dashboardSelectors';
import type {
  CalendarEvent,
  EventStatus,
  FolderSelectOption,
  MutationResult,
  UpdateEventInput,
} from '../types/dashboard';
import {
  formatCreatedAtVietnam,
  formatDurationVietnamese,
  getCalendarTileParts,
  isEndTimeAfterStartTime,
  isValidIsoDateString,
  isValidTime24h,
} from '../utils/dateUtils';
import {
  useAnimatedPresence,
  type PresenceState,
} from '../utils/useAnimatedPresence';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { EventDateTimeInputCard } from './EventDateTimeInputCard';
import { TaskFolderField } from './TaskFormFields';

interface EventDetailDrawerProps {
  eventItem: CalendarEvent;
  folderOptions: FolderSelectOption[];
  folderLabelMap: Record<string, string>;
  validFolderIds: Set<string>;
  presenceState?: PresenceState;
  onPanelAnimationEnd?: (event: AnimationEvent<HTMLElement>) => void;
  onClose: () => void;
  onSave: (eventId: string, input: UpdateEventInput) => Promise<MutationResult>;
}

type PendingDiscardAction = { type: 'close' } | { type: 'cancel_edit' };

const EVENT_STATUS_BADGE_STYLE: Record<EventStatus, string> = {
  scheduled: 'bg-blue-50 text-[#2563EB] border-blue-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function EventDetailDrawer({
  eventItem,
  folderOptions,
  folderLabelMap,
  validFolderIds,
  presenceState = 'OPEN',
  onPanelAnimationEnd,
  onClose,
  onSave,
}: EventDetailDrawerProps) {
  useBodyScrollLock(true);
  const isExiting = presenceState === 'EXITING';

  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(eventItem.title);
  const [date, setDate] = useState<string>(eventItem.date);
  const [isAllDay, setIsAllDay] = useState<boolean>(eventItem.isAllDay);
  const [startTime, setStartTime] = useState<string>(
    eventItem.startTime ?? '08:00',
  );
  const [endTime, setEndTime] = useState<string>(eventItem.endTime ?? '09:00');
  const [folderId, setFolderId] = useState<string>(eventItem.folderId ?? '');
  const [location, setLocation] = useState<string>(eventItem.location);
  const [notes, setNotes] = useState<string>(eventItem.notes);

  const [titleTouched, setTitleTouched] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [timeTouched, setTimeTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] =
    useState<PendingDiscardAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastPendingActionRef = useRef<PendingDiscardAction | null>(null);
  const confirmExitReasonRef = useRef<'continue' | 'discard'>('continue');
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const continueEditButtonRef = useRef<HTMLButtonElement | null>(null);

  if (pendingAction !== null) {
    lastPendingActionRef.current = pendingAction;
  }

  const handleConfirmDialogExited = useCallback(() => {
    lastPendingActionRef.current = null;
    if (confirmExitReasonRef.current === 'continue' && !isExiting) {
      window.requestAnimationFrame(() => {
        titleInputRef.current?.focus();
      });
    }
  }, [isExiting]);

  const confirmPresence = useAnimatedPresence({
    isOpen: pendingAction !== null && !isExiting,
    enterDurationMs: 180,
    exitDurationMs: 150,
    enterAnimationName: 'pcc-dialog-enter',
    exitAnimationName: 'pcc-dialog-exit',
    onExited: handleConfirmDialogExited,
  });

  const activePendingAction = pendingAction ?? lastPendingActionRef.current;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const isCompleted = eventItem.status === 'completed';
  const trimmedTitle = title.trim();
  const normalizedFolderId = folderId === '' ? null : folderId;
  const normalizedLocation = location.trim();
  const normalizedNotes = notes.trim();
  const resolvedStartTime = isAllDay ? null : startTime;
  const resolvedEndTime = isAllDay ? null : endTime;

  const isTitleValid = trimmedTitle.length > 0;
  const isDateValid = isCompleted || isValidIsoDateString(date);
  const isTimeFormatValid =
    isCompleted ||
    isAllDay ||
    (isValidTime24h(startTime) && isValidTime24h(endTime));
  const isTimeRangeValid =
    isCompleted ||
    isAllDay ||
    (isTimeFormatValid && isEndTimeAfterStartTime(startTime, endTime));
  const isFolderValid =
    normalizedFolderId === null || validFolderIds.has(normalizedFolderId);
  const isFormValid =
    isTitleValid && isDateValid && isTimeRangeValid && isFolderValid;

  const isDirty = useMemo(() => {
    if (!isEditing) {
      return false;
    }
    if (trimmedTitle !== eventItem.title) {
      return true;
    }
    if (!isCompleted) {
      if (date !== eventItem.date) {
        return true;
      }
      if (isAllDay !== eventItem.isAllDay) {
        return true;
      }
      if (!isAllDay) {
        if (resolvedStartTime !== eventItem.startTime) {
          return true;
        }
        if (resolvedEndTime !== eventItem.endTime) {
          return true;
        }
      }
    }
    if (normalizedFolderId !== eventItem.folderId) {
      return true;
    }
    if (normalizedLocation !== eventItem.location) {
      return true;
    }
    if (normalizedNotes !== eventItem.notes) {
      return true;
    }
    return false;
  }, [
    isEditing,
    isCompleted,
    trimmedTitle,
    eventItem.title,
    date,
    eventItem.date,
    isAllDay,
    eventItem.isAllDay,
    resolvedStartTime,
    eventItem.startTime,
    resolvedEndTime,
    eventItem.endTime,
    normalizedFolderId,
    eventItem.folderId,
    normalizedLocation,
    eventItem.location,
    normalizedNotes,
    eventItem.notes,
  ]);

  const titleError =
    !isTitleValid && (titleTouched || title !== eventItem.title)
      ? 'Vui lòng nhập tên sự kiện.'
      : null;

  const dateError =
    !isCompleted && !isDateValid && (dateTouched || date !== eventItem.date)
      ? 'Vui lòng chọn ngày diễn ra hợp lệ (định dạng YYYY-MM-DD).'
      : null;

  const folderError = !isFolderValid ? 'Hồ sơ được chọn không tồn tại.' : null;

  const timeError = useMemo(() => {
    if (isCompleted || isAllDay) {
      return null;
    }
    const timeChanged =
      timeTouched ||
      startTime !== (eventItem.startTime ?? '08:00') ||
      endTime !== (eventItem.endTime ?? '09:00');
    if (!timeChanged) {
      return null;
    }
    if (!isTimeFormatValid) {
      return 'Vui lòng nhập giờ hợp lệ theo định dạng 24 giờ (HH:mm).';
    }
    if (!isTimeRangeValid) {
      return 'Giờ kết thúc phải sau giờ bắt đầu trong cùng một ngày.';
    }
    return null;
  }, [
    isCompleted,
    isAllDay,
    timeTouched,
    startTime,
    endTime,
    eventItem.startTime,
    eventItem.endTime,
    isTimeFormatValid,
    isTimeRangeValid,
  ]);

  const linkedFolderLabel =
    eventItem.folderId !== null
      ? (folderLabelMap[eventItem.folderId] ?? 'Sự kiện độc lập')
      : 'Sự kiện độc lập';

  const resetDraftFromEvent = useCallback(() => {
    setTitle(eventItem.title);
    setDate(eventItem.date);
    setIsAllDay(eventItem.isAllDay);
    setStartTime(eventItem.startTime ?? '08:00');
    setEndTime(eventItem.endTime ?? '09:00');
    setFolderId(eventItem.folderId ?? '');
    setLocation(eventItem.location);
    setNotes(eventItem.notes);
    setTitleTouched(false);
    setDateTouched(false);
    setTimeTouched(false);
    setSubmitError(null);
  }, [eventItem]);

  const startEditing = () => {
    if (isSubmittingRef.current) {
      return;
    }
    resetDraftFromEvent();
    setIsEditing(true);
    window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });
  };

  const executeDiscardAction = useCallback(
    (action: PendingDiscardAction) => {
      confirmExitReasonRef.current = 'discard';
      setPendingAction(null);
      if (action.type === 'close') {
        onClose();
      } else if (action.type === 'cancel_edit') {
        resetDraftFromEvent();
        setIsEditing(false);
        window.requestAnimationFrame(() => {
          closeButtonRef.current?.focus();
        });
      }
    },
    [onClose, resetDraftFromEvent],
  );

  const requestAction = useCallback(
    (action: PendingDiscardAction) => {
      if (isSubmittingRef.current || isExiting) {
        return;
      }
      if (isDirty) {
        confirmExitReasonRef.current = 'continue';
        setPendingAction(action);
        return;
      }
      executeDiscardAction(action);
    },
    [isDirty, isExiting, executeDiscardAction],
  );

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  useEffect(() => {
    if (pendingAction === null) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      continueEditButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [pendingAction]);

  useEffect(() => {
    const getActiveTrapContainer = (): HTMLElement | null =>
      confirmPresence.isMounted ? confirmDialogRef.current : drawerRef.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isSubmittingRef.current || isExiting) {
          return;
        }
        if (pendingAction !== null) {
          confirmExitReasonRef.current = 'continue';
          setPendingAction(null);
        } else {
          requestAction({ type: 'close' });
        }
        return;
      }

      if (event.key === 'Tab') {
        const container = getActiveTrapContainer();
        if (!container) {
          return;
        }
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (!active || !container.contains(active)) {
          event.preventDefault();
          first.focus();
          return;
        }

        if (event.shiftKey) {
          if (active === first) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const container = getActiveTrapContainer();
      if (!container) {
        return;
      }
      const target = event.target as Node | null;
      if (target && !container.contains(target)) {
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        focusables[0]?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [pendingAction, confirmPresence.isMounted, isExiting, requestAction]);

  const handleQuickStatusChange = async (nextStatus: EventStatus) => {
    if (isSubmittingRef.current || nextStatus === eventItem.status) {
      return;
    }

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    // Strictly preserves existing schedule time — only transitions status
    const result = await onSave(eventItem.id, {
      title: eventItem.title,
      date: eventItem.date,
      isAllDay: eventItem.isAllDay,
      startTime: eventItem.startTime,
      endTime: eventItem.endTime,
      location: eventItem.location,
      notes: eventItem.notes,
      status: nextStatus,
      folderId: eventItem.folderId,
    });

    if (!isMountedRef.current) {
      return;
    }

    isSubmittingRef.current = false;
    setIsSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
    }
  };

  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isSubmittingRef.current) {
      return;
    }

    setTitleTouched(true);
    setDateTouched(true);
    setTimeTouched(true);

    if (!isDirty || !isFormValid) {
      if (!isTitleValid) {
        titleInputRef.current?.focus();
      }
      return;
    }

    setSubmitError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const result = await onSave(eventItem.id, {
      title: trimmedTitle,
      date: isCompleted ? eventItem.date : date,
      isAllDay: isCompleted ? eventItem.isAllDay : isAllDay,
      startTime: isCompleted ? eventItem.startTime : resolvedStartTime,
      endTime: isCompleted ? eventItem.endTime : resolvedEndTime,
      location: normalizedLocation,
      notes: normalizedNotes,
      status: eventItem.status,
      folderId: normalizedFolderId,
    });

    if (!isMountedRef.current) {
      return;
    }

    isSubmittingRef.current = false;
    setIsSubmitting(false);

    if (result.ok) {
      setIsEditing(false);
      window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else {
      setSubmitError(result.error);
    }
  };

  const scheduleTimeDisplay = eventItem.isAllDay
    ? 'Cả ngày'
    : eventItem.startTime && eventItem.endTime
      ? `${eventItem.startTime} – ${eventItem.endTime}`
      : eventItem.startTime
        ? `Từ ${eventItem.startTime}`
        : eventItem.endTime
          ? `Đến ${eventItem.endTime}`
          : 'Chưa cập nhật';

  const calendarTile = getCalendarTileParts(eventItem.date);
  const derivedDuration = eventItem.isAllDay
    ? null
    : formatDurationVietnamese(eventItem.startTime, eventItem.endTime);

  const backdropMotionClass =
    presenceState === 'ENTERING'
      ? 'pcc-backdrop-enter'
      : presenceState === 'EXITING'
        ? 'pcc-backdrop-exit pointer-events-none'
        : '';

  const panelMotionClass =
    presenceState === 'ENTERING'
      ? 'pcc-drawer-enter'
      : presenceState === 'EXITING'
        ? 'pcc-drawer-exit'
        : '';

  return (
    <div
      data-testid="event-detail-backdrop"
      className={`fixed inset-0 z-50 bg-slate-900/35 overflow-hidden touch-none overscroll-none ${backdropMotionClass}`}
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          !confirmPresence.isMounted &&
          !isExiting
        ) {
          requestAction({ type: 'close' });
        }
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-detail-drawer-title"
        onAnimationEnd={onPanelAnimationEnd}
        className={`fixed top-0 right-0 bottom-0 w-full max-w-[460px] h-dvh max-h-dvh bg-white border-l border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden touch-auto ${panelMotionClass}`}
      >
        <div
          className="min-h-[76px] px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0"
          style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        >
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-[11px] font-semibold leading-[1.4] uppercase tracking-wider text-slate-500">
              SỰ KIỆN
            </p>
            <h2
              id="event-detail-drawer-title"
              className="text-[20px] font-semibold leading-[1.4] text-slate-900 tracking-tight truncate"
            >
              {isEditing ? 'Chỉnh sửa sự kiện' : 'Chi tiết sự kiện'}
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => requestAction({ type: 'close' })}
            disabled={isSubmitting || isExiting}
            aria-label="Đóng chi tiết sự kiện"
            className="w-11 h-11 -mr-1.5 inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {isEditing ? (
          <form
            key="event-edit-mode"
            onSubmit={handleFormSubmit}
            noValidate
            className="flex flex-col flex-1 min-h-0 pcc-mode-fade"
          >
            <fieldset
              disabled={isSubmitting}
              className="px-4 py-4 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0 min-w-0 disabled:opacity-80"
            >
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              <div className="min-w-0">
                <label
                  htmlFor="detail-event-title"
                  className="block text-[14px] font-medium leading-[1.4] text-slate-800"
                >
                  Tên sự kiện <span className="text-red-600">*</span>
                </label>
                <input
                  ref={titleInputRef}
                  id="detail-event-title"
                  name="title"
                  type="text"
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setTitleTouched(true);
                  }}
                  autoComplete="off"
                  aria-required="true"
                  aria-invalid={titleError !== null}
                  aria-describedby={
                    titleError !== null ? 'detail-event-title-error' : undefined
                  }
                  className={`mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[16px] leading-[1.5] text-slate-900 bg-white disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 ${
                    titleError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
                {titleError !== null && (
                  <p
                    id="detail-event-title-error"
                    role="alert"
                    className="mt-1.5 text-[13px] font-medium text-red-600"
                  >
                    {titleError}
                  </p>
                )}
              </div>

              <EventDateTimeInputCard
                idPrefix="detail-event"
                isAllDay={isAllDay}
                date={date}
                startTime={startTime}
                endTime={endTime}
                dateError={dateError}
                timeError={timeError}
                disabled={isSubmitting}
                isTimeLocked={isCompleted}
                onToggleAllDay={() => {
                  setIsAllDay((prev) => !prev);
                  setTimeTouched(false);
                }}
                onChangeDate={(val) => {
                  setDate(val);
                  setDateTouched(true);
                }}
                onChangeStartTime={(val) => {
                  setStartTime(val);
                  setTimeTouched(true);
                }}
                onChangeEndTime={(val) => {
                  setEndTime(val);
                  setTimeTouched(true);
                }}
              />

              <TaskFolderField
                id="detail-event-folder"
                folderId={folderId}
                folderOptions={folderOptions}
                error={folderError}
                emptyLabel="Sự kiện độc lập"
                disabled={isSubmitting}
                onChangeFolderId={setFolderId}
              />

              <div className="min-w-0">
                <label
                  htmlFor="detail-event-location"
                  className="block text-[14px] font-medium leading-[1.4] text-slate-800"
                >
                  Địa điểm
                </label>
                <input
                  id="detail-event-location"
                  name="location"
                  type="text"
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                  placeholder="Thêm địa điểm hoặc liên kết họp"
                  autoComplete="off"
                  className="mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="detail-event-notes"
                  className="block text-[14px] font-medium leading-[1.4] text-slate-800"
                >
                  Ghi chú
                </label>
                <textarea
                  id="detail-event-notes"
                  name="notes"
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Thêm ghi chú sự kiện (không bắt buộc)"
                  className="mt-1.5 w-full min-w-0 min-h-[84px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[16px] leading-[1.5] text-slate-900 placeholder:text-slate-500 resize-y disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[13px] leading-[1.5]">
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <Calendar
                    className="w-3.5 h-3.5 text-slate-500"
                    aria-hidden="true"
                  />
                  <span>Ngày tạo</span>
                </span>
                <span
                  data-testid="detail-event-created-at"
                  className="font-medium text-slate-700 tabular-nums"
                >
                  {formatCreatedAtVietnam(eventItem.createdAt)}
                </span>
              </div>
            </fieldset>

            <div
              className="min-h-[72px] px-4 py-3 border-t border-slate-200 bg-slate-50 grid grid-cols-2 gap-2 shrink-0"
              style={{
                paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
              }}
            >
              <button
                type="button"
                onClick={() => requestAction({ type: 'cancel_edit' })}
                disabled={isSubmitting}
                className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-[15px] font-semibold leading-[1.4] text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!isDirty || !isFormValid || isSubmitting}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:bg-slate-200 disabled:text-slate-600 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        ) : (
          <div
            key="event-view-mode"
            className="flex flex-col flex-1 min-h-0 pcc-mode-fade"
          >
            <div className="px-4 py-4 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              <div className="flex items-start justify-between gap-3">
                <h3
                  className={`flex-1 min-w-0 text-[24px] font-semibold leading-[1.3] break-words ${
                    isCompleted ? 'text-slate-600' : 'text-slate-900'
                  }`}
                >
                  {eventItem.title}
                </h3>
                <span
                  data-testid="detail-event-status-badge"
                  className={`shrink-0 whitespace-nowrap inline-flex items-center px-2.5 py-1 mt-0.5 rounded-lg border text-[12px] font-semibold leading-[1.4] pcc-status-badge ${EVENT_STATUS_BADGE_STYLE[eventItem.status]}`}
                >
                  {EVENT_STATUS_LABEL[eventItem.status]}
                </span>
              </div>

              {/* DC-01..DC-08: Calendar Tile (left) + Schedule Information (right) */}
              <div
                data-testid="detail-event-datetime-card"
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-4 min-h-[112px]"
              >
                <div
                  data-testid="detail-event-calendar-tile"
                  className="w-[82px] shrink-0 rounded-xl overflow-hidden border border-blue-200/90 text-center self-stretch flex flex-col"
                >
                  <div className="bg-[#2563EB] px-2 py-1 text-[11px] font-semibold leading-[1.4] uppercase tracking-wide text-white whitespace-nowrap">
                    {calendarTile.monthLabel}
                  </div>
                  <div className="bg-blue-50 px-2 py-2 flex-1 flex flex-col items-center justify-center gap-0.5">
                    <span className="text-[32px] font-bold leading-none tabular-nums text-[#1D4ED8]">
                      {calendarTile.dayNumber}
                    </span>
                    <span className="text-[12px] font-medium leading-[1.4] text-slate-700 whitespace-nowrap">
                      {calendarTile.weekdayLabel}
                    </span>
                  </div>
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <p
                    data-testid="detail-event-schedule-time"
                    className="text-[24px] font-semibold leading-[1.2] tabular-nums text-slate-900 break-words"
                  >
                    {scheduleTimeDisplay}
                  </p>
                  <p className="text-[14px] font-medium leading-[1.5] tabular-nums text-slate-700">
                    {calendarTile.fullDateLabel}
                  </p>
                  {derivedDuration !== null && (
                    <p
                      data-testid="detail-event-duration"
                      className="text-[13px] font-normal leading-[1.5] tabular-nums text-slate-600"
                    >
                      Thời lượng: {derivedDuration}
                    </p>
                  )}
                  {isCompleted && (
                    <p className="inline-flex items-center gap-1 pt-0.5 text-[12px] font-medium leading-[1.4] text-slate-600">
                      <Lock
                        className="w-3.5 h-3.5 text-slate-500 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Đã khóa thời gian</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-3 pt-1 border-t border-slate-200/80 text-[14px] leading-[1.5]">
                <div className="flex items-start justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 shrink-0 font-medium">
                    <MapPin
                      className="w-4 h-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <span>Địa điểm</span>
                  </span>
                  <span className="font-medium text-slate-900 text-right break-words min-w-0">
                    {eventItem.location.length > 0
                      ? eventItem.location
                      : 'Chưa cập nhật'}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 shrink-0 font-medium">
                    <FolderClosed
                      className="w-4 h-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <span>Hồ sơ liên quan</span>
                  </span>
                  <span className="font-medium text-slate-900 text-right break-words min-w-0">
                    {linkedFolderLabel}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/80">
                <p className="text-[14px] font-medium leading-[1.4] text-slate-700">
                  Ghi chú
                </p>
                {eventItem.notes.length > 0 ? (
                  <p className="mt-1.5 text-[14px] text-slate-700 leading-[1.5] whitespace-pre-wrap break-words">
                    {eventItem.notes}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[14px] leading-[1.5] text-slate-500">
                    Chưa có ghi chú
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-3 text-[13px] leading-[1.5]">
                <span className="text-slate-600 shrink-0">Ngày tạo</span>
                <span
                  data-testid="detail-event-created-at"
                  className="font-medium text-slate-700 tabular-nums text-right"
                >
                  {formatCreatedAtVietnam(eventItem.createdAt)}
                </span>
              </div>
            </div>

            <div
              className="min-h-[72px] px-4 py-3 border-t border-slate-200 bg-slate-50 grid grid-cols-2 gap-2 shrink-0"
              style={{
                paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
              }}
            >
              {isCompleted ? (
                <button
                  type="button"
                  onClick={() => void handleQuickStatusChange('scheduled')}
                  disabled={isSubmitting || isExiting}
                  aria-label="Mở lại sự kiện"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-3.5 rounded-xl border border-[#2563EB] bg-white hover:bg-blue-50 active:bg-blue-100/80 disabled:opacity-50 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-[#2563EB] whitespace-nowrap pcc-status-btn focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  <RotateCcw className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                  <span>{isSubmitting ? 'Đang lưu...' : 'Mở lại'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleQuickStatusChange('completed')}
                  disabled={isSubmitting || isExiting}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-3.5 rounded-xl border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-50 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-white whitespace-nowrap pcc-status-btn focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700"
                >
                  <CheckCircle2 className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                  <span>{isSubmitting ? 'Đang lưu...' : 'Kết thúc'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={startEditing}
                disabled={isSubmitting || isExiting}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-[15px] font-semibold leading-[1.4] text-slate-700 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                <Pencil className="w-[18px] h-[18px] text-slate-600 shrink-0" aria-hidden="true" />
                <span>Chỉnh sửa</span>
              </button>
            </div>
          </div>
        )}

        {confirmPresence.isMounted && activePendingAction !== null && (
          <div
            className={`absolute inset-0 z-10 bg-slate-900/35 flex items-center justify-center p-4 ${
              confirmPresence.state === 'ENTERING'
                ? 'pcc-backdrop-enter'
                : confirmPresence.state === 'EXITING'
                  ? 'pcc-backdrop-exit pointer-events-none'
                  : ''
            }`}
          >
            <div
              ref={confirmDialogRef}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="event-unsaved-confirm-title"
              onAnimationEnd={confirmPresence.handleAnimationEnd}
              className={`w-full max-w-[340px] rounded-2xl bg-white border border-slate-200 shadow-lg p-5 ${
                confirmPresence.state === 'ENTERING'
                  ? 'pcc-dialog-enter'
                  : confirmPresence.state === 'EXITING'
                    ? 'pcc-dialog-exit'
                    : ''
              }`}
            >
              <h3
                id="event-unsaved-confirm-title"
                className="text-[15px] font-semibold text-slate-900"
              >
                Bạn có thay đổi chưa được lưu.
              </h3>
              <p className="mt-1.5 text-[13px] text-slate-500 leading-relaxed">
                Nếu rời khỏi ngay bây giờ, các chỉnh sửa sự kiện này sẽ không được lưu.
              </p>
              <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  ref={continueEditButtonRef}
                  type="button"
                  disabled={confirmPresence.state === 'EXITING'}
                  onClick={() => {
                    confirmExitReasonRef.current = 'continue';
                    setPendingAction(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  Tiếp tục chỉnh sửa
                </button>
                <button
                  type="button"
                  disabled={confirmPresence.state === 'EXITING'}
                  onClick={() => executeDiscardAction(activePendingAction)}
                  className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-[13px] font-semibold text-white whitespace-nowrap pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600"
                >
                  Bỏ thay đổi
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
