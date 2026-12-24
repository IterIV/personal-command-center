import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  XCircle,
} from 'lucide-react';
import type { AgendaItem, AgendaScope, IsoDateString } from '../types/dashboard';
import {
  formatShortDayMonth,
  getShortWeekdayLabel,
} from '../utils/dateUtils';

interface WeeklyAgendaProps {
  items: AgendaItem[];
  /** F08 R18: open overdue Leaf-Units whose original due date precedes the displayed week. */
  overdueBacklogItems: AgendaItem[];
  selectedDate: IsoDateString;
  agendaScope: AgendaScope;
  totalWeekCount: number;
  onChangeScope: (scope: AgendaScope) => void;
  onSelectEvent: (eventId: string, triggerElement: HTMLButtonElement) => void;
  onSelectTask: (taskId: string, triggerElement: HTMLButtonElement) => void;
}

const MAX_COLLAPSED_ITEMS = 6;

export function WeeklyAgenda({
  items,
  overdueBacklogItems,
  selectedDate,
  agendaScope,
  totalWeekCount,
  onChangeScope,
  onSelectEvent,
  onSelectTask,
}: WeeklyAgendaProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showBacklog, setShowBacklog] = useState(false);
  const isSelectedDay = agendaScope === 'selected_day';

  useEffect(() => {
    setIsExpanded(false);
  }, [selectedDate, agendaScope, showBacklog]);

  const listItems = showBacklog ? overdueBacklogItems : items;
  const hasOverflowItems = listItems.length > MAX_COLLAPSED_ITEMS;
  const visibleItems =
    hasOverflowItems && !isExpanded
      ? listItems.slice(0, MAX_COLLAPSED_ITEMS)
      : listItems;
  const hiddenCount = listItems.length - visibleItems.length;

  const renderAgendaRow = (item: AgendaItem) => {
    const isEvent = item.kind === 'event';
    const rightLabel = isEvent
      ? (item.timeLabel ?? '')
      : item.isOverdue
        ? 'Quá hạn'
        : item.isDone
          ? 'Xong'
          : 'Đến hạn';
    // F08 R18: a green row sits on its ACTUAL completion day; show the original deadline.
    const dueHint =
      !isEvent && item.dueDate !== undefined && item.dueDate !== null && (item.isDone || (item.isOverdue && showBacklog))
        ? ` · Hạn ${formatShortDayMonth(item.dueDate)}`
        : '';

    return (
      <li key={`${item.kind}-${item.id}`}>
        <button
          type="button"
          onClick={(event) => {
            if (isEvent) {
              onSelectEvent(item.id, event.currentTarget);
            } else {
              // Subtask rows open their parent task drawer (R08: checklist lives there).
              onSelectTask(item.parentTaskId ?? item.id, event.currentTarget);
            }
          }}
          aria-label={
            isEvent
              ? `Xem chi tiết sự kiện: ${item.title}`
              : `Xem chi tiết công việc: ${item.title}`
          }
          className="group w-full min-h-[44px] py-1.5 px-2 -mx-2 rounded-xl flex items-start gap-2.5 text-left text-[13px] leading-snug hover:bg-slate-50 active:bg-slate-100/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <span className="mt-0.5 shrink-0" aria-hidden="true">
            {isEvent ? (
              item.eventStatus === 'completed' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : item.eventStatus === 'cancelled' ? (
                <XCircle className="w-4 h-4 text-slate-400" />
              ) : (
                <CalendarClock className="w-4 h-4 text-[#2563EB]" />
              )
            ) : item.isDone ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : item.isOverdue ? (
              <AlertCircle className="w-4 h-4 text-red-600" />
            ) : (
              <CheckSquare className="w-4 h-4 text-orange-600" />
            )}
          </span>

          <div className="flex-1 min-w-0">
            <div className="flex items-baseline justify-between gap-2">
              <p
                className={`font-medium truncate group-hover:text-[#2563EB] transition-colors ${
                  item.isDone
                    ? 'line-through text-slate-400'
                    : 'text-slate-800'
                }`}
              >
                {item.title}
              </p>
              <span
                className={`text-[11.5px] tabular-nums whitespace-nowrap shrink-0 ${
                  isEvent
                    ? item.eventStatus === 'completed'
                      ? 'text-emerald-600 font-medium'
                      : item.eventStatus === 'cancelled'
                        ? 'text-slate-400 font-medium line-through'
                        : 'text-[#2563EB] font-medium'
                    : item.isOverdue
                      ? 'text-red-600 font-semibold'
                      : item.isDone
                        ? 'text-emerald-600 font-medium'
                        : 'text-orange-600 font-medium'
                }`}
              >
                {rightLabel}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-500 truncate mt-0.5">
              {isEvent ? 'Sự kiện' : 'Công việc'} · {item.subtitle}
              {dueHint}
            </p>
          </div>
        </button>
      </li>
    );
  };

  const groupedByDate: Array<{ date: IsoDateString; items: AgendaItem[] }> = [];
  if (!isSelectedDay && !showBacklog) {
    for (const item of visibleItems) {
      const lastGroup = groupedByDate[groupedByDate.length - 1];
      if (lastGroup && lastGroup.date === item.date) {
        lastGroup.items.push(item);
      } else {
        groupedByDate.push({ date: item.date, items: [item] });
      }
    }
  }

  return (
    <div className="mt-3 pt-3 border-t border-slate-100">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-slate-800 truncate">
          Lịch trình và thời hạn
        </h3>

        {!showBacklog && (
          <button
            type="button"
            onClick={() =>
              onChangeScope(isSelectedDay ? 'full_week' : 'selected_day')
            }
            className="min-h-[44px] -my-2 px-2 -mr-2 rounded-lg text-[12px] font-medium text-[#2563EB] hover:bg-blue-50/70 whitespace-nowrap shrink-0 tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            {isSelectedDay
              ? `Cả tuần (${totalWeekCount})`
              : `Ngày ${formatShortDayMonth(selectedDate)}`}
          </button>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Chế độ xem lịch trình"
        className="mt-1.5 flex items-center gap-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={!showBacklog}
          onClick={() => setShowBacklog(false)}
          className={`min-h-[44px] px-3 rounded-xl text-[12.5px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
            !showBacklog
              ? 'bg-blue-50 text-[#2563EB]'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Lịch tuần
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={showBacklog}
          data-testid="overdue-backlog-tab"
          onClick={() => setShowBacklog(true)}
          className={`min-h-[44px] px-3 rounded-xl text-[12.5px] font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
            showBacklog
              ? 'bg-red-50 text-red-700'
              : overdueBacklogItems.length > 0
                ? 'text-red-700 hover:bg-red-50/70'
                : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Quá hạn từ tuần trước ({overdueBacklogItems.length})
        </button>
      </div>

      {listItems.length === 0 ? (
        <p className="mt-2.5 py-3 text-[12.5px] text-slate-400">
          {showBacklog
            ? 'Không có việc quá hạn từ các tuần trước.'
            : isSelectedDay
              ? `Không có sự kiện hoặc công việc đến hạn trong ngày ${formatShortDayMonth(
                  selectedDate,
                )}.`
              : 'Không có sự kiện hoặc công việc đến hạn trong tuần này.'}
        </p>
      ) : isSelectedDay || showBacklog ? (
        <ul className="mt-1.5 space-y-0.5">
          {visibleItems.map(renderAgendaRow)}
        </ul>
      ) : (
        <div
          className={`mt-2 space-y-3 ${
            isExpanded ? 'max-h-[360px] overflow-y-auto pr-1' : ''
          }`}
        >
          {groupedByDate.map((group) => (
            <div key={group.date}>
              <p className="text-[11.5px] font-semibold text-slate-400 uppercase tracking-wide tabular-nums mb-1">
                {getShortWeekdayLabel(group.date)}, {formatShortDayMonth(group.date)}
              </p>
              <ul className="space-y-0.5">
                {group.items.map(renderAgendaRow)}
              </ul>
            </div>
          ))}
        </div>
      )}

      {hasOverflowItems && (
        <div className="mt-1.5">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="w-full min-h-[44px] px-3 rounded-xl text-[12.5px] font-semibold text-[#2563EB] hover:bg-blue-50/70 active:bg-blue-100/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            {isExpanded ? 'Thu gọn danh sách' : `Xem thêm ${hiddenCount} mục`}
          </button>
        </div>
      )}
    </div>
  );
}
