import { DrawableObject } from '@/types';

export type DrawingCommand =
  | { kind: 'add'; object: DrawableObject }
  | { kind: 'remove'; object: DrawableObject }
  | { kind: 'update'; before: DrawableObject; after: DrawableObject }
  | { kind: 'reorder'; objectId: string; fromZ: number; toZ: number }
  /**
   * Bulk-remove used by the Clear All action. We hold the full pre-clear
   * snapshot so a single undo restores every object in one step (matches the
   * design spec's "Clear All as a single bulk-remove command" decision —
   * a deliberate behavior change from today's irreversible clear).
   */
  | { kind: 'clear'; objects: DrawableObject[] }
  /**
   * Partial bulk-remove for the object and lasso eraser modes. Captures the
   * removed objects so undo restores them as a single step (matches the
   * Clear-All semantic but only for a subset). Distinct from `clear` so the
   * forward apply doesn't wipe the whole page when only a few objects were
   * targeted.
   */
  | { kind: 'bulkRemove'; objects: DrawableObject[] };

export type CommandDirection = 'forward' | 'reverse';

export const applyCommand = (
  objects: readonly DrawableObject[],
  cmd: DrawingCommand,
  direction: CommandDirection
): DrawableObject[] => {
  switch (cmd.kind) {
    case 'add': {
      if (direction === 'forward') {
        const filtered = objects.filter((o) => o.id !== cmd.object.id);
        return [...filtered, cmd.object];
      }
      return objects.filter((o) => o.id !== cmd.object.id);
    }
    case 'remove': {
      if (direction === 'forward') {
        return objects.filter((o) => o.id !== cmd.object.id);
      }
      const filtered = objects.filter((o) => o.id !== cmd.object.id);
      return [...filtered, cmd.object];
    }
    case 'update': {
      if (cmd.before.id !== cmd.after.id) {
        throw new Error(
          `applyCommand: update command id mismatch (before.id=${cmd.before.id} after.id=${cmd.after.id}). update is a transform-in-place; build separate remove+add commands for id changes.`
        );
      }
      const target = direction === 'forward' ? cmd.after : cmd.before;
      return objects.map((o) => (o.id === cmd.after.id ? target : o));
    }
    case 'reorder': {
      const targetZ = direction === 'forward' ? cmd.toZ : cmd.fromZ;
      return objects.map((o) =>
        o.id === cmd.objectId ? { ...o, z: targetZ } : o
      );
    }
    case 'clear': {
      if (direction === 'forward') return [];
      return [...cmd.objects];
    }
    case 'bulkRemove': {
      if (direction === 'forward') {
        const removeIds = new Set(cmd.objects.map((o) => o.id));
        return objects.filter((o) => !removeIds.has(o.id));
      }
      const existingIds = new Set(objects.map((o) => o.id));
      const restored = cmd.objects.filter((o) => !existingIds.has(o.id));
      return [...objects, ...restored];
    }
    default: {
      const _exhaustive: never = cmd;
      void _exhaustive;
      throw new Error(
        `applyCommand: unhandled command kind ${JSON.stringify(cmd)}`
      );
    }
  }
};
