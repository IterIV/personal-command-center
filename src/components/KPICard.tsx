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
  green: 'text-emerald-700',
};

const ICON_COLOR_BY_TONE: Record<KpiTone, string> = {
  blue: 'text-[#2563EB]',
  neutral: 'text-slate-600',
  red: 'text-red-600',
  green: 'text-emerald-700',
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
  const isHighlightedBlue = tone === 'blue' && value > 0;
  const isHighlightedRed = tone === 'red' && value > 0;
  const isHighlighted = isHighlightedBlue || isHighlightedRed;

  const surfaceClass = isActive
    ? isHighlightedRed
      ? 'bg-red-50/90 border border-red-600 ring-1 ring-red-600/20'
      : 'bg-blue-50/70 border border-[#2563EB] ring-1 ring-[#2563EB]/20'
    : isHighlightedBlue
      ? 'bg-blue-50/70 border border-blue-200 hover:border-blue-300 active:bg-blue-100/60'
      : isHighlightedRed
        ? 'bg-red-50/70 border border-red-200 hover:border-red-300 active:bg-red-100/60'
        : 'bg-white border border-slate-200/85 hover:border-slate-300 active:bg-slate-50';

  const valueColorClass =
    (tone === 'blue' || tone === 'red') && value === 0
      ? 'text-slate-700'
      : VALUE_COLOR_BY_TONE[tone];

  const iconColorClass =
    (tone === 'blue' || tone === 'red') && value === 0
      ? 'text-slate-500'
      : ICON_COLOR_BY_TONE[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      data-kpi-tone={tone}
      data-kpi-highlighted={isHighlighted ? 'true' : 'false'}
      className={`w-full h-full min-h-[104px] px-4 py-3.5 rounded-2xl text-left flex flex-col justify-between transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${surfaceClass}`}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        <span className="text-[13px] font-medium leading-[1.4] text-slate-600 truncate">
          {label}
        </span>
        <Icon
          className={`w-[18px] h-[18px] shrink-0 ${iconColorClass}`}
          aria-hidden="true"
        />
      </div>

      <div className="mt-2">
        <span
          className={`block text-[32px] font-bold leading-[1.2] tabular-nums tracking-tight ${valueColorClass}`}
        >
          {value}
        </span>
        {subtitle && (
          <span className="mt-1 block text-[12px] leading-[1.4] font-medium text-slate-600 tabular-nums truncate">
            {subtitle}
          </span>
        )}
      </div>
    </button>
  );
}
