import type { TourListReply } from '../tourList';

export const isDefiniteNonAdmin = (r: TourListReply | null) =>
  r?.ok === true ? !r.list.admin : r?.why === 'no-access';
