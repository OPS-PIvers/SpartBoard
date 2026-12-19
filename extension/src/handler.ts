import {
  EXTENSION_PROTOCOL_VERSION,
  parseExtensionMessage,
  type ExtensionInstall,
  type ExtensionProfile,
  type ExtensionReply,
  type ExtensionUpdateStatus,
  type WebTourCheckStartMessage,
  type WebTourStartMessage,
} from '@/components/tours/web/extensionProtocol';
import { isTrustedSender } from './sender';

interface HandlerDeps {
  origins: readonly string[];
  version: string;
  getProfile: () => Promise<ExtensionProfile>;
  getInstall?: () => Promise<ExtensionInstall | undefined>;
  isStudentDevice?: () => Promise<boolean>;
  startWebTour?: (
    message: WebTourStartMessage | WebTourCheckStartMessage,
    fromTabId?: number
  ) => Promise<number>;
  openWebTour?: (setId: string) => Promise<number | null>;
  signIn?: (ask: boolean) => Promise<boolean>;
  checkForUpdate?: () => Promise<ExtensionUpdateStatus>;
}

export function createExternalHandler({
  origins,
  version,
  getProfile,
  getInstall,
  isStudentDevice,
  startWebTour,
  openWebTour,
  signIn,
  checkForUpdate,
}: HandlerDeps) {
  return async (
    raw: unknown,
    sender: chrome.runtime.MessageSender
  ): Promise<ExtensionReply | null> => {
    if (!isTrustedSender(sender, origins)) return null;
    const parsed = parseExtensionMessage(raw);
    if (parsed.kind !== 'ok') return { ok: false, error: parsed.kind };
    const profile = await getProfile();
    if (
      parsed.staffOnly &&
      (profile !== 'staff' || (await isStudentDevice?.()) === true)
    ) {
      return { ok: false, error: 'refused' };
    }
    switch (parsed.message.type) {
      case 'ping': {
        const install = await getInstall?.();
        return {
          ok: true,
          protocol: EXTENSION_PROTOCOL_VERSION,
          version,
          profile,
          ...(install ? { install } : {}),
        };
      }
      case 'web-tour/start':
      case 'web-tour/check':
        if (!startWebTour) return { ok: false, error: 'unsupported' };
        return {
          ok: true,
          tabId: await startWebTour(parsed.message, sender.tab?.id),
        };
      case 'web-tour/open': {
        if (!openWebTour) return { ok: false, error: 'unsupported' };
        const tabId = await openWebTour(parsed.message.setId);
        return tabId === null
          ? { ok: false, error: 'unavailable' }
          : { ok: true, tabId };
      }
      case 'schoology/signed-in':
      case 'schoology/connect':
        if (!signIn) return { ok: false, error: 'unsupported' };
        return {
          ok: true,
          signedIn: await signIn(parsed.message.type === 'schoology/connect'),
        };
      case 'extension/update':
        if (!checkForUpdate) return { ok: false, error: 'unsupported' };
        return { ok: true, update: await checkForUpdate() };
    }
  };
}
