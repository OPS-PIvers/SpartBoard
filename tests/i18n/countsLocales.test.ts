import { describe, expect, it } from 'vitest';
import { createInstance } from 'i18next';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const translator = (lng: string) => {
  const instance = createInstance();
  void instance.init({
    lng,
    initAsync: false,
    fallbackLng: 'en',
    resources: {
      en: { translation: en },
      de: { translation: de },
      es: { translation: es },
      fr: { translation: fr },
    },
  });
  return (key: string, count: number) => instance.t(`counts.${key}`, { count });
};

describe('counts in each language', () => {
  it.each([
    ['de', 'boards', '0 Tafeln', '1 Tafel', '2 Tafeln'],
    ['de', 'folders', '0 Ordner', '1 Ordner', '2 Ordner'],
    ['de', 'groups', '0 Gruppen', '1 Gruppe', '2 Gruppen'],
    ['de', 'widgets', '0 Widgets', '1 Widget', '2 Widgets'],
    ['es', 'boards', '0 tableros', '1 tablero', '2 tableros'],
    ['es', 'folders', '0 carpetas', '1 carpeta', '2 carpetas'],
    ['es', 'groups', '0 grupos', '1 grupo', '2 grupos'],
    ['es', 'widgets', '0 widgets', '1 widget', '2 widgets'],
    ['fr', 'boards', '0 tableau', '1 tableau', '2 tableaux'],
    ['fr', 'folders', '0 dossier', '1 dossier', '2 dossiers'],
    ['fr', 'groups', '0 groupe', '1 groupe', '2 groupes'],
    ['fr', 'widgets', '0 widget', '1 widget', '2 widgets'],
  ])('%s %s', (lng, key, none, one, two) => {
    const t = translator(lng);
    expect([t(key, 0), t(key, 1), t(key, 2)]).toEqual([none, one, two]);
  });
});

describe('French points for submitting', () => {
  it('says remise, the word the student page uses for submitting', () => {
    expect(fr.quizStudent.results.includesSubmitPoints_one).toBe(
      'Comprend {{count}} point pour la remise.'
    );
    expect(fr.quizStudent.results.includesSubmitPoints_other).toBe(
      'Comprend {{count}} points pour la remise.'
    );
  });
});
