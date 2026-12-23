import type { PromptFormatTag } from '@/utils/promptFormat';
import type { TextMark } from '../types';

const MOSTLY = 0.8;
const CONTEXT = 24;

const localName = (el: Element): string =>
  el.tagName.includes(':') ? el.tagName.split(':')[1] : el.tagName;

function tagsOf(run: Element): PromptFormatTag[] {
  const props = Array.from(run.children).find((c) => localName(c) === 'rPr');
  const tags = new Set<PromptFormatTag>();
  for (const p of Array.from(props?.children ?? [])) {
    const name = localName(p);
    if (name !== 'b' && name !== 'i' && name !== 'u') continue;
    const val = p.getAttribute('w:val') ?? p.getAttribute('val');
    if (val === '0' || val === 'false' || val === 'none') continue;
    tags.add(name);
  }
  return (['b', 'i', 'u'] as const).filter((t) => tags.has(t));
}

const letters = (text: string): number =>
  (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

export function paragraphMarks(paragraph: Element): TextMark[] {
  const runs: { text: string; tags: PromptFormatTag[] }[] = [];
  for (const run of Array.from(paragraph.getElementsByTagName('*'))) {
    if (localName(run) !== 'r') continue;
    const text = Array.from(run.children)
      .map((c) => {
        const name = localName(c);
        if (name === 't') return c.textContent ?? '';
        return name === 'tab' || name === 'br' ? ' ' : '';
      })
      .join('');
    if (!text) continue;
    const tags = tagsOf(run);
    const last = runs[runs.length - 1];
    if (last?.tags.join() === tags.join()) last.text += text;
    else runs.push({ text, tags });
  }
  const whole = letters(runs.map((r) => r.text).join(''));
  let before = '';
  const out: TextMark[] = [];
  for (const { text, tags } of runs) {
    if (
      tags.length > 0 &&
      letters(text) > 0 &&
      letters(text) < whole * MOSTLY
    ) {
      const indent = text.slice(0, text.length - text.trimStart().length);
      out.push({
        text: text.trim(),
        before: `${before}${indent}`.slice(-CONTEXT),
        tags,
      });
    }
    before += text;
  }
  return out;
}
