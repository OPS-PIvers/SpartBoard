import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';
import { describe, it, vi, expect, beforeEach, Mock } from 'vitest';
import { PdfWidget } from './PdfWidget';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useStorage } from '@/hooks/useStorage';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { noSubShareKey } from '@/tests/testHelpers/subShareContent';
import * as firestore from 'firebase/firestore';
import { WidgetData } from '@/types';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

// --- Module mocks ---

vi.mock('@/context/useAuth');
vi.mock('@/context/useDashboard');
vi.mock('@/hooks/useStorage');
vi.mock('firebase/firestore');
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/previewUsage', () => ({ markPreviewUsed: vi.fn() }));

const viewerProps = vi.hoisted(() => ({
  current: null as null | Record<string, (...args: never[]) => unknown>,
}));
vi.mock('./PdfPageViewer', () => ({
  PdfPageViewer: (props: Record<string, (...args: never[]) => unknown>) => {
    viewerProps.current = props;
    return <div data-testid="page-viewer" />;
  },
}));

const mockShowConfirm = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn().mockResolvedValue(undefined),
    showConfirm: mockShowConfirm,
    showPrompt: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  closestCenter: vi.fn(),
  KeyboardSensor: vi.fn(),
  PointerSensor: vi.fn(),
  useSensor: vi.fn(),
  useSensors: vi.fn(() => []),
}));

vi.mock('@dnd-kit/sortable', () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  sortableKeyboardCoordinates: vi.fn(),
  verticalListSortingStrategy: vi.fn(),
  arrayMove: vi.fn((arr: unknown[], from: number, to: number) => {
    const result = [...arr];
    result.splice(to, 0, result.splice(from, 1)[0]);
    return result;
  }),
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    transform: null,
    transition: null,
    isDragging: false,
  }),
}));

vi.mock('@dnd-kit/utilities', () => ({
  CSS: { Transform: { toString: vi.fn(() => '') } },
}));

// --- Fixtures ---

const mockUser = { uid: 'test-uid' };

const baseWidget: WidgetData = {
  id: 'widget-1',
  type: 'pdf',
  config: { activePdfId: null, activePdfUrl: null, activePdfName: null },
  w: 600,
  h: 750,
  x: 0,
  y: 0,
  z: 0,
  flipped: false,
};

const makePdf = (overrides: Record<string, unknown> = {}) => ({
  id: 'pdf-1',
  name: 'Lesson Plan.pdf',
  storagePath: 'https://drive.google.com/file/d/abc123/view',
  storageUrl: 'https://drive.google.com/file/d/abc123/preview',
  size: 512000,
  uploadedAt: 1000,
  order: 0,
  ...overrides,
});

// --- Helpers ---

const mockUpdateWidget = vi.fn();
const mockAddToast = vi.fn();
const mockUploadAndRegisterPdf = vi.fn();
const mockDeleteFile = vi.fn();

function setupMocks({
  pdfDocs = [] as ReturnType<typeof makePdf>[],
  uploading = false,
  pageDrawing = false,
} = {}) {
  (useAuth as unknown as Mock).mockReturnValue({
    user: mockUser,
    canAccessFeature: (id: string) => pageDrawing && id === 'pdf-page-drawing',
  });
  (useDashboard as unknown as Mock).mockReturnValue({
    updateWidget: mockUpdateWidget,
    addToast: mockAddToast,
  });
  (useStorage as unknown as Mock).mockReturnValue({
    uploadAndRegisterPdf: mockUploadAndRegisterPdf,
    deleteFile: mockDeleteFile,
    uploading,
  });

  (firestore.collection as unknown as Mock).mockReturnValue('collection-ref');
  (firestore.query as unknown as Mock).mockReturnValue('query-ref');
  (firestore.orderBy as unknown as Mock).mockReturnValue('orderby-ref');
  (firestore.doc as unknown as Mock).mockReturnValue('doc-ref');
  (firestore.updateDoc as unknown as Mock).mockResolvedValue(undefined);
  (firestore.writeBatch as unknown as Mock).mockReturnValue({
    set: vi.fn(),
    update: vi.fn(),
    commit: vi.fn().mockResolvedValue(undefined),
  });

  (firestore.onSnapshot as unknown as Mock).mockImplementation(
    (_q: unknown, cb: (snap: { docs: unknown[] }) => void) => {
      cb({
        docs: pdfDocs.map((pdf) => ({ data: () => pdf, id: pdf.id })),
      });
      return vi.fn();
    }
  );
}

