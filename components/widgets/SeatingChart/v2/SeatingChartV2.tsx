import React, { useState } from 'react';
import type { SeatingChartConfig, WidgetData } from '@/types';
import { printHtmlDocument } from '@/utils/printHtmlDocument';
import { SeatingRulesModal } from '../SeatingRulesModal';
import { getActivePlan } from '../seatingPlans';
import { useSeatingEditor } from './useSeatingEditor';
import { ShellDocked } from './EditorShells';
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

const Editor: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const editor = useSeatingEditor(widget);
  const [rulesOpen, setRulesOpen] = useState(false);
  const classRoster = editor.rosterMode === 'class';

  const print = (everyClass: boolean) => {
    const active = getActivePlan(editor.config);
    const planName =
      active &&
      plansForClass(editor.config, editor.rosterId).some(
        (p) => p.id === active.id
      )
        ? active.name
        : undefined;
    const pages = [
      {
        className: editor.roster?.name,
        planName,
        occupantsBySeat: editor.occupantsBySeat,
      },
      ...(everyClass
        ? editor.otherSeatedClasses.map((r) => ({
            className: r.name,
            occupantsBySeat: editor.occupantsForClass(r.id),
          }))
        : []),
    ];
    try {
      printHtmlDocument(
        buildRoomPrint({
          title: widget.customTitle?.trim()
            ? widget.customTitle.trim()
            : 'Seating chart',
          date: new Date(),
          room: editor.room,
          frontSide: editor.frontSide,
          furniture: editor.furniture,
          showPhotos: editor.showPhotos,
          pages,
        })
      );
    } catch (err) {
      editor.addToast(
        err instanceof Error ? err.message : 'Printing failed.',
        'error'
      );
    }
  };

  return (
    <>
      <ShellDocked
        editor={editor}
        onPrint={print}
        {...(classRoster ? { onOpenRules: () => setRulesOpen(true) } : {})}
      />
      {classRoster && (
        <SeatingRulesModal
          widgetId={widget.id}
          isOpen={rulesOpen}
          onClose={() => setRulesOpen(false)}
          students={editor.allStudents.map((s) => ({
            id: s.id,
            label: s.listName,
          }))}
          rules={editor.config.seatingRules ?? {}}
          onChange={(next) => editor.patch({ seatingRules: next })}
        />
      )}
    </>
  );
};

/** The rebuilt Seating Chart, behind the seating-chart-v2 preview. */
export const SeatingChartV2: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const demo = import.meta.env.DEV ? window.__seatingDemoPhotos : undefined;
  if (demo)
    return (
      <MemoryStudentPhotosProvider initial={demo}>
        <Editor widget={widget} />
      </MemoryStudentPhotosProvider>
    );
  return (
    <DriveStudentPhotosProvider
      enabled={(widget.config as SeatingChartConfig).showPhotos !== false}
    >
      <Editor widget={widget} />
    </DriveStudentPhotosProvider>
  );
};
