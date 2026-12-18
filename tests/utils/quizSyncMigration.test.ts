import { describe, it, expect } from 'vitest';
import { migrateQuizMetadataShape } from '@/utils/quizSyncMigration';
import type { QuizMetadata } from '@/types';

type RawDoc = Record<string, unknown>;
const migrate = (raw: RawDoc): QuizMetadata => migrateQuizMetadataShape(raw);

describe('migrateQuizMetadataShape', () => {
  describe('branch 1 — already well-formed sync sub-object', () => {
    it('passes through a valid sync object unchanged', () => {
      const doc: RawDoc = {
        id: 'q1',
        title: 'Fractions',
        sync: { groupId: 'grp-1', lastSyncedVersion: 3 },
      };
      const result = migrate(doc);
      expect(result.sync).toEqual({ groupId: 'grp-1', lastSyncedVersion: 3 });
      expect(result).toMatchObject({ id: 'q1', title: 'Fractions' });
    });

    it('accepts lastSyncedVersion of 0 (numeric, not falsy-rejected)', () => {
      const result = migrate({
        id: 'q1',
        sync: { groupId: 'grp-1', lastSyncedVersion: 0 },
      });
      expect(result.sync).toEqual({ groupId: 'grp-1', lastSyncedVersion: 0 });
    });
  });

  describe('branch 2 — malformed sync sub-object is stripped', () => {
    it('drops linkage when groupId is an empty string', () => {
      const result = migrate({
        id: 'q1',
        sync: { groupId: '', lastSyncedVersion: 2 },
      });
      expect(result.sync).toBeUndefined();
      expect(result).toMatchObject({ id: 'q1' });
    });

    it('drops linkage when lastSyncedVersion is non-numeric', () => {
      const result = migrate({
        id: 'q1',
        sync: { groupId: 'grp-1', lastSyncedVersion: 'oops' },
      });
      expect(result.sync).toBeUndefined();
    });

    it('drops linkage when groupId is missing', () => {
      const result = migrate({
        id: 'q1',
        sync: { lastSyncedVersion: 4 },
      });
      expect(result.sync).toBeUndefined();
    });
  });

  describe('branch 3 — legacy flat fields folded into sync', () => {
    it('builds sync from syncGroupId + lastSyncedVersion and strips the legacy fields', () => {
      const result = migrate({
        id: 'q1',
        title: 'Legacy',
        syncGroupId: 'grp-legacy',
        lastSyncedVersion: 7,
      });
      expect(result.sync).toEqual({
        groupId: 'grp-legacy',
        lastSyncedVersion: 7,
      });
      expect(result).not.toHaveProperty('syncGroupId');
      expect(result).not.toHaveProperty('lastSyncedVersion');
    });

    it('folds legacy fields with a version of 0', () => {
      const result = migrate({
        id: 'q1',
        syncGroupId: 'grp-legacy',
        lastSyncedVersion: 0,
      });
      expect(result.sync).toEqual({
        groupId: 'grp-legacy',
        lastSyncedVersion: 0,
      });
    });

    it('a well-formed sync sub-object wins over legacy fields', () => {
      const result = migrate({
        id: 'q1',
        sync: { groupId: 'grp-new', lastSyncedVersion: 9 },
        syncGroupId: 'grp-old',
        lastSyncedVersion: 1,
      });
      expect(result.sync).toEqual({ groupId: 'grp-new', lastSyncedVersion: 9 });
      expect(result).not.toHaveProperty('syncGroupId');
      expect(result).not.toHaveProperty('lastSyncedVersion');
    });
  });

  describe('branch 4 — no linkage', () => {
    it('returns the doc without sync when no linkage fields exist', () => {
      const result = migrate({ id: 'q1', title: 'Plain' });
      expect(result.sync).toBeUndefined();
      expect(result).toMatchObject({ id: 'q1', title: 'Plain' });
    });

    it('does not build sync from an empty legacy groupId', () => {
      const result = migrate({
        id: 'q1',
        syncGroupId: '',
        lastSyncedVersion: 5,
      });
      expect(result.sync).toBeUndefined();
    });

    it('does not build sync when lastSyncedVersion is missing', () => {
      const result = migrate({ id: 'q1', syncGroupId: 'grp-1' });
      expect(result.sync).toBeUndefined();
    });

    it('tolerates null / undefined input without throwing', () => {
      expect(() => migrateQuizMetadataShape(null)).not.toThrow();
      expect(() => migrateQuizMetadataShape(undefined)).not.toThrow();
      expect(migrateQuizMetadataShape(null).sync).toBeUndefined();
    });
  });
});
