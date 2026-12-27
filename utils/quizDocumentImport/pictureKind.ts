export const pictureKind = (word: string): string =>
  /^fig/i.test(word) ? 'figure' : word.toLowerCase().replace(/s$/, '');
