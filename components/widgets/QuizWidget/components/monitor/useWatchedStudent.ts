import { useState } from 'react';

interface WatchedStudent {
  key: string;
  name: string;
}

export function useWatchedStudent<S extends WatchedStudent>(
  students: readonly S[],
  studentKey: string
): { student: S | undefined; name: string; prev?: S; next?: S } {
  const student = students.find((s) => s.key === studentKey);
  const order = students.map((s) => s.key);
  const [seen, setSeen] = useState({ key: '', name: '', order });
  if (
    student &&
    (seen.key !== studentKey ||
      seen.name !== student.name ||
      seen.order.join('\n') !== order.join('\n'))
  )
    setSeen({ key: studentKey, name: student.name, order });
  const known = !student && seen.key === studentKey;
  const line = known ? seen.order : order;
  const at = line.indexOf(studentKey);
  const byKey = new Map(students.map((s) => [s.key, s]));
  const firstHere = (keys: readonly string[]) =>
    byKey.get(keys.find((k) => byKey.has(k)) ?? '');
  return {
    student,
    name: student?.name ?? (known ? seen.name : 'Student'),
    prev: at > 0 ? firstHere(line.slice(0, at).reverse()) : undefined,
    next: firstHere(line.slice(at + 1)),
  };
}
