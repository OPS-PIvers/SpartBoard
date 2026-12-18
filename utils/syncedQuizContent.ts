import type { SyncedQuizGroup } from '@/types';

export type SyncedQuizContentFields = Pick<
  SyncedQuizGroup,
  | 'stimuli'
  | 'paperSheetStimuli'
  | 'language'
  | 'bankSlots'
  | 'order'
  | 'sections'
>;

export function syncedQuizContentFields(
  source: SyncedQuizContentFields
): SyncedQuizContentFields {
  return {
    ...(source.stimuli?.length ? { stimuli: source.stimuli } : {}),
    ...(source.paperSheetStimuli?.length
      ? { paperSheetStimuli: source.paperSheetStimuli }
      : {}),
    ...(source.language ? { language: source.language } : {}),
    ...(source.bankSlots?.length ? { bankSlots: source.bankSlots } : {}),
    ...(source.order?.length ? { order: source.order } : {}),
    ...(source.sections?.length ? { sections: source.sections } : {}),
  };
}
