export type StubData = Record<string, unknown>;

interface StubQueryOpts {
  where: Array<{ field: string; op: string; value: unknown }>;
  orderBy?: { field: string; dir: 'asc' | 'desc' };
  limit?: number;
  after?: string;
}

export interface StubDocSnap {
  id: string;
  exists: boolean;
  ref: StubDocRef;
  data: () => StubData | undefined;
  get: (field: string) => unknown;
  createTime?: { toMillis: () => number };
  updateTime?: { toMillis: () => number };
}

export interface StubQuery {
  where: (field: string, op: string, value: unknown) => StubQuery;
  orderBy: (field: string, dir?: 'asc' | 'desc') => StubQuery;
  limit: (n: number) => StubQuery;
  startAfter: (snap: { ref: { path: string } } | string) => StubQuery;
  select: (...fields: string[]) => StubQuery;
  get: () => Promise<{ docs: StubDocSnap[]; size: number; empty: boolean }>;
}

export interface StubCollectionRef extends StubQuery {
  id: string;
  path: string;
  parent: StubDocRef | null;
  doc: (id?: string) => StubDocRef;
}

export interface StubDocRef {
  id: string;
  path: string;
  parent: StubCollectionRef;
  collection: (name: string) => StubCollectionRef;
  get: () => Promise<StubDocSnap>;
  set: (
    data: StubData,
    opts?: { merge?: boolean; mergeFields?: readonly unknown[] }
  ) => Promise<void>;
  update: (data: StubData | FieldPathLike, value?: unknown) => Promise<void>;
  create: (data: StubData) => Promise<void>;
  delete: () => Promise<void>;
}

interface FieldPathLike {
  segments: string[];
}

export interface StubTx {
  get: (ref: StubDocRef) => Promise<StubDocSnap>;
  getAll: (...refs: StubDocRef[]) => Promise<StubDocSnap[]>;
  update: (ref: StubDocRef, data: StubData) => void;
  set: (ref: StubDocRef, data: StubData, opts?: { merge?: boolean }) => void;
  create: (ref: StubDocRef, data: StubData) => void;
  delete: (ref: StubDocRef) => void;
}

export const STUB_FIELD_DELETE = Object.freeze({ stubFieldDelete: true });

export class AlreadyExistsError extends Error {
  code = 6;
  constructor(path: string) {
    super(`6 ALREADY_EXISTS: document already exists: ${path}`);
  }
}

function matchesId(id: string, w: StubQueryOpts['where'][number]): boolean {
  const bound = String(w.value);
  if (w.op === '>=') return id >= bound;
  if (w.op === '<') return id < bound;
  throw new Error(`stub: unsupported __name__ operator ${w.op}`);
}

function matches(data: StubData, w: StubQueryOpts['where'][number]): boolean {
  const v = w.field
    .split('.')
    .reduce<unknown>(
      (acc, key) =>
        acc && typeof acc === 'object' ? (acc as StubData)[key] : undefined,
      data
    );
  switch (w.op) {
    case '==':
      return v === w.value;
    case '!=':
      return v !== undefined && v !== w.value;
    case '<':
      return (
        typeof v === 'number' && typeof w.value === 'number' && v < w.value
      );
    case '>':
      return (
        typeof v === 'number' && typeof w.value === 'number' && v > w.value
      );
    case '<=':
      return (
        typeof v === 'number' && typeof w.value === 'number' && v <= w.value
      );
    case '>=':
      return (
        typeof v === 'number' && typeof w.value === 'number' && v >= w.value
      );
    case 'array-contains':
      return Array.isArray(v) && v.includes(w.value);
    case 'array-contains-any':
      return (
        Array.isArray(v) &&
        Array.isArray(w.value) &&
        v.some((x) => (w.value as unknown[]).includes(x))
      );
    case 'in':
      return Array.isArray(w.value) && w.value.includes(v);
    default:
      throw new Error(`stub: unsupported operator ${w.op}`);
  }
}

const isPlainObject = (v: unknown): v is StubData =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function deepMerge(base: StubData, patch: StubData): StubData {
  const out: StubData = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] =
      isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out;
}

function withMergeFields(
  existing: StubData,
  data: StubData,
  fields: readonly unknown[]
): StubData {
  const out = structuredClone(existing);
  for (const field of fields) {
    const path =
      typeof field === 'string'
        ? field.split('.')
        : (field as { segments: string[] }).segments;
    if (path.slice(1).some((segment) => segment.includes('.')))
      throw new Error(`Input data is missing for field "${path.join('.')}".`);
    let from: unknown = data;
    let to = out;
    path.forEach((segment, i) => {
      from = (from as StubData | undefined)?.[segment];
      if (i < path.length - 1)
        to = to[segment] = { ...(to[segment] as StubData) };
      else to[segment] = from;
    });
  }
  return out;
}

