import * as CryptoJS from 'crypto-js';

export function ltiStudentUid(sub: string, hmacSecret: string): string {
  return CryptoJS.HmacSHA256(`schoology-sub:${sub}`, hmacSecret).toString(
    CryptoJS.enc.Hex
  );
}
