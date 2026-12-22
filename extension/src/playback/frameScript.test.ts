import { act, createElement, useState, type ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  installFrameSeeker as installSeeker,
  isFrameCommand,
  perform,
  type FrameReport,
} from './frameScript';
import { shareOwnRoot } from '../ownRoots';

// eslint-disable-next-line @typescript-eslint/unbound-method -- restored onto the prototype after the suite
const orig = Element.prototype.getBoundingClientRect;
Element.prototype.getBoundingClientRect = function () {
  return this.isConnected &&
    (this.tagName === 'BUTTON' || this.tagName === 'SELECT')
    ? new DOMRect(10, 10, 50, 20)
    : new DOMRect();
};

const installed: ReturnType<typeof installSeeker>[] = [];
const installFrameSeeker: typeof installSeeker = (...args) => {
  const run = installSeeker(...args);
  installed.push(run);
  return run;
};

afterEach(() => {
  for (const run of installed.splice(0)) run({ type: 'wt:stop' });
  document.body.innerHTML = '';
  vi.useRealTimers();
  globalThis.__sbWebTourFrame = undefined;
  globalThis.__sbOwnShadowRoots = undefined;
});

const seek = {
  type: 'wt:seek' as const,
  token: 't1',
  clues: { role: 'button', name: 'Load more' },
  action: 'click' as const,
};

afterAll(() => {
  Element.prototype.getBoundingClientRect = orig;
});

describe("an author's check doing a step", () => {
  it('presses a clearly found control after a moment, then says so', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button>Load more</button>';
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run({ ...seek, press: '' });
    expect(reports[0]).toMatchObject({ type: 'wt:found', weak: false });
    await vi.advanceTimersByTimeAsync(300);
    expect(clicked).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(reports.at(-1)).toEqual({ type: 'wt:auto', token: 't1' });
  });

  it('reports a step it could not do, so the check can say why it waits', async () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<select aria-label="Grade"><option>A</option></select>';
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run({
      ...seek,
      clues: { role: 'combobox', name: 'Grade' },
      action: 'select',
      press: 'Z',
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(reports.some((r) => r.type === 'wt:auto')).toBe(false);
    expect(reports.at(-1)).toEqual({ type: 'wt:stuck', token: 't1' });
  });

  it('presses nothing on a learner tour or a step left to the author', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button>Load more</button>';
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run(seek);
    await vi.advanceTimersByTimeAsync(2000);
    expect(clicked).not.toHaveBeenCalled();
    expect(reports.some((r) => r.type === 'wt:auto')).toBe(false);
  });

  it('presses nothing once the step is stopped before its moment is up', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button>Load more</button>';
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    const run = installFrameSeeker(document, () => undefined);
    run({ ...seek, press: '' });
    run({ type: 'wt:stop' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(clicked).not.toHaveBeenCalled();
  });

  it('types into a field so the page hears it, and chooses an option by its words', () => {
    document.body.innerHTML =
      '<input id="i"><select id="s"><option value="p1">Period 1</option><option value="p3">Period 3</option></select>';
    const input = document.querySelector<HTMLInputElement>('#i')!;
    const heard: string[] = [];
    input.addEventListener('input', () => heard.push('input'));
    input.addEventListener('change', () => heard.push('change'));
    expect(perform(input, 'type', 'Test class')).toBe(true);
    expect(input.value).toBe('Test class');
    expect(heard).toEqual(['input', 'change']);
    const select = document.querySelector<HTMLSelectElement>('#s')!;
    expect(perform(select, 'select', 'period 3')).toBe(true);
    expect(select.value).toBe('p3');
    expect(perform(select, 'select', 'Period 9')).toBe(false);
    expect(select.value).toBe('p3');
  });

  it('types into a React-controlled field and picks from a custom dropdown', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const Form = () => {
      const [title, setTitle] = useState('');
      const [category, setCategory] = useState('');
      const [open, setOpen] = useState(false);
      return createElement(
        'form',
        null,
        createElement('input', {
          value: title,
          onChange: (e: ChangeEvent<HTMLInputElement>) =>
            setTitle(e.target.value),
        }),
        createElement(
          'button',
          { type: 'button', onClick: () => setOpen(true) },
          category || 'Choose a category'
        ),
        open &&
          createElement(
            'div',
            {
              role: 'option',
              onClick: () => {
                setCategory('Homework');
                setOpen(false);
              },
            },
            'Homework'
          ),
        createElement('output', null, `${title}|${category}`)
      );
    };
    act(() => root.render(createElement(Form)));
    const run = (selector: string, action: 'type' | 'click', value = '') =>
      act(() => {
        expect(perform(host.querySelector(selector)!, action, value)).toBe(
          true
        );
      });
    run('input', 'type', 'Week 3 lab');
    run('button', 'click');
    run('[role="option"]', 'click');
    expect(host.querySelector('output')?.textContent).toBe(
      'Week 3 lab|Homework'
    );
    act(() => root.unmount());
  });

  it('never types into a password field', () => {
    document.body.innerHTML = '<input type="password">';
    const field = document.querySelector('input')!;
    expect(perform(field, 'type', 'hunter2')).toBe(false);
    expect(field.value).toBe('');
  });

  it('does nothing for a step that is only looked at', () => {
    document.body.innerHTML = '<button>Load more</button>';
    const clicked = vi.fn();
    const button = document.querySelector('button')!;
    button.addEventListener('click', clicked);
    expect(perform(button, 'observe', '')).toBe(true);
    expect(clicked).not.toHaveBeenCalled();
  });
});

