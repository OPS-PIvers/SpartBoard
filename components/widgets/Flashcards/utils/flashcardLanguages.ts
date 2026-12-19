import { QUIZ_READ_ALOUD_LANGUAGES } from '@/config/quizReadAloud';

export const FLASHCARD_LANGUAGES: readonly { tag: string; label: string }[] = [
  ...QUIZ_READ_ALOUD_LANGUAGES,
  { tag: 'zh-CN', label: 'Chinese (Simplified)' },
  { tag: 'it-IT', label: 'Italian' },
  { tag: 'ja-JP', label: 'Japanese' },
  { tag: 'ko-KR', label: 'Korean' },
  { tag: 'la', label: 'Latin' },
  { tag: 'pt-BR', label: 'Portuguese (Brazil)' },
];

export const isFlashcardLanguagePreset = (tag: string): boolean =>
  FLASHCARD_LANGUAGES.some((language) => language.tag === tag);

export const describeLanguageTag = (tag: string): string | null => {
  const trimmed = tag.trim();
  if (!trimmed) return null;
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(
      trimmed
    );
    return name && name !== trimmed ? name : null;
  } catch {
    return null;
  }
};

export function flashcardLanguageFor(code: string | undefined): string | null {
  if (!code) return null;
  const exact = FLASHCARD_LANGUAGES.find(
    (l) => l.tag.toLowerCase() === code.toLowerCase()
  );
  if (exact) return exact.tag;
  const [base, ...rest] = code.toLowerCase().split('-');
  if (base === 'und') return null;
  if (code.toLowerCase() === 'zh-py') return 'zh-CN';
  if (rest.length && describeLanguageTag(code)) return code;
  const preset = FLASHCARD_LANGUAGES.find(
    (l) => l.tag.split('-')[0].toLowerCase() === base
  );
  if (preset) return preset.tag;
  return describeLanguageTag(code) ? code : null;
}
