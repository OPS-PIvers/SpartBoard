import { hmacSha256Hex } from '../cryptoHelpers';

export function ltiStudentUid(sub: string, hmacSecret: string): string {
  return hmacSha256Hex(`schoology-sub:${sub}`, hmacSecret);
}
