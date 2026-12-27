import { hmacSha256Hex } from './cryptoHelpers';

export function computeAssignmentPseudonym(
  uid: string,
  assignmentId: string,
  hmacSecret: string
): string {
  return hmacSha256Hex(`asn:${uid}:${assignmentId}`, hmacSecret);
}
