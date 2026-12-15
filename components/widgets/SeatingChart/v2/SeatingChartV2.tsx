import React, { useState } from 'react';
import type { WidgetData } from '@/types';
import { printHtmlDocument } from '@/utils/printHtmlDocument';
import { SeatingRulesModal } from '../SeatingRulesModal';
import { getActivePlan } from '../seatingPlans';
import { useSeatingEditor } from './useSeatingEditor';
import {
  ShellDocked,
  ShellFloating,
  ShellFullEditor,
  type ShellProps,
} from './EditorShells';
import {
  DriveStudentPhotosProvider,
  MemoryStudentPhotosProvider,
} from './studentPhotos';
import { buildRoomPrint } from './printRoom';
import { plansForClass } from './seats';

declare global {
  interface Window {
    /** Dev harness only: photo URLs by photo key. */
    __seatingDemoPhotos?: Record<string, string>;
  }
}

type ShellId = 'a' | 'b' | 'c';

// Dev only, while Paul picks a layout: localStorage.seatingChartShell = 'a' | 'b' | 'c'.
const devShell = (): ShellId => {
  if (!import.meta.env.DEV) return 'a';
  const v = localStorage.getItem('seatingChartShell');
  return v === 'b' || v === 'c' ? v : 'a';
};

const SHELLS: Record<ShellId, React.FC<ShellProps>> = {
  a: ShellDocked,
  b: ShellFloating,
  c: ShellFullEditor,
};

const Editor: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const editor = useSeatingEditor(widget);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [shell] = useState(devShell);
  const Shell = SHELLS[shell];
  const classRoster = editor.rosterMode === 'class';

  const print = () => {
    const active = getActivePlan(editor.config);
    const planName =
      active && plansForClass(editor.config, editor.rosterId).some((p) => p.id === active.id)
        ? active.name
        : undefined;
    try {
      printHtmlDocument(
        buildRoomPrint({
          title: widget.customTitle?.trim() || 'Seating chart',
          date: new Date(),
          room: editor.room,
          furniture: editor.furniture,
          showPhotos: editor.showPhotos,
          pages: [
            {
              className: editor.roster?.name,
              planName,
              occupantsBySeat: editor.occupantsBySeat,
            },
          ],
        })
      );
    } catch (err) {
      editor.addToast(err instanceof Error ? err.message : 'Printing failed.', 'error');
    }
  };

  return (
    <>
      <Shell
        editor={editor}
        onPrint={print}
        {...(classRoster ? { onOpenRules: () => setRulesOpen(true) } : {})}
      />
      {classRoster && (
        <SeatingRulesModal
          widgetId={widget.id}
          isOpen={rulesOpen}
          onClose={() => setRulesOpen(false)}
          students={editor.allStudents.map((s) => ({ id: s.id, label: s.listName }))}
          rules={editor.config.seatingRules ?? {}}
          onChange={(next) => editor.patch({ seatingRules: next })}
        />
      )}
    </>
  );
};

/** The rebuilt Seating Chart, behind the seating-chart-v2 preview. */
export const SeatingChartV2: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const demo = import.meta.env.DEV ? window.__seatingDemoPhotos : undefined;
  if (demo)
    return (
      <MemoryStudentPhotosProvider initial={demo}>
        <Editor widget={widget} />
      </MemoryStudentPhotosProvider>
    );
  return (
    <DriveStudentPhotosProvider enabled>
      <Editor widget={widget} />
    </DriveStudentPhotosProvider>
  );
};
