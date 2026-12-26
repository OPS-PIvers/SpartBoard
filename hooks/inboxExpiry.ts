import { Timestamp } from 'firebase/firestore';

export const isExpired = (expireAt: unknown): boolean =>
  expireAt instanceof Timestamp && expireAt.toMillis() <= Date.now();
