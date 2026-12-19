import { createContext } from 'react';

export type SharedEditorTourType = 'quiz' | 'writing';

export const StimulusTourTypeContext =
  createContext<SharedEditorTourType>('quiz');
