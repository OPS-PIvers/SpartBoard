export const blankPhrase = (text: string): string =>
  text
    .trim()
    .replace(/[.!?,;:。]+$/u, '')
    .trim();

export const FIB_ROW_ATTR = 'data-fib-row';
