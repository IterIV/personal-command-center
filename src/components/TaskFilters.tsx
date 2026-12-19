import type { TaskFilterTab } from '../types/dashboard';

interface TaskFiltersProps {
  activeTab: TaskFilterTab;
  hasKpiOverride: boolean;
  onSelectTab: (tab: TaskFilterTab) => void;
}

const TABS: Array<{ id: TaskFilterTab; label: string }> = [
  { id: 'today', label: 'Hôm nay' },
  { id: 'priority', label: 'Ưu tiên' },
  { id: 'upcoming', label: 'Sắp đến hạn' },
  { id: 'all', label: 'Tất cả' },
];

export function TaskFilters({
  activeTab,
  hasKpiOverride,
  onSelectTab,
}: TaskFiltersProps) {
  return (
    <div
      role="tablist"
      aria-label="Bộ lọc danh sách công việc"
      className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100/90"
    >
      {TABS.map((tab) => {
        const isActive = !hasKpiOverride && activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectTab(tab.id)}
            className={`min-h-[44px] px-2 rounded-lg text-[12.5px] sm:text-[13px] whitespace-nowrap truncate transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              isActive
                ? 'bg-white text-[#2563EB] font-semibold shadow-xs'
                : 'text-slate-500 font-medium hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