describe('frame seeker', () => {
  it('finds a control that appears later and shares it with the overlay', async () => {
    vi.useFakeTimers();
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run(seek);
    expect(reports).toEqual([]);
    document.body.innerHTML = '<button>Load more</button>';
    await vi.advanceTimersByTimeAsync(300);
    expect(reports[0]).toMatchObject({
      type: 'wt:found',
      token: 't1',
      weak: false,
    });
    expect(globalThis.__sbWebTourFrame?.target?.el.tagName).toBe('BUTTON');
  });

  it('reports a lost target and ignores clicks the page script fakes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button>Load more</button>';
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run(seek);
    document.querySelector('button')!.click();
    expect(reports.some((r) => r.type === 'wt:acted')).toBe(false);
    document.body.innerHTML = '';
    await vi.advanceTimersByTimeAsync(300);
    expect(reports.at(-1)).toEqual({ type: 'wt:lost', token: 't1' });
  });

  const trusted = (type: string, button = 0) =>
    Object.create(MouseEvent.prototype, {
      isTrusted: { value: true },
      type: { value: type },
      button: { value: button },
    }) as MouseEvent;
  const handlersFor = (run: (cmd: typeof seek) => void) => {
    const handlers = new Map<string, EventListener>();
    const spy = vi
      .spyOn(EventTarget.prototype, 'addEventListener')
      .mockImplementation((type, cb) => {
        handlers.set(type, cb as EventListener);
      });
    run(seek);
    spy.mockRestore();
    return handlers;
  };

  it('advances a click step on mousedown, for menus that open before the click', () => {
    document.body.innerHTML = '<button>Load more</button>';
    const reports: FrameReport[] = [];
    const handlers = handlersFor(
      installFrameSeeker(document, (r) => reports.push(r))
    );
    expect([...handlers.keys()]).toEqual(['pointerdown', 'mousedown', 'click']);
    handlers.get('mousedown')!(trusted('mousedown'));
    expect(reports.filter((r) => r.type === 'wt:acted')).toHaveLength(1);
  });

  it('reports one press once, a later press again, and ignores other buttons', () => {
    document.body.innerHTML = '<button>Load more</button>';
    const reports: FrameReport[] = [];
    const handlers = handlersFor(
      installFrameSeeker(document, (r) => reports.push(r))
    );
    handlers.get('mousedown')!(trusted('mousedown', 2));
    expect(reports.some((r) => r.type === 'wt:acted')).toBe(false);
    for (const type of ['pointerdown', 'mousedown', 'click'])
      handlers.get(type)!(trusted(type));
    expect(reports.filter((r) => r.type === 'wt:acted')).toHaveLength(1);
    const now = vi
      .spyOn(performance, 'now')
      .mockReturnValue(performance.now() + 2000);
    handlers.get('click')!(trusted('click'));
    now.mockRestore();
    expect(reports.filter((r) => r.type === 'wt:acted')).toHaveLength(2);
  });

  const FRAME = 17;

  it('searches again as soon as the page changes, not on a fixed delay', async () => {
    vi.useFakeTimers();
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run(seek);
    document.body.innerHTML = '<button>Load more</button>';
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(reports[0]).toMatchObject({ type: 'wt:found', token: 't1' });
  });

  it('finds a control that a component renders inside its shadow root later', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="host"></div>';
    const shadow = document
      .getElementById('host')!
      .attachShadow({ mode: 'open' });
    shadow.innerHTML = '<p>Loading</p>';
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run(seek);
    shadow.innerHTML = '<button>Load more</button>';
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(reports[0]).toMatchObject({ type: 'wt:found', token: 't1' });
  });

  it('watches shadow roots added after the search began', async () => {
    vi.useFakeTimers();
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run(seek);
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    document.body.append(host);
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(reports).toEqual([]);
    shadow.innerHTML = '<button>Load more</button>';
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(reports[0]).toMatchObject({ type: 'wt:found', token: 't1' });
  });

  it("finds the extension's own button when its closed root mounts after the search began", async () => {
    vi.useFakeTimers();
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run({ ...seek, clues: { role: 'button', name: 'Send to SpartBoard' } });
    const host = document.createElement('div');
    const closed = shareOwnRoot(host.attachShadow({ mode: 'closed' }));
    closed.innerHTML = '<button>Send to SpartBoard</button>';
    document.documentElement.append(host);
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(reports[0]).toMatchObject({ type: 'wt:found', token: 't1' });
    const button = closed.querySelector('button')!;
    expect(globalThis.__sbWebTourFrame?.target?.el).toBe(button);
    host.remove();
  });

  it('moves straight on to the next step when the learner acts, and keeps it when the worker confirms', async () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<button>Load more</button><button>Show all</button>';
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    const next = {
      token: 't2',
      clues: { role: 'button', name: 'Show all' },
      action: 'click' as const,
    };
    const handlers = new Map<string, EventListener>();
    const spy = vi
      .spyOn(EventTarget.prototype, 'addEventListener')
      .mockImplementation((type, cb) => {
        handlers.set(type, cb as EventListener);
      });
    run({ ...seek, next });
    spy.mockRestore();
    handlers.get('pointerdown')!(trusted('pointerdown'));
    expect(reports.map((r) => r.type)).toEqual(['wt:found', 'wt:acted']);
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(reports.map((r) => r.type)).toEqual([
      'wt:found',
      'wt:acted',
      'wt:found',
    ]);
    expect(reports[2]).toMatchObject({ token: 't2' });
    expect(globalThis.__sbWebTourFrame?.target?.el.textContent).toBe(
      'Show all'
    );
    run({ type: 'wt:seek', ...next });
    expect(reports).toHaveLength(3);
    expect(globalThis.__sbWebTourFrame?.target?.token).toBe('t2');
  });

  it('stops watching on stop', async () => {
    vi.useFakeTimers();
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run(seek);
    run({ type: 'wt:stop' });
    document.body.innerHTML = '<button>Load more</button>';
    await vi.advanceTimersByTimeAsync(300);
    expect(reports).toEqual([]);
  });

  it('reports the closest candidate when nothing matches, scrubbed, once per change (C14)', async () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<button aria-label="Load more for kid@school.org">Load more</button>';
    const reports: FrameReport[] = [];
    const run = installFrameSeeker(document, (r) => reports.push(r));
    run({
      ...seek,
      clues: {
        role: 'link',
        name: 'Open the course page',
        text: 'Load more',
        css: '#gone',
        heading: 'Course',
        attrs: { testId: 'zz', ariaLabel: 'zz', name: 'zz', href: '/zz' },
        box: { x: 0.9, y: 0.9, w: 0.05, h: 0.05 },
      },
    });
    expect(reports.some((r) => r.type === 'wt:found')).toBe(false);
    const candidate = reports.find((r) => r.type === 'wt:candidate');
    expect(candidate).toMatchObject({
      type: 'wt:candidate',
      token: 't1',
      fix: { role: 'button', text: 'Load more', css: 'body > button' },
    });
    expect(JSON.stringify(candidate)).not.toContain('kid@school.org');
    document.body.setAttribute('data-x', '1');
    await vi.advanceTimersByTimeAsync(300);
    expect(reports.filter((r) => r.type === 'wt:candidate')).toHaveLength(1);
  });

  it('sends no fix with a clear match', () => {
    document.body.innerHTML = '<button>Load more</button>';
    const reports: FrameReport[] = [];
    installFrameSeeker(document, (r) => reports.push(r))(seek);
    const found = reports.find((r) => r.type === 'wt:found');
    expect(found).toMatchObject({ weak: false });
    expect(found).not.toHaveProperty('fix');
    expect(reports.some((r) => r.type === 'wt:candidate')).toBe(false);
  });

  it('validates commands', () => {
    expect(isFrameCommand(seek)).toBe(true);
    expect(isFrameCommand({ ...seek, action: 'submit' })).toBe(false);
    expect(isFrameCommand({ type: 'wt:seek', token: 1 })).toBe(false);
    expect(isFrameCommand({ ...seek, next: { ...seek, token: 't2' } })).toBe(
      true
    );
    expect(isFrameCommand({ ...seek, next: { token: 't2' } })).toBe(false);
    expect(isFrameCommand(null)).toBe(false);
  });
});

