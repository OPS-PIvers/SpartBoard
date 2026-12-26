export const jsonByteSize = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length;
