import type { LucideIcon } from 'lucide-react';

export type KpiTone = 'blue' | 'neutral' | 'red' | 'green';

interface KPICardProps {
  label: string;
  value: number;
  subtitle?: string;
  icon: LucideIcon;
  tone: KpiTone;
  isActive: boolean;
  onClick: () => void;
}

const VALUE_COLOR_BY_TONE: Record<KpiTone, string> = {
  blue: 'text-[#2563EB]',
  neutral: 'text-slate-900',
  red: 'text-red-600',
  green: 'text-emerald-600',
};

const ICON_COLOR_BY_TONE: Record<KpiTone, string> = {
  blue: 'text-[#2563EB]',
  neutral: 'text-slate-500',
  red: 'text-red-600',
  green: 'text-emerald-600',
};

export function KPICard({
  label,
  value,
  subtitle,
  icon: Icon,
  tone,
  isActive,
  onClick,
}: KPICardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      className={`w-full h-full min-h-[96px] sm:min-h-[100px] px-4 py-3.5 rounded-2xl text-left flex flex-col justify-between transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
        isActive
          ? 'bg-blue-50/40 border border-[#2563EB] ring-1 ring-[#2563EB]/20'
          : 'bg-white border border-slate-200/85 hover:border-slate-300 active:bg-slate-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        <span className="text-[12.5px] sm:text-[13px] font-medium text-slate-500 truncate">
          {label}
        </span>
        <Icon
          className={`w-[17px] h-[17px] shrink-0 ${ICON_COLOR_BY_TONE[tone]}`}
          aria-hidden="true"
        />
      </div>

      <div className="mt-2">
        <span
          className={`block text-[26px] sm:text-[28px] font-bold leading-none tabular-nums tracking-tight ${VALUE_COLOR_BY_TONE[tone]}`}
        >
          {value}
        </span>
        {subtitle && (
          <span className="mt-1.5 block text-[11.5px] leading-tight font-medium text-slate-500 tabular-nums truncate">
            {subtitle}
          </span>
        )}
      </div>
    </button>
  );
}
