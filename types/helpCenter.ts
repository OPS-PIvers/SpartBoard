import type { WidgetType } from '@/types';

export interface HelpCategory {
  id: string;
  name: string;
  order: number;
}

export interface HelpCenterConfig {
  categories: HelpCategory[];
  updatedAt: number;
  updatedBy: string;
}

export const DEFAULT_HELP_CATEGORIES: HelpCategory[] = [
  { id: 'getting-started', name: 'Getting started', order: 0 },
  { id: 'boards-widgets', name: 'Boards & widgets', order: 1 },
  { id: 'quizzes-activities', name: 'Quizzes & activities', order: 2 },
  { id: 'sharing-classes', name: 'Sharing & classes', order: 3 },
  { id: 'admin', name: 'Admin', order: 4 },
];

export type HelpResourceKind = 'embed' | 'guided-learning';
export type HelpEmbedType =
  'youtube' | 'doc' | 'slides' | 'sheet' | 'pdf' | 'drive' | 'other';

export interface HelpResourceItem {
  id: string;
  kind: HelpResourceKind;
  title: string;
  description: string;
  categoryId: string;
  order: number;
  visible: boolean;
  orgId: string | null;
  widgetTypes: WidgetType[];
  url: string | null;
  embedType: HelpEmbedType | null;
  setId: string | null;
  openCount: number;
  createdBy: string;
  createdByEmail: string;
  createdAt: number;
  updatedAt: number;
  audience?: HelpAudience;
}

export type HelpAudience = 'teachers' | 'subs' | 'students';

const NON_TEACHER_AUDIENCES: readonly HelpAudience[] = ['subs', 'students'];

export const helpAudienceOf = (
  item: Pick<HelpResourceItem, 'audience'>
): HelpAudience =>
  item.audience && NON_TEACHER_AUDIENCES.includes(item.audience)
    ? item.audience
    : 'teachers';

export const UNFILED_CATEGORY_ID = '';

export const isUnfiled = (
  item: Pick<HelpResourceItem, 'categoryId'>
): boolean => item.categoryId === UNFILED_CATEGORY_ID;

export type HelpItemStatus = 'hidden' | 'published';

export const helpItemStatus = (
  item: Pick<HelpResourceItem, 'visible'>
): HelpItemStatus => (item.visible ? 'published' : 'hidden');

export type HelpItemKind = 'live-tour' | 'picture-guide';

export type HelpPublishRefusal =
  | 'unfiled'
  | 'missing-set'
  | 'web-tour'
  | 'no-steps'
  | 'unchecked-steps'
  | 'failing-steps';

export const HELP_PUBLISH_REFUSAL_TEXT: Record<HelpPublishRefusal, string> = {
  unfiled: 'Pick a category to publish.',
  'missing-set': 'This guide was deleted.',
  'web-tour': 'Web tours publish from the Web tours page.',
  'no-steps': 'Add a step to publish.',
  'unchecked-steps': 'Every step needs a control to publish.',
  'failing-steps': 'Fix the failing steps to publish.',
};
