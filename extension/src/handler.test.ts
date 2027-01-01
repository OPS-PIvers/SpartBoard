import { describe, expect, it, vi } from 'vitest';
import type {
  ExtensionProfile,
  WebTourOpenFailure,
} from '@/components/tours/web/extensionProtocol';
import { createExternalHandler } from './handler';

const ORIGIN = 'https://spartboard.web.app';
const top = { origin: ORIGIN, frameId: 0 } as chrome.runtime.MessageSender;

const handlerWith = (profile: ExtensionProfile) => {
  const getProfile = vi.fn(() => Promise.resolve(profile));
  return {
    getProfile,
    handle: createExternalHandler({
      origins: [ORIGIN],
      version: '0.1.0',
      getProfile,
    }),
  };
};

describe('createExternalHandler', () => {
  it('answers ping with the protocol, version and profile', async () => {
    const { handle } = handlerWith('none');
    await expect(handle({ type: 'ping' }, top)).resolves.toEqual({
      ok: true,
      protocol: 25,
      version: '0.1.0',
      profile: 'none',
    });
  });

  it('says how the extension was installed when Chrome tells it', async () => {
    const handle = createExternalHandler({
      origins: [ORIGIN],
      version: '0.1.0',
      getProfile: () => Promise.resolve('staff'),
      getInstall: () => Promise.resolve('policy'),
    });
    await expect(handle({ type: 'ping' }, top)).resolves.toMatchObject({
      install: 'policy',
    });
  });

  it('gives an untrusted sender nothing and never reads the profile', async () => {
    const { handle, getProfile } = handlerWith('staff');
    await expect(
      handle({ type: 'ping' }, { origin: 'https://evil.example', frameId: 0 })
    ).resolves.toBeNull();
    await expect(
      handle({ type: 'ping' }, { origin: ORIGIN, frameId: 1 })
    ).resolves.toBeNull();
    expect(getProfile).not.toHaveBeenCalled();
  });

  it('reports unknown types and malformed messages', async () => {
    const { handle } = handlerWith('staff');
    await expect(handle({ type: 'focus/start' }, top)).resolves.toEqual({
      ok: false,
      error: 'unsupported',
    });
    await expect(handle({ type: 'ping', extra: 1 }, top)).resolves.toEqual({
      ok: false,
      error: 'invalid',
    });
    await expect(handle('ping', top)).resolves.toEqual({
      ok: false,
      error: 'invalid',
    });
  });
});

describe('web-tour/start', () => {
  const start = {
    type: 'web-tour/start',
    startUrl: 'https://a.example/',
    stepIndex: 0,
    tour: {
      setId: 's',
      version: 1,
      title: 'T',
      steps: [
        {
          id: 'a',
          web: {
            urlPattern: 'https://a.example/',
            action: 'click',
            locator: { role: 'button', name: 'Go' },
          },
        },
      ],
    },
  };

  it('starts playback for a staff profile and replies with the tab', async () => {
    const startWebTour = vi.fn(() => Promise.resolve(12));
    const handle = createExternalHandler({
      origins: [ORIGIN],
      version: '0.1.0',
      getProfile: () => Promise.resolve('staff'),
      startWebTour,
    });
    await expect(handle(start, top)).resolves.toEqual({ ok: true, tabId: 12 });
    expect(startWebTour).toHaveBeenCalledWith(start, top.tab?.id);
  });

  it('refuses a student or signed-out profile without opening anything', async () => {
    for (const profile of ['other', 'none'] as const) {
      const startWebTour = vi.fn(() => Promise.resolve(12));
      const handle = createExternalHandler({
        origins: [ORIGIN],
        version: '0.1.0',
        getProfile: () => Promise.resolve(profile),
        startWebTour,
      });
      await expect(handle(start, top)).resolves.toEqual({
        ok: false,
        error: 'refused',
      });
      expect(startWebTour).not.toHaveBeenCalled();
    }
  });
  it('on a student device answers the ping as managed but refuses every tour', async () => {
    const startWebTour = vi.fn(() => Promise.resolve(12));
    const handle = createExternalHandler({
      origins: [ORIGIN],
      version: '0.1.0',
      getProfile: () => Promise.resolve('staff'),
      getInstall: () => Promise.resolve('policy'),
      isStudentDevice: () => Promise.resolve(true),
      startWebTour,
    });
    await expect(handle({ type: 'ping' }, top)).resolves.toMatchObject({
      ok: true,
      profile: 'staff',
      install: 'policy',
    });
    await expect(handle(start, top)).resolves.toEqual({
      ok: false,
      error: 'refused',
    });
    await expect(handle({ type: 'extension/update' }, top)).resolves.toEqual({
      ok: false,
      error: 'refused',
    });
    expect(startWebTour).not.toHaveBeenCalled();
  });

  it('starts a check run the same way, for staff only (protocol 6)', async () => {
    const check = { ...start, type: 'web-tour/check', runId: 'r1' };
    for (const [profile, reply] of [
      ['staff', { ok: true, tabId: 12 }],
      ['other', { ok: false, error: 'refused' }],
    ] as const) {
      const startWebTour = vi.fn(() => Promise.resolve(12));
      const handle = createExternalHandler({
        origins: [ORIGIN],
        version: '0.1.0',
        getProfile: () => Promise.resolve(profile),
        startWebTour,
      });
      await expect(handle(check, top)).resolves.toEqual(reply);
      expect(startWebTour).toHaveBeenCalledTimes(profile === 'staff' ? 1 : 0);
    }
  });
});

