import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Calendar, Clock, FolderClosed, Lock, MapPin, Pencil, X } from 'lucide-react';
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
  formatVietnameseFullDate,
  isEndTimeAfterStartTime,
  isValidIsoDateString,
  isValidTime24h,
} from '../utils/dateUtils';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { TaskFolderField } from './TaskFormFields';

interface EventDetailDrawerProps {
  eventItem: CalendarEvent;
  folderOptions: FolderSelectOption[];
  folderLabelMap: Record<string, string>;
  validFolderIds: Set<string>;
  onClose: () => void;
  onSave: (eventId: string, input: UpdateEventInput) => Promise<MutationResult>;
}

type PendingDiscardAction = { type: 'close' } | { type: 'cancel_edit' };

const EVENT_STATUS_OPTIONS: EventStatus[] = ['scheduled', 'completed'];

const EVENT_STATUS_ACTIVE_STYLE: Record<EventStatus, string> = {
  scheduled: 'border-[#2563EB] bg-blue-50/80 text-[#2563EB] font-semibold',
  completed: 'border-emerald-600 bg-emerald-50/80 text-emerald-700 font-semibold',
};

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
  onClose,
  onSave,
}: EventDetailDrawerProps) {
  useBodyScrollLock(true);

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
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const continueEditButtonRef = useRef<HTMLButtonElement | null>(null);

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
      if (isSubmittingRef.current) {
        return;
      }
      if (isDirty) {
        setPendingAction(action);
        return;
      }
      executeDiscardAction(action);
    },
    [isDirty, executeDiscardAction],
  );

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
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
      pendingAction !== null ? confirmDialogRef.current : drawerRef.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isSubmittingRef.current) {
          return;
        }
        if (pendingAction !== null) {
          setPendingAction(null);
          window.requestAnimationFrame(() => {
            titleInputRef.current?.focus();
          });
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
  }, [pendingAction, requestAction]);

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
    : `${eventItem.startTime ?? ''} – ${eventItem.endTime ?? ''}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 flex justify-end overflow-hidden touch-none overscroll-none"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && pendingAction === null) {
          requestAction({ type: 'close' });
        }
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-detail-drawer-title"
        className="relative w-full max-w-[460px] h-dvh max-h-dvh bg-white border-l border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden touch-auto"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              {isEditing ? 'Chỉnh sửa sự kiện' : 'Sự kiện'}
            </p>
            <h2
              id="event-detail-drawer-title"
              className="text-[16px] font-semibold text-slate-900 tracking-tight truncate"
            >
              Chi tiết sự kiện
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => requestAction({ type: 'close' })}
            disabled={isSubmitting}
            aria-label="Đóng chi tiết sự kiện"
            className="w-11 h-11 -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {isEditing ? (
          <form
            onSubmit={handleFormSubmit}
            noValidate
            className="flex flex-col flex-1 min-h-0"
          >
            <fieldset
              disabled={isSubmitting}
              className="px-4 sm:px-5 py-4 space-y-4 overflow-y-auto overscroll-contain flex-1 min-w-0 disabled:opacity-80"
            >
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              <div>
                <label
                  htmlFor="detail-event-title"
                  className="block text-[13px] font-semibold text-slate-800"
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
                  className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[14.5px] text-slate-900 bg-white disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 ${
                    titleError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
                {titleError !== null && (
                  <p
                    id="detail-event-title-error"
                    role="alert"
                    className="mt-1.5 text-[12px] font-medium text-red-600"
                  >
                    {titleError}
                  </p>
                )}
              </div>

              {isCompleted && (
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/90 flex items-center gap-2 text-[12.5px] text-slate-600">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                  <span>
                    Sự kiện đã kết thúc — không cho phép điều chỉnh ngày và khung giờ.
                  </span>
                </div>
              )}

              <div>
                <label
                  htmlFor="detail-event-date"
                  className="block text-[13px] font-semibold text-slate-800"
                >
                  Ngày diễn ra <span className="text-red-600">*</span>
                </label>
                <input
                  id="detail-event-date"
                  name="date"
                  type="date"
                  value={date}
                  disabled={isSubmitting || isCompleted}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setDateTouched(true);
                  }}
                  aria-required="true"
                  aria-invalid={dateError !== null}
                  aria-describedby={
                    dateError !== null ? 'detail-event-date-error' : undefined
                  }
                  className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl border bg-white text-[14px] text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                    dateError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
                {dateError !== null && (
                  <p
                    id="detail-event-date-error"
                    role="alert"
                    className="mt-1.5 text-[12px] font-medium text-red-600"
                  >
                    {dateError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-slate-50/60 px-3.5 py-2">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-slate-800">
                    Cả ngày
                  </p>
                  <p className="text-[11.5px] text-slate-500">
                    {isAllDay
                      ? 'Sự kiện diễn ra trọn ngày.'
                      : 'Hiển thị theo khung giờ cụ thể trong ngày.'}
                  </p>
                </div>
                <button
                  id="detail-event-all-day"
                  type="button"
                  role="switch"
                  aria-checked={isAllDay}
                  aria-label="Sự kiện cả ngày"
                  disabled={isSubmitting || isCompleted}
                  onClick={() => {
                    setIsAllDay((prev) => !prev);
                    setTimeTouched(false);
                  }}
                  className={`min-h-[44px] min-w-[72px] px-3 rounded-xl border text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                    isAllDay
                      ? 'border-[#2563EB] bg-[#2563EB] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isAllDay ? 'Có' : 'Không'}
                </button>
              </div>

              {!isAllDay && (
                <div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="detail-event-start-time"
                        className="block text-[13px] font-semibold text-slate-800"
                      >
                        Giờ bắt đầu <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="detail-event-start-time"
                        name="startTime"
                        type="time"
                        value={startTime}
                        disabled={isSubmitting || isCompleted}
                        onChange={(event) => {
                          setStartTime(event.target.value);
                          setTimeTouched(true);
                        }}
                        aria-required="true"
                        aria-invalid={timeError !== null}
                        className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl border bg-white text-[14px] text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                          timeError !== null
                            ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                            : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                        }`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="detail-event-end-time"
                        className="block text-[13px] font-semibold text-slate-800"
                      >
                        Giờ kết thúc <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="detail-event-end-time"
                        name="endTime"
                        type="time"
                        value={endTime}
                        disabled={isSubmitting || isCompleted}
                        onChange={(event) => {
                          setEndTime(event.target.value);
                          setTimeTouched(true);
                        }}
                        aria-required="true"
                        aria-invalid={timeError !== null}
                        className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl border bg-white text-[14px] text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                          timeError !== null
                            ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                            : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                        }`}
                      />
                    </div>
                  </div>
                  {timeError !== null && (
                    <p
                      id="detail-event-time-error"
                      role="alert"
                      className="mt-1.5 text-[12px] font-medium text-red-600"
                    >
                      {timeError}
                    </p>
                  )}
                </div>
              )}

              <TaskFolderField
                id="detail-event-folder"
                folderId={folderId}
                folderOptions={folderOptions}
                error={folderError}
                emptyLabel="Sự kiện độc lập"
                disabled={isSubmitting}
                onChangeFolderId={setFolderId}
              />

              <div>
                <label
                  htmlFor="detail-event-location"
                  className="block text-[13px] font-semibold text-slate-800"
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
                  className="mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="detail-event-notes"
                  className="block text-[13px] font-semibold text-slate-800"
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
                  className="mt-1.5 w-full min-h-[80px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 resize-y disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[12.5px]">
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <Calendar
                    className="w-3.5 h-3.5 text-slate-400"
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

            <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => requestAction({ type: 'cancel_edit' })}
                disabled={isSubmitting}
                className="min-h-[44px] min-w-[84px] px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!isDirty || !isFormValid || isSubmitting}
                className="min-h-[44px] min-w-[136px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-[13.5px] font-semibold text-white whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="px-4 sm:px-5 py-4 space-y-5 overflow-y-auto overscroll-contain flex-1">
              {submitError !== null && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-[13px] font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[12px] font-semibold ${EVENT_STATUS_BADGE_STYLE[eventItem.status]}`}
                  >
                    {EVENT_STATUS_LABEL[eventItem.status]}
                  </span>
                </div>

                <h3
                  className={`text-[18px] font-bold leading-snug ${
                    isCompleted ? 'text-slate-600' : 'text-slate-900'
                  }`}
                >
                  {eventItem.title}
                </h3>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/75 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-slate-700">
                    Trạng thái sự kiện
                  </span>
                  {isSubmitting && (
                    <span className="text-[12px] font-medium text-[#2563EB]">
                      Đang cập nhật...
                    </span>
                  )}
                </div>
                <div
                  role="group"
                  aria-label="Chuyển trạng thái sự kiện"
                  className="grid grid-cols-2 gap-2"
                >
                  {EVENT_STATUS_OPTIONS.map((item) => {
                    const isSelected = eventItem.status === item;
                    return (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={isSubmitting}
                        onClick={() => void handleQuickStatusChange(item)}
                        className={`min-h-[44px] px-3 rounded-xl border text-[13px] whitespace-nowrap truncate transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                          isSelected
                            ? EVENT_STATUS_ACTIVE_STYLE[item]
                            : 'border-slate-200 bg-white text-slate-600 font-medium hover:border-slate-300'
                        }`}
                      >
                        {EVENT_STATUS_LABEL[item]}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11.5px] text-slate-500">
                  {isCompleted
                    ? 'Sự kiện đã kết thúc — thời gian đã được khóa nguyên trạng.'
                    : 'Đang ở trạng thái Đã lên lịch — bạn có thể chỉnh sửa thời gian khi cần.'}
                </p>
              </div>

              <div className="space-y-3 pt-1 border-t border-slate-100 text-[13.5px]">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                    <Calendar
                      className="w-3.5 h-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>Ngày diễn ra</span>
                  </span>
                  <span className="font-medium text-slate-900 tabular-nums text-right">
                    {formatVietnameseFullDate(eventItem.date)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                    <Clock
                      className="w-3.5 h-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>Thời gian</span>
                  </span>
                  <span className="font-medium text-slate-900 tabular-nums">
                    {scheduleTimeDisplay}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                    <FolderClosed
                      className="w-3.5 h-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>Hồ sơ liên quan</span>
                  </span>
                  <span className="font-medium text-slate-900 text-right truncate">
                    {linkedFolderLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                    <MapPin
                      className="w-3.5 h-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>Địa điểm</span>
                  </span>
                  <span className="font-medium text-slate-900 text-right truncate">
                    {eventItem.location.length > 0
                      ? eventItem.location
                      : 'Chưa cập nhật'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Ngày tạo</span>
                  <span
                    data-testid="detail-event-created-at"
                    className="font-medium text-slate-700 tabular-nums"
                  >
                    {formatCreatedAtVietnam(eventItem.createdAt)}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <p className="text-[12.5px] font-semibold text-slate-700">
                  Ghi chú
                </p>
                {eventItem.notes.length > 0 ? (
                  <p className="mt-1.5 text-[13.5px] text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {eventItem.notes}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[13px] text-slate-400">
                    Chưa có ghi chú cho sự kiện này.
                  </p>
                )}
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={startEditing}
                disabled={isSubmitting}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-[13.5px] font-semibold text-slate-700 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span>Chỉnh sửa</span>
              </button>
            </div>
          </div>
        )}

        {pendingAction !== null && (
          <div className="absolute inset-0 z-10 bg-slate-900/35 flex items-center justify-center p-4">
            <div
              ref={confirmDialogRef}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="event-unsaved-confirm-title"
              className="w-full max-w-[340px] rounded-2xl bg-white border border-slate-200 shadow-lg p-5"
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
                  onClick={() => {
                    setPendingAction(null);
                    window.requestAnimationFrame(() => {
                      titleInputRef.current?.focus();
                    });
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  Tiếp tục chỉnh sửa
                </button>
                <button
                  type="button"
                  onClick={() => executeDiscardAction(pendingAction)}
                  className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-[13px] font-semibold text-white whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600"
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
