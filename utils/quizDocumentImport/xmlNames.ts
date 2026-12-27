export const localName = (el: Element): string =>
  el.tagName.includes(':') ? el.tagName.split(':')[1] : el.tagName;

export const childNamed = (el: Element, name: string): Element | undefined =>
  Array.from(el.children).find((c) => localName(c) === name);
