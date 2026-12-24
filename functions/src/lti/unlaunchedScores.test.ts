import { describe, it, expect, vi } from 'vitest';
import type { NrpsMember } from './nrps';
import type { LineItem } from './lineItems';
import { schoologySectionUrls } from './lineItems';
import {
  UNLAUNCHED_MIN_REMAINING_MS,
  hasUnlaunchedBudget,
  isSectionLineItem,
  withTimeout,
  resolveUnlaunchedTarget,
  type UnlaunchedDeps,
  type UnlaunchedSection,
} from './unlaunchedScores';

const CTX = '7660186912';
const { lineitemsUrl, membershipUrl } = schoologySectionUrls(CTX);
const COLUMN = `${lineitemsUrl}/111`;
const LEARNER = 'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner';
const INSTRUCTOR =
  'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor';

const member = (over: Partial<NrpsMember>): NrpsMember => ({
  userId: 'sub',
  givenName: '',
  familyName: '',
  email: '',
  roles: [LEARNER],
  status: 'Active',
  ...over,
});

const teacher = member({
  userId: 'sub-T',
  email: 't@orono.k12.mn.us',
  roles: [INSTRUCTOR],
});

function makeDeps(over: Partial<UnlaunchedDeps> = {}): UnlaunchedDeps {
  return {
    nrpsMembers: vi.fn().mockResolvedValue([teacher]),
    listLineItems: vi
      .fn()
      .mockResolvedValue([
        { id: COLUMN, label: 'Quiz', scoreMaximum: 10, resourceLinkId: 'rl-1' },
      ] satisfies LineItem[]),
    subUid: (sub) => `h(${sub})`,
    bridgeUids: vi.fn().mockResolvedValue(new Map()),
    oneRosterUids: vi.fn().mockResolvedValue(new Map()),
    ...over,
  };
}

const section = (over: Partial<UnlaunchedSection> = {}): UnlaunchedSection => ({
  contextId: CTX,
  resourceLinkId: 'rl-1',
  callerEmail: 'T@orono.k12.mn.us',
  classlinkClassId: 'cl-1',
  launchedLineitemUrls: [],
  ...over,
});

describe('isSectionLineItem', () => {
  it('accepts only a column directly under this section', () => {
    expect(isSectionLineItem(CTX, COLUMN)).toBe(true);
    expect(isSectionLineItem(CTX, `${COLUMN}/`)).toBe(true);
    expect(isSectionLineItem('999', COLUMN)).toBe(false);
    expect(isSectionLineItem(CTX, `${COLUMN}/csm/222`)).toBe(false);
    expect(isSectionLineItem(CTX, 'https://evil.example/lineitems/111')).toBe(
      false
    );
    expect(isSectionLineItem(CTX, `${lineitemsUrl}/abc`)).toBe(false);
  });
});

