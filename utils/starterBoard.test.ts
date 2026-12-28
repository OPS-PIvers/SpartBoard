import { describe, expect, it } from 'vitest';
import type { DashboardTemplate } from '@/types';
import {
  boardFromTemplate,
  isUntouchedFirstBoard,
  rankStarterTemplates,
  starterBoardAudience,
} from './starterBoard';

const tpl = (over: Partial<DashboardTemplate>): DashboardTemplate => ({
  id: 'id',
  name: 'Template',
  description: '',
  type: 'board',
  widgets: [],
  tags: [],
  targetGradeLevels: [],
  targetBuildings: [],
  enabled: true,
  accessLevel: 'public',
  createdAt: 1,
  updatedAt: 1,
  createdBy: 'admin@example.com',
  ...over,
});

const teacher = {
  buildings: ['orono-middle-school'],
  gradeLevels: ['6-8' as const],
  isAdmin: false,
};

describe('rankStarterTemplates', () => {
  it('puts the template for the teacher building and grade first', () => {
    const ranked = rankStarterTemplates(
      [
        tpl({ id: 'all', updatedAt: 9 }),
        tpl({ id: 'middle', targetBuildings: ['middle'] }),
        tpl({
          id: 'middle-6-8',
          targetBuildings: ['middle'],
          targetGradeLevels: ['6-8'],
        }),
      ],
      teacher
    );
    expect(ranked.map((t) => t.id)).toEqual(['middle-6-8', 'middle', 'all']);
  });

  it('leaves out other buildings, other grades, disabled, folder and non-public templates', () => {
    const ranked = rankStarterTemplates(
      [
        tpl({ id: 'high', targetBuildings: ['high'] }),
        tpl({ id: 'k-2', targetGradeLevels: ['k-2'] }),
        tpl({ id: 'off', enabled: false }),
        tpl({ id: 'admin', accessLevel: 'admin' }),
        tpl({ id: 'beta', accessLevel: 'beta' }),
        {
          id: 'folder',
          type: 'collection',
          name: 'Folder',
          description: '',
          collectionSnapshot: { name: 'Folder' },
          boardSnapshots: [],
          tags: [],
          targetGradeLevels: [],
          targetBuildings: [],
          enabled: true,
          accessLevel: 'public',
          createdAt: 1,
          updatedAt: 1,
          createdBy: 'admin@example.com',
        },
      ],
      teacher
    );
    expect(ranked).toEqual([]);
  });

  it('shows admin-only templates to admins', () => {
    expect(
      rankStarterTemplates([tpl({ id: 'admin', accessLevel: 'admin' })], {
        ...teacher,
        isAdmin: true,
      }).map((t) => t.id)
    ).toEqual(['admin']);
  });

  it('offers a teacher with no building only the templates for everyone', () => {
    expect(
      rankStarterTemplates(
        [
          tpl({ id: 'all' }),
          tpl({ id: 'middle', targetBuildings: ['middle'] }),
        ],
        { buildings: [], gradeLevels: [], isAdmin: false }
      ).map((t) => t.id)
    ).toEqual(['all']);
  });
});

describe('boardFromTemplate', () => {
  it('copies the template name and background onto a new board id', () => {
    const board = boardFromTemplate(
      tpl({ id: 'x', name: 'Morning', background: 'bg-slate-900' })
    );
    expect(board.name).toBe('Morning');
    expect(board.background).toBe('bg-slate-900');
    expect(board.id).not.toBe('x');
  });
});

describe('isUntouchedFirstBoard', () => {
  const first = {
    id: 'first-board-u1',
    name: 'My First Board',
    background: 'bg-slate-900',
    widgets: [],
    createdAt: 1,
  };
  it('is true only while the first board is still empty', () => {
    expect(isUntouchedFirstBoard([first], 'u1')).toBe(true);
    expect(isUntouchedFirstBoard([], 'u1')).toBe(false);
    expect(isUntouchedFirstBoard([{ ...first, name: 'Room 12' }], 'u1')).toBe(
      false
    );
    expect(
      isUntouchedFirstBoard(
        [
          {
            ...first,
            annotationOverlay: {
              objects: [
                {
                  id: 'p',
                  kind: 'path',
                  z: 0,
                  points: [{ x: 0, y: 0 }],
                  color: '#000000',
                  width: 2,
                },
              ],
            },
          },
        ],
        'u1'
      )
    ).toBe(false);
    expect(
      isUntouchedFirstBoard(
        [
          {
            ...first,
            widgets: [
              {
                id: 'w',
                type: 'clock',
                x: 0,
                y: 0,
                w: 1,
                h: 1,
                z: 1,
                flipped: false,
                config: {},
              },
            ],
          },
        ],
        'u1'
      )
    ).toBe(false);
  });
});

describe('starterBoardAudience', () => {
  const base = {
    selectedBuildings: [] as string[],
    memberBuildingIds: [] as string[],
    userGradeLevels: [] as ('k-2' | '3-5' | '6-8' | '9-12')[],
    gradesTaught: null,
    orgBuildings: [],
    isAdmin: false,
  };

  it('uses the saved buildings and grades when the profile has them', () => {
    expect(
      starterBoardAudience({
        ...base,
        selectedBuildings: ['high'],
        memberBuildingIds: ['middle'],
        userGradeLevels: ['9-12'],
      })
    ).toEqual({ buildings: ['high'], gradeLevels: ['9-12'], isAdmin: false });
  });

  it('falls back to the account buildings and their grades for a new teacher', () => {
    expect(
      starterBoardAudience({
        ...base,
        memberBuildingIds: ['orono-middle-school'],
      })
    ).toEqual({ buildings: ['middle'], gradeLevels: ['6-8'], isAdmin: false });
  });

  it('prefers the grades a new teacher says they teach', () => {
    expect(
      starterBoardAudience({
        ...base,
        memberBuildingIds: ['middle'],
        gradesTaught: ['3'],
      }).gradeLevels
    ).toEqual(['3-5']);
  });
});
