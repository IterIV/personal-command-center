import { PRIORITY_LABEL } from '../selectors/dashboardSelectors';
import type {
  FolderSelectOption,
  IsoDateString,
  TaskPriority,
} from '../types/dashboard';
import { addDays, isValidIsoDateString } from '../utils/dateUtils';

export type DueDateMode = 'none' | 'today' | 'tomorrow' | 'custom';

export const DUE_MODE_OPTIONS: Array<{ id: DueDateMode; label: string }> = [
  { id: 'none', label: 'Không thời hạn' },
  { id: 'today', label: 'Hôm nay' },
  { id: 'tomorrow', label: 'Ngày mai' },
  { id: 'custom', label: 'Chọn ngày khác' },
];

export const PRIORITY_OPTIONS: TaskPriority[] = [
  'urgent',
  'high',
  'normal',
  'low',
];

const PRIORITY_ACTIVE_STYLE: Record<TaskPriority, string> = {
  urgent: 'border-red-600 bg-red-50/70 text-red-700 font-semibold',
  high: 'border-amber-600 bg-amber-50/70 text-amber-700 font-semibold',
  normal: 'border-[#2563EB] bg-blue-50/70 text-[#2563EB] font-semibold',
  low: 'border-slate-500 bg-slate-100 text-slate-800 font-semibold',
};

export function getDueDateModeFromValue(
  dueDate: IsoDateString | null,
  today: IsoDateString,
): DueDateMode {
  if (dueDate === null) {
    return 'none';
  }
  if (dueDate === today) {
    return 'today';
  }
  if (dueDate === addDays(today, 1)) {
    return 'tomorrow';
  }
  return 'custom';
}

export function resolveDueDateFromDraft(
  dueMode: DueDateMode,
  customDate: string,
  today: IsoDateString,
): { dueDate: IsoDateString | null; isValid: boolean } {
  if (dueMode === 'none') {
    return { dueDate: null, isValid: true };
  }
  if (dueMode === 'today') {
    return { dueDate: today, isValid: true };
  }
  if (dueMode === 'tomorrow') {
    return { dueDate: addDays(today, 1), isValid: true };
  }
  if (!isValidIsoDateString(customDate)) {
    return { dueDate: null, isValid: false };
  }
  return { dueDate: customDate, isValid: true };
}

interface TaskDueDateFieldProps {
  idPrefix: string;
  dueMode: DueDateMode;
  customDate: string;
  dateError: string | null;
  disabled?: boolean;
  onChangeDueMode: (mode: DueDateMode) => void;
  onChangeCustomDate: (value: string) => void;
}

