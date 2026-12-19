import { HttpsError } from 'firebase-functions/v2/https';

export function assertNotDistrictGroup(groupData: unknown): void {
  const id =
    groupData && typeof groupData === 'object'
      ? (groupData as { districtItemId?: unknown }).districtItemId
      : undefined;
  if (typeof id === 'string' && id !== '') {
    throw new HttpsError(
      'failed-precondition',
      'District library quizzes are read-only. Make your own copy to edit it.'
    );
  }
}
