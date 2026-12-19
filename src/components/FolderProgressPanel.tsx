import type { FolderProgress } from '../types/dashboard';
import { FolderProgressItem } from './FolderProgressItem';

interface FolderProgressPanelProps {
  folders: FolderProgress[];
  onSelectFolder: (folderId: string, triggerElement: HTMLButtonElement) => void;
}

export function FolderProgressPanel({
  folders,
  onSelectFolder,
}: FolderProgressPanelProps) {
  const totalChildFolders = folders.reduce(
    (sum, item) => sum + item.children.length,
    0,
  );

  return (
    <section
      aria-label="Tiến độ hồ sơ"
      className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 min-w-0"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">
          Tiến độ hồ sơ
        </h2>
        <span className="text-[12px] font-medium text-slate-400 tabular-nums whitespace-nowrap">
          {folders.length} lớn · {totalChildFolders} con
        </span>
      </div>

      <div className="mt-3.5 space-y-4">
        {folders.map((folderItem) => (
          <FolderProgressItem
            key={folderItem.folder.id}
            item={folderItem}
            onSelectFolder={onSelectFolder}
          />
        ))}
      </div>
    </section>
  );
}
