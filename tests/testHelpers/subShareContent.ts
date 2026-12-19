import type { SubShareContentValue } from '@/context/SubShareContentContextValue';

export const noSubShareKey: SubShareContentValue['loadKey'] = () =>
  Promise.resolve({ payload: null, denied: false });
