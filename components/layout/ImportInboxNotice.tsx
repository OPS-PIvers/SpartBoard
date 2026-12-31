import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { Globe, X } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import type { ImportInboxItem } from '@/functions/src/shared/import/contract';
import { IconButton } from '@/components/common/IconButton';

interface ImportInboxNoticeProps {
  items: ImportInboxItem[];
  suppressed: boolean;
  onOpen: () => void;
  onDiscard: (ids: string[]) => void;
}

export const ImportInboxNotice: React.FC<ImportInboxNoticeProps> = ({
  items,
  suppressed,
  onOpen,
  onDiscard,
}) => {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const stale = [...hidden].filter((id) => !items.some((i) => i.id === id));
  if (stale.length > 0)
    setHidden(new Set([...hidden].filter((id) => !stale.includes(id))));
  const waiting = items.filter((item) => !hidden.has(item.id));
  if (suppressed || waiting.length === 0) return null;
  const count = items.length;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 right-4 z-dock flex items-center gap-3 rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-2 shadow-lg animate-in fade-in slide-in-from-bottom-2 duration-200"
    >
      <Globe className="h-4 w-4 shrink-0 text-brand-blue-primary" aria-hidden />
      <span className="text-sm text-slate-700">
        {count === 1
          ? '1 page sent from your browser'
          : `${count} pages sent from your browser`}
      </span>
      <Button
        type="button"
        onClick={onOpen}
        {...tourAttr('import-notice.open')}
        textCase="sentence"
        className="relative touch-target-expand"
      >
        Add to board
      </Button>
      <IconButton
        icon={<X className="h-4 w-4" />}
        label="Discard"
        size="sm"
        shape="square"
        onClick={() => {
          const ids = items.map((item) => item.id);
          setHidden(new Set(ids));
          onDiscard(ids);
        }}
      />
    </div>
  );
};
