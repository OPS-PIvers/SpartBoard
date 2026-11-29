// @vitest-environment-options {"url": "https://orono.schoology.com/course/9/materials"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownRootsIn } from '../ownRoots';

const send = vi.hoisted(() => ({ release: () => {} }));
vi.mock('./sendItem', () => ({
  sendItem: () =>
    new Promise((resolve) => {
      send.release = () => resolve({ ok: true, text: 'Sent 1 question.' });
    }),
}));

const ROWS = `<table><tr id="n-1" class="type-assignment"><td><a>Quiz one</a><span class="assessment-icon"></span></td></tr></table>`;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const inject = async () => {
  vi.resetModules();
  await import('./contentScript');
  await flush();
};
const hosts = () => document.querySelectorAll('#spartboard-schoology-import');
const root = () => ownRootsIn(document).at(-1) as ShadowRoot;
const press = (selector: string) =>
  (root().querySelector(selector) as HTMLElement).click();

beforeEach(() => {
  document.body.innerHTML = ROWS;
  (globalThis as { chrome?: unknown }).chrome = { runtime: {} };
});

afterEach(() => {
  delete (globalThis as { spartSchoology?: unknown }).spartSchoology;
  document.body.innerHTML = '';
});

describe('Schoology content script injected twice', () => {
  it('keeps one checklist when injected again', async () => {
    await inject();
    await inject();
    expect(hosts()).toHaveLength(1);
  });

  it('leaves a send in progress alone when injected again', async () => {
    await inject();
    const host = hosts()[0];
    press('button.main');
    press('footer button.main');
    await flush();
    expect(host.hasAttribute('data-sending')).toBe(true);

    await inject();
    expect(hosts()[0]).toBe(host);

    send.release();
    await flush();
    expect(root().textContent).toContain('Sent');
    expect(host.hasAttribute('data-sending')).toBe(false);
  });
});
