import assert from 'node:assert/strict';
import {
  businessYearOf,
  businessYearRange,
  formatBusinessYearLabel,
  formatReportingMonthLabel,
  isPastBusinessYear,
  reportingMonthOf,
  reportingMonthRange,
  shiftReportingMonth,
} from '../../src/utils/businessCalendar.ts';

const by: Array<[string, number]> = [
  ['2026-12-14', 2026], ['2026-12-15', 2027], ['2026-12-31', 2027], ['2027-01-01', 2027],
  ['2027-12-14', 2027], ['2027-12-15', 2028], ['2028-02-29', 2028], ['2026-01-01', 2026],
];
for (const [d, y] of by) assert.equal(businessYearOf(d), y, `businessYearOf(${d})`);
assert.deepEqual(businessYearRange(2027), { from: '2026-12-15', to: '2027-12-14' });
for (const [, y] of by) {
  const r = businessYearRange(y);
  assert.equal(businessYearOf(r.from), y);
  assert.equal(businessYearOf(r.to), y);
}

const rm: Array<[string, number, number]> = [
  ['2026-12-14', 2026, 12], ['2026-12-15', 2027, 1], ['2027-01-14', 2027, 1],
  ['2027-01-15', 2027, 2], ['2028-02-14', 2028, 2], ['2028-02-15', 2028, 3],
  ['2027-12-20', 2028, 1], ['2027-01-01', 2027, 1],
];
for (const [d, y, m] of rm) {
  assert.deepEqual(reportingMonthOf(d), { year: y, month: m }, `reportingMonthOf(${d})`);
  const r = reportingMonthRange({ year: y, month: m });
  assert.ok(r.from <= d && d <= r.to, `${d} in ${r.from}..${r.to}`);
}
assert.deepEqual(reportingMonthRange({ year: 2027, month: 1 }), { from: '2026-12-15', to: '2027-01-14' });
assert.deepEqual(reportingMonthRange({ year: 2028, month: 3 }), { from: '2028-02-15', to: '2028-03-14' });
assert.deepEqual(shiftReportingMonth({ year: 2027, month: 1 }, -1), { year: 2026, month: 12 });
assert.deepEqual(shiftReportingMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
assert.deepEqual(shiftReportingMonth({ year: 2027, month: 6 }, -18), { year: 2025, month: 12 });
assert.equal(formatReportingMonthLabel({ year: 2027, month: 1 }), 'Tháng 01/2027 (15/12 – 14/01)');
assert.equal(formatBusinessYearLabel(2027), 'Năm nghiệp vụ 2027 (15/12/2026 – 14/12/2027)');

// Every day of a 4-year span belongs to exactly one contiguous reporting month.
let prev = reportingMonthOf('2026-01-01');
for (let t = Date.UTC(2026, 0, 2); t <= Date.UTC(2030, 0, 1); t += 86_400_000) {
  const iso = new Date(t).toISOString().slice(0, 10);
  const cur = reportingMonthOf(iso);
  const step = cur.year * 12 + cur.month - (prev.year * 12 + prev.month);
  assert.ok(step === 0 || step === 1, `non-contiguous at ${iso}`);
  prev = cur;
}
// UAT-03: past-year detection relative to today (21/12/2026 ∈ business year 2027).
assert.equal(isPastBusinessYear(2026, '2026-12-21'), true);
assert.equal(isPastBusinessYear(2027, '2026-12-21'), false);
assert.equal(isPastBusinessYear(2028, '2026-12-21'), false);
assert.equal(isPastBusinessYear(2026, '2026-12-14'), false);
assert.equal(isPastBusinessYear(null, '2026-12-21'), false);
console.log('BUSINESS_CALENDAR_TEST: PASS');
