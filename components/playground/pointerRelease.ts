// A mouse drag whose button came up where the editor never heard it, such as over a widget's page.
export const releasedUnheard = (e: {
  pointerType: string;
  buttons: number;
}): boolean => e.pointerType === 'mouse' && e.buttons === 0;
