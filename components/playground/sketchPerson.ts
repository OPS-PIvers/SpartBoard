import type { User } from 'firebase/auth';
import type { SketchPerson } from '@/functions/src/shared/sketch/types';

export const sketchPerson = (
  user: Pick<User, 'uid' | 'email' | 'displayName'>
): SketchPerson => ({
  uid: user.uid,
  email: user.email ?? '',
  name: user.displayName ?? '',
});

export const sketchIdFromPath = (pathname: string): string =>
  decodeURIComponent(
    pathname.replace(/^\/playground\/?/, '').split('/')[0] ?? ''
  );
