import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';
import { Popover } from './Popover';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const button = (name: string) => screen.getByRole('button', { name });
const press = (el: Element | null, init: Partial<KeyboardEventInit> = {}) =>
  fireEvent.keyDown(el ?? document.body, { key: 'Tab', ...init });

const Host: React.FC<{
  children?: React.ReactNode;
  opener?: React.ReactNode;
  keepOpener?: boolean;
}> = ({ children, opener, keepOpener = true }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      {(keepOpener || !open) &&
        (opener ?? (
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
        ))}
      <button type="button">Behind</button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Box">
        {children ?? (
          <>
            <button type="button">First</button>
            <button type="button">Last</button>
          </>
        )}
      </Modal>
    </>
  );
};

const openWithKeyboard = async (name = 'Open') => {
  const user = userEvent.setup();
  button(name).focus();
  await user.keyboard('{Enter}');
  return user;
};

describe('useDialogFocus through Modal', () => {
  it('moves focus to the dialog itself, never to a field, without an outline or a scroll', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(
      <Host>
        <input aria-label="Name" />
      </Host>
    );
    await openWithKeyboard();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    expect(dialog.style.outlineStyle).toBe('none');
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it('wraps Tab at both edges and leaves Tab in the middle to the browser', async () => {
    render(<Host />);
    const user = await openWithKeyboard();
    await user.tab();
    expect(button('Close')).toHaveFocus();
    expect(press(button('Close'))).toBe(true);
    button('Last').focus();
    await user.tab();
    expect(button('Close')).toHaveFocus();
    await user.tab({ shift: true });
    expect(button('Last')).toHaveFocus();
  });

  it('goes backwards from the dialog itself to its last control', async () => {
    render(<Host />);
    const user = await openWithKeyboard();
    await user.tab({ shift: true });
    expect(button('Last')).toHaveFocus();
  });

  it('gives focus back to the opener on Escape', async () => {
    render(<Host />);
    const user = await openWithKeyboard();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('Open')).toHaveFocus();
  });

  it('closes quietly when the opener has gone', async () => {
    render(<Host keepOpener={false} />);
    const user = await openWithKeyboard();
    await user.keyboard('{Escape}');
    expect(document.body).toHaveFocus();
  });

  it('leaves autoFocus and a child that focuses itself alone', async () => {
    const SelfFocus = () => {
      const ref = useRef<HTMLInputElement>(null);
      useEffect(() => ref.current?.focus(), []);
      return <input ref={ref} aria-label="Self" />;
    };
    const first = render(
      <Host>
        <input autoFocus aria-label="Auto" />
      </Host>
    );
    const user = await openWithKeyboard();
    expect(screen.getByLabelText('Auto')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(button('Open')).toHaveFocus();
    first.unmount();
    render(
      <Host>
        <SelfFocus />
      </Host>
    );
    await openWithKeyboard();
    expect(screen.getByLabelText('Self')).toHaveFocus();
  });

  it('does nothing while mounted closed', () => {
    render(
      <>
        <button type="button">Page</button>
        <Modal isOpen={false} onClose={vi.fn()} title="Box">
          x
        </Modal>
      </>
    );
    button('Page').focus();
    expect(press(button('Page'))).toBe(true);
    expect(button('Page')).toHaveFocus();
  });

  it('does not bring the on-screen keyboard back on touch devices', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { rerender } = render(<input aria-label="Page field" />);
    const field = screen.getByLabelText('Page field');
    field.focus();
    const tree = (isOpen: boolean) => (
      <>
        <input aria-label="Page field" />
        <Modal isOpen={isOpen} onClose={vi.fn()} title="Box">
          x
        </Modal>
      </>
    );
    rerender(tree(false));
    screen.getByLabelText('Page field').focus();
    rerender(tree(true));
    expect(screen.getByRole('dialog')).toHaveFocus();
    rerender(tree(false));
    expect(document.body).toHaveFocus();
  });

  it('keeps blank space inside a dialog from becoming a focus target for the mouse', async () => {
    render(
      <Host>
        <p>Words</p>
        <button type="button">After</button>
      </Host>
    );
    const user = await openWithKeyboard();
    const dialog = screen.getByRole('dialog');
    await user.click(button('Close').parentElement as HTMLElement);
    button('After').focus();
    expect(dialog).not.toHaveAttribute('tabindex');
  });

  it('continues from the place last clicked when no control has focus', async () => {
    render(
      <Host>
        <button type="button">Before</button>
        <p>Words</p>
        <button type="button">After</button>
      </Host>
    );
    await openWithKeyboard();
    button('Before').focus();
    fireEvent.pointerDown(screen.getByText('Words'));
    button('Before').blur();
    press(document.body);
    expect(button('After')).toHaveFocus();
  });

  it('returns to the dialog when the focused control disappears', async () => {
    const Step = () => {
      const [next, setNext] = useState(false);
      return next ? (
        <button key="done" type="button">
          Done
        </button>
      ) : (
        <button key="next" type="button" onClick={() => setNext(true)}>
          Next
        </button>
      );
    };
    render(
      <Host>
        <Step />
      </Host>
    );
    const user = await openWithKeyboard();
    await user.click(button('Next'));
    expect(document.body).toHaveFocus();
    press(document.body);
    expect(button('Close')).toHaveFocus();
  });

  it('respects a Tab an editor already used', async () => {
    render(
      <Host>
        <textarea
          aria-label="Code"
          onKeyDown={(e) => e.key === 'Tab' && e.preventDefault()}
        />
      </Host>
    );
    const user = await openWithKeyboard();
    const code = screen.getByLabelText('Code');
    code.focus();
    await user.tab();
    expect(code).toHaveFocus();
  });

  it('leaves Tab to the browser on a last field that has several parts', async () => {
    render(
      <Host>
        <input type="date" aria-label="Due" />
      </Host>
    );
    await openWithKeyboard();
    screen.getByLabelText('Due').focus();
    expect(press(screen.getByLabelText('Due'))).toBe(true);
  });

  it('lets the browser Tab into an iframe at the end', async () => {
    render(
      <Host>
        <button type="button">Before frame</button>
        <iframe title="Video" />
      </Host>
    );
    await openWithKeyboard();
    button('Before frame').focus();
    expect(press(button('Before frame'))).toBe(true);
  });
});

