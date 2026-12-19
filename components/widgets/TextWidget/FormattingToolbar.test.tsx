import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { FormattingToolbar } from './FormattingToolbar';
import { FONT_COLOR_PRESETS } from '@/config/widgetAppearance';
import { Z_INDEX } from '@/config/zIndex';

const mockShowPrompt = vi.fn();
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showPrompt: mockShowPrompt,
  }),
}));

describe('FormattingToolbar', () => {
  beforeAll(() => {
    global.ResizeObserver = vi.fn(function () {
      return {
        observe: vi.fn(),
        unobserve: vi.fn(),
        disconnect: vi.fn(),
      };
    });
  });

  const mockEditorRef = {
    current: document.createElement('div'),
  } as React.RefObject<HTMLDivElement>;
  const mockVerticalAlignChange = vi.fn();
  const mockSuppressInputRef = { current: false };
  const mockOnContentChange = vi.fn();
  const mockOnBgColorChange = vi.fn();
  let execCommandMock: ReturnType<
    typeof vi.fn<
      (commandId: string, showUI?: boolean, value?: string) => boolean
    >
  >;

  const defaultProps = {
    editorRef: mockEditorRef,
    configFontSize: 18,
    verticalAlign: 'top' as const,
    onVerticalAlignChange: mockVerticalAlignChange,
    suppressInputRef: mockSuppressInputRef,
    onContentChange: mockOnContentChange,
    bgColor: '#fef9c3',
    onBgColorChange: mockOnBgColorChange,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockSuppressInputRef.current = false;
    execCommandMock = vi.fn(
      (_commandId: string, _showUI?: boolean, _value?: string) => true
    );
    document.execCommand = execCommandMock;
  });

  it('renders all main formatting buttons', () => {
    render(<FormattingToolbar {...defaultProps} />);
    expect(screen.getByTitle('Bold')).toBeInTheDocument();
    expect(screen.getByTitle('Italic')).toBeInTheDocument();
    expect(screen.getByTitle('Underline')).toBeInTheDocument();
    expect(screen.getByTitle('Hyperlink (Ctrl+K)')).toBeInTheDocument();
    expect(screen.getByTitle(/Bulleted List/)).toBeInTheDocument();
    expect(screen.getByTitle(/Numbered List/)).toBeInTheDocument();
    expect(screen.getByTitle('Alignment & Layout')).toBeInTheDocument();
    expect(screen.getByTitle('Colors')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Alignment & Layout'));
    expect(screen.getByTitle('Align Left')).toBeInTheDocument();
    expect(screen.getByTitle('Align Center')).toBeInTheDocument();
    expect(screen.getByTitle('Align Right')).toBeInTheDocument();
    expect(screen.getByTitle('Decrease Indent')).toBeInTheDocument();
    expect(screen.getByTitle('Increase Indent')).toBeInTheDocument();
    expect(screen.getByTitle('Align Top')).toBeInTheDocument();
    expect(screen.getByTitle('Align Middle')).toBeInTheDocument();
    expect(screen.getByTitle('Align Bottom')).toBeInTheDocument();
  });

  it('calls execCommand when bold button is clicked', () => {
    render(<FormattingToolbar {...defaultProps} />);
    const boldButton = screen.getByTitle('Bold');
    fireEvent.click(boldButton);
    expect(execCommandMock).toHaveBeenCalledWith('bold', false, '');
  });

  it('opens font family menu and selects a font', () => {
    render(<FormattingToolbar {...defaultProps} />);
    const fontButton = screen.getByTitle('Font Family');
    fireEvent.click(fontButton);
    const lexendFont = screen.getByText('Lexend');
    fireEvent.click(lexendFont);

    expect(execCommandMock).toHaveBeenCalledWith(
      'fontName',
      false,
      'Lexend, sans-serif'
    );
  });

  it('layers the Colors menu above the popover-level toolbar', () => {
    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle('Colors'));
    const menu = screen
      .getByText('Font Color')
      .closest('[data-widget-portal]') as HTMLElement;
    expect(menu).toHaveClass('z-popover-menu');
    expect(menu).not.toHaveClass('z-dropdown');
    expect(Z_INDEX.popoverMenu).toBeGreaterThan(Z_INDEX.toolMenu);
    expect(menu.style.position).toBe('fixed');
  });

  it('wraps selection in <span style="font-size:Xpx"> when + is clicked', () => {
    const editor = document.createElement('div');
    const text = document.createTextNode('hello');
    editor.appendChild(text);
    document.body.appendChild(editor);

    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    const initialRange = document.createRange();
    initialRange.selectNodeContents(text);

    let currentRange: Range = initialRange;
    const mockSelection = {
      get anchorNode() {
        return currentRange.startContainer;
      },
      get rangeCount() {
        return 1;
      },
      getRangeAt: () => currentRange,
      removeAllRanges: vi.fn(),
      addRange: vi.fn((r: Range) => {
        currentRange = r;
      }),
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection);

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    fireEvent.click(screen.getByTitle('Increase font size'));

    const span = editor.querySelector<HTMLElement>('span[style*="font-size"]');
    expect(span).not.toBeNull();
    expect(span?.style.fontSize).toBe('19px');
    expect(span?.textContent).toBe('hello');
    expect(mockOnContentChange).toHaveBeenCalled();

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('increments by +1px per click, not to xx-large', () => {
    const editor = document.createElement('div');
    const text = document.createTextNode('hello');
    editor.appendChild(text);
    document.body.appendChild(editor);

    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    const initialRange = document.createRange();
    initialRange.selectNodeContents(text);

    let currentRange: Range = initialRange;
    const mockSelection = {
      get anchorNode() {
        return currentRange.startContainer;
      },
      get rangeCount() {
        return 1;
      },
      getRangeAt: () => currentRange,
      removeAllRanges: vi.fn(),
      addRange: vi.fn((r: Range) => {
        currentRange = r;
      }),
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection);

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    const increaseButton = screen.getByTitle('Increase font size');
    fireEvent.click(increaseButton);
    fireEvent.click(increaseButton);
    fireEvent.click(increaseButton);

    const spans = editor.querySelectorAll<HTMLElement>(
      'span[style*="font-size"]'
    );
    expect(spans.length).toBeGreaterThan(0);
    const innermost = spans[spans.length - 1];
    expect(innermost.style.fontSize).toBe('21px');
    expect(innermost.textContent).toBe('hello');
    expect(editor.innerHTML).not.toContain('xx-large');

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  const setupMultiBlockEditor = () => {
    const editor = document.createElement('div');
    const text1 = document.createTextNode('text1');
    editor.appendChild(text1);
    const div2 = document.createElement('div');
    div2.appendChild(document.createTextNode('line2'));
    editor.appendChild(div2);
    const div3 = document.createElement('div');
    div3.appendChild(document.createTextNode('line3'));
    editor.appendChild(div3);
    document.body.appendChild(editor);

    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    const initialRange = document.createRange();
    initialRange.selectNodeContents(editor);

    let currentRange: Range = initialRange;
    const mockSelection = {
      get anchorNode() {
        return currentRange.startContainer;
      },
      get rangeCount() {
        return 1;
      },
      getRangeAt: () => currentRange,
      removeAllRanges: vi.fn(),
      addRange: vi.fn((r: Range) => {
        currentRange = r;
      }),
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection);

    return { editor, editorRef };
  };

  it('applyFontSize wraps every text run on multi-block select-all without nesting div in span', () => {
    const { editor, editorRef } = setupMultiBlockEditor();

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    fireEvent.click(screen.getByTitle('Increase font size'));

    expect(editor.querySelectorAll('span > div').length).toBe(0);

    const spans = editor.querySelectorAll<HTMLElement>(
      'span[style*="font-size"]'
    );
    expect(spans.length).toBe(3);
    spans.forEach((s) => expect(s.style.fontSize).toBe('19px'));
    expect(Array.from(spans).map((s) => s.textContent)).toEqual([
      'text1',
      'line2',
      'line3',
    ]);

    const directChildren = Array.from(editor.children);
    expect(directChildren.length).toBe(3);
    expect(directChildren[0].tagName).toBe('SPAN');
    expect(directChildren[0].textContent).toBe('text1');
    expect(directChildren[1].tagName).toBe('DIV');
    expect(directChildren[1].textContent).toBe('line2');
    expect(directChildren[2].tagName).toBe('DIV');
    expect(directChildren[2].textContent).toBe('line3');

    expect(mockOnContentChange).toHaveBeenCalled();

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('Bold on multi-block select-all wraps each text run with font-weight span', () => {
    const { editor, editorRef } = setupMultiBlockEditor();

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    fireEvent.click(screen.getByTitle('Bold'));

    const spans = editor.querySelectorAll<HTMLElement>(
      'span[style*="font-weight"]'
    );
    expect(spans.length).toBe(3);
    spans.forEach((s) => expect(s.style.fontWeight).toBe('bold'));
    expect(Array.from(spans).map((s) => s.textContent)).toEqual([
      'text1',
      'line2',
      'line3',
    ]);

    expect(editor.querySelectorAll('span > div').length).toBe(0);
    expect(mockOnContentChange).toHaveBeenCalled();
    expect(execCommandMock).not.toHaveBeenCalledWith('bold', false, '');

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('Bold clicked twice on multi-block select-all toggles off (no leftover wrapper spans)', () => {
    const { editor, editorRef } = setupMultiBlockEditor();

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    const boldButton = screen.getByTitle('Bold');

    fireEvent.click(boldButton);
    expect(editor.querySelectorAll('span[style*="font-weight"]').length).toBe(
      3
    );

    fireEvent.click(boldButton);
    expect(editor.querySelectorAll('span[style*="font-weight"]').length).toBe(
      0
    );
    expect(editor.querySelectorAll('span').length).toBe(0);
    expect(editor.textContent).toBe('text1line2line3');
    const directChildren = Array.from(editor.children);
    expect(directChildren.length).toBe(2);
    expect(directChildren[0].tagName).toBe('DIV');
    expect(directChildren[1].tagName).toBe('DIV');

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('foreColor applied twice on multi-block select-all does not stack nested color spans', () => {
    const { editor, editorRef } = setupMultiBlockEditor();

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    const firstColor = FONT_COLOR_PRESETS[0].name;
    const secondColor = FONT_COLOR_PRESETS[FONT_COLOR_PRESETS.length - 1].name;
    expect(firstColor).not.toBe(secondColor);

    fireEvent.click(screen.getByTitle('Colors'));
    fireEvent.click(screen.getByLabelText(`Font Color: ${firstColor}`));
    fireEvent.click(screen.getByTitle('Colors'));
    fireEvent.click(screen.getByLabelText(`Font Color: ${secondColor}`));

    const colorSpans = editor.querySelectorAll<HTMLElement>(
      'span[style*="color"]'
    );
    expect(colorSpans.length).toBe(3);
    colorSpans.forEach((s) => {
      expect(s.style.color).not.toBe('');
      let cur: HTMLElement | null = s.parentElement;
      while (cur && cur !== editor) {
        expect(cur.style.color).toBe('');
        cur = cur.parentElement;
      }
    });

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('Bold on selection spanning nested blocks (inside a blockquote) wraps each text run', () => {
    const editor = document.createElement('div');
    const blockquote = document.createElement('blockquote');
    const innerDiv1 = document.createElement('div');
    const innerText1 = document.createTextNode('inner1');
    innerDiv1.appendChild(innerText1);
    const innerDiv2 = document.createElement('div');
    const innerText2 = document.createTextNode('inner2');
    innerDiv2.appendChild(innerText2);
    blockquote.appendChild(innerDiv1);
    blockquote.appendChild(innerDiv2);
    editor.appendChild(blockquote);
    document.body.appendChild(editor);

    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    const initialRange = document.createRange();
    initialRange.setStart(innerText1, 0);
    initialRange.setEnd(innerText2, innerText2.length);
    expect(initialRange.commonAncestorContainer).toBe(blockquote);

    let currentRange: Range = initialRange;
    const mockSelection = {
      get anchorNode() {
        return currentRange.startContainer;
      },
      get rangeCount() {
        return 1;
      },
      getRangeAt: () => currentRange,
      removeAllRanges: vi.fn(),
      addRange: vi.fn((r: Range) => {
        currentRange = r;
      }),
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection);

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    fireEvent.click(screen.getByTitle('Bold'));

    const spans = editor.querySelectorAll<HTMLElement>(
      'span[style*="font-weight"]'
    );
    expect(spans.length).toBe(2);
    expect(Array.from(spans).map((s) => s.textContent)).toEqual([
      'inner1',
      'inner2',
    ]);
    expect(editor.querySelectorAll('span > div').length).toBe(0);
    expect(execCommandMock).not.toHaveBeenCalledWith('bold', false, '');

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('calls showPrompt when link button is clicked', async () => {
    mockShowPrompt.mockResolvedValue('https://google.com');
    render(<FormattingToolbar {...defaultProps} />);
    const linkButton = screen.getByTitle('Hyperlink (Ctrl+K)');

    fireEvent.mouseDown(linkButton);
    fireEvent.click(linkButton);

    expect(mockShowPrompt).toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(execCommandMock).toHaveBeenCalledWith(
        'createLink',
        false,
        'https://google.com'
      );
    });
  });

  it('updates vertical alignment from toolbar buttons', () => {
    render(<FormattingToolbar {...defaultProps} />);

    fireEvent.click(screen.getByTitle('Alignment & Layout'));
    fireEvent.click(screen.getByTitle('Align Bottom'));

    expect(mockVerticalAlignChange).toHaveBeenCalledWith('bottom');
  });

  it('calls execCommand when italic button is clicked', () => {
    render(<FormattingToolbar {...defaultProps} />);
    const italicButton = screen.getByTitle('Italic');
    fireEvent.click(italicButton);
    expect(execCommandMock).toHaveBeenCalledWith('italic', false, '');
  });

  it('calls execCommand when underline button is clicked', () => {
    render(<FormattingToolbar {...defaultProps} />);
    const underlineButton = screen.getByTitle('Underline');
    fireEvent.click(underlineButton);
    expect(execCommandMock).toHaveBeenCalledWith('underline', false, '');
  });

  it('opens alignment popout with all sections', () => {
    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle('Alignment & Layout'));
    expect(screen.getByText('Justify')).toBeInTheDocument();
    expect(screen.getByText('Vertical')).toBeInTheDocument();
    expect(screen.getByText('Indent')).toBeInTheDocument();
  });

  it('executes justifyCenter from alignment popout', () => {
    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle('Alignment & Layout'));
    fireEvent.click(screen.getByTitle('Align Center'));
    expect(execCommandMock).toHaveBeenCalledWith('justifyCenter', false, '');
  });

  it('opens color popout with three sections', () => {
    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle('Colors'));
    expect(screen.getByText('Font Color')).toBeInTheDocument();
    expect(screen.getByText('Highlight')).toBeInTheDocument();
    expect(screen.getByText('Background')).toBeInTheDocument();
  });

  it('offers five font and highlight presets plus a custom picker', () => {
    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle('Colors'));
    expect(screen.getAllByLabelText(/^Font Color: /)).toHaveLength(5);
    expect(screen.getAllByLabelText(/^Highlight: /)).toHaveLength(5);
    expect(screen.getByLabelText('Custom font color')).toBeInTheDocument();
    expect(screen.getByLabelText('Custom highlight color')).toBeInTheDocument();
    expect(screen.getByLabelText('No highlight')).toBeInTheDocument();
  });

  it('calls onBgColorChange when background color swatch is clicked', () => {
    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle('Colors'));
    fireEvent.click(screen.getByLabelText('Background: Yellow'));
    expect(mockOnBgColorChange).toHaveBeenCalledWith('#fef9c3');
  });

  it('drops note background and vertical alignment when the drawer owns them', () => {
    const {
      verticalAlign: _va,
      onVerticalAlignChange: _onVa,
      bgColor: _bg,
      onBgColorChange: _onBg,
      ...selectionOnly
    } = defaultProps;
    render(<FormattingToolbar {...selectionOnly} />);
    fireEvent.click(screen.getByTitle('Colors'));
    expect(screen.getAllByLabelText(/^Font Color: /)).toHaveLength(5);
    expect(screen.queryByLabelText('Background: Yellow')).toBeNull();
    fireEvent.click(screen.getByTitle('Alignment & Layout'));
    expect(screen.getByTitle('Align Left')).toBeInTheDocument();
    expect(screen.queryByTitle('Align Top')).toBeNull();
  });

  it('wraps the selected blocks in a <ul> when the bulleted-list button is clicked', () => {
    const editor = mockEditorRef.current;
    if (!editor) throw new Error('mockEditorRef.current is null');
    editor.innerHTML = '<div>Alpha</div><div>Beta</div>';
    document.body.appendChild(editor);
    const range = document.createRange();
    range.selectNodeContents(editor);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);

    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle(/Bulleted List/));

    expect(editor.querySelector('ul')).not.toBeNull();
    expect(editor.querySelectorAll('li').length).toBe(2);
    document.body.removeChild(editor);
  });

  it('wraps inline-only editor content in a bulleted list', () => {
    const editor = mockEditorRef.current;
    if (!editor) throw new Error('mockEditorRef.current is null');
    editor.innerHTML = 'hello world';
    document.body.appendChild(editor);
    const textNode = editor.firstChild as Text;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, textNode.length);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);

    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle(/Bulleted List/));

    expect(editor.querySelector('ul')).not.toBeNull();
    expect(editor.querySelectorAll('li').length).toBe(1);
    expect(editor.querySelector('li')?.textContent).toBe('hello world');
    document.body.removeChild(editor);
  });

  it('wraps a single inline element in a numbered list', () => {
    const editor = mockEditorRef.current;
    if (!editor) throw new Error('mockEditorRef.current is null');
    editor.innerHTML = '<b>Bold text</b>';
    document.body.appendChild(editor);
    const range = document.createRange();
    range.selectNodeContents(editor);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);

    render(<FormattingToolbar {...defaultProps} />);
    fireEvent.click(screen.getByTitle(/Numbered List/));

    expect(editor.querySelector('ol')).not.toBeNull();
    expect(editor.querySelectorAll('li').length).toBe(1);
    expect(editor.querySelector('li b')?.textContent).toBe('Bold text');
    document.body.removeChild(editor);
  });

  const renderToolbarWithCapturedSelection = (innerHTML: string) => {
    const editor = document.createElement('div');
    editor.innerHTML = innerHTML;
    document.body.appendChild(editor);
    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    const textNode = editor.firstChild as Text;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, textNode.length);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);
    act(() => {
      document.dispatchEvent(new Event('selectionchange'));
    });

    return { editor };
  };

  it('wraps inline-only content in a bulleted list when the selection was captured before the click', () => {
    const { editor } = renderToolbarWithCapturedSelection('hello world');

    fireEvent.click(screen.getByTitle(/Bulleted List/));

    expect(editor.querySelector('ul')).not.toBeNull();
    expect(editor.querySelectorAll('li').length).toBe(1);
    expect(editor.querySelector('li')?.textContent).toBe('hello world');

    document.body.removeChild(editor);
  });

  it('wraps inline-only content in a numbered list when the selection was captured before the click', () => {
    const { editor } = renderToolbarWithCapturedSelection('hello world');

    fireEvent.click(screen.getByTitle(/Numbered List/));

    expect(editor.querySelector('ol')).not.toBeNull();
    expect(editor.querySelectorAll('li').length).toBe(1);
    expect(editor.querySelector('li')?.textContent).toBe('hello world');

    document.body.removeChild(editor);
  });

  it('toggles a bulleted list off after toggling it on with the selection captured', () => {
    const { editor } = renderToolbarWithCapturedSelection('hello world');

    const bulletButton = screen.getByTitle(/Bulleted List/);
    fireEvent.click(bulletButton);
    expect(editor.querySelector('ul')).not.toBeNull();

    const li = editor.querySelector('li');
    if (!li || !li.firstChild) throw new Error('li firstChild missing');
    const range = document.createRange();
    range.setStart(li.firstChild, 0);
    range.setEnd(li.firstChild, (li.firstChild as Text).length);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    sel.removeAllRanges();
    sel.addRange(range);
    act(() => {
      document.dispatchEvent(new Event('selectionchange'));
    });

    fireEvent.click(bulletButton);

    expect(editor.querySelector('ul')).toBeNull();
    expect(editor.querySelector('ol')).toBeNull();
    expect(editor.textContent).toBe('hello world');

    document.body.removeChild(editor);
  });

  it('normalizes blocks before installing the saved selection on the list path', () => {
    const { editor } = renderToolbarWithCapturedSelection('hello world');

    const events: string[] = [];
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() unavailable');
    const originalAddRange = sel.addRange.bind(sel);
    sel.addRange = (r: Range) => {
      events.push('addRange');
      originalAddRange(r);
    };
    const originalInsertBefore = editor.insertBefore.bind(editor);
    editor.insertBefore = <T extends Node>(node: T, ref: Node | null): T =>
      (() => {
        events.push('insertBefore');
        return originalInsertBefore(node, ref);
      })();

    fireEvent.click(screen.getByTitle(/Bulleted List/));

    const firstInsertBefore = events.indexOf('insertBefore');
    const firstAddRange = events.indexOf('addRange');
    expect(firstInsertBefore).toBeGreaterThanOrEqual(0);
    expect(firstAddRange).toBeGreaterThanOrEqual(0);
    expect(firstInsertBefore).toBeLessThan(firstAddRange);

    document.body.removeChild(editor);
  });

  it('reflects list toggle state via aria-pressed', () => {
    const queryCommandStateMock = vi.fn(
      (cmd: string) => cmd === 'insertUnorderedList'
    );
    document.queryCommandState = queryCommandStateMock;

    const editor = document.createElement('div');
    const text = document.createTextNode('hello');
    editor.appendChild(text);
    document.body.appendChild(editor);

    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    const range = document.createRange();
    range.selectNodeContents(text);
    const mockSelection = {
      anchorNode: text,
      rangeCount: 1,
      getRangeAt: () => range,
      removeAllRanges: vi.fn(),
      addRange: vi.fn(),
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection);

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    act(() => {
      document.dispatchEvent(new Event('selectionchange'));
    });

    expect(screen.getByTitle(/Bulleted List/)).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByTitle(/Numbered List/)).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('syncs font size display when configFontSize changes', () => {
    const { rerender } = render(<FormattingToolbar {...defaultProps} />);
    const fontSizeInput = screen.getByLabelText('Font size');
    expect(fontSizeInput).toHaveValue('18');

    rerender(<FormattingToolbar {...defaultProps} configFontSize={24} />);
    expect(fontSizeInput).toHaveValue('24');
  });

  it('detects inline font-size from ancestor span', () => {
    const editor = document.createElement('div');
    const span = document.createElement('span');
    span.style.fontSize = '32px';
    const text = document.createTextNode('hello');
    span.appendChild(text);
    editor.appendChild(span);
    document.body.appendChild(editor);

    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    const range = document.createRange();
    range.selectNodeContents(text);

    const mockSelection = {
      anchorNode: text,
      rangeCount: 1,
      getRangeAt: () => range,
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection);

    render(<FormattingToolbar {...defaultProps} editorRef={editorRef} />);

    act(() => {
      document.dispatchEvent(new Event('selectionchange'));
    });

    const fontSizeInput = screen.getByLabelText('Font size');
    expect(fontSizeInput).toHaveValue('32');

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });

  it('falls back to configFontSize when no inline style exists', () => {
    const editor = document.createElement('div');
    const text = document.createTextNode('plain text');
    editor.appendChild(text);
    document.body.appendChild(editor);

    const editorRef = {
      current: editor,
    } as React.RefObject<HTMLDivElement>;

    const range = document.createRange();
    range.selectNodeContents(text);

    const mockSelection = {
      anchorNode: text,
      rangeCount: 1,
      getRangeAt: () => range,
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection);

    render(
      <FormattingToolbar
        {...defaultProps}
        editorRef={editorRef}
        configFontSize={22}
      />
    );

    act(() => {
      document.dispatchEvent(new Event('selectionchange'));
    });

    const fontSizeInput = screen.getByLabelText('Font size');
    expect(fontSizeInput).toHaveValue('22');

    document.body.removeChild(editor);
    vi.restoreAllMocks();
  });
});