// --- Tests ---

describe('PdfWidget', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockShowConfirm.mockResolvedValue(true);
  });

  it('renders library view with empty state when no PDFs exist', () => {
    setupMocks();
    render(<PdfWidget widget={baseWidget} />);

    expect(screen.getByText('PDF Library')).toBeInTheDocument();
    expect(screen.getByText('No PDFs yet')).toBeInTheDocument();
    expect(
      screen.getByText('Upload a PDF or drag one onto the board.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upload/i })).toBeInTheDocument();
  });

  it('renders library items with names and sizes', () => {
    setupMocks({
      pdfDocs: [
        makePdf({ id: 'pdf-1', name: 'Lesson Plan.pdf', size: 512000 }),
        makePdf({
          id: 'pdf-2',
          name: 'Homework.pdf',
          size: 1024 * 1024 * 2,
          order: 1,
        }),
      ],
    });
    render(<PdfWidget widget={baseWidget} />);

    expect(screen.getByText('Lesson Plan.pdf')).toBeInTheDocument();
    expect(screen.getByText('Homework.pdf')).toBeInTheDocument();
    expect(screen.getByText('2 documents')).toBeInTheDocument();
  });

  it('shows singular document count for one PDF', () => {
    setupMocks({ pdfDocs: [makePdf()] });
    render(<PdfWidget widget={baseWidget} />);

    expect(screen.getByText('1 document')).toBeInTheDocument();
  });

  it('opens PDF viewer when Open button is clicked', () => {
    const pdf = makePdf();
    setupMocks({ pdfDocs: [pdf] });
    render(<PdfWidget widget={baseWidget} />);

    fireEvent.click(screen.getByTitle('Open PDF'));

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'widget-1',
      expect.objectContaining({
        config: expect.objectContaining({
          activePdfId: 'pdf-1',
          activePdfUrl: pdf.storageUrl,
          activePdfName: pdf.name,
        }) as unknown,
      }) as unknown
    );
  });

  it('renders viewer mode with iframe when activePdfUrl is set', () => {
    setupMocks();
    const viewerWidget: WidgetData = {
      ...baseWidget,
      config: {
        activePdfId: 'pdf-1',
        activePdfUrl: 'https://drive.google.com/file/d/abc123/preview',
        activePdfName: 'Lesson Plan.pdf',
      },
    };
    const { container } = render(<PdfWidget widget={viewerWidget} />);

    const iframe = container.querySelector('iframe');
    expect(iframe).toBeInTheDocument();
    expect(iframe).toHaveAttribute(
      'src',
      'https://drive.google.com/file/d/abc123/preview'
    );
    expect(screen.getByText('Lesson Plan.pdf')).toBeInTheDocument();
  });

  it('navigates back to library from viewer mode', () => {
    setupMocks();
    const viewerWidget: WidgetData = {
      ...baseWidget,
      config: {
        activePdfId: 'pdf-1',
        activePdfUrl: 'https://example.com/file.pdf',
        activePdfName: 'My Doc.pdf',
      },
    };
    render(<PdfWidget widget={viewerWidget} />);

    fireEvent.click(screen.getByTitle('Back to library'));

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'widget-1',
      expect.objectContaining({
        config: expect.objectContaining({
          activePdfId: null,
          activePdfUrl: null,
          activePdfName: null,
        }) as unknown,
      }) as unknown
    );
  });

  it('uploads a valid PDF and auto-opens it', async () => {
    setupMocks();
    const returnedPdf = {
      id: 'new-pdf',
      name: 'New File.pdf',
      storageUrl: 'https://example.com/new.pdf',
    };
    mockUploadAndRegisterPdf.mockResolvedValue(returnedPdf);

    const { container } = render(<PdfWidget widget={baseWidget} />);
    const fileInput = container.querySelector('input[type="file"]');
    expect(fileInput).not.toBeNull();

    const pdfFile = new File(['%PDF-1.4'], 'New File.pdf', {
      type: 'application/pdf',
    });

    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    }

    await waitFor(() => {
      expect(mockUploadAndRegisterPdf).toHaveBeenCalledWith(
        'test-uid',
        pdfFile
      );
    });
    await waitFor(() => {
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'widget-1',
        expect.objectContaining({
          config: expect.objectContaining({
            activePdfId: 'new-pdf',
            activePdfName: 'New File.pdf',
          }) as unknown,
        }) as unknown
      );
    });
  });

  it('rejects a non-PDF file and shows error toast', () => {
    setupMocks();
    const { container } = render(<PdfWidget widget={baseWidget} />);
    const fileInput = container.querySelector('input[type="file"]');

    const imageFile = new File(['data'], 'photo.png', { type: 'image/png' });
    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [imageFile] } });
    }

    expect(mockAddToast).toHaveBeenCalledWith(
      'Please upload a PDF file.',
      'error'
    );
    expect(mockUploadAndRegisterPdf).not.toHaveBeenCalled();
  });

  it('rejects an oversized PDF file and shows error toast', () => {
    setupMocks();
    const { container } = render(<PdfWidget widget={baseWidget} />);
    const fileInput = container.querySelector('input[type="file"]');

    const bigFile = new File(['x'.repeat(100)], 'huge.pdf', {
      type: 'application/pdf',
    });
    Object.defineProperty(bigFile, 'size', {
      value: 51 * 1024 * 1024,
      writable: false,
    });
    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [bigFile] } });
    }

    expect(mockAddToast).toHaveBeenCalledWith(
      'PDF is too large. Maximum size is 50MB.',
      'error'
    );
    expect(mockUploadAndRegisterPdf).not.toHaveBeenCalled();
  });

  it('deletes a PDF from Firestore and cleans up storage', async () => {
    const pdf = makePdf();
    setupMocks({ pdfDocs: [pdf] });
    (firestore.deleteDoc as unknown as Mock).mockResolvedValue(undefined);
    mockDeleteFile.mockResolvedValue(undefined);

    render(<PdfWidget widget={baseWidget} />);

    const deleteBtn = screen.getByTitle('Delete PDF');
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(firestore.deleteDoc).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(mockDeleteFile).toHaveBeenCalledWith(pdf.storagePath);
    });
    expect(mockAddToast).toHaveBeenCalledWith('PDF removed', 'info');
  });

  it('cancels deletion when confirm is dismissed', async () => {
    setupMocks({ pdfDocs: [makePdf()] });
    mockShowConfirm.mockResolvedValueOnce(false);

    render(<PdfWidget widget={baseWidget} />);
    fireEvent.click(screen.getByTitle('Delete PDF'));

    await waitFor(() => {
      expect(firestore.deleteDoc).not.toHaveBeenCalled();
    });
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  describe('page drawing', () => {
    const stroke = (page: number) => ({
      page,
      color: '#000',
      width: 0.01,
      points: [{ x: 0.1, y: 0.2 }],
    });
    const openWidget = (
      pageStrokes?: Record<string, ReturnType<typeof stroke>[]>
    ): WidgetData => ({
      ...baseWidget,
      config: {
        activePdfId: 'pdf-1',
        activePdfUrl: 'https://drive.google.com/file/d/abc123/preview',
        activePdfName: 'Lesson Plan.pdf',
        ...(pageStrokes ? { pageStrokes } : {}),
      },
    });
    const call = (name: string, ...args: unknown[]) =>
      act(() => {
        void (viewerProps.current?.[name] as (...a: unknown[]) => unknown)(
          ...args
        );
      });

    beforeEach(() => {
      viewerProps.current = null;
    });

    it('keeps the browser viewer while the preview is off', () => {
      setupMocks();
      const { container } = render(<PdfWidget widget={openWidget()} />);
      expect(container.querySelector('iframe')).toBeInTheDocument();
      expect(screen.queryByTestId('page-viewer')).not.toBeInTheDocument();
    });

    it('shows the page viewer with this PDF’s drawing when the preview is on', () => {
      setupMocks({ pageDrawing: true });
      const { container } = render(
        <PdfWidget
          widget={openWidget({ 'pdf-1': [stroke(2)], other: [stroke(1)] })}
        />
      );
      expect(screen.getByTestId('page-viewer')).toBeInTheDocument();
      expect(container.querySelector('iframe')).not.toBeInTheDocument();
      expect(viewerProps.current?.strokes).toEqual([stroke(2)]);
    });

    it('falls back to the browser viewer when the file can’t be read', () => {
      setupMocks({ pageDrawing: true });
      const { container } = render(<PdfWidget widget={openWidget()} />);
      call('onLoadFailed');
      expect(container.querySelector('iframe')).toBeInTheDocument();
    });

    it('saves a new stroke under the open PDF and keeps other PDFs’ drawing', () => {
      setupMocks({ pageDrawing: true });
      render(
        <PdfWidget
          widget={openWidget({ 'pdf-1': [stroke(1)], other: [stroke(3)] })}
        />
      );
      call('onAddStroke', stroke(4));
      expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
        config: expect.objectContaining({
          pageStrokes: { 'pdf-1': [stroke(1), stroke(4)], other: [stroke(3)] },
        }) as unknown,
      });
    });

    it('refuses a stroke past the size limit', () => {
      setupMocks({ pageDrawing: true });
      const big = {
        ...stroke(1),
        points: Array.from({ length: 13000 }, (_, i) => ({ x: i, y: i })),
      };
      render(<PdfWidget widget={openWidget({ 'pdf-1': [big] })} />);
      call('onAddStroke', stroke(2));
      expect(mockUpdateWidget).not.toHaveBeenCalled();
      expect(mockAddToast).toHaveBeenCalledWith(
        'Drawing limit reached. Undo or clear some drawing to keep going.',
        'error'
      );
    });

    it('undo removes the newest stroke on any page', () => {
      setupMocks({ pageDrawing: true });
      render(
        <PdfWidget widget={openWidget({ 'pdf-1': [stroke(1), stroke(5)] })} />
      );
      call('onUndo');
      expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
        config: expect.objectContaining({
          pageStrokes: { 'pdf-1': [stroke(1)] },
        }) as unknown,
      });
    });

    it('clear asks first, then removes every page of the open PDF', async () => {
      setupMocks({ pageDrawing: true });
      render(
        <PdfWidget
          widget={openWidget({ 'pdf-1': [stroke(1)], other: [stroke(2)] })}
        />
      );
      call('onClearAll');
      await waitFor(() =>
        expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
          config: expect.objectContaining({
            pageStrokes: { other: [stroke(2)] },
          }) as unknown,
        })
      );
      expect(mockShowConfirm).toHaveBeenCalled();
    });

    it('clear does nothing when the answer is no', async () => {
      setupMocks({ pageDrawing: true });
      mockShowConfirm.mockResolvedValueOnce(false);
      render(<PdfWidget widget={openWidget({ 'pdf-1': [stroke(1)] })} />);
      call('onClearAll');
      await waitFor(() => expect(mockShowConfirm).toHaveBeenCalled());
      expect(mockUpdateWidget).not.toHaveBeenCalled();
    });

    it('a reopened widget shows the drawing saved on the PDF', () => {
      setupMocks({
        pageDrawing: true,
        pdfDocs: [makePdf({ pageStrokes: [stroke(3)] })],
      });
      render(<PdfWidget widget={openWidget()} />);
      expect(viewerProps.current?.strokes).toEqual([stroke(3)]);
    });

    it('a reopened widget copies the PDF’s drawing onto the board for shares', () => {
      setupMocks({
        pageDrawing: true,
        pdfDocs: [makePdf({ pageStrokes: [stroke(3)] })],
      });
      render(<PdfWidget widget={openWidget()} />);
      expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
        config: { pageStrokes: { 'pdf-1': [stroke(3)] } },
      });
    });

    it('leaves the board copy alone when it already matches', () => {
      setupMocks({
        pageDrawing: true,
        pdfDocs: [makePdf({ pageStrokes: [stroke(3)] })],
      });
      render(<PdfWidget widget={openWidget({ 'pdf-1': [stroke(3)] })} />);
      expect(mockUpdateWidget).not.toHaveBeenCalled();
    });

    it('the PDF’s saved drawing wins over an older board copy', () => {
      setupMocks({
        pageDrawing: true,
        pdfDocs: [makePdf({ pageStrokes: [] })],
      });
      render(<PdfWidget widget={openWidget({ 'pdf-1': [stroke(1)] })} />);
      expect(viewerProps.current?.strokes).toEqual([]);
    });

    it('saves a new stroke on the PDF as well as the board', () => {
      setupMocks({
        pageDrawing: true,
        pdfDocs: [makePdf({ pageStrokes: [stroke(1)] })],
      });
      render(<PdfWidget widget={openWidget()} />);
      call('onAddStroke', stroke(2));
      expect(firestore.doc).toHaveBeenCalledWith(
        {},
        'users',
        'test-uid',
        'pdfs',
        'pdf-1'
      );
      expect(firestore.updateDoc).toHaveBeenCalledWith('doc-ref', {
        pageStrokes: [stroke(1), stroke(2)],
      });
      expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
        config: expect.objectContaining({
          pageStrokes: { 'pdf-1': [stroke(1), stroke(2)] },
        }) as unknown,
      });
    });

    it('clearing saves an empty drawing on the PDF', async () => {
      setupMocks({
        pageDrawing: true,
        pdfDocs: [makePdf({ pageStrokes: [stroke(1)] })],
      });
      render(<PdfWidget widget={openWidget()} />);
      call('onClearAll');
      await waitFor(() =>
        expect(firestore.updateDoc).toHaveBeenCalledWith('doc-ref', {
          pageStrokes: [],
        })
      );
    });

    it('holds drawing until the library has loaded', () => {
      setupMocks({ pageDrawing: true });
      (firestore.onSnapshot as unknown as Mock).mockImplementation(() =>
        vi.fn()
      );
      render(<PdfWidget widget={openWidget({ 'pdf-1': [stroke(2)] })} />);
      let saved: unknown;
      act(() => {
        saved = (viewerProps.current?.onAddStroke as (s: unknown) => unknown)(
          stroke(1)
        );
      });
      expect(saved).toBe(false);
      call('onUndo');
      expect(mockUpdateWidget).not.toHaveBeenCalled();
      expect(firestore.updateDoc).not.toHaveBeenCalled();
    });

    it('removing a PDF from the library drops its drawing', async () => {
      setupMocks({ pdfDocs: [makePdf({ id: 'gone' })] });
      render(
        <PdfWidget
          widget={{
            ...baseWidget,
            config: {
              ...baseWidget.config,
              pageStrokes: { gone: [stroke(1)], kept: [stroke(2)] },
            },
          }}
        />
      );
      fireEvent.click(screen.getByTitle('Delete PDF'));
      await waitFor(() =>
        expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
          config: expect.objectContaining({
            pageStrokes: { kept: [stroke(2)] },
          }) as unknown,
        })
      );
    });
  });

  describe('inside a sub share', () => {
    function InShare({ children }: { children: React.ReactNode }) {
      return (
        <SubShareContentContext.Provider
          value={subShareContextValue({
            shareId: 'share-1',
            version: 0,
            load: vi.fn() as never,
            loadKey: noSubShareKey,
          })}
        >
          {children}
        </SubShareContentContext.Provider>
      );
    }

    const open: WidgetData = {
      ...baseWidget,
      config: {
        activePdfId: 'pdf-1',
        activePdfUrl: 'https://storage/lesson.pdf?token=a',
        activePdfName: 'Lesson Plan.pdf',
      },
    };

    // The URL rides the board snapshot and carries its own Storage token.
    it('shows the teacher’s open document with no way back to a library', () => {
      setupMocks({ pdfDocs: [makePdf()] });
      render(<PdfWidget widget={open} />, { wrapper: InShare });

      expect(screen.getByText('Lesson Plan.pdf')).toBeInTheDocument();
      expect(screen.queryByTitle('Back to library')).not.toBeInTheDocument();
      // No listener against the substitute's own pdfs collection.
      expect(firestore.onSnapshot).not.toHaveBeenCalled();
    });

    it('says so rather than showing the substitute their own library', () => {
      setupMocks({ pdfDocs: [makePdf()] });
      render(<PdfWidget widget={baseWidget} />, { wrapper: InShare });

      expect(screen.getByText('No PDF')).toBeInTheDocument();
      expect(screen.queryByText('PDF Library')).not.toBeInTheDocument();
      expect(screen.queryByTitle('Upload PDF')).not.toBeInTheDocument();
    });
  });
});