describe('useDialogFocus with other layers', () => {
  const Stack: React.FC<{ nestedOpen?: boolean }> = ({
    nestedOpen = false,
  }) => {
    const [open, setOpen] = useState(false);
    const [nested, setNested] = useState(nestedOpen);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        {open && (
          <Modal isOpen onClose={() => setOpen(false)} ariaLabel="Outer">
            <button type="button" onClick={() => setNested(true)}>
              Nest
            </button>
            <Modal
              isOpen={nested}
              onClose={() => setNested(false)}
              ariaLabel="Inner"
            >
              <button type="button">Inside</button>
            </Modal>
          </Modal>
        )}
      </>
    );
  };

  it('hands Tab to the top dialog and focus back down one at a time', async () => {
    render(<Stack />);
    const user = await openWithKeyboard();
    button('Nest').focus();
    await user.keyboard('{Enter}');
    const inner = screen.getByRole('dialog', { name: 'Inner' });
    expect(inner).toHaveFocus();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(inner).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard('{Escape}');
    expect(button('Nest')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(button('Open')).toHaveFocus();
  });

  it('leaves focus in the inner dialog when both open at once, and routes a lost Tab there', async () => {
    render(<Stack nestedOpen />);
    await openWithKeyboard();
    const inner = screen.getByRole('dialog', { name: 'Inner' });
    expect(inner).toHaveFocus();
    inner.blur();
    press(document.body);
    expect(inner).toContainElement(document.activeElement as HTMLElement);
  });

  it('falls back to the dialog underneath when the button that opened the top one is gone', async () => {
    const Rows = () => {
      const [row, setRow] = useState(true);
      const [ask, setAsk] = useState(false);
      return (
        <Modal isOpen onClose={vi.fn()} ariaLabel="List">
          {row && (
            <button type="button" onClick={() => setAsk(true)}>
              Delete row
            </button>
          )}
          <Modal isOpen={ask} onClose={vi.fn()} ariaLabel="Ask">
            <button
              type="button"
              onClick={() => {
                setRow(false);
                setAsk(false);
              }}
            >
              Yes
            </button>
          </Modal>
        </Modal>
      );
    };
    const user = userEvent.setup();
    render(<Rows />);
    await user.click(button('Delete row'));
    await user.click(button('Yes'));
    expect(screen.getByRole('dialog', { name: 'List' })).toHaveFocus();
  });

  it('goes to the menu button when a dialog was opened from a menu item', async () => {
    const Menu = () => {
      const [menu, setMenu] = useState(false);
      const [open, setOpen] = useState(false);
      const trigger = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button type="button" ref={trigger} onClick={() => setMenu(true)}>
            More
          </button>
          {menu &&
            createPortal(
              <div role="menu">
                <button
                  type="button"
                  onClick={() => {
                    setMenu(false);
                    setOpen(true);
                    trigger.current?.focus();
                  }}
                >
                  Rename
                </button>
              </div>,
              document.body
            )}
          <Modal isOpen={open} onClose={() => setOpen(false)} title="Box">
            x
          </Modal>
        </>
      );
    };
    const user = userEvent.setup();
    render(<Menu />);
    await user.click(button('More'));
    button('Rename').focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(button('More')).toHaveFocus();
  });

  it('lets a popover panel outside the dialog keep focus', async () => {
    render(
      <Host>
        <Popover label="Colors" trigger="Pick" triggerLabel="Pick">
          <button type="button">Red</button>
          <button type="button">Blue</button>
        </Popover>
      </Host>
    );
    const user = await openWithKeyboard();
    await user.click(button('Pick'));
    const panel = screen.getByRole('dialog', { name: 'Colors' });
    expect(panel).toHaveFocus();
    await user.tab();
    expect(button('Red')).toHaveFocus();
    await user.tab();
    expect(button('Blue')).toHaveFocus();
    await user.click(button('Red'));
    expect(button('Red')).toHaveFocus();
  });

  it('goes round between the dialog and a toast or tour card, and does not take focus from the tour card', () => {
    const { rerender } = render(<button type="button">Page</button>);
    const tree = (isOpen: boolean) => (
      <>
        <Modal isOpen={isOpen} onClose={vi.fn()} title="Box">
          x
        </Modal>
        <div data-tour-ignore="">
          <button type="button">Next step</button>
        </div>
      </>
    );
    rerender(tree(false));
    button('Next step').focus();
    rerender(tree(true));
    expect(button('Next step')).toHaveFocus();
    press(button('Next step'));
    expect(button('Close')).toHaveFocus();
    press(button('Close'));
    expect(button('Next step')).toHaveFocus();
    button('Close').focus();
    press(button('Close'), { shiftKey: true });
    expect(button('Next step')).toHaveFocus();
  });

  it('still traps over a full-screen page that was already open', async () => {
    render(
      <>
        <div role="dialog" aria-modal="true" aria-label="Page" />
        <Host />
      </>
    );
    await openWithKeyboard();
    button('Last').focus();
    expect(press(button('Last'))).toBe(false);
  });

  it('steps aside for a full-screen layer opened over it that it does not know about', () => {
    const Preview = () => {
      const [shown, setShown] = useState(false);
      return (
        <Modal isOpen onClose={vi.fn()} ariaLabel="Under">
          <button type="button" onClick={() => setShown(true)}>
            Preview
          </button>
          {shown &&
            createPortal(
              <div role="dialog" aria-modal="true">
                <button type="button">Exit</button>
              </div>,
              document.body
            )}
        </Modal>
      );
    };
    render(<Preview />);
    button('Preview').focus();
    expect(press(button('Preview'))).toBe(false);
    fireEvent.click(button('Preview'));
    expect(press(button('Preview'))).toBe(true);
  });

  it('works in the window a dialog was popped out to', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const win = frame.contentWindow as Window;
    Object.defineProperty(win, 'close', { value: vi.fn() });
    vi.spyOn(win.document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(window, 'open').mockReturnValue(win);
    const Pop = () => {
      const [open, setOpen] = useState(false);
      const [popped, setPopped] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Modal
            isOpen={open}
            onClose={() => setOpen(false)}
            title="Box"
            poppedOut={popped}
            onPopOutChange={setPopped}
          >
            <button type="button" onClick={() => setPopped(true)}>
              Pop
            </button>
          </Modal>
        </>
      );
    };
    render(<Pop />);
    button('Open').focus();
    fireEvent.click(button('Open'));
    fireEvent.click(button('Pop'));
    const dialog = win.document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(win.document.activeElement).toBe(dialog);
    const pop = Array.from(win.document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Pop'
    );
    pop?.focus();
    expect(press(pop ?? null)).toBe(false);
    expect(dialog?.contains(win.document.activeElement)).toBe(true);
    expect(win.document.activeElement).not.toBe(pop);
  });
});

