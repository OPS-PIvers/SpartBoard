import { describe, expect, it } from 'vitest';
import { spokenVariants } from './spokenVariants';

describe('spokenVariants', () => {
  it.each([
    ['la mesa', ['la mesa']],
    ['casa / hogar', ['casa', 'hogar']],
    ['el/la guía', ['el guía', 'la guía']],
    ['el/la mesero/a', ['el mesero', 'la mesera']],
    ['los/las chicos/as', ['los chicos', 'las chicas']],
    ['el/la profesor/a', ['el profesor', 'la profesora']],
    ['la flor/es', ['la flor', 'la flores']],
    ['este/a', ['este', 'esta']],
    ['ese/a', ['ese', 'esa']],
    ['inglés/esa', ['inglés', 'inglesa']],
    ['francés/a', ['francés', 'francesa']],
    ['alemán/a', ['alemán', 'alemana']],
    ['dormilón/ona', ['dormilón', 'dormilona']],
    ['el papel/es', ['el papel', 'el papeles']],
    ['un/una amigo/a', ['un amigo', 'una amiga']],
    ['amigo/a/os/as', ['amigo', 'amiga', 'amigos', 'amigas']],
    ['chicos/a', ['chicos', 'chica']],
    ['este/a/os/as', ['este', 'esta', 'estos', 'estas']],
    ['ese/a/os/as', ['ese', 'esa', 'esos', 'esas']],
    ['ingles/a', ['ingles', 'inglesa']],
    ['profesores/as', ['profesores', 'profesoras']],
    ['de/a', ['de a']],
    ['en/a', ['en a']],
    ['nos/os', ['nos os']],
    ['les/os', ['les os']],
    ['un/a amigo/a', ['un amigo', 'una amiga']],
    ['lo/a', ['lo', 'la']],
    ['los/as alumnos/as', ['los alumnos', 'las alumnas']],
    ['¡Bienvenido/a!', ['¡Bienvenido!', '¡Bienvenida!']],
    ['Encantado/a.', ['Encantado.', 'Encantada.']],
    ['¿Son chicos/as?', ['¿Son chicos?', '¿Son chicas?']],
    ['Le traigo...', ['Le traigo']],
    ['¿Podría tener...?', ['¿Podría tener']],
    ['¿Me trae…por favor?', ['¿Me trae por favor?']],
    ['la especialidad (de la casa)', ['la especialidad']],
    ['Quisiera / Me gustaría', ['Quisiera', 'Me gustaría']],
  ])('%s', (term, texts) => {
    expect(spokenVariants(term, 'es').texts).toEqual(texts);
  });

  it('reads a short slash part as a word outside Spanish', () => {
    expect(spokenVariants('an/a', 'en').texts).toEqual(['an a']);
  });

  it.each(['yes/no', 'true/false', 'and/or', 'input/output'])(
    'says both halves of %s',
    (term) => {
      expect(spokenVariants(term, 'en').texts).toEqual([
        term.replace('/', ' '),
      ]);
    }
  );

  it('drops variants over four words and says so', () => {
    expect(spokenVariants('Tengo una reserva a nombre de...')).toEqual({
      texts: [],
      tooManyWords: true,
    });
  });

  it('caps the variants it looks up', () => {
    expect(spokenVariants('a / b / c / d / e / f').texts).toHaveLength(4);
  });

  it('pairs slash words with different option counts by position', () => {
    expect(spokenVariants('el/la bueno/a/os día').texts).toEqual([
      'el bueno día',
      'la buena día',
      'la buenos día',
    ]);
  });

  it('counts digits as words', () => {
    expect(spokenVariants('1 2 3 4 5').tooManyWords).toBe(true);
  });

  it('ignores a term with nothing to say', () => {
    expect(spokenVariants('?! / …')).toEqual({
      texts: [],
      tooManyWords: false,
    });
  });
  it('adds whole phrases for a mid-phrase spaced slash', () => {
    expect(spokenVariants('sacar una buena / mala nota', 'es').texts).toEqual([
      'sacar una buena',
      'mala nota',
      'sacar una buena nota',
      'sacar una mala nota',
    ]);
  });

  it('keeps equal-length alternates whole', () => {
    expect(spokenVariants('empezar / comenzar', 'es').texts).toEqual([
      'empezar',
      'comenzar',
    ]);
  });
  it('spells out optional words before swapping a mid-phrase slash', () => {
    expect(
      spokenVariants('sacar (una) buena / mala nota', 'es').texts
    ).not.toContainEqual(expect.stringContaining('('));
  });
});
