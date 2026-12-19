import type { Plc, PlcLinkage } from '@/types';
import { getPlcMemberEmails } from '@/utils/plc';

export function buildPlcLinkage(plc: Plc | undefined): PlcLinkage | undefined {
  if (!plc?.name) return undefined;
  return {
    id: plc.id,
    name: plc.name,
    memberEmails: getPlcMemberEmails(plc),
  };
}