describe('pick-any steps', () => {
  const anySeek = {
    type: 'wt:seek' as const,
    token: 'any1',
    clues: {
      role: 'button',
      css: 'ul > li:nth-of-type(2) > button',
      any: true as const,
    },
    action: 'click' as const,
  };
  const list = (n: number) =>
    `<ul>${Array.from({ length: n }, (_, i) => `<li><button>Course ${i + 1}</button></li>`).join('')}</ul>`;

  it('lights every option and moves on when the learner picks any one', () => {
    document.body.innerHTML = list(3);
    const reports: FrameReport[] = [];
    const listeners: { el: EventTarget; type: string; cb: EventListener }[] =
      [];
    const spy = vi
      .spyOn(EventTarget.prototype, 'addEventListener')
      .mockImplementation(function (this: EventTarget, type, cb) {
        listeners.push({ el: this, type, cb: cb as EventListener });
      });
    installFrameSeeker(document, (r) => reports.push(r))(anySeek);
    spy.mockRestore();
    const target = globalThis.__sbWebTourFrame?.target;
    expect(target?.els?.map((el) => el.textContent)).toEqual([
      'Course 1',
      'Course 2',
      'Course 3',
    ]);
    expect(reports[0]).toMatchObject({ type: 'wt:found', weak: false });
    const third = document.querySelectorAll('button')[2];
    const press = listeners.find(
      (l) => l.el === third && l.type === 'mousedown'
    );
    press!.cb(
      Object.create(MouseEvent.prototype, {
        isTrusted: { value: true },
        type: { value: 'mousedown' },
        button: { value: 0 },
      }) as MouseEvent
    );
    expect(reports.filter((r) => r.type === 'wt:acted')).toHaveLength(1);
  });

  it('lights options that arrive later and is lost once none are left', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = list(2);
    const reports: FrameReport[] = [];
    installFrameSeeker(document, (r) => reports.push(r))(anySeek);
    expect(globalThis.__sbWebTourFrame?.target?.els).toHaveLength(2);
    document
      .querySelector('ul')!
      .insertAdjacentHTML('beforeend', '<li><button>Course 3</button></li>');
    await vi.advanceTimersByTimeAsync(300);
    expect(globalThis.__sbWebTourFrame?.target?.els).toHaveLength(3);
    document.body.innerHTML = '';
    await vi.advanceTimersByTimeAsync(300);
    expect(reports.at(-1)).toEqual({ type: 'wt:lost', token: 'any1' });
  });
});
