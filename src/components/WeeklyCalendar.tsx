import { ChevronLeft, ChevronRight } from 'lucide-react';
import type {
  AgendaItem,
  AgendaScope,
  CalendarDaySummary,
  IsoDateString,
} from '../types/dashboard';
import { formatWeekRangeLabel } from '../utils/dateUtils';
import { WeeklyAgenda } from './WeeklyAgenda';

interface WeeklyCalendarProps {
  weekStartMonday: IsoDateString;
  selectedDate: IsoDateString;
  days: CalendarDaySummary[];
  agendaItems: AgendaItem[];
  overdueBacklogItems: AgendaItem[];
  agendaScope: AgendaScope;
  totalWeekAgendaCount: number;
  onPreviousWeek: () => void;
  onNextWeek: () => void;
  onGoToToday: () => void;
  onSelectDate: (date: IsoDateString) => void;
  onChangeAgendaScope: (scope: AgendaScope) => void;
  onSelectEvent: (eventId: string, triggerElement: HTMLButtonElement) => void;
  onSelectTask: (taskId: string, triggerElement: HTMLButtonElement) => void;
}

export function WeeklyCalendar({
  weekStartMonday,
  selectedDate,
  days,
  agendaItems,
  overdueBacklogItems,
  agendaScope,
  totalWeekAgendaCount,
  onPreviousWeek,
  onNextWeek,
  onGoToToday,
  onSelectDate,
  onChangeAgendaScope,
  onSelectEvent,
  onSelectTask,
}: WeeklyCalendarProps) {
  return (
    <section
      aria-label="Lịch tuần"
      className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">
          Lịch tuần
        </h2>

        <div className="flex items-center gap-1 shrink-0 -mr-1.5">
          <button
            type="button"
            onClick={onGoToToday}
            className="min-h-[44px] px-2.5 rounded-xl text-[12.5px] font-semibold text-[#2563EB] hover:bg-blue-50 active:bg-blue-100/70 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            Hôm nay
          </button>
          <button
            type="button"
            onClick={onPreviousWeek}
            aria-label="Tuần trước"
            className="w-11 h-11 inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 active:bg-slate-200/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <ChevronLeft className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onNextWeek}
            aria-label="Tuần sau"
            className="w-11 h-11 inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 active:bg-slate-200/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <ChevronRight className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="text-[13px] font-medium text-slate-500 tabular-nums -mt-1">
        {formatWeekRangeLabel(weekStartMonday)}
      </p>

      <div
        role="grid"
        aria-label="Các ngày trong tuần từ Thứ Hai đến Chủ Nhật"
        className="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5"
      >
        {days.map((day) => {
          const baseClasses =
            'min-h-[62px] py-1.5 px-1 rounded-xl border flex flex-col items-center justify-between transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600';

          const stateClasses = day.isSelected
            ? 'border-[#2563EB] bg-blue-50/60'
            : 'border-slate-200/80 bg-white hover:border-slate-300';

          return (
            <button
              key={day.date}
              type="button"
              onClick={() => onSelectDate(day.date)}
              aria-pressed={day.isSelected}
              aria-current={day.isToday ? 'date' : undefined}
              aria-label={`${day.dayShortLabel} ngày ${day.dayNumber}, ${day.eventCount} sự kiện, ${day.pendingTaskCount} công việc đến hạn, ${day.completedTaskCount} đã hoàn thành, ${day.overdueTaskCount} quá hạn${
                day.isToday ? ', hôm nay' : ''
              }`}
              className={`${baseClasses} ${stateClasses}`}
            >
              <span
                className={`text-[11px] font-medium leading-none ${
                  day.isSelected ? 'text-[#2563EB]' : 'text-slate-400'
                }`}
              >
                {day.dayShortLabel}
              </span>

              <span
                data-today-indicator={day.isToday ? 'true' : undefined}
                className={`relative inline-flex items-center justify-center text-[14px] leading-none tabular-nums ${
                  day.isToday
                    ? "font-bold text-[#2563EB] after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:-bottom-[5px] after:w-[14px] after:h-[3px] after:rounded-full after:bg-[#2563EB] after:pointer-events-none"
                    : day.isSelected
                      ? 'font-semibold text-[#2563EB]'
                      : 'font-semibold text-slate-800'
                }`}
              >
                {day.dayNumber}
              </span>

              <div className="h-3.5 flex items-center justify-center gap-1">
                {day.totalCount > 0 ? (
                  <>
                    {day.eventCount > 0 && (
                      <span
                        data-indicator="event"
                        title={`${day.eventCount} sự kiện`}
                        className="w-1.5 h-1.5 rounded-full bg-[#2563EB]"
                        aria-hidden="true"
                      />
                    )}
                    {day.pendingTaskCount > 0 && (
                      <span
                        data-indicator="pending"
                        title={`${day.pendingTaskCount} công việc chưa xong, chưa quá hạn`}
                        className="w-1.5 h-1.5 rounded-[1.5px] rotate-45 bg-orange-500"
                        aria-hidden="true"
                      />
                    )}
                    {day.completedTaskCount > 0 && (
                      <span
                        data-indicator="done"
                        title={`${day.completedTaskCount} công việc đã hoàn thành`}
                        className="w-1.5 h-1.5 rounded-[1.5px] rotate-45 bg-emerald-600"
                        aria-hidden="true"
                      />
                    )}
                    {day.overdueTaskCount > 0 && (
                      <span
                        data-indicator="overdue"
                        title={`${day.overdueTaskCount} công việc quá hạn (ngày hạn gốc)`}
                        className="w-1.5 h-1.5 rounded-[1.5px] rotate-45 bg-red-600"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-[10px] font-semibold text-slate-500 tabular-nums leading-none">
                      {day.totalCount}
                    </span>
                  </>
                ) : (
                  <span className="text-[10px] text-transparent select-none">0</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div
        aria-label="Chú thích chỉ báo lịch tuần"
        className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-slate-500"
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className="w-2 h-2 rounded-full bg-[#2563EB]"
            aria-hidden="true"
          />
          <span>Sự kiện</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="w-2 h-2 rounded-[1.5px] rotate-45 bg-orange-500"
            aria-hidden="true"
          />
          <span>Đến hạn</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="w-2 h-2 rounded-[1.5px] rotate-45 bg-emerald-600"
            aria-hidden="true"
          />
          <span>Đã xong</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="w-2 h-2 rounded-[1.5px] rotate-45 bg-red-600"
            aria-hidden="true"
          />
          <span>Quá hạn</span>
        </span>
      </div>

      <WeeklyAgenda
        items={agendaItems}
        overdueBacklogItems={overdueBacklogItems}
        selectedDate={selectedDate}
        agendaScope={agendaScope}
        totalWeekCount={totalWeekAgendaCount}
        onChangeScope={onChangeAgendaScope}
        onSelectEvent={onSelectEvent}
        onSelectTask={onSelectTask}
      />
    </section>
  );
}