describe('Modal closed with Enter', () => {
  const closeOnEnter = async () => {
    const onOpen = vi.fn();
    const Page = () => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              onOpen();
              setOpen(true);
            }}
          >
            Open
          </button>
          <Modal isOpen={open} onClose={() => setOpen(false)} title="Box">
            <input
              aria-label="Name"
              onKeyDown={(e) => {
                if (e.key === 'Enter') setOpen(false);
              }}
            />
          </Modal>
        </>
      );
    };
    render(<Page />);
    const user = userEvent.setup();
    await user.click(button('Open'));
    await user.click(screen.getByLabelText('Name'));
    await user.keyboard('{Enter>}');
    return { user, onOpen };
  };

  it('gives focus back only once Enter is up, so the opener is not pressed', async () => {
    const { user, onOpen } = await closeOnEnter();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body).toHaveFocus();
    await user.keyboard('{/Enter}');
    expect(button('Open')).toHaveFocus();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leaves focus alone if something else took it while Enter was down', async () => {
    const { user } = await closeOnEnter();
    button('Open').insertAdjacentHTML(
      'afterend',
      '<input aria-label="Else" />'
    );
    screen.getByLabelText('Else').focus();
    await user.keyboard('{/Enter}');
    expect(screen.getByLabelText('Else')).toHaveFocus();
  });
});
