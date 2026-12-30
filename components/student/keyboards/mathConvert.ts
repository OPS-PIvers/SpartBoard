import type { loadMathLive } from './loadMathLive';
import { PROMPT_MATH_CLOSE, PROMPT_MATH_OPEN } from '@/utils/promptMath';

type MathRenderer = Pick<
  Awaited<ReturnType<typeof loadMathLive>>,
  'renderMathInElement' | 'MathfieldElement'
>;
type RenderOptions = Parameters<MathRenderer['renderMathInElement']>[1];

function unparsedMarkup(
  ml: MathRenderer,
  holder: HTMLElement,
  options?: RenderOptions
): string {
  let markup = '';
  const { createHTML } = ml.MathfieldElement;
  ml.MathfieldElement.createHTML = (html) => {
    markup = html;
    return '';
  };
  try {
    ml.renderMathInElement(holder, { ...options, renderAccessibleContent: '' });
  } finally {
    ml.MathfieldElement.createHTML = createHTML;
  }
  return markup;
}

export function latexToMarkup(ml: MathRenderer, latex: string): string {
  const holder = document.createElement('div');
  const source = document.createElement('script');
  source.type = 'math/tex; mode=display';
  source.textContent = latex;
  holder.append(source);
  return unparsedMarkup(ml, holder);
}

export function asciiMathToMarkup(ml: MathRenderer, ascii: string): string {
  const holder = document.createElement('div');
  holder.textContent = `${PROMPT_MATH_OPEN}${ascii}${PROMPT_MATH_CLOSE}`;
  return unparsedMarkup(ml, holder, {
    TeX: {
      processEnvironments: false,
      delimiters: { display: [], inline: [] },
    },
    asciiMath: {
      delimiters: { display: [[PROMPT_MATH_OPEN, PROMPT_MATH_CLOSE]] },
    },
  });
}
