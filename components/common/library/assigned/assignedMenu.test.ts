import { describe, expect, it } from 'vitest';
import { Trash2, Users2 } from 'lucide-react';
import type { AssignedStatus } from '@/utils/assignedStatus';
import { assignedMenu } from './assignedMenu';

const status = {
  bucket: 'done',
  singleLine: true,
  classes: [{ status: 'closed' }],
} as unknown as AssignedStatus;

describe('assignedMenu', () => {
  it('never offers Stop sharing with a PLC', () => {
    const ids = assignedMenu({
      status,
      viewOnly: false,
      published: false,
      tourWidgetType: 'quiz',
      items: [
        {
          id: 'stop-sharing-plc',
          label: 'Stop sharing with Grade 7 Math',
          icon: Users2,
          onClick: () => undefined,
        },
        {
          id: 'delete',
          label: 'Delete',
          icon: Trash2,
          destructive: true,
          onClick: () => undefined,
        },
      ],
    }).map((m) => m.id);
    expect(ids).toEqual(['delete']);
  });

  it('keeps the publish controls on a published row while one class is reopened', () => {
    const reopened = {
      bucket: 'active',
      singleLine: false,
      classes: [{ status: 'closed' }, { status: 'open' }],
    } as unknown as AssignedStatus;
    const items = [
      {
        id: 'publish-scores',
        label: 'Publish scores',
        icon: Users2,
        onClick: () => undefined,
      },
      {
        id: 'unpublish-scores',
        label: 'Unpublish scores',
        icon: Users2,
        onClick: () => undefined,
      },
    ];
    const ids = (published: boolean) =>
      assignedMenu({
        status: reopened,
        viewOnly: false,
        published,
        tourWidgetType: 'quiz',
        items,
      }).map((m) => m.id);
    expect(ids(true)).toEqual(['publish-scores', 'unpublish-scores']);
    expect(ids(false)).toEqual([]);
  });

  it('offers Schedule for later on a closed run, one item per closed class', () => {
    const picked: (string | null)[] = [];
    const two = {
      bucket: 'active',
      singleLine: false,
      classes: [
        { key: 'p1', label: 'Period 1', status: 'closed' },
        { key: 'p2', label: 'Period 2', status: 'open' },
        { key: 'p3', label: 'Period 3', status: 'closed' },
      ],
    } as unknown as AssignedStatus;
    const item = assignedMenu({
      status: two,
      viewOnly: false,
      published: false,
      tourWidgetType: 'quiz',
      items: [],
      onScheduleLater: (key) => picked.push(key),
    }).find((m) => m.id === 'assigned-schedule-later');
    expect(item?.submenu?.map((m) => m.label)).toEqual([
      'Period 1',
      'Period 3',
    ]);
    item?.submenu?.[1].onClick();
    expect(picked).toEqual(['p3']);
    const single = assignedMenu({
      status: { ...status, bucket: 'active' },
      viewOnly: false,
      published: false,
      tourWidgetType: 'quiz',
      items: [],
      onScheduleLater: (key) => picked.push(key),
    }).find((m) => m.id === 'assigned-schedule-later');
    single?.onClick();
    expect(picked).toEqual(['p3', null]);
    expect(
      assignedMenu({
        status: { ...two, bucket: 'done' },
        viewOnly: false,
        published: false,
        tourWidgetType: 'quiz',
        items: [],
        onScheduleLater: () => undefined,
      }).some((m) => m.id === 'assigned-schedule-later')
    ).toBe(false);
    expect(
      assignedMenu({
        status,
        viewOnly: true,
        published: false,
        tourWidgetType: 'quiz',
        items: [],
        onScheduleLater: () => undefined,
      }).some((m) => m.id === 'assigned-schedule-later')
    ).toBe(false);
  });
});
