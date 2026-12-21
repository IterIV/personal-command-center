/**
 * Business calendar (Addendum v1.2-A, R14 + R15). Pure functions, no DOM/Node
 * dependency: shared by the client and server/business/reports.ts.
 *
 * - Business year Y   = [15/12/(Y-1), 14/12/Y], labelled by the END year (OD-01).
 * - Reporting month M/Y = [15 of month M-1, 14 of month M], labelled by the END month.
 * All inputs are `YYYY-MM-DD` strings already in Asia/Ho_Chi_Minh.
 */

export interface ReportingMonth {
  year: number;
  month: number;
}

export interface IsoRange {
  from: string;
  to: string;
}

function p2(n: number): string {
  return String(n).padStart(2, '0');
}

function p4(n: number): string {
  return String(n).padStart(4, '0');
}

function parts(iso: string): { y: number; m: number; d: number } {
  return {
    y: Number(iso.slice(0, 4)),
    m: Number(iso.slice(5, 7)),
    d: Number(iso.slice(8, 10)),
  };
}

export function businessYearOf(iso: string): number {
  const { y, m, d } = parts(iso);
  return m === 12 && d >= 15 ? y + 1 : y;
}

export function businessYearRange(year: number): IsoRange {
  return { from: `${p4(year - 1)}-12-15`, to: `${p4(year)}-12-14` };
}

export function reportingMonthOf(iso: string): ReportingMonth {
  const { y, m, d } = parts(iso);
  if (d < 15) {
    return { year: y, month: m };
  }
  return m === 12 ? { year: y + 1, month: 1 } : { year: y, month: m + 1 };
}

export function reportingMonthRange(rm: ReportingMonth): IsoRange {
  const prevYear = rm.month === 1 ? rm.year - 1 : rm.year;
  const prevMonth = rm.month === 1 ? 12 : rm.month - 1;
  return {
    from: `${p4(prevYear)}-${p2(prevMonth)}-15`,
    to: `${p4(rm.year)}-${p2(rm.month)}-14`,
  };
}

export function shiftReportingMonth(rm: ReportingMonth, delta: number): ReportingMonth {
  const index = rm.year * 12 + (rm.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function formatReportingMonthLabel(rm: ReportingMonth): string {
  const r = reportingMonthRange(rm);
  const dm = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return `Tháng ${p2(rm.month)}/${p4(rm.year)} (${dm(r.from)} – ${dm(r.to)})`;
}

export function formatBusinessYearLabel(year: number): string {
  const r = businessYearRange(year);
  const dmy = (iso: string): string =>
    `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  return `Năm nghiệp vụ ${year} (${dmy(r.from)} – ${dmy(r.to)})`;
}

/** R16/UAT-03: true when `year` is earlier than the business year containing `today`. */
export function isPastBusinessYear(year: number | null, today: string): boolean {
  return year !== null && year < businessYearOf(today);
}
