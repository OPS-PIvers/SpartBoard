// The Send to SpartBoard button on Schoology quiz and bank pages, and the checklist on Materials and Resources folders (SCHOOLOGY_QUIZ_IMPORT Q4, Q5).

import type { SchoologyMessage } from './messages';
import {
  courseOf,
  isClassicBankPage,
  isClassicQuizPage,
  materialsItems,
  pageTitle,
  resourcesCrumbs,
  resourcesItems,
  schoologyPage,
  type SchoologyItem,
} from './page';
import { sendItem } from './sendItem';
import { waitUntil, watchChange } from './waitFor';
import { shareOwnRoot } from '../ownRoots';

const HOST_ID = 'spartboard-schoology-import';
const BUSY = 'data-sending';
const KEY = 'data-items';

const ask = <T>(message: SchoologyMessage) =>
  chrome.runtime.sendMessage<SchoologyMessage, T>(message);

// Set by the service worker when Send to SpartBoard is on; its one button then reads single quizzes (IMPORT D14).
const universalSend = () =>
  (globalThis as { spartUniversalSend?: boolean }).spartUniversalSend === true;

const STYLE = `
:host { all: initial; }
[hidden] { display: none !important; }
.wrap { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; font: 14px/1.4 Lexend, system-ui, sans-serif; color: #0f172a; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
button { font: inherit; cursor: pointer; border-radius: 10px; border: 0; min-height: 44px; padding: 0 16px; }
button:disabled { cursor: default; opacity: .6; }
button:focus-visible { outline: 3px solid #93c5fd; outline-offset: 2px; }
.main { background: #2d3f89; color: #fff; font-weight: 600; box-shadow: 0 6px 20px rgb(15 23 42 / .25); }
.ghost { background: transparent; color: #2d3f89; font-weight: 600; }
.panel { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; box-shadow: 0 12px 32px rgb(15 23 42 / .2); width: 340px; max-height: 60vh; display: flex; flex-direction: column; }
.panel header { padding: 14px 16px 8px; font-weight: 600; display: flex; justify-content: space-between; align-items: center; }
.list { overflow-y: auto; padding: 0 8px 8px; }
.row { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 8px; min-height: 28px; }
.row input { width: 18px; height: 18px; accent-color: #2d3f89; }
.row .state { margin-left: auto; font-size: 12px; color: #475569; white-space: nowrap; }
.row .bad { color: #ad2122; }
.reason { color: #ad2122; font-size: 12px; padding: 0 8px 6px 36px; }
.panel footer { padding: 8px 16px 14px; display: flex; gap: 8px; justify-content: flex-end; border-top: 1px solid #f1f5f9; }
.note { background: #fff; border-radius: 10px; padding: 10px 14px; max-width: 320px; box-shadow: 0 6px 20px rgb(15 23 42 / .2); }
.note.bad { color: #ad2122; }
`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function mount(): HTMLDivElement {
  document.getElementById(HOST_ID)?.remove();
  const host = el('div', { id: HOST_ID });
  const root = shareOwnRoot(host.attachShadow({ mode: 'closed' }));
  root.append(el('style', { textContent: STYLE }));
  const wrap = el('div', { className: 'wrap' });
  root.append(wrap);
  document.body.append(host);
  return wrap;
}

const reviewButton = () =>
  el('button', {
    className: 'main',
    textContent: 'Review in SpartBoard',
    onclick: () => void ask({ type: 'schoology/open' }),
  });

function singleButton(
  wrap: HTMLDivElement,
  item: SchoologyItem,
  courseName: string | null
) {
  const note = el('div', { className: 'note', hidden: true });
  const button = el('button', {
    className: 'main',
    textContent: 'Send to SpartBoard',
  });
  button.onclick = async () => {
    button.disabled = true;
    note.hidden = true;
    button.textContent = 'Reading…';
    const outcome = await sendItem(item, courseName, (done, total) => {
      button.textContent =
        done < total ? `Reading ${done + 1} of ${total}…` : 'Sending…';
    });
    button.disabled = false;
    if (outcome.ok) {
      note.className = 'note';
      note.textContent = outcome.text;
      note.hidden = false;
      button.replaceWith(reviewButton());
    } else {
      note.className = 'note bad';
      note.textContent = outcome.text;
      note.hidden = false;
      button.textContent = 'Send to SpartBoard';
    }
  };
  wrap.append(note, button);
}

