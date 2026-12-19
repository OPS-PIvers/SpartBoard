import { Student } from '@/types';

export function normalizeRestrictions(students: Student[]): Student[] {
  const validIds = new Set(students.map((s) => s.id));

  const edges = new Map<string, Set<string>>();
  const addEdge = (from: string, to: string) => {
    let peers = edges.get(from);
    if (!peers) {
      peers = new Set();
      edges.set(from, peers);
    }
    peers.add(to);
  };
  for (const s of students) {
    for (const other of s.restrictedStudentIds ?? []) {
      if (other === s.id) continue;
      if (!validIds.has(other)) continue;
      addEdge(s.id, other);
      addEdge(other, s.id);
    }
  }

  return students.map((s) => {
    const ids = edges.get(s.id);
    if (!ids || ids.size === 0) {
      if (s.restrictedStudentIds === undefined) return s;
      const copy = { ...s };
      delete copy.restrictedStudentIds;
      return copy;
    }
    return { ...s, restrictedStudentIds: [...ids].sort() };
  });
}
