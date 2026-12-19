import { afterEach, describe, expect, it } from 'vitest';
import { elementPath } from '@/utils/unpackWidget';
import {
  LIVE_EDITS_MESSAGE,
  applyLiveEdits,
  readLiveEditsMessage,
  resolvePath,
} from './liveEditsPage';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('readLiveEditsMessage', () => {
  it('keeps well-formed edits and drops the rest', () => {
    const edits = readLiveEditsMessage({
      type: LIVE_EDITS_MESSAGE,
      edits: [
        { path: '/0div/1button#2', text: 'Go' },
        { path: 'div', hide: true },
        { path: '/0div', size: { w: 'x', h: 2 }, hide: true },
        {
          path: '/0div',
          look: {
            className: 'bg-red-600',
            style: {
              backgroundImage: 'url(https://x.test/a.png)',
              color: 'red',
            },
            keys: ['bg', 'nope'],
          },
        },
      ],
    });
    expect(edits).toEqual([
      { path: '/0div/1button#2', text: 'Go' },
      { path: '/0div', hide: true },
      {
        path: '/0div',
        look: {
          className: 'bg-red-600',
          style: { color: 'red' },
          keys: ['bg'],
        },
      },
    ]);
    expect(readLiveEditsMessage({ type: 'other', edits: [] })).toBeNull();
  });
});

describe('elementPath', () => {
  it('names a path resolvePath finds again, from the body or a parent', () => {
    document.body.innerHTML =
      '<main><div><svg><circle></circle></svg></div></main>';
    const div = document.querySelector('div') as Element;
    const circle = document.querySelector('circle') as Element;
    const full = elementPath(circle, null, document.body);
    expect(full).toBe('/0main/0div/0svg/0circle');
    expect(resolvePath(document, full ?? '')?.el).toBe(circle);
    expect(elementPath(circle, div, document.body)).toBe('0svg/0circle');
  });
});

describe('resolvePath', () => {
  it('finds the element only while every step still matches', () => {
    document.body.innerHTML = '<div><p>a</p><button>Go <b>x</b></button></div>';
    const button = document.querySelector('button');
    expect(resolvePath(document, '/0div/1button')?.el).toBe(button);
    expect(resolvePath(document, '/0div/1button#0')).toEqual({
      el: button,
      node: 0,
    });
    expect(resolvePath(document, '/0div/1span')).toBeNull();
    expect(resolvePath(document, '/0div/5button')).toBeNull();
  });
});

describe('applyLiveEdits', () => {
  it('rewords, hides and takes the edits off again', () => {
    document.body.innerHTML =
      '<div><button>Roll dice</button><span>Saved</span></div>';
    const stop = applyLiveEdits(document, [
      { path: '/0div/0button#0', text: 'Roll again' },
      { path: '/0div/1span', hide: true },
    ]);
    const span = document.querySelector('span') as HTMLElement;
    expect(document.querySelector('button')?.textContent).toBe('Roll again');
    expect(span.style.getPropertyValue('visibility')).toBe('hidden');
    stop();
    expect(span.style.getPropertyValue('visibility')).toBe('');
  });

  it('sizes a part and keeps its own inline style underneath', () => {
    document.body.innerHTML = '<div><i style="width: 10px">x</i></div>';
    const stop = applyLiveEdits(document, [
      { path: '/0div/0i', size: { w: 40, h: 30 } },
    ]);
    const i = document.querySelector('i') as HTMLElement;
    expect(i.style.width).toBe('40px');
    expect(i.style.height).toBe('30px');
    stop();
    expect(i.style.width).toBe('10px');
    expect(i.style.height).toBe('');
  });

  it('puts new words in the first text that shows', () => {
    document.body.innerHTML = '<p> <b>Old</b> words</p>';
    applyLiveEdits(document, [{ path: '/0p', text: 'New' }]);
    expect(document.querySelector('p')?.textContent).toBe('New');
  });
});
