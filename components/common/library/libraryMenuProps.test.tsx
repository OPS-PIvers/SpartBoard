import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { tourTypeAttr } from '@/config/tourAnchors';
import { tourAnchorHealRoutes } from '@/functions/src/shared/tour/tourAnchorRoutes';
import { findTourAnchor } from '@/components/tours/resolveTourAnchor';
import { libraryMenuProps } from './libraryMenuProps';

const noop = () => undefined;

const items = [
  {
    id: 'preview',
    label: 'Preview',
    onClick: noop,
    submenu: [
      { id: 'check-answers', label: 'Check answers', onClick: noop },
      { id: 'student-view', label: 'Student view', onClick: noop },
    ],
  },
  { id: 'edit', label: 'Edit', onClick: noop },
  {
    id: 'share',
    label: 'Share',
    onClick: noop,
    anchor: tourTypeAttr('quiz-library.card-share-menu', 'quiz'),
    submenu: [
      { id: 'get-link', label: 'Get link', onClick: noop },
      {
        id: 'share-with-plc',
        label: 'Share with PLC',
        onClick: noop,
        anchor: tourTypeAttr('quiz-library.card-share-plc', 'quiz'),
      },
    ],
  },
];

const open = () => {
  render(
    <OverflowMenu
      items={items}
      {...libraryMenuProps({ rowKey: 'row-1', widgetType: 'quiz' })}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
};

const openSide = (name: string) =>
  fireEvent.click(screen.getByRole('menuitem', { name }));

const found = (anchor: string) =>
  findTourAnchor({ anchor })?.textContent ?? null;

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, 20, 20)
  );
});

afterEach(() => vi.restoreAllMocks());

describe('library card menu tour anchors', () => {
  it('keys rows by action id and keeps the positional keys working', () => {
    open();
    expect(found('library-shell.card-menu-item:quiz#row-1-item-edit')).toBe(
      'Edit'
    );
    expect(found('library-shell.card-menu-item:quiz#row-1-item-2')).toBe(
      'Edit'
    );
    expect(found('library-shell.card-side-menu:quiz#row-1-item-preview')).toBe(
      'Preview'
    );
    expect(found('library-shell.card-menu-item:quiz#row-1-item-1')).toBe(
      'Preview'
    );
  });

  it('reaches side menu rows by id and by their old positional keys', () => {
    open();
    openSide('Preview');
    for (const key of ['preview.student-view', '1-2']) {
      const id =
        key === '1-2'
          ? 'library-shell.card-menu-item'
          : 'library-shell.card-side-menu-item';
      expect(found(`${id}:quiz#row-1-item-${key}`)).toBe('Student view');
    }
  });

  it('keeps a row with its own anchor reachable as a side menu opener', () => {
    open();
    expect(found('quiz-library.card-share-menu:quiz')).toBe('Share');
    expect(found('library-shell.card-side-menu:quiz#row-1-item-share')).toBe(
      'Share'
    );
    openSide('Share');
    expect(
      found('library-shell.card-side-menu-item:quiz#row-1-item-share.get-link')
    ).toBe('Get link');
    expect(
      found(
        'library-shell.card-side-menu-item:quiz#row-1-item-share.share-with-plc'
      )
    ).toBe('Share with PLC');
    expect(found('quiz-library.card-share-plc:quiz')).toBe('Share with PLC');
  });

  it.each([
    ['card-menu-item', 'edit'],
    ['card-menu-item', '2'],
    ['card-side-menu', 'share'],
  ])('heals %s %s through its own card', (id, key) => {
    expect(
      tourAnchorHealRoutes(`library-shell.${id}:quiz#row-2-item-${key}`).map(
        (route) => route.path
      )
    ).toEqual([['library-shell.card-menu:quiz#row-2']]);
  });

  it('heals a side menu row through its own card and parent row', () => {
    expect(
      tourAnchorHealRoutes(
        'library-shell.card-side-menu-item:quiz#row-2-item-share.get-link'
      ).map((route) => route.path)
    ).toEqual([
      [
        'library-shell.card-menu:quiz#row-2',
        'library-shell.card-side-menu:quiz#row-2-item-share',
      ],
    ]);
  });
});
