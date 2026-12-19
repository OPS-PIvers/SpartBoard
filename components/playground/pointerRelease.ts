export const releasedUnheard = (e: {
  pointerType: string;
  buttons: number;
}): boolean => e.pointerType === 'mouse' && e.buttons === 0;
