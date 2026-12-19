import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Calendar, X } from 'lucide-react';
import type {
  CalendarEvent,
  MutationResult,
  UpdateEventInput,
} from '../types/dashboard';
import {
  formatCreatedAtVietnam,
  isEndTimeAfterStartTime,
  isValidIsoDateString,
  isValidTime24h,
} from '../utils/dateUtils';

interface EventDetailDrawerProps {
  eventItem: CalendarEvent;
  onClose: () => void;
  onSave: (eventId: string, input: UpdateEventInput) => Promise<MutationResult>;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function EventDetailDrawer({
  eventItem,
  onClose,
  onSave,
}: EventDetailDrawerProps) {
  const [title, setTitle] = useState(eventItem.title);
  const [date, setDate] = useState<string>(eventItem.date);
  const [isAllDay, setIsAllDay] = useState<boolean>(eventItem.isAllDay);
  const [startTime, setStartTime] = useState<string>(
    eventItem.startTime ?? '08:00',
  );
  const [endTime, setEndTime] = useState<string>(eventItem.endTime ?? '09:00');
  const [location, setLocation] = useState<string>(eventItem.location);
  const [notes, setNotes] = useState<string>(eventItem.notes);

  const [titleTouched, setTitleTouched] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [timeTouched, setTimeTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const continueEditButtonRef = useRef<HTMLButtonElement | null>(null);

  const trimmedTitle = title.trim();
  const normalizedLocation = location.trim();
  const normalizedNotes = notes.trim();
  const resolvedStartTime = isAllDay ? null : startTime;
  const resolvedEndTime = isAllDay ? null : endTime;

  const isTitleValid = trimmedTitle.length > 0;
  const isDateValid = isValidIsoDateString(date);
  const isTimeFormatValid =
    isAllDay || (isValidTime24h(startTime) && isValidTime24h(endTime));
  const isTimeRangeValid =
    isAllDay ||
    (isTimeFormatValid && isEndTimeAfterStartTime(startTime, endTime));
  const isFormValid = isTitleValid && isDateValid && isTimeRangeValid;

  const isDirty = useMemo(() => {
    if (trimmedTitle !== eventItem.title) {
      return true;
    }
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
    if (normalizedLocation !== eventItem.location) {
      return true;
    }
    if (normalizedNotes !== eventItem.notes) {
      return true;
    }
    return false;
  }, [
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
    !isDateValid && (dateTouched || date !== eventItem.date)
      ? 'Vui lòng chọn ngày diễn ra hợp lệ (định dạng YYYY-MM-DD).'
      : null;

  const timeError = useMemo(() => {
    if (isAllDay) {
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
    isAllDay,
    timeTouched,
    startTime,
    endTime,
    eventItem.startTime,
    eventItem.endTime,
    isTimeFormatValid,
    isTimeRangeValid,
  ]);

  const requestClose = useCallback(() => {
    if (isSubmittingRef.current) {
      return;
    }
    if (isDirty) {
      setShowUnsavedConfirm(true);
      return;
    }
    onClose();
  }, [isDirty, onClose]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  useEffect(() => {
    if (!showUnsavedConfirm) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      continueEditButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [showUnsavedConfirm]);

  useEffect(() => {
    const getActiveTrapContainer = (): HTMLElement | null =>
      showUnsavedConfirm ? confirmDialogRef.current : drawerRef.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (showUnsavedConfirm) {
          setShowUnsavedConfirm(false);
          window.requestAnimationFrame(() => {
            titleInputRef.current?.focus();
          });
        } else {
          requestClose();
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
  }, [showUnsavedConfirm, requestClose]);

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
      date,
      isAllDay,
      startTime: resolvedStartTime,
      endTime: resolvedEndTime,
      location: normalizedLocation,
      notes: normalizedNotes,
    });

    if (!isMountedRef.current) {
      return;
    }

    if (!result.ok) {
      setSubmitError(result.error);
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 flex justify-end overflow-hidden"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          requestClose();
        }
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-detail-drawer-title"
        className="relative w-full max-w-[460px] h-dvh max-h-dvh bg-white border-l border-slate-200 shadow-xl shadow-slate-900/10 flex flex-col overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <h2
            id="event-detail-drawer-title"
            className="text-[16px] font-semibold text-slate-900 tracking-tight"
          >
            Chi tiết sự kiện
          </h2>

          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Đóng chi tiết sự kiện"
            className="w-11 h-11 -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 active:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={handleFormSubmit}
          noValidate
          className="flex flex-col flex-1 min-h-0"
        >
          <div className="px-4 sm:px-5 py-4 space-y-4 overflow-y-auto flex-1">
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
                className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[14.5px] text-slate-900 bg-white transition-colors focus:outline-none focus:ring-2 ${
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
                onChange={(event) => {
                  setDate(event.target.value);
                  setDateTouched(true);
                }}
                aria-required="true"
                aria-invalid={dateError !== null}
                aria-describedby={
                  dateError !== null ? 'detail-event-date-error' : undefined
                }
                className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl border bg-white text-[14px] text-slate-900 tabular-nums focus:outline-none focus:ring-2 ${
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
                onClick={() => {
                  setIsAllDay((prev) => !prev);
                  setTimeTouched(false);
                }}
                className={`min-h-[44px] min-w-[72px] px-3 rounded-xl border text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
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
                      onChange={(event) => {
                        setStartTime(event.target.value);
                        setTimeTouched(true);
                      }}
                      aria-required="true"
                      aria-invalid={timeError !== null}
                      className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl border bg-white text-[14px] text-slate-900 tabular-nums focus:outline-none focus:ring-2 ${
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
                      onChange={(event) => {
                        setEndTime(event.target.value);
                        setTimeTouched(true);
                      }}
                      aria-required="true"
                      aria-invalid={timeError !== null}
                      className={`mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl border bg-white text-[14px] text-slate-900 tabular-nums focus:outline-none focus:ring-2 ${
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
                className="mt-1.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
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
                className="mt-1.5 w-full min-h-[80px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 resize-y focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[12.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Mã sự kiện</span>
                <span
                  data-testid="detail-event-id"
                  className="font-medium text-slate-700 tabular-nums"
                >
                  {eventItem.id}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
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
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={requestClose}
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

        {showUnsavedConfirm && (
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
                    setShowUnsavedConfirm(false);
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
                  onClick={onClose}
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
