/**
 * F08 R17.6 — completion timing relative to the deadline. Pure functions, no DOM/Node
 * dependency. All inputs are `YYYY-MM-DD` strings already in Asia/Ho_Chi_Minh.
 */
import type { CompletionTiming, IsoDateString } from '../types/dashboard';
import { isValidIsoDateString } from './dateUtils';

function utcDay(iso: string): number {
  return Date.UTC(
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)) - 1,
    Number(iso.slice(8, 10)),
  ) / 86_400_000;
}

/** Whole calendar days from `a` to `b` (positive when `b` is later). */
export function diffCalendarDays(a: IsoDateString, b: IsoDateString): number {
  return Math.round(utcDay(b) - utcDay(a));
}

export function classifyCompletionTiming(
  dueDate: IsoDateString | null,
  completedOn: IsoDateString,
): CompletionTiming {
  if (dueDate === null) {
    return 'no_deadline';
  }
  if (completedOn < dueDate) {
    return 'early';
  }
  return completedOn === dueDate ? 'on_time' : 'late';
}

export const COMPLETION_TIMING_LABEL: Record<CompletionTiming, string> = {
  early: 'Sớm hạn',
  on_time: 'Đúng hạn',
  late: 'Trễ hạn',
  no_deadline: 'Không có hạn',
};

/** Human-readable label, e.g. "Trễ hạn 3 ngày". */
export function describeCompletionTiming(
  dueDate: IsoDateString | null,
  completedOn: IsoDateString,
): string {
  const timing = classifyCompletionTiming(dueDate, completedOn);
  if (dueDate === null || timing === 'on_time' || timing === 'no_deadline') {
    return COMPLETION_TIMING_LABEL[timing];
  }
  const days = Math.abs(diffCalendarDays(dueDate, completedOn));
  return `${COMPLETION_TIMING_LABEL[timing]} ${days} ngày`;
}

/** Validation shared by the dialog and tests: a custom date must be valid and not in the future. */
export function validateCompletionDate(
  value: string,
  today: IsoDateString,
): string | null {
  if (value.length === 0) {
    return 'Vui lòng chọn ngày hoàn thành thực tế.';
  }
  if (!isValidIsoDateString(value)) {
    return 'Ngày không hợp lệ.';
  }
  if (value > today) {
    return 'Ngày hoàn thành thực tế không được ở tương lai.';
  }
  return null;
}