export function TaskDueDateField({
  idPrefix,
  dueMode,
  customDate,
  dateError,
  disabled = false,
  onChangeDueMode,
  onChangeCustomDate,
}: TaskDueDateFieldProps) {
  const inputId = `${idPrefix}-custom-date`;
  const errorId = `${idPrefix}-date-error`;

  return (
    <div className="min-w-0">
      <span className="block text-[14px] font-medium leading-[1.4] text-slate-800">
        Thời hạn
      </span>
      <div
        role="radiogroup"
        aria-label="Lựa chọn nhanh thời hạn"
        className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 gap-2"
      >
        {DUE_MODE_OPTIONS.map((option) => {
          const isSelected = dueMode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onChangeDueMode(option.id)}
              className={`min-h-[44px] px-2.5 rounded-xl border text-[12.5px] whitespace-nowrap truncate transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                isSelected
                  ? 'border-[#2563EB] bg-blue-50/70 text-[#2563EB] font-semibold'
                  : 'border-slate-200 bg-white text-slate-600 font-medium hover:border-slate-300'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {dueMode === 'custom' && (
        <div className="mt-2.5 min-w-0">
          <label
            htmlFor={inputId}
            className="block text-[13px] font-medium text-slate-600"
          >
            Chọn ngày cụ thể (múi giờ Việt Nam)
          </label>
          <input
            id={inputId}
            name="customDate"
            type="date"
            value={customDate}
            disabled={disabled}
            onChange={(event) => onChangeCustomDate(event.target.value)}
            aria-invalid={dateError !== null}
            aria-describedby={dateError !== null ? errorId : undefined}
            className={`mt-1.5 pcc-native-dt-input w-full min-h-[44px] px-3.5 py-2 rounded-xl border text-[16px] tabular-nums text-slate-900 bg-white disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
              dateError !== null
                ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
            }`}
          />
          {dateError !== null && (
            <p
              id={errorId}
              role="alert"
              className="mt-1 text-[13px] font-medium text-red-600"
            >
              {dateError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface TaskPriorityFieldProps {
  priority: TaskPriority;
  disabled?: boolean;
  onChangePriority: (priority: TaskPriority) => void;
}

export function TaskPriorityField({
  priority,
  disabled = false,
  onChangePriority,
}: TaskPriorityFieldProps) {
  return (
    <div className="min-w-0">
      <span className="block text-[14px] font-medium leading-[1.4] text-slate-800">
        Mức độ ưu tiên
      </span>
      <div
        role="radiogroup"
        aria-label="Mức độ ưu tiên"
        className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 gap-2"
      >
        {PRIORITY_OPTIONS.map((item) => {
          const isSelected = priority === item;
          return (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onChangePriority(item)}
              className={`min-h-[44px] px-2.5 rounded-xl border text-[12.5px] whitespace-nowrap truncate transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                isSelected
                  ? PRIORITY_ACTIVE_STYLE[item]
                  : 'border-slate-200 bg-white text-slate-600 font-medium hover:border-slate-300'
              }`}
            >
              {PRIORITY_LABEL[item]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface TaskFolderFieldProps {
  id: string;
  folderId: string;
  folderOptions: FolderSelectOption[];
  error?: string | null;
  disabled?: boolean;
  emptyLabel?: string;
  onChangeFolderId: (folderId: string) => void;
}

export function TaskFolderField({
  id,
  folderId,
  folderOptions,
  error = null,
  disabled = false,
  emptyLabel = 'Công việc độc lập',
  onChangeFolderId,
}: TaskFolderFieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="block text-[14px] font-medium leading-[1.4] text-slate-800"
      >
        Hồ sơ liên quan
      </label>
      <select
        id={id}
        name="folderId"
        value={folderId}
        disabled={disabled}
        onChange={(event) => onChangeFolderId(event.target.value)}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId : undefined}
        className={`mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border bg-white text-[16px] leading-[1.5] text-slate-900 disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
          error !== null
            ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
            : 'border-slate-200 focus:border-[#2563EB] focus:ring-blue-600/20'
        }`}
      >
        <option value="">{emptyLabel}</option>
        {folderOptions.map((option) => (
          <option
            key={option.id}
            value={option.id}
            disabled={option.isClosedScope && option.id !== folderId}
          >
            {option.label}
          </option>
        ))}
      </select>
      {error !== null && (
        <p
          id={errorId}
          role="alert"
          className="mt-1 text-[12px] font-medium text-red-600"
        >
          {error}
        </p>
      )}
    </div>
  );
}

interface BusinessYearFieldProps {
  id: string;
  businessYear: number;
  availableYears: number[];
  disabled?: boolean;
  onChangeBusinessYear: (year: number) => void;
}

export function BusinessYearField({
  id,
  businessYear,
  availableYears,
  disabled = false,
  onChangeBusinessYear,
}: BusinessYearFieldProps) {
  const options = availableYears.includes(businessYear)
    ? availableYears
    : [businessYear, ...availableYears].sort((a, b) => b - a);

  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="block text-[14px] font-medium leading-[1.4] text-slate-800"
      >
        Năm nghiệp vụ <span className="text-red-600">*</span>
      </label>
      <select
        id={id}
        name="businessYear"
        value={String(businessYear)}
        disabled={disabled}
        onChange={(event) => {
          const parsed = Number(event.target.value);
          if (Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2100) {
            onChangeBusinessYear(parsed);
          }
        }}
        className="mt-1.5 w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[16px] leading-[1.5] tabular-nums text-slate-900 disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-600/20"
      >
        {options.map((year) => (
          <option key={year} value={String(year)}>
            Năm {year}
          </option>
        ))}
      </select>
    </div>
  );
}
