import { AlertCircle, Calendar, CheckCircle2, Loader } from 'lucide-react';
import type { KpiFilterKey, KpiMetrics } from '../types/dashboard';
import { KPICard } from './KPICard';

interface KPISummaryProps {
  metrics: KpiMetrics;
  activeKpiFilter: KpiFilterKey | null;
  onSelectKpi: (key: KpiFilterKey) => void;
}

export function KPISummary({
  metrics,
  activeKpiFilter,
  onSelectKpi,
}: KPISummaryProps) {
  return (
    <section
      aria-label="Chỉ số tổng quan công việc"
      className="grid grid-cols-2 md:grid-cols-4 auto-rows-fr gap-3"
    >
      <KPICard
        label="Cần hoàn thành hôm nay"
        value={metrics.dueToday}
        subtitle={`Đã hoàn thành ${metrics.completedDueToday}/${metrics.totalDueToday} công việc`}
        icon={Calendar}
        tone="blue"
        isActive={activeKpiFilter === 'due_today'}
        onClick={() => onSelectKpi('due_today')}
      />
      <KPICard
        label="Đang xử lý"
        value={metrics.inProgress}
        icon={Loader}
        tone="neutral"
        isActive={activeKpiFilter === 'in_progress'}
        onClick={() => onSelectKpi('in_progress')}
      />
      <KPICard
        label="Quá hạn"
        value={metrics.overdue}
        icon={AlertCircle}
        tone="red"
        isActive={activeKpiFilter === 'overdue'}
        onClick={() => onSelectKpi('overdue')}
      />
      <KPICard
        label="Xong trong tuần"
        value={metrics.completedThisWeek}
        icon={CheckCircle2}
        tone="green"
        isActive={activeKpiFilter === 'completed_week'}
        onClick={() => onSelectKpi('completed_week')}
      />
    </section>
  );
}
