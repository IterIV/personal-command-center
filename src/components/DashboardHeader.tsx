import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  CalendarClock,
  CheckSquare,
  FolderClosed,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  ShieldOff,
} from 'lucide-react';
import type { IsoDateString } from '../types/dashboard';
import { formatVietnameseFullDate } from '../utils/dateUtils';

interface DashboardHeaderProps {
  today: IsoDateString;
  createButtonRef: RefObject<HTMLButtonElement | null>;
  isRefreshing?: boolean;
  isCreateDisabled?: boolean;
  onRefresh: () => void;
  onOpenCreateTask: () => void;
  onOpenCreateFolder: () => void;
  onOpenCreateEvent: () => void;
  onLogout?: () => void;
  onLogoutAll?: () => void;
}

const CREATE_MENU_ITEMS = [
  {
    id: 'task',
    label: 'Công việc',
    icon: CheckSquare,
  },
  {
    id: 'folder',
    label: 'Hồ sơ',
    icon: FolderClosed,
  },
  {
    id: 'event',
    label: 'Sự kiện',
    icon: CalendarClock,
  },
] as const;

export function DashboardHeader({
  today,
  createButtonRef,
  isRefreshing = false,
  isCreateDisabled = false,
  onRefresh,
  onOpenCreateTask,
  onOpenCreateFolder,
  onOpenCreateEvent,
  onLogout,
  onLogoutAll,
}: DashboardHeaderProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSessionMenuOpen, setIsSessionMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const sessionMenuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isMenuOpen && !isSessionMenuOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        isMenuOpen &&
        menuContainerRef.current &&
        !menuContainerRef.current.contains(target)
      ) {
        setIsMenuOpen(false);
      }
      if (
        isSessionMenuOpen &&
        sessionMenuContainerRef.current &&
        !sessionMenuContainerRef.current.contains(target)
      ) {
        setIsSessionMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        setIsSessionMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen, isSessionMenuOpen]);

  const handleRefreshClick = () => {
    if (isRefreshing) {
      return;
    }
    onRefresh();
  };

  const handleSelectMenuItem = (
    item: (typeof CREATE_MENU_ITEMS)[number],
  ) => {
    setIsMenuOpen(false);
    if (item.id === 'task') {
      onOpenCreateTask();
    } else if (item.id === 'folder') {
      onOpenCreateFolder();
    } else if (item.id === 'event') {
      onOpenCreateEvent();
    }
  };

  return (
    <header className="flex items-start sm:items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase leading-none">
          PERSONAL COMMAND CENTER
        </p>
        <h1 className="mt-1 text-[22px] sm:text-[24px] font-bold tracking-tight text-slate-900 leading-tight">
          Tổng quan công việc
        </h1>
        <p className="mt-0.5 text-[13px] font-medium text-slate-500 tabular-nums">
          {formatVietnameseFullDate(today)}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0 pt-0.5 sm:pt-0">
        <button
          type="button"
          onClick={handleRefreshClick}
          disabled={isRefreshing}
          aria-busy={isRefreshing}
          aria-label="Đồng bộ dữ liệu mới nhất"
          title="Đồng bộ dữ liệu mới nhất"
          className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-white border border-slate-200/90 text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 disabled:cursor-wait transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 shrink-0"
        >
          <RefreshCw
            className={`w-[18px] h-[18px] ${
              isRefreshing ? 'animate-spin text-[#2563EB]' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {(onLogout !== undefined || onLogoutAll !== undefined) && (
          <div className="relative" ref={sessionMenuContainerRef}>
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                setIsSessionMenuOpen((prev) => !prev);
              }}
              aria-label="Phiên đăng nhập và đăng xuất"
              title="Phiên đăng nhập và đăng xuất"
              aria-haspopup="menu"
              aria-expanded={isSessionMenuOpen}
              className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-white border border-slate-200/90 text-slate-700 hover:bg-slate-50 active:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 shrink-0"
            >
              <Lock className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>

            {isSessionMenuOpen && (
              <div
                role="menu"
                aria-label="Tùy chọn phiên đăng nhập"
                className="absolute right-0 mt-2 w-64 rounded-xl bg-white border border-slate-200 shadow-lg shadow-slate-900/5 py-1.5 z-30"
              >
                <div className="px-3 py-1.5 border-b border-slate-100">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    Phiên bảo mật
                  </p>
                </div>
                <div className="py-1">
                  {onLogout !== undefined && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsSessionMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full min-h-[44px] px-3 py-2 flex items-center gap-2.5 text-left text-[13.5px] text-slate-800 hover:bg-slate-50 active:bg-slate-100 cursor-pointer transition-colors"
                    >
                      <LogOut
                        className="w-4 h-4 shrink-0 text-slate-600"
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-slate-900 leading-snug">
                          Đăng xuất
                        </span>
                        <span className="block text-[11.5px] text-slate-500 leading-snug">
                          Khóa phiên trên thiết bị này
                        </span>
                      </span>
                    </button>
                  )}

                  {onLogoutAll !== undefined && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsSessionMenuOpen(false);
                        onLogoutAll();
                      }}
                      className="w-full min-h-[44px] px-3 py-2 flex items-center gap-2.5 text-left text-[13.5px] text-red-700 hover:bg-red-50/80 active:bg-red-100/70 cursor-pointer transition-colors"
                    >
                      <ShieldOff
                        className="w-4 h-4 shrink-0 text-red-600"
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-red-700 leading-snug">
                          Đăng xuất tất cả thiết bị
                        </span>
                        <span className="block text-[11.5px] text-red-600/80 leading-snug">
                          Thu hồi mọi phiên đang hoạt động
                        </span>
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="relative" ref={menuContainerRef}>
          <button
            ref={createButtonRef}
            type="button"
            disabled={isCreateDisabled}
            onClick={() => {
              setIsSessionMenuOpen(false);
              setIsMenuOpen((prev) => !prev);
            }}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] disabled:opacity-60 disabled:cursor-not-allowed text-white text-[13.5px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Plus className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
            <span>Tạo mới</span>
          </button>

          {isMenuOpen && (
            <div
              role="menu"
              aria-label="Chọn loại nội dung tạo mới"
              className="absolute right-0 mt-2 w-60 rounded-xl bg-white border border-slate-200 shadow-lg shadow-slate-900/5 py-1.5 z-30"
            >
              <div className="px-3 py-1.5 border-b border-slate-100">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                  Loại nội dung
                </p>
              </div>
              <div className="py-1">
                {CREATE_MENU_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectMenuItem(item)}
                      className="w-full min-h-[44px] px-3 py-2 flex items-center gap-2.5 text-left text-[13.5px] text-slate-800 hover:bg-blue-50/70 active:bg-blue-100/60 cursor-pointer transition-colors"
                    >
                      <Icon
                        className="w-4 h-4 shrink-0 text-[#2563EB]"
                        aria-hidden="true"
                      />
                      <span className="font-medium text-slate-900 truncate">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
