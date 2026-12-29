import type { loadMathLive } from './loadMathLive';
import { PROMPT_MATH_CLOSE, PROMPT_MATH_OPEN } from '@/utils/promptMath';

type MathRenderer = Pick<
  Awaited<ReturnType<typeof loadMathLive>>,
  'renderMathInElement'
>;

export function latexToMarkup(ml: MathRenderer, latex: string): string {
  const holder = document.createElement('div');
  const source = document.createElement('script');
  source.type = 'math/tex; mode=display';
  source.textContent = latex;
  holder.append(source);
  ml.renderMathInElement(holder, { renderAccessibleContent: '' });
  const drawn = holder.firstElementChild;
  return drawn && drawn !== source ? drawn.innerHTML : '';
}

export function asciiMathToMarkup(ml: MathRenderer, ascii: string): string {
  const holder = document.createElement('div');
  holder.textContent = `${PROMPT_MATH_OPEN}${ascii}${PROMPT_MATH_CLOSE}`;
  ml.renderMathInElement(holder, {
    renderAccessibleContent: '',
    TeX: {
      processEnvironments: false,
      delimiters: { display: [], inline: [] },
    },
    asciiMath: {
      delimiters: { display: [[PROMPT_MATH_OPEN, PROMPT_MATH_CLOSE]] },
    },
  });
  return holder.firstElementChild?.innerHTML ?? '';
}
