import { doc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { STICKY_NOTE_COLORS } from '@/config/colors';
import type { Announcement, TextConfig } from '@/types';
import { DEFAULT_DUE_TIME, getLocalIsoDate } from '@/utils/localDate';
import { escapeHtml } from '@/utils/printHtmlDocument';

export const MESSAGE_MAX_LENGTH = 500;
export const TITLE_MAX_LENGTH = 60;
const DEFAULT_DAYS_SHOWN = 14;

export interface GroupMessageDraft {
  title: string;
  message: string;
  showUntil: string;
  emails: string[];
}

export const defaultShowUntil = (now: Date = new Date()): string =>
  getLocalIsoDate(
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + DEFAULT_DAYS_SHOWN
    )
  );

const messageHtml = (message: string): string =>
  message
    .trim()
    .split(/\r?\n/)
    .map((line) => `<div>${escapeHtml(line) || '<br>'}</div>`)
    .join('');

export const buildGroupMessage = (
  draft: GroupMessageDraft,
  sender: { email: string; orgId: string | null },
  id: string,
  now: number
): Omit<Announcement, 'orgId'> & { orgId: string | null } => {
  const config: TextConfig = {
    content: messageHtml(draft.message),
    bgColor: STICKY_NOTE_COLORS.blue,
    fontSize: 18,
    fontFamily: 'global',
    fontColor: '#334155',
  };
  return {
    id,
    name: draft.title.trim(),
    widgetType: 'text',
    widgetConfig: { ...config },
    widgetSize: { w: 350, h: 260 },
    maximized: false,
    activationType: 'manual',
    isActive: true,
    activatedAt: now,
    scheduledEndDate: draft.showUntil,
    scheduledEndTime: DEFAULT_DUE_TIME,
    dismissalType: 'user',
    targetBuildings: [],
    targetUsers: [
      ...new Set(
        draft.emails.map((e) => e.trim().toLowerCase()).filter(Boolean)
      ),
    ],
    createdAt: now,
    updatedAt: now,
    createdBy: sender.email,
    orgId: sender.orgId,
  };
};

export const sendGroupMessage = async (
  draft: GroupMessageDraft,
  sender: { email: string; orgId: string | null }
): Promise<void> => {
  const id = `announcement-${crypto.randomUUID()}`;
  const announcement = buildGroupMessage(draft, sender, id, Date.now());
  if (announcement.targetUsers?.length === 0) {
    throw new Error('A group message needs at least one person');
  }
  await setDoc(doc(db, 'announcements', id), announcement);
};
