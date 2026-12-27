export const uniqueSeededId = (base: string, taken: Set<string>): string => {
  let candidate = base;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${base}-${n}`;
  taken.add(candidate);
  return candidate;
};
