import { createContext, useContext } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const StudentWallTourContext = createContext(false);

const keep = (attrs: TourAnchorAttrs): TourAnchorAttrs => attrs;
const drop = (_attrs: TourAnchorAttrs): TourAnchorAttrs => ({});

export const useStudentWallTour = () =>
  useContext(StudentWallTourContext) ? keep : drop;
