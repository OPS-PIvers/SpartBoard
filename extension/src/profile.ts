import {
  profileFromEmail,
  type ExtensionInstall,
  type ExtensionProfile,
} from '@/components/tours/web/extensionProtocol';
import { BENCH } from './bench';

export async function getChromeProfile(): Promise<ExtensionProfile> {
  if (BENCH) return 'staff';
  try {
    const info = await chrome.identity.getProfileUserInfo({
      accountStatus: 'ANY',
    });
    return profileFromEmail(info.email);
  } catch {
    return 'none';
  }
}

export async function getChromeEmail(): Promise<string | undefined> {
  if (BENCH) return undefined;
  try {
    const info = await chrome.identity.getProfileUserInfo({
      accountStatus: 'ANY',
    });
    return info.email || undefined;
  } catch {
    return undefined;
  }
}

export async function getInstall(): Promise<ExtensionInstall | undefined> {
  try {
    const { installType } = await chrome.management.getSelf();
    if (installType === 'admin') return 'policy';
    return installType === 'development' ? 'dev' : 'user';
  } catch {
    return undefined;
  }
}
