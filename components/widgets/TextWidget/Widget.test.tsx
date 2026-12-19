import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TextWidget } from './index';
import { WidgetData, TextConfig, DEFAULT_GLOBAL_STYLE } from '@/types';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
  useIsWidgetSelected,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';

const mockUpdateWidget = vi.fn();
const mockSetSelectedWidgetId = vi.fn();

const mockShowPrompt = vi.fn();

vi.mock('@/context/dashboardCanvasStore');
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showPrompt: mockShowPrompt,
  }),
}));

const links = vi.hoisted(() => ({ enabled: false }));
vi.mock('@/components/common/links/useLinksEnabled', () => ({
  useLinksEnabled: () => links.enabled,
}));
vi.mock('@/components/common/links/LazyLinkDialog', () => ({
  LazyLinkDialog: (props: {
    isOpen: boolean;
    initialText: string;
    initialTarget?: unknown;
    onSave: (r: { text: string; target: unknown }) => void;
    onRemove?: () => void;
  }) =>
    props.isOpen ? (
      <div
        role="dialog"
        aria-label={`Link ${props.initialText}`}
        data-target={JSON.stringify(props.initialTarget ?? null)}
      >
        <button
          type="button"
          onClick={() =>
            props.onSave({
              text: props.initialText,
              target: { kind: 'url', url: 'https://new.org/' },
            })
          }
        >
          Save link
        </button>
        {props.onRemove && (
          <button type="button" onClick={props.onRemove}>
            Remove link
          </button>
        )}
      </div>
    ) : null,
}));

