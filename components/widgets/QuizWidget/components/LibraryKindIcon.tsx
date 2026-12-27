import React from 'react';
import { ClipboardList, Library } from 'lucide-react';
import type { DistrictLibraryKind } from '@/types/districtLibrary';

export const LibraryKindIcon: React.FC<{ kind: DistrictLibraryKind }> = ({
  kind,
}) => {
  const Icon = kind === 'quiz' ? ClipboardList : Library;
  return (
    <span
      aria-hidden
      className={`flex h-full w-full items-center justify-center ${
        kind === 'quiz'
          ? 'bg-emerald-100 text-emerald-700'
          : 'bg-slate-100 text-slate-600'
      }`}
    >
      <Icon
        style={{ width: 'min(22px, 6cqmin)', height: 'min(22px, 6cqmin)' }}
      />
    </span>
  );
};
