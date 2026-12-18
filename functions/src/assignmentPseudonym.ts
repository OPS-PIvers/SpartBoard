import * as CryptoJS from 'crypto-js';

export function computeAssignmentPseudonym(
  uid: string,
  assignmentId: string,
  hmacSecret: string
): string {
  return CryptoJS.HmacSHA256(`asn:${uid}:${assignmentId}`, hmacSecret).toString(
    CryptoJS.enc.Hex
  );
}