describe('TextWidget', () => {
  let execCommandMock: ReturnType<
    typeof vi.fn<
      (commandId: string, showUI?: boolean, value?: string) => boolean
    >
  >;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useDashboardActions).mockReturnValue({
      updateWidget: mockUpdateWidget,
      setSelectedWidgetId: mockSetSelectedWidgetId,
    } as unknown as DashboardActions);
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
    vi.mocked(useIsActiveBoardReadOnly).mockReturnValue(false);
    vi.mocked(useIsWidgetSelected).mockReturnValue(false);
    execCommandMock = vi.fn(
      (_commandId: string, _showUI?: boolean, _value?: string) => true
    );
    document.execCommand = execCommandMock;
  });

  const mockConfig: TextConfig = {
    content: 'Hello World',
    bgColor: '#fef9c3',
    fontSize: 18,
  };

  const mockWidget: WidgetData = {
    id: 'test-widget',
    type: 'text',
    x: 0,
    y: 0,
    w: 4,
    h: 4,
    z: 1,
    flipped: false,
    config: mockConfig,
  };

  it('renders content correctly', () => {
    render(<TextWidget widget={mockWidget} />);
    expect(screen.getByText('Hello World')).toBeInTheDocument();
  });

  it('shows toolbar when selected', async () => {
    vi.mocked(useIsWidgetSelected).mockReturnValue(true);
    render(<TextWidget widget={mockWidget} />);
    await waitFor(() => {
      expect(screen.getByTitle('Bold')).toBeInTheDocument();
    });
  });

  it('updates vertical alignment from the toolbar', async () => {
    vi.mocked(useIsWidgetSelected).mockReturnValue(true);

    render(<TextWidget widget={mockWidget} />);

    await waitFor(() => {
      expect(screen.getByTitle('Alignment & Layout')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTitle('Alignment & Layout'));
    fireEvent.click(screen.getByTitle('Align Bottom'));

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
      config: { ...mockConfig, verticalAlign: 'bottom' },
    });
  });

  it('hides toolbar when not selected', () => {
    vi.mocked(useIsWidgetSelected).mockReturnValue(false);
    render(<TextWidget widget={mockWidget} />);
    expect(screen.queryByTitle('Bold')).not.toBeInTheDocument();
  });

  it('does not bubble pointerdown from the formatting toolbar to ancestor handlers', async () => {
    vi.mocked(useIsWidgetSelected).mockReturnValue(true);

    const ancestorPointerDown = vi.fn();
    render(
      <div onPointerDown={ancestorPointerDown}>
        <TextWidget widget={mockWidget} />
      </div>
    );

    await waitFor(() => {
      expect(screen.getByTitle('Bold')).toBeInTheDocument();
    });

    fireEvent.pointerDown(screen.getByTitle('Bold'));

    expect(ancestorPointerDown).not.toHaveBeenCalled();
  });

  it('Ctrl+Shift+8 wraps inline-only editor content in a bulleted list', () => {
    render(<TextWidget widget={mockWidget} />);
    const editableDiv = screen
      .getByText('Hello World')
      .closest('div[contentEditable="true"]') as HTMLElement;
    expect(editableDiv).not.toBeNull();

    editableDiv.innerHTML = 'list me';
    const textNode = editableDiv.firstChild as Text;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, textNode.length);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);

    fireEvent.keyDown(editableDiv, { key: '8', shiftKey: true, ctrlKey: true });

    expect(editableDiv.querySelector('ul')).not.toBeNull();
    expect(editableDiv.querySelectorAll('li').length).toBe(1);
    expect(editableDiv.querySelector('li')?.textContent).toBe('list me');
  });

  it('triggers hyperlink prompt on Control+K', async () => {
    mockShowPrompt.mockResolvedValue('https://test.com');
    render(<TextWidget widget={mockWidget} />);
    const editableDiv = screen
      .getByText('Hello World')
      .closest('div[contentEditable="true"]');

    expect(editableDiv).not.toBeNull();
    if (editableDiv) {
      fireEvent.keyDown(editableDiv, { key: 'k', ctrlKey: true });
      await waitFor(() => {
        expect(mockShowPrompt).toHaveBeenCalled();
        expect(execCommandMock).toHaveBeenCalledWith(
          'createLink',
          false,
          'https://test.com'
        );
      });
    }
  });

  it('applies background color', () => {
    const { container } = render(<TextWidget widget={mockWidget} />);
    const overlay = container.querySelector('.absolute.inset-0');
    expect(overlay).toHaveStyle({ backgroundColor: '#fef9c3' });
  });

  it('applies font size', () => {
    const { container } = render(<TextWidget widget={mockWidget} />);
    const contentDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;
    const styleAttr = contentDiv.getAttribute('style') ?? '';
    expect(styleAttr).toContain('line-height: 1.5');
  });

  it('applies centered vertical alignment to the editor layout', () => {
    const centeredWidget: WidgetData = {
      ...mockWidget,
      config: { ...mockConfig, verticalAlign: 'center' },
    };

    const { container } = render(<TextWidget widget={centeredWidget} />);
    const alignmentWrapper = container.querySelector(
      '.min-h-full.w-full.flex.flex-col'
    ) as HTMLElement;

    expect(alignmentWrapper).toHaveStyle({ justifyContent: 'center' });
  });

  it('updates content on blur', () => {
    render(<TextWidget widget={mockWidget} />);
    const editableDiv = screen
      .getByText('Hello World')
      .closest('div[contentEditable="true"]');

    expect(editableDiv).not.toBeNull();
    if (editableDiv) {
      editableDiv.innerHTML = 'New Content';
      fireEvent.blur(editableDiv);
      expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
        config: { ...mockConfig, content: 'New Content' },
      });
    }
  });

  it('clears placeholder content when focused (empty content)', () => {
    const emptyWidget: WidgetData = {
      ...mockWidget,
      config: { ...mockConfig, content: '' },
    };
    const { container } = render(<TextWidget widget={emptyWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;

    expect(editableDiv).not.toBeNull();

    fireEvent.focus(editableDiv);

    expect(editableDiv.innerHTML).toBe('');
    expect(mockSetSelectedWidgetId).toHaveBeenCalledWith(
      String(emptyWidget.id)
    );
  });

  it('clears placeholder content when focused (placeholder content)', () => {
    const placeholderWidget: WidgetData = {
      ...mockWidget,
      config: { ...mockConfig, content: 'Click to edit...' },
    };
    const { container } = render(<TextWidget widget={placeholderWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;

    expect(editableDiv).not.toBeNull();
    expect(editableDiv.innerHTML).toBe('Click to edit...');

    fireEvent.focus(editableDiv);

    expect(editableDiv.innerHTML).toBe('');
    expect(mockSetSelectedWidgetId).toHaveBeenCalledWith(
      String(placeholderWidget.id)
    );
  });

  it('updates content when changed externally', () => {
    const { container, rerender } = render(<TextWidget widget={mockWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;
    expect(editableDiv).not.toBeNull();
    expect(editableDiv.innerHTML).toBe('Hello World');

    const updatedWidget = {
      ...mockWidget,
      config: { ...mockConfig, content: 'Updated External Content' },
    };

    rerender(<TextWidget widget={updatedWidget} />);

    expect(editableDiv.innerHTML).toBe('Updated External Content');
    expect(editableDiv.textContent).toBe('Updated External Content');
  });

  it('does not update DOM from external change when editing', () => {
    const { container, rerender } = render(<TextWidget widget={mockWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;
    expect(editableDiv).not.toBeNull();
    fireEvent.focus(editableDiv);
    editableDiv.innerHTML = 'My Edit';

    const updatedWidget = {
      ...mockWidget,
      config: { ...mockConfig, content: 'Updated External Content' },
    };

    rerender(<TextWidget widget={updatedWidget} />);

    expect(editableDiv.innerHTML).toBe('My Edit');
  });

  it('handles null/empty content correctly on mount and update', () => {
    const nullWidget = {
      ...mockWidget,
      config: { ...mockConfig, content: null as unknown as string },
    };
    const { container, rerender } = render(<TextWidget widget={nullWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;
    expect(editableDiv).not.toBeNull();
    expect(editableDiv.innerHTML).toBe('');

    const undefinedWidget = {
      ...mockWidget,
      config: { ...mockConfig, content: undefined as unknown as string },
    };
    rerender(<TextWidget widget={undefinedWidget} />);
    expect(editableDiv.innerHTML).toBe('');
  });

  it('updates content on input', () => {
    const { container } = render(<TextWidget widget={mockWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;

    expect(editableDiv).not.toBeNull();

    editableDiv.innerHTML = 'Immediate Save';
    fireEvent.input(editableDiv);

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
      config: { ...mockConfig, content: 'Immediate Save' },
    });
  });

  it('normalizes mixed bare-text-then-<div> structure during live editing', () => {
    const { container } = render(<TextWidget widget={mockWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;
    expect(editableDiv).not.toBeNull();

    editableDiv.innerHTML = 'First<div>Second</div>';
    fireEvent.input(editableDiv);

    const childTags = Array.from(editableDiv.childNodes).map((n) =>
      n.nodeType === Node.ELEMENT_NODE
        ? (n as HTMLElement).tagName
        : n.nodeType === Node.TEXT_NODE
          ? '#text'
          : '#other'
    );
    expect(childTags.every((t) => t !== '#text' && t !== 'BR')).toBe(true);
    expect(editableDiv.children.length).toBe(2);
    expect(editableDiv.textContent).toBe('FirstSecond');

    const lastCall = mockUpdateWidget.mock.lastCall;
    expect(lastCall).toBeDefined();
    if (lastCall) {
      const payload = lastCall[1] as { config: TextConfig };
      const savedContent = payload.config.content ?? '';
      expect(savedContent).not.toMatch(/^First</);
      expect(savedContent).toContain('<div>First</div>');
      expect(savedContent).toContain('<div>Second</div>');
    }
  });

  it('leaves already-uniform block structure alone on input', () => {
    const { container } = render(<TextWidget widget={mockWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;

    editableDiv.innerHTML = '<div>One</div><div>Two</div>';
    fireEvent.input(editableDiv);

    expect(editableDiv.innerHTML).toBe('<div>One</div><div>Two</div>');
  });

  it('wraps loose top-level text in a <div> on mount so drag-selection works across paragraphs', () => {
    const mixedWidget: WidgetData = {
      ...mockWidget,
      config: {
        ...mockConfig,
        content: 'First line<br/><div>Second line</div>Third line',
      },
    };
    const { container } = render(<TextWidget widget={mixedWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;

    const childTags = Array.from(editableDiv.childNodes).map((n) =>
      n.nodeType === Node.ELEMENT_NODE
        ? (n as HTMLElement).tagName
        : n.nodeType === Node.TEXT_NODE
          ? '#text'
          : '#other'
    );
    expect(childTags.every((t) => t !== '#text' && t !== 'BR')).toBe(true);
    expect(editableDiv.children.length).toBe(3);
    expect(editableDiv.textContent).toBe('First lineSecond lineThird line');
  });

  it('wraps a selection in a <ul> from Ctrl+Shift+8', () => {
    render(<TextWidget widget={mockWidget} />);
    const editableDiv = screen
      .getByText('Hello World')
      .closest('div[contentEditable="true"]');
    expect(editableDiv).not.toBeNull();
    if (!editableDiv) return;
    editableDiv.innerHTML = '<div>Line one</div><div>Line two</div>';
    const range = document.createRange();
    range.selectNodeContents(editableDiv);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);

    fireEvent.keyDown(editableDiv, {
      key: '8',
      code: 'Digit8',
      ctrlKey: true,
      shiftKey: true,
    });

    expect(editableDiv.querySelector('ul')).not.toBeNull();
    expect(editableDiv.querySelectorAll('li').length).toBe(2);
  });

  it('wraps a selection in a <ol> from Ctrl+Shift+7', () => {
    render(<TextWidget widget={mockWidget} />);
    const editableDiv = screen
      .getByText('Hello World')
      .closest('div[contentEditable="true"]');
    expect(editableDiv).not.toBeNull();
    if (!editableDiv) return;
    editableDiv.innerHTML = '<div>Line one</div><div>Line two</div>';
    const range = document.createRange();
    range.selectNodeContents(editableDiv);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);

    fireEvent.keyDown(editableDiv, {
      key: '7',
      code: 'Digit7',
      ctrlKey: true,
      shiftKey: true,
    });

    expect(editableDiv.querySelector('ol')).not.toBeNull();
    expect(editableDiv.querySelectorAll('li').length).toBe(2);
  });

  it('normalizes empty browser markup to empty string on input', () => {
    const { container } = render(<TextWidget widget={mockWidget} />);
    const editableDiv = container.querySelector(
      'div[contentEditable="true"]'
    ) as HTMLElement;

    expect(editableDiv).not.toBeNull();

    editableDiv.innerHTML = '<br>';
    fireEvent.input(editableDiv);

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
      config: { ...mockConfig, content: '' },
    });
    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);

    mockUpdateWidget.mockClear();

    editableDiv.innerHTML = '<div><br></div>';
    fireEvent.input(editableDiv);

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
      config: { ...mockConfig, content: '' },
    });
    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
  });
});

describe('TextWidget links', () => {
  const linkWidget: WidgetData = {
    id: 'note-1',
    type: 'text',
    x: 0,
    y: 0,
    w: 4,
    h: 4,
    z: 1,
    flipped: false,
    config: {
      content: '<div>Read the <a href="https://a.org/x">article</a></div>',
      bgColor: '#fef9c3',
      fontSize: 18,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    links.enabled = true;
    vi.mocked(useDashboardActions).mockReturnValue({
      updateWidget: mockUpdateWidget,
      setSelectedWidgetId: mockSetSelectedWidgetId,
    } as unknown as DashboardActions);
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
    vi.mocked(useIsActiveBoardReadOnly).mockReturnValue(false);
    vi.mocked(useIsWidgetSelected).mockReturnValue(false);
  });

  const selectInside = (node: Node, offset: number) => {
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  it('opens a link on click', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<TextWidget widget={linkWidget} />);
    fireEvent.click(screen.getByText('article'));
    expect(open).toHaveBeenCalledWith(
      'https://a.org/x',
      '_blank',
      'noopener,noreferrer'
    );
    open.mockRestore();
  });

  it('Ctrl+K in a link opens the dialog on that link and saves the change', () => {
    render(<TextWidget widget={linkWidget} />);
    const anchor = screen.getByText('article');
    selectInside(anchor.firstChild as Node, 2);
    fireEvent.keyDown(anchor, { key: 'k', ctrlKey: true });
    expect(mockShowPrompt).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Link article' });
    expect(JSON.parse(dialog.getAttribute('data-target') ?? 'null')).toEqual({
      kind: 'url',
      url: 'https://a.org/x',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(anchor.getAttribute('href')).toBe('https://new.org/');
    const calls = mockUpdateWidget.mock.calls as [
      string,
      { config: TextConfig },
    ][];
    expect(calls[calls.length - 1][1].config.content).toContain(
      'https://new.org/'
    );
  });

  it('Remove link keeps the words', () => {
    render(<TextWidget widget={linkWidget} />);
    const anchor = screen.getByText('article');
    selectInside(anchor.firstChild as Node, 1);
    fireEvent.keyDown(anchor, { key: 'k', ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/Read the article/)).toBeInTheDocument();
  });

  it('keeps the web address prompt when links are off', () => {
    links.enabled = false;
    mockShowPrompt.mockResolvedValue(null);
    render(<TextWidget widget={linkWidget} />);
    fireEvent.keyDown(screen.getByText('article'), { key: 'k', ctrlKey: true });
    expect(mockShowPrompt).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