describe('web-tour/open (protocol 8)', () => {
  const opened = { ok: true as const, tabId: 12, title: 'Grades', steps: 14 };
  const openWith = (profile: ExtensionProfile, why?: WebTourOpenFailure) => {
    const openWebTour = vi.fn(() =>
      Promise.resolve(why ? { ok: false as const, why } : opened)
    );
    const handle = createExternalHandler({
      origins: [ORIGIN],
      version: '0.1.13',
      getProfile: () => Promise.resolve(profile),
      openWebTour,
    });
    return { handle, openWebTour };
  };

  it('opens the tour by id for a staff profile', async () => {
    const { handle, openWebTour } = openWith('staff');
    await expect(
      handle({ type: 'web-tour/open', setId: 'set-1' }, top)
    ).resolves.toEqual(opened);
    expect(openWebTour).toHaveBeenCalledWith('set-1', undefined);
  });

  it("says unavailable when the tour couldn't be loaded, so the page hands it over", async () => {
    const { handle } = openWith('staff', 'no-access');
    await expect(
      handle({ type: 'web-tour/open', setId: 'set-1' }, top)
    ).resolves.toEqual({
      ok: false,
      error: 'unavailable',
      why: 'no-access',
    });
  });

  it('opens at the step a page asks for, and refuses a step that is not one (protocol 25)', async () => {
    const { handle, openWebTour } = openWith('staff');
    const open = (stepIndex: unknown) =>
      handle({ type: 'web-tour/open', setId: 'set-1', stepIndex }, top);
    await expect(open(8)).resolves.toEqual(opened);
    expect(openWebTour).toHaveBeenCalledWith('set-1', 8);
    for (const bad of [-1, 1.5, 501, '8', null])
      await expect(open(bad)).resolves.toEqual({ ok: false, error: 'invalid' });
    expect(openWebTour).toHaveBeenCalledOnce();
  });

  it('refuses other profiles and malformed ids without loading anything', async () => {
    const student = openWith('other');
    await expect(
      student.handle({ type: 'web-tour/open', setId: 'set-1' }, top)
    ).resolves.toEqual({ ok: false, error: 'refused' });
    expect(student.openWebTour).not.toHaveBeenCalled();
    const staff = openWith('staff');
    await expect(
      staff.handle({ type: 'web-tour/open', setId: '../x' }, top)
    ).resolves.toEqual({ ok: false, error: 'invalid' });
    expect(staff.openWebTour).not.toHaveBeenCalled();
  });
});

describe('web-tour/saved (protocol 25)', () => {
  const savedWith = (profile: ExtensionProfile) => {
    const savedStep = vi.fn((setId: string) =>
      Promise.resolve(
        setId === 'set-1' ? { stepIndex: 8, steps: 14, resumeAt: 6 } : null
      )
    );
    const handle = createExternalHandler({
      origins: [ORIGIN],
      version: '0.1.107',
      getProfile: () => Promise.resolve(profile),
      savedStep,
    });
    return { handle, savedStep };
  };

  it('says where the teacher stopped, or that nothing is saved', async () => {
    const { handle } = savedWith('staff');
    await expect(
      handle({ type: 'web-tour/saved', setId: 'set-1' }, top)
    ).resolves.toEqual({
      ok: true,
      saved: { stepIndex: 8, steps: 14, resumeAt: 6 },
    });
    await expect(
      handle({ type: 'web-tour/saved', setId: 'set-2' }, top)
    ).resolves.toEqual({ ok: true, saved: null });
  });

  it('refuses other profiles without reading anything', async () => {
    const { handle, savedStep } = savedWith('other');
    await expect(
      handle({ type: 'web-tour/saved', setId: 'set-1' }, top)
    ).resolves.toEqual({ ok: false, error: 'refused' });
    expect(savedStep).not.toHaveBeenCalled();
  });
});

describe('schoology sign-in (protocol 11)', () => {
  const signInWith = (profile: ExtensionProfile, signedIn: boolean) => {
    const signIn = vi.fn(() => Promise.resolve(signedIn));
    const handle = createExternalHandler({
      origins: [ORIGIN],
      version: '0.1.21',
      getProfile: () => Promise.resolve(profile),
      signIn,
    });
    return { handle, signIn };
  };

  it('reports the sign-in quietly and asks Google only on connect', async () => {
    const { handle, signIn } = signInWith('staff', false);
    await expect(handle({ type: 'schoology/signed-in' }, top)).resolves.toEqual(
      { ok: true, signedIn: false }
    );
    expect(signIn).toHaveBeenLastCalledWith(false);
    await handle({ type: 'schoology/connect' }, top);
    expect(signIn).toHaveBeenLastCalledWith(true);
  });

  it('refuses other profiles without touching sign-in', async () => {
    const { handle, signIn } = signInWith('other', true);
    await expect(handle({ type: 'schoology/connect' }, top)).resolves.toEqual({
      ok: false,
      error: 'refused',
    });
    expect(signIn).not.toHaveBeenCalled();
  });
});
