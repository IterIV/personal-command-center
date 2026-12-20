import { Calendar, Clock, Hourglass, Lock, Sun } from 'lucide-react';
import { formatDurationVietnamese, isValidTime24h } from '../utils/dateUtils';

interface EventDateTimeInputCardProps {
  idPrefix: string;
  isAllDay: boolean;
  date: string;
  startTime: string;
  endTime: string;
  dateError: string | null;
  timeError: string | null;
  disabled?: boolean;
  isTimeLocked?: boolean;
  onToggleAllDay: () => void;
  onChangeDate: (value: string) => void;
  onChangeStartTime: (value: string) => void;
  onChangeEndTime: (value: string) => void;
}

/**
 * Shared iPadOS-style grouped Date & Time input card (DT-01..DT-09).
 * Used in EventDetailDrawer (Edit mode) and QuickEventModal.
 * - Order: All-day toggle -> Date -> Start time -> End time -> Derived duration.
 * - Eliminates WebKit horizontal overflow via full-width single-row layout and
 *   min-w-0 / min-inline-size:0 containment on native date/time inputs.
 * - Hides and disables/removes focusability of time controls in all-day mode.
 */
export function EventDateTimeInputCard({
  idPrefix,
  isAllDay,
  date,
  startTime,
  endTime,
  dateError,
  timeError,
  disabled = false,
  isTimeLocked = false,
  onToggleAllDay,
  onChangeDate,
  onChangeStartTime,
  onChangeEndTime,
}: EventDateTimeInputCardProps) {
  const controlsDisabled = disabled || isTimeLocked;
  const timeInputsDisabled = controlsDisabled || isAllDay;
  const derivedDuration = formatDurationVietnamese(startTime, endTime);
  const invalidDurationFallback =
    !isValidTime24h(startTime) || !isValidTime24h(endTime)
      ? 'Cần điều chỉnh thời gian'
      : 'Giờ kết thúc phải sau giờ bắt đầu';

  const allDayId = `${idPrefix}-all-day`;
  const dateId = `${idPrefix}-date`;
  const startTimeId = `${idPrefix}-start-time`;
  const endTimeId = `${idPrefix}-end-time`;
  const dateErrorId = `${idPrefix}-date-error`;
  const timeErrorId = `${idPrefix}-time-error`;

  return (
    <div className="space-y-2 min-w-0">
      {isTimeLocked && (
        <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-[13px] text-slate-600">
          <Lock className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
          <span>
            Sự kiện đã kết thúc — không cho phép điều chỉnh ngày và khung giờ.
          </span>
        </div>
      )}

      <div
        data-testid={`${idPrefix}-datetime-input-card`}
        className="rounded-xl bg-slate-50 border border-slate-200 overflow-hidden min-w-0"
      >
        {/* Row 1: All-day toggle (DT-02: first) */}
        <div className="min-h-[52px] px-4 py-2 flex items-center justify-between gap-3 min-w-0">
          <label
            htmlFor={allDayId}
            className="inline-flex items-center gap-2.5 text-[14px] font-medium leading-[1.4] text-slate-800 shrink-0 cursor-pointer"
          >
            <Sun className="w-[18px] h-[18px] text-slate-600 shrink-0" aria-hidden="true" />
            <span>Cả ngày</span>
          </label>

          <button
            id={allDayId}
            type="button"
            role="switch"
            aria-checked={isAllDay}
            aria-label="Sự kiện cả ngày"
            disabled={controlsDisabled}
            onClick={onToggleAllDay}
            className="min-h-[44px] min-w-[52px] inline-flex items-center justify-end disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded-xl shrink-0"
          >
            <span
              className={`w-[50px] h-[30px] rounded-full p-0.5 flex items-center border pcc-toggle-track ${
                isAllDay
                  ? 'bg-[#2563EB] border-[#2563EB]'
                  : 'bg-slate-200 border-slate-300'
              }`}
            >
              <span
                className={`w-[24px] h-[24px] rounded-full bg-white shadow-sm pcc-toggle-thumb ${
                  isAllDay ? 'translate-x-[20px]' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>

        {/* Row 2: Date */}
        <div className="min-h-[52px] px-4 py-2 border-t border-slate-200/80 flex items-center justify-between gap-3 min-w-0">
          <label
            htmlFor={dateId}
            className="inline-flex items-center gap-2.5 text-[14px] font-medium leading-[1.4] text-slate-800 shrink-0"
          >
            <Calendar
              className="w-[18px] h-[18px] text-slate-600 shrink-0"
              aria-hidden="true"
            />
            <span>
              Ngày <span className="text-red-600">*</span>
            </span>
          </label>

          <div className="min-w-0 flex-1 flex items-center justify-end">
            <input
              id={dateId}
              name="date"
              type="date"
              value={date}
              disabled={controlsDisabled}
              onChange={(event) => onChangeDate(event.target.value)}
              aria-required="true"
              aria-invalid={dateError !== null}
              aria-describedby={dateError !== null ? dateErrorId : undefined}
              className={`pcc-native-dt-input w-full max-w-[184px] min-h-[44px] px-3 py-1.5 rounded-lg border bg-white text-[16px] font-medium text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                dateError !== null
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
              }`}
            />
          </div>
        </div>

        {/* Rows 3–5: Start time, End time, Derived duration (collapsed & non-focusable when all-day) */}
        <div
          data-testid={`${idPrefix}-time-collapse`}
          data-collapsed={isAllDay ? 'true' : 'false'}
          aria-hidden={isAllDay}
          className="pcc-collapse"
        >
          <div
            className={`pcc-collapse-inner ${isAllDay ? 'invisible pointer-events-none' : ''}`}
          >
            {/* Row 3: Start time */}
            <div className="min-h-[52px] px-4 py-2 border-t border-slate-200/80 flex items-center justify-between gap-3 min-w-0">
              <label
                htmlFor={startTimeId}
                className="inline-flex items-center gap-2.5 text-[14px] font-medium leading-[1.4] text-slate-800 shrink-0"
              >
                <Clock
                  className="w-[18px] h-[18px] text-slate-600 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Bắt đầu <span className="text-red-600">*</span>
                </span>
              </label>

              <div className="min-w-0 flex-1 flex items-center justify-end">
                <input
                  id={startTimeId}
                  name="startTime"
                  type="time"
                  value={startTime}
                  disabled={timeInputsDisabled}
                  tabIndex={isAllDay ? -1 : undefined}
                  onChange={(event) => onChangeStartTime(event.target.value)}
                  aria-required={!isAllDay}
                  aria-invalid={!isAllDay && timeError !== null}
                  aria-describedby={
                    !isAllDay && timeError !== null ? timeErrorId : undefined
                  }
                  className={`pcc-native-dt-input w-full max-w-[144px] min-h-[44px] px-3 py-1.5 rounded-lg border bg-white text-[16px] font-medium text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                    !isAllDay && timeError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
              </div>
            </div>

            {/* Row 4: End time */}
            <div className="min-h-[52px] px-4 py-2 border-t border-slate-200/80 flex items-center justify-between gap-3 min-w-0">
              <label
                htmlFor={endTimeId}
                className="inline-flex items-center gap-2.5 text-[14px] font-medium leading-[1.4] text-slate-800 shrink-0"
              >
                <Clock
                  className="w-[18px] h-[18px] text-slate-600 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Kết thúc <span className="text-red-600">*</span>
                </span>
              </label>

              <div className="min-w-0 flex-1 flex items-center justify-end">
                <input
                  id={endTimeId}
                  name="endTime"
                  type="time"
                  value={endTime}
                  disabled={timeInputsDisabled}
                  tabIndex={isAllDay ? -1 : undefined}
                  onChange={(event) => onChangeEndTime(event.target.value)}
                  aria-required={!isAllDay}
                  aria-invalid={!isAllDay && timeError !== null}
                  aria-describedby={
                    !isAllDay && timeError !== null ? timeErrorId : undefined
                  }
                  className={`pcc-native-dt-input w-full max-w-[144px] min-h-[44px] px-3 py-1.5 rounded-lg border bg-white text-[16px] font-medium text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                    !isAllDay && timeError !== null
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
                  }`}
                />
              </div>
            </div>

            {/* Row 5: Derived duration (DT-04: read-only derived, no persisted field) */}
            <div className="min-h-[52px] px-4 py-2 border-t border-slate-200/80 flex items-center justify-between gap-3 min-w-0">
              <span className="inline-flex items-center gap-2.5 text-[14px] font-medium leading-[1.4] text-slate-700 shrink-0">
                <Hourglass
                  className="w-[18px] h-[18px] text-slate-600 shrink-0"
                  aria-hidden="true"
                />
                <span>Thời lượng</span>
              </span>

              <span
                data-testid={`${idPrefix}-derived-duration`}
                className={`text-[14px] font-semibold tabular-nums text-right truncate ${
                  derivedDuration !== null ? 'text-slate-800' : 'text-red-600'
                }`}
              >
                {derivedDuration ?? invalidDurationFallback}
              </span>
            </div>
          </div>
        </div>
      </div>

      {dateError !== null && (
        <p
          id={dateErrorId}
          role="alert"
          className="text-[13px] font-medium text-red-600"
        >
          {dateError}
        </p>
      )}

      {!isAllDay && timeError !== null && (
        <p
          id={timeErrorId}
          role="alert"
          className="text-[13px] font-medium text-red-600"
        >
          {timeError}
        </p>
      )}
    </div>
  );
}
