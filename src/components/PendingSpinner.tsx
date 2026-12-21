import { Loader2 } from 'lucide-react';

/** UAT-01 / A1-02: replaces the 19px checkbox box while a status change is in flight. */
export function PendingSpinner() {
  return (
    <span
      data-testid="checkbox-pending-spinner"
      className="w-[19px] h-[19px] flex items-center justify-center text-slate-600"
      aria-hidden="true"
    >
      <Loader2 className="w-[19px] h-[19px] animate-spin motion-reduce:animate-none" />
    </span>
  );
}
