import { HttpsError } from 'firebase-functions/v2/https';
import { isShortId } from './ids';

export function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message);
}

export const parseId = (value: unknown, label: string): string =>
  isShortId(value) ? value : invalid(`${label} is required.`);
