import { auth } from '@/config/firebase';

type Names = Readonly<Record<string, string>>;

let ownerUid: string | null = null;
let names: Names = {};
const listeners = new Set<() => void>();

function ownNames(): Names {
  const uid = auth?.currentUser?.uid ?? null;
  if (uid !== ownerUid) {
    ownerUid = uid;
    names = {};
  }
  return names;
}

export function rememberCalendarName(id: string, name: string): void {
  if (ownNames()[id] === name) return;
  names = { ...names, [id]: name };
  listeners.forEach((listener) => listener());
}

export function getCalendarNames(): Names {
  return ownNames();
}

export function subscribeCalendarNames(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
