// Builds the Analysis numbers for one or more Classes straight from the score index (ANALYSIS.md D6, D8, D9).

import type { ClassRoster, Student } from '@/types';
import {
  gradebookDocId,
  newColumnConfig,
  resolveFinalScore,
  type GradebookColumnConfig,
  type GradebookMark,
  type GradebookSettingsBody,
  type GradeIndexRow,
} from '@/utils/gradebook/gradebookCore';
import { buildColumns, studentName } from '@/utils/gradebook/gradebookModel';
import type {
  AnalysisCell,
  AnalysisColumn,
  AnalysisData,
  RosterFacts,
} from './analysisData';

export interface AnalysisClass {
  roster: ClassRoster;
  studentByUid: ReadonlyMap<string, Student>;
}

export interface AnalysisSourceInput {
  ownerUid: string;
  rows: readonly GradeIndexRow[];
  marks: readonly GradebookMark[];
  configs: readonly GradebookColumnConfig[];
  /** The Classes in scope: one, or every Class for All my Classes. */
  classes: readonly AnalysisClass[];
  settings: GradebookSettingsBody;
  now: number;
}

export interface AnalysisBuild {
  data: AnalysisData;
  roster: RosterFacts;
  /** Class ids each student is in, for Compare classes. */
  classesByUid: ReadonlyMap<string, string[]>;
}

/** Class name without the course prefix ("English 8 · Period 4" -> "Period 4"). */
export function shortClassName(name: string): string {
  const i = name.lastIndexOf('·');
  return i >= 0 ? name.slice(i + 1).trim() : name;
}

export function buildAnalysisData(input: AnalysisSourceInput): AnalysisBuild {
  const { classes, settings, now, ownerUid } = input;
  const scope = new Set(classes.map((c) => c.roster.id));
  const rows = input.rows.filter((r) =>
    r.rosterIds.some((id) => scope.has(id))
  );

  const configs = new Map(input.configs.map((c) => [c.sessionId, c]));
  const marks = new Map(
    input.marks.map((m) => [gradebookDocId(m.sessionId, m.studentUid), m])
  );
  const rowsByKey = new Map(
    rows.map((r) => [gradebookDocId(r.sessionId, r.studentUid), r])
  );

  // A column counts unless the teacher hid it in every Class in scope that has it.
  const rosterIdsBySession = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = rosterIdsBySession.get(r.sessionId) ?? new Set<string>();
    for (const id of r.rosterIds) if (scope.has(id)) set.add(id);
    rosterIdsBySession.set(r.sessionId, set);
  }
  const columns = buildColumns(rows, configs, marks, '', settings)
    .map((c) => ({
      ...c,
      hidden:
        !!c.config &&
        [...(rosterIdsBySession.get(c.sessionId) ?? [])].every((id) =>
          c.config?.hiddenInRosterIds.includes(id)
        ),
    }))
    .filter((c) => !c.hidden);
  const columnById = new Map(columns.map((c) => [c.sessionId, c]));

  const studentByUid = new Map<string, Student>();
  const classesByUid = new Map<string, string[]>();
  for (const c of classes) {
    for (const [uid, s] of c.studentByUid) {
      if (!studentByUid.has(uid)) studentByUid.set(uid, s);
      classesByUid.set(uid, [...(classesByUid.get(uid) ?? []), c.roster.id]);
    }
  }
  const students = [...studentByUid]
    .map(([uid, s]) => ({
      uid,
      studentId: s.id,
      name: studentName(s, 'last-first'),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const cells = new Map<string, AnalysisCell>();
  const cell = (sessionId: string, uid: string): AnalysisCell => {
    const key = gradebookDocId(sessionId, uid);
    const hit = cells.get(key);
    if (hit) return hit;
    const row = rowsByKey.get(key) ?? null;
    const column = columnById.get(sessionId);
    const config =
      column?.config ??
      (column
        ? newColumnConfig({ kind: column.kind, sessionId, ownerUid })
        : null);
    const final = resolveFinalScore(
      row,
      marks.get(key) ?? null,
      config && column?.max && !config.maxPointsOverride && !row?.max
        ? { ...config, maxPointsOverride: column.max }
        : config,
      { flagDefs: settings.flags, autoFlags: settings.autoFlags, now }
    );
    const out = { row, final };
    cells.set(key, out);
    return out;
  };

  // Each class file gives a student its own id; map every class's ids onto the one this page keys on.
  const canonicalIds = (c: AnalysisClass, ids: readonly string[]): string[] => {
    const uidById = new Map([...c.studentByUid].map(([uid, s]) => [s.id, uid]));
    return ids.flatMap((id) => {
      const uid = uidById.get(id);
      const s = uid ? studentByUid.get(uid) : undefined;
      return s ? [s.id] : [];
    });
  };
  const many = classes.length > 1;
  const roster: RosterFacts = {
    groups: classes.flatMap((c) =>
      (c.roster.groups ?? []).map((g) => ({
        id: g.id,
        name: many ? `${shortClassName(c.roster.name)} · ${g.name}` : g.name,
        studentIds: canonicalIds(c, g.studentIds),
      }))
    ),
    accommodatedIds: new Set(
      classes.flatMap((c) =>
        canonicalIds(c, Object.keys(c.roster.defaultOverridesByStudentId ?? {}))
      )
    ),
  };

  const data: AnalysisData = {
    students,
    columns: columns satisfies AnalysisColumn[],
    cell,
  };
  return { data, roster, classesByUid };
}