function checklist(
  wrap: HTMLDivElement,
  items: SchoologyItem[],
  courseName: string | null,
  labels: { open: string; header: string }
) {
  const opener = el('button', {
    className: 'main',
    textContent: labels.open,
  });
  const panel = el('div', { className: 'panel', hidden: true });
  const boxes = items.map((item) => {
    const box = el('input', { type: 'checkbox', checked: true });
    const state = el('span', { className: 'state' });
    const reason = el('div', { className: 'reason', hidden: true });
    const row = el(
      'div',
      {},
      el(
        'label',
        { className: 'row' },
        box,
        el('span', { textContent: item.title }),
        state
      ),
      reason
    );
    return { item, box, state, reason, row, sent: false };
  });
  const send = el('button', { className: 'main' });
  const review = reviewButton();
  review.hidden = true;
  const count = () => {
    const n = boxes.filter((b) => b.box.checked && !b.sent).length;
    send.textContent = `Send ${n}`;
    send.disabled = n === 0;
  };
  for (const b of boxes) b.box.onchange = count;
  count();
  const host = (wrap.getRootNode() as ShadowRoot).host;
  const hide = () => {
    if (panel.hidden || close.disabled) return;
    const focusInside = document.activeElement === host;
    panel.hidden = true;
    opener.hidden = false;
    if (focusInside) opener.focus();
  };
  const close = el('button', {
    className: 'ghost',
    textContent: 'Close',
    onclick: hide,
  });
  const footer = el('footer', {}, close, send, review);
  panel.append(
    el('header', { textContent: labels.header }),
    el('div', { className: 'list' }, ...boxes.map((b) => b.row)),
    footer
  );
  opener.onclick = () => {
    opener.hidden = true;
    panel.hidden = false;
  };
  // Escape or a click elsewhere on the page closes the list; clicks inside the closed shadow root reach the document as the host.
  const listening = new AbortController();
  const outside = (event: Event) => {
    if (!host.isConnected) return listening.abort();
    if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Escape')
      return;
    if (event.type === 'pointerdown' && event.target === host) return;
    hide();
  };
  document.addEventListener('keydown', outside, { signal: listening.signal });
  document.addEventListener('pointerdown', outside, {
    signal: listening.signal,
  });
  send.onclick = async () => {
    const chosen = boxes.filter((b) => b.box.checked && !b.sent);
    send.disabled = true;
    close.disabled = true;
    host.setAttribute(BUSY, '');
    for (const b of boxes) b.box.disabled = true;
    // One at a time keeps Schoology's request rate low (Q5).
    for (const [i, b] of chosen.entries()) {
      send.textContent = `Sending ${i + 1} of ${chosen.length}…`;
      b.state.className = 'state';
      b.state.textContent = 'Reading…';
      b.reason.hidden = true;
      const outcome = await sendItem(b.item, courseName);
      b.sent = outcome.ok;
      b.state.className = outcome.ok ? 'state' : 'state bad';
      b.state.textContent = outcome.ok ? 'Sent' : 'Not sent';
      b.reason.textContent = outcome.ok ? '' : outcome.text;
      b.reason.hidden = outcome.ok;
    }
    close.disabled = false;
    host.removeAttribute(BUSY);
    // Sent rows stay locked; the rest can be sent again.
    for (const b of boxes) b.box.disabled = b.sent;
    review.hidden = !boxes.some((b) => b.sent);
    send.hidden = boxes.every((b) => b.sent);
    count();
  };
  wrap.append(panel, opener);
}