function withFieldPath(
  existing: StubData,
  field: FieldPathLike,
  value: unknown
): StubData {
  const path = field.segments;
  const out = structuredClone(existing);
  let to = out;
  for (const segment of path.slice(0, -1))
    to = to[segment] = { ...(to[segment] as StubData) };
  const last = path[path.length - 1];
  if (value === STUB_FIELD_DELETE) delete to[last];
  else to[last] = value;
  return { [path[0]]: out[path[0]] };
}

export function makeStubFirestore(
  seed: Record<string, StubData> = {},
  { serialTransactions: serial = false }: { serialTransactions?: boolean } = {}
) {
  let txQueue: Promise<unknown> = Promise.resolve();
  const store = new Map<string, StubData>();
  let autoId = 0;
  for (const [path, data] of Object.entries(seed)) store.set(path, { ...data });
  const writes: Array<{ op: string; path: string; data?: StubData }> = [];
  const reads: string[] = [];
  const createTimes = new Map<string, number>();
  const updateTimes = new Map<string, number>();
  const hooks: {
    beforeQuery?: (label: string) => Promise<void> | void;
    beforeWrite?: (op: string, path: string) => void;
  } = {};

  const runQuery = (
    candidates: () => string[],
    opts: StubQueryOpts
  ): StubDocSnap[] => {
    let rows = candidates()
      .map((path) => ({ path, data: store.get(path)! }))
      .filter((r) =>
        opts.where.every((w) =>
          w.field === '__name__'
            ? matchesId(r.path.split('/').pop()!, w)
            : matches(r.data, w)
        )
      );
    const ob = opts.orderBy;
    if (ob) {
      rows = rows
        .filter((r) => r.data[ob.field] !== undefined)
        .sort((a, b) => {
          const av = a.data[ob.field] as number;
          const bv = b.data[ob.field] as number;
          const byField = ob.dir === 'desc' ? bv - av : av - bv;
          return byField || (a.path < b.path ? -1 : 1);
        });
    } else {
      rows.sort((a, b) => (a.path < b.path ? -1 : 1));
    }
    if (opts.after !== undefined) {
      const after = opts.after;
      const at = rows.findIndex((r) => r.path === after);
      rows =
        at !== -1
          ? rows.slice(at + 1)
          : ob
            ? []
            : rows.filter((r) => r.path > after);
    }
    if (opts.limit !== undefined) rows = rows.slice(0, opts.limit);
    return rows.map((r) => snapFor(r.path));
  };

  const makeQuery = (
    label: string,
    candidates: () => string[],
    opts: StubQueryOpts
  ): StubQuery => ({
    where: (field, op, value) =>
      makeQuery(label, candidates, {
        ...opts,
        where: [...opts.where, { field, op, value }],
      }),
    orderBy: (field, dir = 'asc') =>
      field === '__name__'
        ? makeQuery(label, candidates, opts)
        : makeQuery(label, candidates, { ...opts, orderBy: { field, dir } }),
    limit: (n) => makeQuery(label, candidates, { ...opts, limit: n }),
    startAfter: (snap) =>
      makeQuery(label, candidates, {
        ...opts,
        after: typeof snap === 'string' ? `${label}/${snap}` : snap.ref.path,
      }),
    select: () => makeQuery(label, candidates, opts),
    get: async () => {
      await hooks.beforeQuery?.(label);
      const docs = runQuery(candidates, opts);
      if (docs.length === 0) reads.push(`${label}?`);
      for (const d of docs) reads.push(d.ref.path);
      return { docs, size: docs.length, empty: !docs.length };
    },
  });

  const childDocPaths = (collectionPath: string) =>
    Array.from(store.keys()).filter((p) => {
      if (!p.startsWith(collectionPath + '/')) return false;
      return !p.slice(collectionPath.length + 1).includes('/');
    });

  const makeCollection = (
    path: string,
    parent: StubDocRef | null
  ): StubCollectionRef => ({
    ...makeQuery(path, () => childDocPaths(path), { where: [] }),
    id: path.split('/').pop()!,
    path,
    parent,
    doc: (id?: string) =>
      makeDoc(`${path}/${id ?? `auto${(autoId += 1).toString()}`}`),
  });

  const snapFor = (path: string): StubDocSnap => {
    const data = store.get(path);
    const createdAt = data === undefined ? undefined : createTimes.get(path);
    const updatedAt = data === undefined ? undefined : updateTimes.get(path);
    return {
      id: path.split('/').pop()!,
      exists: data !== undefined,
      ref: makeDoc(path),
      data: () => (data === undefined ? undefined : { ...data }),
      get: (field: string) => data?.[field],
      ...(createdAt === undefined
        ? {}
        : { createTime: { toMillis: () => createdAt } }),
      ...(updatedAt === undefined
        ? {}
        : { updateTime: { toMillis: () => updatedAt } }),
    };
  };

  const makeDoc = (path: string): StubDocRef => {
    const segments = path.split('/');
    const parentPath = segments.slice(0, -1).join('/');
    const grandParentPath = segments.slice(0, -2).join('/');
    return {
      id: segments[segments.length - 1],
      path,
      get parent() {
        return makeCollection(
          parentPath,
          grandParentPath ? makeDoc(grandParentPath) : null
        );
      },
      collection: (name: string) =>
        makeCollection(`${path}/${name}`, makeDoc(path)),
      get: () => {
        reads.push(path);
        return Promise.resolve(snapFor(path));
      },
      set: (data, opts) => {
        hooks.beforeWrite?.('set', path);
        const existing = store.get(path);
        store.set(
          path,
          opts?.mergeFields
            ? withMergeFields(existing ?? {}, data, opts.mergeFields)
            : opts?.merge && existing
              ? deepMerge(existing, data)
              : { ...data }
        );
        writes.push({ op: 'set', path, data });
        return Promise.resolve();
      },
      update: (patch, value) => {
        hooks.beforeWrite?.('update', path);
        const existing = store.get(path);
        if (!existing) return Promise.reject(new Error(`5 NOT_FOUND: ${path}`));
        const data =
          value !== undefined
            ? withFieldPath(existing, patch as FieldPathLike, value)
            : (patch as StubData);
        const next = { ...existing, ...data };
        for (const [k, v] of Object.entries(data))
          if (v === STUB_FIELD_DELETE) delete next[k];
        store.set(path, next);
        writes.push({ op: 'update', path, data });
        return Promise.resolve();
      },
      create: (data) => {
        hooks.beforeWrite?.('create', path);
        if (store.has(path))
          return Promise.reject(new AlreadyExistsError(path));
        store.set(path, { ...data });
        writes.push({ op: 'create', path, data });
        return Promise.resolve();
      },
      delete: () => {
        hooks.beforeWrite?.('delete', path);
        if (store.delete(path)) writes.push({ op: 'delete', path });
        return Promise.resolve();
      },
    };
  };

  const runTx = async <T>(fn: (tx: StubTx) => Promise<T>): Promise<T> => {
    const pending: Array<() => Promise<void>> = [];
    const result = await fn({
      get: (ref) => ref.get(),
      getAll: (...refs) => Promise.all(refs.map((r) => r.get())),
      update: (ref, data) => {
        pending.push(() => ref.update(data));
      },
      set: (ref, data, setOpts) => {
        pending.push(() => ref.set(data, setOpts));
      },
      create: (ref, data) => {
        pending.push(() => ref.create(data));
      },
      delete: (ref) => {
        pending.push(() => ref.delete());
      },
    });
    const before = new Map(store);
    const written = writes.length;
    try {
      for (const p of pending) await p();
    } catch (err) {
      store.clear();
      for (const [path, data] of before) store.set(path, data);
      writes.length = written;
      throw err;
    }
    return result;
  };

  const db = {
    collection: (path: string) => makeCollection(path, null),
    doc: (path: string) => makeDoc(path),
    collectionGroup: (name: string) =>
      makeQuery(
        `group:${name}`,
        () =>
          Array.from(store.keys()).filter((p) => {
            const segs = p.split('/');
            return segs.length >= 2 && segs[segs.length - 2] === name;
          }),
        { where: [] }
      ),
    getAll: (...refs: unknown[]) =>
      Promise.all(
        refs
          .filter(
            (r): r is StubDocRef => typeof (r as StubDocRef).get === 'function'
          )
          .map((r) => r.get())
      ),
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      const b = {
        set: (ref: StubDocRef, data: StubData, o?: { merge?: boolean }) => {
          ops.push(() => ref.set(data, o));
          return b;
        },
        create: (ref: StubDocRef, data: StubData) => {
          ops.push(() => ref.create(data));
          return b;
        },
        update: (ref: StubDocRef, data: StubData) => {
          ops.push(() => ref.update(data));
          return b;
        },
        delete: (ref: StubDocRef) => {
          ops.push(() => ref.delete());
          return b;
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
      return b;
    },
    runTransaction: <T>(fn: (tx: StubTx) => Promise<T>): Promise<T> => {
      if (!serial) return runTx(fn);
      const run = txQueue.then(() => runTx(fn));
      txQueue = run.catch(() => undefined);
      return run;
    },
  };

  return {
    db,
    store,
    writes,
    reads,
    hooks,
    createTimes,
    updateTimes,
    get: (path: string) => store.get(path),
    has: (path: string) => store.has(path),
  };
}
