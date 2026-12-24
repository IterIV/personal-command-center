import type { IsoDateString } from '../types/dashboard';

export const APP_TIMEZONE = 'Asia/Ho_Chi_Minh';

const VIETNAMESE_WEEKDAYS_FULL = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
] as const;

const VIETNAMESE_WEEKDAYS_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

function parseIsoDateToUtc(isoDate: IsoDateString): Date {
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

function formatUtcToIsoDate(date: Date): IsoDateString {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayIsoInVietnam(now: Date = new Date()): IsoDateString {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

export function addDays(isoDate: IsoDateString, offsetDays: number): IsoDateString {
  const date = parseIsoDateToUtc(isoDate);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return formatUtcToIsoDate(date);
}

export function getDayOfWeekIndex(isoDate: IsoDateString): number {
  return parseIsoDateToUtc(isoDate).getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
}

export function getWeekStartMonday(isoDate: IsoDateString): IsoDateString {
  const dayIndex = getDayOfWeekIndex(isoDate);
  const diffToMonday = dayIndex === 0 ? -6 : 1 - dayIndex;
  return addDays(isoDate, diffToMonday);
}

export function getWeekDates(weekStartMonday: IsoDateString): IsoDateString[] {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStartMonday, index));
}

export function isDateInRange(
  date: IsoDateString,
  start: IsoDateString,
  end: IsoDateString,
): boolean {
  return date >= start && date <= end;
}

export function formatVietnameseFullDate(isoDate: IsoDateString): string {
  const date = parseIsoDateToUtc(isoDate);
  const weekday = VIETNAMESE_WEEKDAYS_FULL[date.getUTCDay()];
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${weekday}, ${day}/${month}/${year}`;
}

export function formatShortDayMonth(isoDate: IsoDateString): string {
  const [, month, day] = isoDate.split('-');
  return `${day}/${month}`;
}

/** dd/MM/yyyy (Vietnamese) from an ISO date. */
export function formatFullDate(isoDate: IsoDateString): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

export function formatDayNumber(isoDate: IsoDateString): string {
  const [, , day] = isoDate.split('-');
  return day;
}

export function getShortWeekdayLabel(isoDate: IsoDateString): string {
  const dayIndex = getDayOfWeekIndex(isoDate);
  return VIETNAMESE_WEEKDAYS_SHORT[dayIndex];
}

export function formatWeekRangeLabel(weekStartMonday: IsoDateString): string {
  const weekEndSunday = addDays(weekStartMonday, 6);
  const [startYear, startMonth, startDay] = weekStartMonday.split('-');
  const [endYear, endMonth, endDay] = weekEndSunday.split('-');

  if (startYear === endYear && startMonth === endMonth) {
    return `${startDay} – ${endDay} tháng ${Number(startMonth)}, ${startYear}`;
  }

  if (startYear === endYear) {
    return `${startDay}/${startMonth} – ${endDay}/${endMonth}, ${startYear}`;
  }

  return `${startDay}/${startMonth}/${startYear} – ${endDay}/${endMonth}/${endYear}`;
}

export function isValidIsoDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function isValidTime24h(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function parseTimeToMinutes(value: string): number | null {
  if (!isValidTime24h(value)) {
    return null;
  }
  const [hoursStr, minutesStr] = value.split(':');
  return Number(hoursStr) * 60 + Number(minutesStr);
}

export const DEFAULT_EVENT_DURATION_MINUTES = 60;

export type DefaultEndTimeResult =
  | { status: 'ok'; endTime: string }
  | { status: 'overflow' }
  | { status: 'invalid' };

export function computeDefaultEndTimeSameDay(
  startTime: string,
  durationMinutes: number = DEFAULT_EVENT_DURATION_MINUTES,
): DefaultEndTimeResult {
  const startMinutes = parseTimeToMinutes(startTime);
  if (startMinutes === null) {
    return { status: 'invalid' };
  }
  const totalEndMinutes = startMinutes + durationMinutes;
  if (totalEndMinutes >= 24 * 60) {
    return { status: 'overflow' };
  }
  const hours = String(Math.floor(totalEndMinutes / 60)).padStart(2, '0');
  const minutes = String(totalEndMinutes % 60).padStart(2, '0');
  return {
    status: 'ok',
    endTime: `${hours}:${minutes}`,
  };
}

export function isEndTimeAfterStartTime(
  startTime: string,
  endTime: string,
): boolean {
  const startMinutes = parseTimeToMinutes(startTime);
  const endMinutes = parseTimeToMinutes(endTime);
  if (startMinutes === null || endMinutes === null) {
    return false;
  }
  return endMinutes > startMinutes;
}

export function formatDurationVietnamese(
  startTime: string | null,
  endTime: string | null,
): string | null {
  if (startTime === null || endTime === null) {
    return null;
  }
  const startMinutes = parseTimeToMinutes(startTime);
  const endMinutes = parseTimeToMinutes(endTime);
  if (
    startMinutes === null ||
    endMinutes === null ||
    endMinutes <= startMinutes
  ) {
    return null;
  }

  const totalMinutes = endMinutes - startMinutes;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0 && minutes > 0) {
    return `${hours} giờ ${minutes} phút`;
  }
  if (hours > 0) {
    return `${hours} giờ`;
  }
  return `${minutes} phút`;
}

export function getCalendarTileParts(isoDate: IsoDateString): {
  monthLabel: string;
  dayNumber: string;
  weekdayLabel: string;
  fullDateLabel: string;
} {
  const date = parseIsoDateToUtc(isoDate);
  const day = String(date.getUTCDate()).padStart(2, '0');
  const monthNum = date.getUTCMonth() + 1;
  const monthPadded = String(monthNum).padStart(2, '0');
  const year = date.getUTCFullYear();
  const weekday = VIETNAMESE_WEEKDAYS_FULL[date.getUTCDay()];
  return {
    monthLabel: `Tháng ${monthNum}`,
    dayNumber: day,
    weekdayLabel: weekday,
    fullDateLabel: `${weekday}, ${day}/${monthPadded}/${year}`,
  };
}

export function getCurrentTimestampInVietnam(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '00';

  return `${getPart('year')}-${getPart('month')}-${getPart('day')}T${getPart('hour')}:${getPart('minute')}:${getPart('second')}+07:00`;
}

export function formatCreatedAtVietnam(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp;
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '00';

  return `${getPart('day')}/${getPart('month')}/${getPart('year')} · ${getPart('hour')}:${getPart('minute')}`;
}

export function formatRelativeDueLabel(
  dueDate: IsoDateString | null,
  today: IsoDateString,
  isDone: boolean,
): { text: string; tone: 'overdue' | 'today' | 'tomorrow' | 'default' | 'none' } {
  if (dueDate === null) {
    return {
      text: 'Không thời hạn',
      tone: 'none',
    };
  }

  if (!isDone && dueDate < today) {
    return {
      text: `Quá hạn · ${formatShortDayMonth(dueDate)}`,
      tone: 'overdue',
    };
  }

  if (dueDate === today) {
    return {
      text: 'Hôm nay',
      tone: 'today',
    };
  }

  if (dueDate === addDays(today, 1)) {
    return {
      text: 'Ngày mai',
      tone: 'tomorrow',
    };
  }

  return {
    text: formatShortDayMonth(dueDate),
    tone: 'default',
  };
}
