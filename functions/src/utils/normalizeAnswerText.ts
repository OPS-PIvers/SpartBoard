export const normalizeAnswerText = (s: string): string =>
  s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/ё/g, 'е');