const QUIZ_LABELS = {
  open: 'Send quizzes to SpartBoard',
  header: 'Tests/Quizzes and Assessments',
};
const BANK_LABELS = {
  open: 'Send question banks to SpartBoard',
  header: 'Question banks',
};

/** Resources fills a folder in after the URL changes; waits up to 10 seconds for this folder's own links. */
const folderShown = (folderId: string | undefined) =>
  waitUntil(
    () =>
      !!document.querySelector(
        '#collection-view-contents, table.collection-question-bank'
      ) &&
      (!folderId ||
        !!document.querySelector(`a[href$="/bulk_move?f=${folderId}"]`)),
    document.body,
    10_000
  );

// Each injection re-runs this file, so what must outlive it lives on globalThis.
interface ScriptState {
  listening?: boolean;
  rendering: number;
  stopWatching: () => void;
  render?: () => Promise<void>;
}
const injected = globalThis as { spartSchoology?: ScriptState };
const state = (injected.spartSchoology ??= {
  rendering: 0,
  stopWatching: () => {},
});
// An earlier injection's watcher must not outlive this one.
state.stopWatching();

const materialsKey = () =>
  materialsItems(document, '')
    .map((i) => i.itemId)
    .join(',');

function watchMaterials(key: string) {
  state.stopWatching = watchChange(materialsKey, key, document.body, () => {
    if (!document.getElementById(HOST_ID)?.hasAttribute(BUSY)) void render();
  });
}

async function render() {
  const run = ++state.rendering;
  state.stopWatching();
  const page = schoologyPage(location.href);
  const current = document.getElementById(HOST_ID);
  // A send in progress keeps its list; the watcher rebuilds it afterwards.
  if (current?.hasAttribute(BUSY)) {
    const key = current.getAttribute(KEY);
    if (key !== null) watchMaterials(key);
    return;
  }
  current?.remove();
  if (!page) return;
  const course = courseOf(document);
  if (page.kind === 'materials') {
    const { sectionId } = page;
    // The table fills in by AJAX and swaps in place on a folder move, so wait for rows and rebuild when they change.
    if (
      !(await waitUntil(() => materialsKey() !== '', document.body, 10_000)) ||
      run !== state.rendering
    )
      return;
    const key = materialsKey();
    const wrap = mount();
    checklist(
      wrap,
      materialsItems(document, sectionId),
      course?.name ?? null,
      QUIZ_LABELS
    );
    (wrap.getRootNode() as ShadowRoot).host.setAttribute(KEY, key);
    watchMaterials(key);
    return;
  }
  if (page.kind === 'resources') {
    // Moving between folders swaps the content in place, so wait for this folder's.
    if (!(await folderShown(page.folderId)) || run !== state.rendering) return;
    if (isClassicBankPage(document)) {
      if (!page.folderId || universalSend()) return;
      const crumbs = resourcesCrumbs(document);
      singleButton(
        mount(),
        {
          kind: 'questionBank',
          bank: 'classic',
          itemId: page.folderId,
          collectionId: page.collectionId,
          title: crumbs.at(-1) ?? 'Question bank',
        },
        null
      );
      return;
    }
    const items = resourcesItems(document, page.collectionId);
    if (items.length === 0) return;
    checklist(mount(), items, null, BANK_LABELS);
    return;
  }
  if (universalSend()) return;
  if (page.kind === 'questionBank') {
    singleButton(mount(), { ...page, title: pageTitle(document) }, null);
    return;
  }
  if (page.kind === 'testQuiz' && !isClassicQuizPage(document, page.itemId))
    return;
  singleButton(
    mount(),
    {
      ...page,
      sectionId: page.sectionId ?? course?.sectionId,
      title: pageTitle(document),
    },
    course?.name ?? null
  );
}

// The service worker injects again after Resources moves to another folder in the page; one listener is enough.
state.render = render;
if (!state.listening) {
  state.listening = true;
  addEventListener('hashchange', () => void state.render?.());
}
void render();
