import { Button } from '@/components/common/Button';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FileText, Upload, ArrowLeft } from 'lucide-react';
import {
  collection,
  onSnapshot,
  doc,
  deleteDoc,
  query,
  orderBy,
  writeBatch,
  updateDoc,
} from 'firebase/firestore';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useStorage, MAX_PDF_SIZE_BYTES } from '@/hooks/useStorage';
import { useInSubShare } from '@/hooks/useShareContent';
import { WidgetData, PdfItem, PdfConfig, PdfPageStroke } from '@/types';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SortableRow } from './components/SortableRow';
import { tourAttr } from '@/config/tourAnchors';
import { useDialog } from '@/context/useDialog';
import { beginWidgetDrag, endWidgetDrag } from '@/utils/widgetDragFlag';
import { estimateFirestoreBytes } from '@/utils/firestoreDocSize';
import { PdfPageViewer } from './PdfPageViewer';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

/** Page drawing shares the board document with every other widget, so it stays well under the 1 MiB cap. */
export const PDF_DRAWING_MAX_BYTES = 250 * 1024;

export const PdfWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { updateWidget, addToast } = useDashboard();
  const { showConfirm } = useDialog();
  const { user } = useAuth();
  const { uploadAndRegisterPdf, deleteFile, uploading } = useStorage();
  const config = widget.config as PdfConfig;
  // The library behind this widget is the substitute's own account, which has
  // none of the teacher's PDFs in it. The open document rides the board.
  const inShare = useInSubShare();

  const [library, setLibrary] = useState<PdfItem[]>([]);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  // A file pdf.js can't read falls back to the browser's own viewer.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const strokeKey = config.activePdfId ?? config.activePdfUrl ?? '';
  // Drawing is saved on the teacher's own PDF so it outlives this widget; the board keeps a copy for shares.
  const ownsPdfDoc = !!user && !inShare && !!config.activePdfId;
  const libraryPdf = ownsPdfDoc
    ? library.find((p) => p.id === config.activePdfId)
    : undefined;
  const pageStrokes =
    libraryPdf?.pageStrokes ?? config.pageStrokes?.[strokeKey] ?? [];
  const docPending = ownsPdfDoc && !libraryLoaded;
  const savedStrokes = libraryPdf?.pageStrokes;

  // Keep the board copy in step with the PDF's drawing so shares see what the teacher sees.
  useEffect(() => {
    if (!savedStrokes || !strokeKey) return;
    const boardCopy = config.pageStrokes?.[strokeKey] ?? [];
    if (JSON.stringify(boardCopy) === JSON.stringify(savedStrokes)) return;
    const all = { ...(config.pageStrokes ?? {}) };
    if (savedStrokes.length > 0) all[strokeKey] = savedStrokes;
    else delete all[strokeKey];
    if (estimateFirestoreBytes(all) > PDF_DRAWING_MAX_BYTES) return;
    updateWidget(widget.id, { config: { pageStrokes: all } });
  }, [savedStrokes, strokeKey, config.pageStrokes, updateWidget, widget.id]);

  const saveStrokes = (next: PdfPageStroke[]) => {
    const all = { ...(config.pageStrokes ?? {}) };
    if (next.length > 0) all[strokeKey] = next;
    else delete all[strokeKey];
    updateWidget(widget.id, { config: { pageStrokes: all } });
    if (user && libraryPdf) {
      updateDoc(doc(db, 'users', user.uid, 'pdfs', libraryPdf.id), {
        pageStrokes: next,
      }).catch((err: unknown) => {
        console.error('Failed to save PDF drawing', err);
      });
    }
  };

  const handleAddStroke = (stroke: PdfPageStroke) => {
    // Until the library arrives a save would overwrite drawing made in another widget.
    if (docPending) return false;
    const next = [...pageStrokes, stroke];
    const all = { ...(config.pageStrokes ?? {}), [strokeKey]: next };
    if (estimateFirestoreBytes(all) > PDF_DRAWING_MAX_BYTES) {
      addToast(
        'Drawing limit reached. Undo or clear some drawing to keep going.',
        'error'
      );
      return false;
    }
    saveStrokes(next);
    return true;
  };

  const handleUndoStroke = () => {
    if (!docPending && pageStrokes.length > 0)
      saveStrokes(pageStrokes.slice(0, -1));
  };

  const handleClearStrokes = async () => {
    if (docPending || pageStrokes.length === 0) return;
    const confirmed = await showConfirm(
      'This will erase the drawing on every page of this PDF.',
      { title: 'Clear drawing', variant: 'danger', confirmLabel: 'Clear' }
    );
    if (confirmed) saveStrokes([]);
  };
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Firestore real-time sync for PDF library
  useEffect(() => {
    if (!user || inShare) return;
    const pdfsRef = collection(db, 'users', user.uid, 'pdfs');
    const q = query(
      pdfsRef,
      orderBy('order', 'asc'),
      orderBy('uploadedAt', 'desc')
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const pdfs = snapshot.docs.map(
          (d) => ({ ...d.data(), id: d.id }) as PdfItem
        );
        setLibrary(pdfs);
        setLibraryLoaded(true);
      },
      (err) => {
        // Drawing falls back to the board copy rather than staying locked.
        console.error('Failed to load PDF library', err);
        setLibraryLoaded(true);
      }
    );
    return () => unsubscribe();
  }, [user, inShare]);

  const handleOpen = (pdf: PdfItem) => {
    updateWidget(widget.id, {
      config: {
        ...config,
        activePdfId: pdf.id,
        activePdfUrl: pdf.storageUrl,
        activePdfName: pdf.name,
      },
    });
  };

  const handleBackToLibrary = (removedId?: string) => {
    const strokesLeft = { ...config.pageStrokes };
    if (removedId) delete strokesLeft[removedId];
    updateWidget(widget.id, {
      config: {
        ...config,
        ...(config.pageStrokes ? { pageStrokes: strokesLeft } : {}),
        activePdfId: null,
        activePdfUrl: null,
        activePdfName: null,
      },
    });
  };

  const handleUpload = async (file: File) => {
    if (!user) return;
    try {
      addToast('Uploading PDF…', 'info');
      const pdfData = await uploadAndRegisterPdf(user.uid, file);
      addToast(`"${pdfData.name}" saved to library`, 'success');
      // Auto-open the newly uploaded PDF
      updateWidget(widget.id, {
        config: {
          ...config,
          activePdfId: pdfData.id,
          activePdfUrl: pdfData.storageUrl,
          activePdfName: pdfData.name,
        },
      });
    } catch (err) {
      console.error(err);
      addToast('Upload failed', 'error');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      addToast('Please upload a PDF file.', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.size > MAX_PDF_SIZE_BYTES) {
      addToast('PDF is too large. Maximum size is 50MB.', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    void handleUpload(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDelete = async (id: string, storagePath: string) => {
    if (!user) return;
    const confirmed = await showConfirm('Remove this PDF from your library?', {
      title: 'Remove PDF',
      variant: 'danger',
      confirmLabel: 'Remove',
    });
    if (!confirmed) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'pdfs', id));
      // Best-effort storage delete (may fail if URL has expired)
      try {
        await deleteFile(storagePath);
      } catch {
        // non-fatal
      }
      // If this was the active PDF, go back to library
      if (config.activePdfId === id) {
        handleBackToLibrary(id);
      } else if (config.pageStrokes?.[id]) {
        const rest = { ...config.pageStrokes };
        delete rest[id];
        updateWidget(widget.id, { config: { pageStrokes: rest } });
      }
      addToast('PDF removed', 'info');
    } catch (err) {
      console.error(err);
      addToast('Failed to delete PDF', 'error');
    }
  };

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      endWidgetDrag();
      const { active, over } = event;
      if (!user || !over || active.id === over.id) return;

      const oldIndex = library.findIndex((p) => p.id === active.id);
      const newIndex = library.findIndex((p) => p.id === over.id);
      const reordered = arrayMove(library, oldIndex, newIndex);

      const batch = writeBatch(db);
      reordered.forEach((pdf, index) => {
        batch.update(doc(db, 'users', user.uid, 'pdfs', pdf.id), {
          order: index,
        });
      });

      try {
        await batch.commit();
      } catch (err) {
        console.error('Failed to save reorder', err);
      }
    },
    [library, user]
  );

  // --- VIEWER MODE ---
  if (config.activePdfUrl) {
    const activeUrl = config.activePdfUrl;
    const leading = (
      <>
        {!inShare && (
          <>
            <button
              onClick={() => handleBackToLibrary()}
              className="text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors shrink-0 flex items-center"
              style={{
                padding: 'min(4px, 1cqmin)',
                gap: 'min(4px, 1cqmin)',
              }}
              title="Back to library"
              {...tourAttr('pdf.back-to-library', widget.id, widget.type)}
            >
              <ArrowLeft
                style={{
                  width: 'min(14px, 3.5cqmin)',
                  height: 'min(14px, 3.5cqmin)',
                }}
              />
              <SectionLabel
                as="span"
                size="inherit"
                weight="black"
                tracking="wider"
                tone="inherit"
                block={false}
                style={{
                  fontSize:
                    'calc(min(9px, 2.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                Library
              </SectionLabel>
            </button>
            <div
              className="bg-slate-300"
              style={{ width: '1px', height: 'min(16px, 4cqmin)' }}
            />
          </>
        )}
        <span
          className="text-slate-600 font-bold truncate flex-1 min-w-0"
          style={{
            fontSize: 'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
          }}
          title={config.activePdfName ?? ''}
        >
          {config.activePdfName}
        </span>
      </>
    );

    if (failedUrl !== activeUrl) {
      return (
        <WidgetLayout
          padding="p-0"
          contentClassName="flex-1 min-h-0 flex flex-col"
          content={
            <PdfPageViewer
              key={activeUrl}
              url={activeUrl}
              title={config.activePdfName ?? 'PDF Viewer'}
              widgetId={widget.id}
              widgetType={widget.type}
              strokes={pageStrokes}
              onAddStroke={handleAddStroke}
              onUndo={handleUndoStroke}
              onClearAll={() => void handleClearStrokes()}
              onLoadFailed={() => setFailedUrl(activeUrl)}
              leading={leading}
            />
          }
        />
      );
    }

    return (
      <WidgetLayout
        padding="p-0"
        contentClassName="flex-1 min-h-0 flex flex-col"
        content={
          <div className="w-full h-full flex flex-col">
            {/* Compact header bar */}
            <div
              className="shrink-0 bg-slate-50 border-b border-slate-200 flex items-center"
              style={{
                gap: 'min(8px, 2cqmin)',
                padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
              }}
            >
              {leading}
            </div>

            {/* PDF iframe — browser renders PDF natively */}
            <iframe
              src={activeUrl}
              className="flex-1 w-full border-none bg-white"
              title={config.activePdfName ?? 'PDF Viewer'}
            />
          </div>
        }
      />
    );
  }

  if (inShare) {
    return (
      <ScaledEmptyState
        icon={FileText}
        title="No PDF"
        subtitle="This widget had no document open when it was shared."
      />
    );
  }

  // --- LIBRARY MODE ---
  return (
    <WidgetLayout
      padding="p-0"
      contentClassName="flex-1 min-h-0 flex flex-col overflow-hidden"
      header={
        <div
          className="shrink-0 flex items-center justify-between bg-white border-b border-slate-100"
          style={{ padding: 'min(14px, 3cqmin) min(16px, 3.5cqmin)' }}
        >
          <div>
            <h2
              className="font-black text-slate-800 tracking-tight uppercase"
              style={{
                fontSize:
                  'calc(min(16px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              PDF Library
            </h2>
            <SectionLabel
              as="p"
              size="inherit"
              tracking="wider"
              tone="faint"
              space="none"
              style={{
                fontSize:
                  'calc(min(9px, 2.5cqmin) * var(--widget-text-scale, 1))',
                marginTop: 'min(2px, 0.5cqmin)',
              }}
            >
              {library.length} document{library.length !== 1 ? 's' : ''}
            </SectionLabel>
          </div>

          <Button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            type="button"
            variant="danger-solid"
            size="sm"
            shape="xl"
            style={{
              padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
              gap: 'min(6px, 1.5cqmin)',
              fontSize:
                'calc(min(10px, 2.5cqmin) * var(--widget-text-scale, 1))',
            }}
            title="Upload PDF"
            {...tourAttr('pdf.upload', widget.id, widget.type)}
          >
            {uploading ? (
              <Spinner
                size="ml"
                style={{
                  width: 'min(14px, 3.5cqmin)',
                  height: 'min(14px, 3.5cqmin)',
                }}
              />
            ) : (
              <Upload
                style={{
                  width: 'min(14px, 3.5cqmin)',
                  height: 'min(14px, 3.5cqmin)',
                }}
              />
            )}
            {uploading ? 'Uploading…' : 'Upload'}
          </Button>

          {/* no-tour-anchor: hidden file input opened by the Upload button */}
          <input
            type="file"
            ref={fileInputRef}
            accept="application/pdf"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
      }
      content={
        <div
          className="flex-1 w-full h-full overflow-y-auto custom-scrollbar flex flex-col"
          style={{ padding: 'min(12px, 3cqmin)', gap: 'min(8px, 2cqmin)' }}
        >
          {library.length === 0 ? (
            <ScaledEmptyState
              icon={FileText}
              title="No PDFs yet"
              subtitle="Upload a PDF or drag one onto the board."
            />
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={beginWidgetDrag}
              onDragEnd={handleDragEnd}
              onDragCancel={endWidgetDrag}
            >
              <SortableContext
                items={library.map((p) => p.id)}
                strategy={verticalListSortingStrategy}
              >
                {library.map((pdf, index) => (
                  <SortableRow
                    key={pdf.id}
                    pdf={pdf}
                    index={index}
                    onOpen={handleOpen}
                    onDelete={handleDelete}
                  />
                ))}
              </SortableContext>
            </DndContext>
          )}
        </div>
      }
      footer={
        <div
          className="shrink-0 text-center font-black text-slate-400 uppercase tracking-widest border-t border-slate-100"
          style={{
            padding: 'min(8px, 2cqmin)',
            fontSize: 'calc(min(9px, 2.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Drag a PDF onto the board to add it.
        </div>
      }
    />
  );
};
