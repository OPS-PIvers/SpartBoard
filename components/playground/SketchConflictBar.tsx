import React from 'react';
import { Button } from '@/components/common/Button';
import { tourAttr } from '@/config/tourAnchors';
import type { SketchEditor } from './useSketchEditor';

export const SketchConflictBar: React.FC<{ editor: SketchEditor }> = ({
  editor,
}) => (
  <div className="pointer-events-none absolute inset-x-0 top-14 z-50 flex justify-center px-3">
    <div
      role="alert"
      className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-lg border border-amber-300 bg-amber-100 px-3 py-2 text-sm text-amber-900 shadow-lg"
    >
      <p className="font-semibold">This sketch was changed somewhere else.</p>
      <div className="flex items-center gap-2">
        <Button
          {...tourAttr('playground.conflict-reload')}
          type="button"
          size="sm"
          textCase="sentence"
          variant="outline"
          onClick={editor.reloadTheirs}
        >
          Reload
        </Button>
        <Button
          {...tourAttr('playground.conflict-keep')}
          type="button"
          size="sm"
          textCase="sentence"
          onClick={editor.keepMine}
        >
          Keep mine
        </Button>
      </div>
    </div>
  </div>
);