describe('resolveUnlaunchedTarget', () => {
  it('refuses a section the caller does not teach', async () => {
    const deps = makeDeps({
      nrpsMembers: vi
        .fn()
        .mockResolvedValue([
          member({ ...teacher, email: 'other@orono.k12.mn.us' }),
        ]),
    });
    expect(await resolveUnlaunchedTarget(deps, section(), 'tok')).toBeNull();
    expect(deps.listLineItems).not.toHaveBeenCalled();
  });

  it('refuses a malformed section id without calling Schoology', async () => {
    const deps = makeDeps();
    expect(
      await resolveUnlaunchedTarget(deps, section({ contextId: '../x' }), 'tok')
    ).toBeNull();
    expect(deps.nrpsMembers).not.toHaveBeenCalled();
  });

  it('reads the roster from the section membership url', async () => {
    const deps = makeDeps();
    await resolveUnlaunchedTarget(deps, section(), 'tok');
    expect(deps.nrpsMembers).toHaveBeenCalledWith(membershipUrl, 'tok');
  });

  it('uses a launched student column without listing line items', async () => {
    const deps = makeDeps();
    const target = await resolveUnlaunchedTarget(
      deps,
      section({ launchedLineitemUrls: [COLUMN, COLUMN] }),
      'tok'
    );
    expect(target?.lineitemUrl).toBe(COLUMN);
    expect(deps.listLineItems).not.toHaveBeenCalled();
  });

  it('looks the column up by resource link when no student launched it', async () => {
    const deps = makeDeps();
    const target = await resolveUnlaunchedTarget(deps, section(), 'tok');
    expect(deps.listLineItems).toHaveBeenCalledWith(lineitemsUrl, 'tok', {
      resourceLinkId: 'rl-1',
    });
    expect(target?.lineitemUrl).toBe(COLUMN);
  });

  it('skips a cross-listed section when any launched student has a linked column', async () => {
    const deps = makeDeps();
    const target = await resolveUnlaunchedTarget(
      deps,
      section({ launchedLineitemUrls: [COLUMN, `${COLUMN}/csm/5`] }),
      'tok'
    );
    expect(target).toBeNull();
    expect(deps.nrpsMembers).not.toHaveBeenCalled();
    expect(deps.listLineItems).not.toHaveBeenCalled();
  });

  it('gives up when launched students carry two different columns', async () => {
    const deps = makeDeps();
    const target = await resolveUnlaunchedTarget(
      deps,
      section({ launchedLineitemUrls: [COLUMN, `${lineitemsUrl}/112`] }),
      'tok'
    );
    expect(target).toBeNull();
    expect(deps.listLineItems).not.toHaveBeenCalled();
  });

  it('gives up when the looked-up column is a linked-section column', async () => {
    const deps = makeDeps({
      listLineItems: vi.fn().mockResolvedValue([
        {
          id: `${COLUMN}/csm/5`,
          label: 'x',
          scoreMaximum: 1,
          resourceLinkId: 'rl-1',
        },
      ]),
    });
    expect(await resolveUnlaunchedTarget(deps, section(), 'tok')).toBeNull();
  });

  it('gives up when the roster fetch is cut short', async () => {
    const deps = makeDeps({
      nrpsMembers: vi.fn().mockRejectedValue(new Error('cut short')),
    });
    await expect(
      resolveUnlaunchedTarget(deps, section(), 'tok')
    ).rejects.toThrow('cut short');
    expect(deps.listLineItems).not.toHaveBeenCalled();
  });

  it('gives up when the lookup returns another resource link column', async () => {
    const deps = makeDeps({
      listLineItems: vi.fn().mockResolvedValue([
        { id: COLUMN, label: 'x', scoreMaximum: 1, resourceLinkId: 'rl-2' },
        { id: `${lineitemsUrl}/112`, label: 'y', scoreMaximum: 1 },
      ]),
    });
    expect(await resolveUnlaunchedTarget(deps, section(), 'tok')).toBeNull();
  });

  it('gives up when two columns carry the resource link', async () => {
    const deps = makeDeps({
      listLineItems: vi.fn().mockResolvedValue([
        { id: COLUMN, label: 'x', scoreMaximum: 1, resourceLinkId: 'rl-1' },
        {
          id: `${lineitemsUrl}/112`,
          label: 'y',
          scoreMaximum: 1,
          resourceLinkId: 'rl-1',
        },
      ]),
    });
    expect(await resolveUnlaunchedTarget(deps, section(), 'tok')).toBeNull();
  });

  it('matches learners by sub, bridge and class email', async () => {
    const deps = makeDeps({
      nrpsMembers: vi
        .fn()
        .mockResolvedValue([
          teacher,
          member({ userId: 'sub-1' }),
          member({ userId: 'sub-2' }),
          member({ userId: 'sub-3', email: 'kid3@orono.k12.mn.us' }),
        ]),
      bridgeUids: vi
        .fn()
        .mockResolvedValue(new Map([['h(sub-2)', 'cl-uid-2']])),
      oneRosterUids: vi
        .fn()
        .mockResolvedValue(new Map([['kid3@orono.k12.mn.us', 'sso-uid-3']])),
    });
    const target = await resolveUnlaunchedTarget(deps, section(), 'tok');
    expect(deps.oneRosterUids).toHaveBeenCalledWith('cl-1');
    expect(target?.subByUid.get('h(sub-1)')).toBe('sub-1');
    expect(target?.subByUid.get('cl-uid-2')).toBe('sub-2');
    expect(target?.subByUid.get('sso-uid-3')).toBe('sub-3');
    expect(target?.subByUid.has('h(sub-T)')).toBe(false);
  });

  it('skips inactive learners', async () => {
    const deps = makeDeps({
      nrpsMembers: vi
        .fn()
        .mockResolvedValue([
          teacher,
          member({ userId: 'sub-1', status: 'Inactive' }),
        ]),
    });
    const target = await resolveUnlaunchedTarget(deps, section(), 'tok');
    expect(target?.subByUid.size).toBe(0);
  });

  it('drops a uid that two learners would claim', async () => {
    const deps = makeDeps({
      nrpsMembers: vi
        .fn()
        .mockResolvedValue([
          teacher,
          member({ userId: 'sub-1' }),
          member({ userId: 'sub-2' }),
        ]),
      bridgeUids: vi.fn().mockResolvedValue(
        new Map([
          ['h(sub-1)', 'shared'],
          ['h(sub-2)', 'shared'],
        ])
      ),
    });
    const target = await resolveUnlaunchedTarget(deps, section(), 'tok');
    expect(target?.subByUid.has('shared')).toBe(false);
    expect(target?.subByUid.get('h(sub-1)')).toBe('sub-1');
  });

  it('never matches by an email two learners share', async () => {
    const deps = makeDeps({
      nrpsMembers: vi
        .fn()
        .mockResolvedValue([
          teacher,
          member({ userId: 'sub-1', email: 'twin@orono.k12.mn.us' }),
          member({ userId: 'sub-2', email: 'twin@orono.k12.mn.us' }),
        ]),
      oneRosterUids: vi
        .fn()
        .mockResolvedValue(new Map([['twin@orono.k12.mn.us', 'sso-twin']])),
    });
    const target = await resolveUnlaunchedTarget(deps, section(), 'tok');
    expect(target?.subByUid.has('sso-twin')).toBe(false);
  });

  it('skips the email match when the section has no ClassLink class', async () => {
    const deps = makeDeps();
    await resolveUnlaunchedTarget(
      deps,
      section({ classlinkClassId: null }),
      'tok'
    );
    expect(deps.oneRosterUids).not.toHaveBeenCalled();
  });

  it('still matches by sub when the class roster lookup fails', async () => {
    const deps = makeDeps({
      nrpsMembers: vi
        .fn()
        .mockResolvedValue([teacher, member({ userId: 'sub-1' })]),
      oneRosterUids: vi.fn().mockRejectedValue(new Error('classlink down')),
    });
    const target = await resolveUnlaunchedTarget(deps, section(), 'tok');
    expect(target?.subByUid.get('h(sub-1)')).toBe('sub-1');
  });
});

describe('time budget', () => {
  it('needs at least the minimum time left', () => {
    expect(hasUnlaunchedBudget(UNLAUNCHED_MIN_REMAINING_MS, 0)).toBe(true);
    expect(hasUnlaunchedBudget(UNLAUNCHED_MIN_REMAINING_MS - 1, 0)).toBe(false);
  });

  it('rejects work that runs past its timeout', async () => {
    vi.useFakeTimers();
    try {
      const pending = withTimeout(new Promise<never>(() => {}), 1000);
      const settled = expect(pending).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(1000);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns work that finishes in time', async () => {
    expect(await withTimeout(Promise.resolve(7), 1000)).toBe(7);
  });
});
