import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** Secondary details of a detail drawer, closed by default (F08-05/07). */
export function CollapsibleInfo({
  id,
  title = 'Thông tin khác',
  children,
}: {
  id: string;
  title?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-slate-200/80">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={id}
        className="w-full min-h-[44px] flex items-center justify-between gap-2 text-[13px] font-semibold text-slate-600 pcc-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
      >
        <span>{title}</span>
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className="pb-2 space-y-2 text-[13px] leading-[1.5]">
          {children}
        </div>
      )}
    </div>
  );
}
