// Guided Learning tools: read, view and edit the teacher's sets, and building and Help Center sets for admins.
import { isLiveAdmin } from '../authz';
import * as admin from '../firebaseAdmin';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { tourConditionRef, tourDoneFact } from './tourConditions';
import { PAGE_SIZE } from './config';
import {
  ToolError,
  logActivity,
  reserveWrite,
  snapshotRevision,
  type ToolContext,
  REVIEW_MARK,
} from './activity';
import {
  driveTokenFor,
  readDriveBytes,
  readDriveJson,
  replaceDriveJson,
  trashDriveFile,
} from './drive';
import { TOUR_ANCHOR_LIST } from './tourAnchorList';
import {
  planAnchorRequests,
  queueAnchorRequests,
  settingsFieldsOf,
  type AnchorRequest,
  type MissingAnchorNote,
} from './glAnchorRequests';
import { OVERWRITES, READ_ONLY, iso, run } from './toolKit';
import { queryTourAnchors } from './tourAnchorQuery';
import { standardCodes, type TargetTag } from './standards';
import {
  learningTargetLabels,
  prepareTargets,
  targetInputFields,
  type TargetInput,
} from './targets';

const KNOWN_ANCHORS = new Set(TOUR_ANCHOR_LIST.map((a) => a.id));

type Source = 'mine' | 'building';
export type Step = Record<string, unknown> & {
  id: string;
  imageIndex: number;
};
export interface GlSet extends Record<string, unknown> {
  id: string;
  title: string;
  imageUrls: string[];
  steps: Step[];
  mode: string;
  schemaVersion?: number;
  updatedAt: number;
}

export const PERSONAL = 'guided_learning';
export const BUILDING = 'building_guided_learning';
export const MAX_STEPS = 200;
/** Raw bytes; base64 adds a third and Claude caps an image near 5 MB. */
export const MAX_SLIDE_BYTES = 3_500_000;
export const MAX_DOC_BYTES = 900_000;
const MAX_SCAN = 500;
// Step media that points at files the set owns; carried from the stored step, never taken from Claude.
const CARRIED_FIELDS = [
  'audioStoragePath',
  'videoStoragePath',
  'narration',
  'targets',
] as const;
const CALLOUT_STYLE_FIELDS = [
  'calloutWidthPct',
  'calloutScale',
  'calloutTone',
  'calloutAlign',
] as const;
const BOX_REPLACED_FIELDS = [
  'calloutPin',
  'calloutWidthPct',
  'calloutScale',
  'tooltipPosition',
  'tooltipOffset',
] as const;
const EDGE_SLACK = 0.01;

const pct = z.number().min(0).max(100);
const prop = z.number().min(-0.01).max(1.01);
const https = z
  .string()
  .max(2000)
  .regex(/^https:\/\//, 'must be an https URL');
const layout = z
  .object({
    slot: z.number().int().min(0).max(20),
    type: z.string().min(1).max(60),
    xProp: prop,
    yProp: prop,
    wProp: prop,
    hProp: prop,
    aspectRatio: z.number().positive().optional(),
    appearance: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
const keyframe = layout.omit({
  type: true,
  aspectRatio: true,
  appearance: true,
});

export const stepInput = z
  .object({
    id: z.string().trim().min(1).max(100),
    xPct: pct,
    yPct: pct,
    imageIndex: z.number().int().min(0),
    label: z.string().max(100).optional(),
    interactionType: z.enum([
      'tooltip',
      'text-popover',
      'pan-zoom',
      'spotlight',
      'pan-zoom-spotlight',
      'audio',
      'video',
      'question',
    ]),
    text: z.string().max(1000).optional(),
    hideStepNumber: z.boolean().optional(),
    hotspotAlwaysHidden: z.boolean().optional(),
    showOverlay: z.enum(['none', 'popover', 'tooltip', 'banner']).optional(),
    tooltipPosition: z
      .enum(['above', 'below', 'left', 'right', 'auto'])
      .optional(),
    tooltipOffset: z.number().min(-200).max(200).optional(),
    panZoomScale: z.number().min(1.5).max(6).optional(),
    spotlightRadius: z.number().min(5).max(50).optional(),
    bannerTone: z.enum(['blue', 'red', 'neutral']).optional(),
    autoAdvanceDuration: z.number().min(0).max(600).optional(),
    audioUrl: https.optional(),
    videoUrl: https.optional(),
    region: z
      .object({
        shape: z.enum(['rect', 'ellipse', 'polygon']),
        wPct: z.number().gt(0).max(100),
        hPct: z.number().gt(0).max(100),
        cornerPct: z.number().min(0).max(50).optional(),
        points: z
          .array(z.object({ x: pct, y: pct }).strict())
          .min(3)
          .max(24)
          .optional(),
      })
      .strict()
      .optional(),
    calloutPin: z.object({ xPct: pct, yPct: pct }).strict().optional(),
    calloutWidthPct: z.number().min(10).max(95).optional(),
    calloutScale: z.number().min(0.75).max(2).optional(),
    calloutTone: z.enum(['dark', 'light', 'accent']).optional(),
    calloutAlign: z.enum(['left', 'center', 'right']).optional(),
    calloutBox: z
      .object({
        xPct: z.number().min(-500).max(500),
        yPct: z.number().min(-500).max(500),
        wPct: z.number().min(1).max(500),
        hPct: z.number().min(1).max(500),
      })
      .strict()
      .optional(),
    cursor: z.object({ hide: z.boolean().optional() }).strict().optional(),
    question: z
      .object({
        type: z.enum(['multiple-choice', 'matching', 'sorting']),
        text: z.string().trim().min(1).max(500),
        choices: z.array(z.string().trim().min(1).max(300)).max(8).optional(),
        correctAnswer: z.string().max(300).optional(),
        matchingPairs: z
          .array(
            z
              .object({
                left: z.string().trim().min(1).max(300),
                right: z.string().trim().min(1).max(300),
              })
              .strict()
          )
          .max(12)
          .optional(),
        sortingItems: z
          .array(z.string().trim().min(1).max(300))
          .max(12)
          .optional(),
      })
      .strict()
      .optional(),
    tour: z
      .object({
        anchor: z.string().max(200),
        action: z.enum([
          'click',
          'observe',
          'toggle',
          'select',
          'type',
          'drag',
          'resize',
        ]),
        value: z.union([z.boolean(), z.string().max(500)]).optional(),
        fallback: z
          .object({
            role: z.string().min(1).max(40),
            name: z.string().min(1).max(200),
          })
          .strict()
          .optional(),
        teacherMustClick: z.boolean().optional(),
        slot: z.number().int().min(0).max(20).optional(),
        spawns: layout.optional(),
        layoutKeyframes: z.array(keyframe).min(1).max(20).optional(),
        unmapped: z.string().max(200).optional(),
        showWhen: z.array(tourConditionRef).min(1).max(8).optional(),
        doneWhen: tourDoneFact.optional(),
      })
      .strict()
      .optional(),
    missing_anchor: z
      .object({
        where: z.string().trim().min(1).max(300),
        widget_type: z.string().min(1).max(60).optional(),
      })
      .strict()
      .optional()
      .describe(
        'Building sets only, with tour.anchor "": where the control is and what it does, so a developer can add an anchor. Not saved on the step.'
      ),
    aiDraft: z.boolean().optional(),
    ...targetInputFields,
    has_narration: z
      .boolean()
      .optional()
      .describe(
        'Read only. Narration is kept; regenerate it in the Studio after changing the text.'
      ),
  })
  .strict();
export type StepInput = z.infer<typeof stepInput>;

const hasCallout = (s: StepInput) =>
  s.interactionType === 'tooltip' ||
  s.interactionType === 'text-popover' ||
  (['pan-zoom', 'spotlight', 'pan-zoom-spotlight'].includes(
    s.interactionType
  ) &&
    (s.showOverlay === 'popover' || s.showOverlay === 'tooltip'));

const isStorageUrl = (url: string) => {
  try {
    return new URL(url).hostname === 'firebasestorage.googleapis.com';
  } catch {
    return false;
  }
};

/** Step text is one paragraph, or two separated by one blank line. */
export function assertStepText(at: string, text: string): void {
  const parts = text.split('\n\n');
  if (parts.length > 2 || parts.some((p) => !p.trim() || p.includes('\n')))
    throw new ToolError(
      `${at}.text must be one paragraph, or two separated by one blank line.`
    );
}

/** Checks the edited steps against the importer's rules and merges in media the stored steps own. */
export function mergeSteps(
  existing: readonly Step[],
  input: readonly StepInput[],
  slideCount: number
): Step[] {
  if (input.length === 0)
    throw new ToolError('steps must have at least one step.');
  if (input.length > MAX_STEPS)
    throw new ToolError(`A set holds at most ${MAX_STEPS} steps.`);
  const byId = new Map(existing.map((s) => [s.id, s]));
  const seen = new Set<string>();
  return input.map((s, i) => {
    const at = `steps[${i}]`;
    if (seen.has(s.id))
      throw new ToolError(`${at}.id "${s.id}" is used twice.`);
    seen.add(s.id);
    if (s.imageIndex >= slideCount) {
      throw new ToolError(
        `${at}.imageIndex ${s.imageIndex} is past the last slide (${slideCount - 1}). Slides can't be added here.`
      );
    }
    if (s.text !== undefined) assertStepText(at, s.text);
    if (s.region) {
      const halfW = s.region.wPct / 2;
      const halfH = s.region.hPct / 2;
      if (
        s.xPct - halfW < -EDGE_SLACK ||
        s.xPct + halfW > 100 + EDGE_SLACK ||
        s.yPct - halfH < -EDGE_SLACK ||
        s.yPct + halfH > 100 + EDGE_SLACK
      ) {
        throw new ToolError(`${at}.region extends outside the slide.`);
      }
      if ((s.region.shape === 'polygon') !== (s.region.points !== undefined)) {
        throw new ToolError(
          `${at}.region.points is required on a polygon and only allowed there.`
        );
      }
    }
    const styled = CALLOUT_STYLE_FIELDS.some((k) => s[k] !== undefined);
    if ((styled || s.calloutBox) && !hasCallout(s)) {
      throw new ToolError(
        `${at}: callout size, tone and box apply only to steps that show a callout.`
      );
    }
    if (s.calloutBox) {
      const extra = BOX_REPLACED_FIELDS.find((k) => s[k] !== undefined);
      if (extra)
        throw new ToolError(
          `${at}.${extra}: leave it out when calloutBox is set.`
        );
    }
    if (s.bannerTone && s.showOverlay !== 'banner')
      throw new ToolError(`${at}.bannerTone needs showOverlay "banner".`);
    if (s.interactionType === 'question') {
      const q = s.question;
      if (!q)
        throw new ToolError(`${at}.question is required on a question step.`);
      if (
        q.type === 'multiple-choice' &&
        (!q.choices ||
          q.choices.length < 2 ||
          !q.choices.includes(q.correctAnswer ?? ''))
      ) {
        throw new ToolError(
          `${at}.question needs at least two choices and a correctAnswer that is one of them.`
        );
      }
      if (q.type === 'matching' && (q.matchingPairs?.length ?? 0) < 2)
        throw new ToolError(`${at}.question needs at least two matchingPairs.`);
      if (q.type === 'sorting' && (q.sortingItems?.length ?? 0) < 2)
        throw new ToolError(`${at}.question needs at least two sortingItems.`);
    }
    if (s.tour && s.tour.anchor === '' && !s.tour.fallback) {
      throw new ToolError(
        `${at}.tour: an empty anchor needs a fallback role and name.`
      );
    }
    if (s.tour) {
      const { action, value } = s.tour;
      const want =
        action === 'toggle'
          ? 'boolean'
          : action === 'select' || action === 'type'
            ? 'string'
            : 'undefined';
      // A type or select step with no value is handed to the teacher; the dry run warns.
      const handedBack = want === 'string' && value === undefined;
      if (typeof value !== want && !handedBack)
        throw new ToolError(
          `${at}.tour.value: ${action} steps take ${want === 'undefined' ? 'no value' : `a ${want} value`}.`
        );
    }
    if (s.tour?.anchor === 'board.whole' && s.tour.action !== 'observe')
      throw new ToolError(`${at}.tour: "board.whole" steps observe.`);
    // The runner measures a drag on the widget window and a resize on its corner handle.
    const wants = { drag: 'widget.window', resize: 'widget.resize-handle' };
    if (
      (s.tour?.action === 'drag' || s.tour?.action === 'resize') &&
      s.tour.anchor.split(':')[0] !== wants[s.tour.action]
    )
      throw new ToolError(
        `${at}.tour: ${s.tour.action} steps point at "${wants[s.tour.action]}:<type>".`
      );
    // A whole-board step plays as a plain card, which has no control to wait on.
    if (s.tour?.anchor === 'board.whole' && s.tour.doneWhen)
      throw new ToolError(
        `${at}.tour.doneWhen: a "board.whole" step can't wait on a result. Put doneWhen on the step whose control does the thing.`
      );
    if (s.missing_anchor && s.tour?.anchor !== '')
      throw new ToolError(`${at}.missing_anchor needs tour.anchor "".`);
    const prior = byId.get(s.id);
    const anchorId = s.tour?.anchor.split(/[:#]/)[0];
    const priorAnchor = (prior?.tour as { anchor?: unknown } | undefined)
      ?.anchor;
    if (
      anchorId &&
      !KNOWN_ANCHORS.has(anchorId) &&
      priorAnchor !== s.tour?.anchor
    ) {
      throw new ToolError(
        `${at}.tour.anchor "${anchorId}" is not a SpartBoard tour anchor. Use list_tour_anchors, or an empty anchor with a fallback.`
      );
    }
    if (
      (s.standards !== undefined || s.learning_targets !== undefined) &&
      s.interactionType !== 'question'
    )
      throw new ToolError(
        `${at}: standards and learning_targets go on question steps only.`
      );
    const merged: Step = { ...s };
    delete merged.has_narration;
    delete merged.missing_anchor;
    delete merged.standards;
    delete merged.learning_targets;
    for (const key of ['audioUrl', 'videoUrl'] as const) {
      const url = s[key];
      if (url && isStorageUrl(url) && url !== prior?.[key]) {
        throw new ToolError(
          `${at}.${key}: only a link already on this step or an outside https link can be used.`
        );
      }
    }
    if (prior) {
      for (const key of CARRIED_FIELDS) {
        if (prior[key] !== undefined) merged[key] = prior[key];
      }
      // A replaced media link no longer owns the uploaded file.
      if (s.audioUrl !== prior.audioUrl) delete merged.audioStoragePath;
      if (s.videoUrl !== prior.videoUrl) delete merged.videoStoragePath;
    }
    return merged;
  });
}

/** The app's stamp: 5 with a callout box, 4 with callout size or tone, else 3. */
export function requiredSchemaVersion(steps: readonly Step[]): number {
  if (steps.some((s) => s.calloutBox !== undefined)) return 5;
  return steps.some((s) => CALLOUT_STYLE_FIELDS.some((k) => s[k] !== undefined))
    ? 4
    : 3;
}

const usesSpotlight = (s: Step) =>
  s.interactionType === 'spotlight' ||
  s.interactionType === 'pan-zoom-spotlight';

/** Fills question steps' Learning Targets field from the standards and learning_targets each input step sent. */
export async function applyStepTargets(
  ctx: ToolContext,
  steps: Step[],
  inputs: readonly TargetInput[],
  previous: readonly Step[] = []
): Promise<void> {
  const tagsOf = (s: Step) => (s.targets as TargetTag[] | undefined) ?? [];
  const applyTargets = await prepareTargets(
    ctx,
    [...inputs],
    previous.flatMap(tagsOf)
  );
  steps.forEach((step, i) => {
    const input = inputs[i];
    if (input?.standards === undefined && input?.learning_targets === undefined)
      return;
    const targets = applyTargets(i + 1, step.targets as TargetTag[], input);
    if (targets) step.targets = targets;
    else delete step.targets;
  });
}

/** Steps as Claude sees them: the files a step owns stay server-side. */
export function publicStep(step: Step) {
  const out: Record<string, unknown> = { ...step };
  delete out.audioStoragePath;
  delete out.videoStoragePath;
  delete out.targets;
  const tags = step.targets as TargetTag[] | undefined;
  const standards = standardCodes(tags);
  if (standards.length > 0) out.standards = standards;
  const learningTargets = learningTargetLabels(tags);
  if (learningTargets.length > 0) out.learning_targets = learningTargets;
  delete out.narration;
  if (step.narration) out.has_narration = true;
  return out;
}

export interface SetRow {
  id: string;
  title: string;
  helpCenter: boolean;
  liveTour: boolean;
  folderId?: string | null;
  updatedAt: unknown;
}

/** list_guided_learning's filter: every search word in the title, in any order, newest first. */
export function filterSetRows(
  rows: readonly SetRow[],
  opts: {
    helpCenterOnly: boolean;
    kind?: 'live_tour' | 'guided_learning';
    search?: string;
  }
): SetRow[] {
  const words = (opts.search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const ms = (r: SetRow) => (typeof r.updatedAt === 'number' ? r.updatedAt : 0);
  return rows
    .filter((r) => !opts.helpCenterOnly || r.helpCenter)
    .filter((r) => !opts.kind || r.liveTour === (opts.kind === 'live_tour'))
    .filter((r) => words.every((w) => r.title.toLowerCase().includes(w)))
    .sort((a, b) => ms(b) - ms(a));
}

export async function isAdmin(ctx: ToolContext): Promise<boolean> {
  return isLiveAdmin(ctx.db, ctx.email);
}

export async function assertAccess(
  ctx: ToolContext,
  source: Source | 'help_center'
): Promise<void> {
  if (source !== 'mine' && !(await isAdmin(ctx))) {
    throw new ToolError(
      'Only SpartBoard admins can read or edit building and Help Center sets.'
    );
  }
}

/** The caller's district for building sets; undefined is Orono, whose sets stay unstamped as the Studio leaves them. */
export async function buildingDistrict(
  ctx: ToolContext
): Promise<string | undefined> {
  const scope = await import('../districtScope');
  const orgId = await scope.resolveCallerOrgId(
    ctx.db,
    scope.teacherCaller(ctx.email, ctx.uid),
    { strict: true }
  );
  if (orgId === scope.LOOKUP_FAILED)
    throw new ToolError("Your district couldn't be checked. Try again.");
  return orgId && orgId !== 'orono' ? orgId : undefined;
}

/** A stored building set's district, read as the rules do: no orgId (or "orono") is Orono. */
export function setDistrict(orgId: unknown): string | undefined {
  return typeof orgId === 'string' && orgId !== '' && orgId !== 'orono'
    ? orgId
    : undefined;
}

export interface Loaded {
  set: GlSet;
  source: Source;
  driveFileId?: string;
  updateTime?: admin.firestore.Timestamp;
}

export async function loadSet(
  ctx: ToolContext,
  source: Source,
  setId: string
): Promise<Loaded> {
  if (source === 'building') {
    const [snap, district] = await Promise.all([
      ctx.db.doc(`${BUILDING}/${setId}`).get(),
      buildingDistrict(ctx),
    ]);
    // Another district's set reads as missing, as the Studio's library never lists it.
    if (!snap.exists || setDistrict(snap.get('orgId')) !== district)
      throw new ToolError(
        'That set was not found. Use list_guided_learning with source "building" or "help_center".'
      );
    return {
      set: { ...(snap.data() as GlSet), id: setId },
      source,
      updateTime: snap.updateTime,
    };
  }
  const meta = await ctx.db.doc(`users/${ctx.uid}/${PERSONAL}/${setId}`).get();
  const driveFileId = meta.get('driveFileId') as unknown;
  if (!meta.exists || typeof driveFileId !== 'string' || !driveFileId) {
    throw new ToolError(
      'That set was not found. Use list_guided_learning to find its id.'
    );
  }
  const set = (await readDriveJson(
    await driveTokenFor(ctx.uid),
    driveFileId
  )) as GlSet;
  if (!set || !Array.isArray(set.steps) || !Array.isArray(set.imageUrls)) {
    throw new ToolError("That set's file in Google Drive can't be read.");
  }
  return {
    set: { ...set, id: setId },
    source,
    driveFileId,
    updateTime: meta.updateTime,
  };
}

export function fullSet(loaded: Loaded) {
  const { set } = loaded;
  return {
    set_id: set.id,
    source: loaded.source,
    help_center: set.helpCenter === true,
    title: set.title,
    description: set.description ?? '',
    mode: set.mode,
    welcome_enabled: set.welcomeEnabled === true,
    welcome_message: set.welcomeMessage ?? '',
    welcome_image: typeof set.welcomeImageUrl === 'string',
    welcome_image_alt: set.welcomeImageAlt ?? '',
    schema_version: set.schemaVersion ?? 1,
    slide_count: set.imageUrls.length,
    slide_kinds: set.imageKinds ?? set.imageUrls.map(() => 'image'),
    tour_setup: set.tourSetup ?? null,
    updated_at: iso(set.updatedAt),
    steps: set.steps.map(publicStep),
  };
}

const EDITABLE = [
  'title',
  'description',
  'mode',
  'welcomeEnabled',
  'welcomeMessage',
  'welcomeImageAlt',
  'steps',
  'schemaVersion',
  'tourSetup',
  'helpCenter',
] as const;
// Slide fields an update may change; never snapshotted, so a restore keeps the current slides and the files behind them.
const SLIDE_FIELDS = [
  'imageUrls',
  'imageKinds',
  'videoTrims',
  'imagePaths',
] as const;

const CONFLICT =
  'Someone saved this set in SpartBoard while Claude was editing it. Fetch it again and redo the change.';

export async function saveSet(
  ctx: ToolContext,
  loaded: Loaded,
  next: GlSet,
  action: 'update' | 'restore',
  anchorRequests: readonly AnchorRequest[] = [],
  stage?: (batch: admin.firestore.WriteBatch, saved: GlSet) => void
) {
  const now = Date.now();
  const saved: GlSet = { ...next, updatedAt: now, claudeEditedAt: now };
  if (Buffer.byteLength(JSON.stringify(saved)) > MAX_DOC_BYTES)
    throw new ToolError('The edited set is too large to save.');
  const previous: Record<string, unknown> = { source: loaded.source };
  for (const key of EDITABLE)
    if (loaded.set[key] !== undefined) previous[key] = loaded.set[key];
  const batch = ctx.db.batch();
  const revisionId = snapshotRevision(ctx, batch, {
    itemType: 'guided_learning',
    itemId: saved.id,
    title: loaded.set.title,
    data: previous,
  });
  logActivity(ctx, batch, {
    action,
    itemType: 'guided_learning',
    itemId: saved.id,
    title: saved.title,
    revisionId,
  });
  const changed: Record<string, unknown> = {
    updatedAt: now,
    claudeEditedAt: now,
  };
  for (const key of EDITABLE)
    changed[key] = saved[key] ?? admin.firestore.FieldValue.delete();
  for (const key of SLIDE_FIELDS)
    if (saved[key] !== loaded.set[key])
      changed[key] = saved[key] ?? admin.firestore.FieldValue.delete();
  let anchorsRequested = 0;
  if (loaded.source === 'building') {
    anchorsRequested = await queueAnchorRequests(
      ctx.db,
      batch,
      saved.id,
      anchorRequests
    );
    stage?.(batch, saved);
    // Fails if the set changed since it was read, so a Studio save in between is never overwritten.
    batch.update(ctx.db.doc(`${BUILDING}/${saved.id}`), changed, {
      lastUpdateTime: loaded.updateTime,
    });
    try {
      await batch.commit();
    } catch (err) {
      if ((err as { code?: number }).code === 9) throw new ToolError(CONFLICT);
      throw err;
    }
  } else {
    const metaRef = ctx.db.doc(`users/${ctx.uid}/${PERSONAL}/${saved.id}`);
    const current = await metaRef.get();
    if (
      !current.updateTime?.isEqual(
        loaded.updateTime as admin.firestore.Timestamp
      )
    )
      throw new ToolError(CONFLICT);
    // The previous version is kept before the Drive file changes, so a failed save can still be undone.
    await batch.commit();
    await replaceDriveJson(
      await driveTokenFor(ctx.uid),
      loaded.driveFileId as string,
      saved
    );
    await metaRef.set(
      {
        title: saved.title,
        description: saved.description ?? admin.firestore.FieldValue.delete(),
        mode: saved.mode,
        stepCount: saved.steps.length,
        ...(saved.imageUrls[0] !== loaded.set.imageUrls[0]
          ? { imageUrl: saved.imageUrls[0] ?? '' }
          : {}),
        ...(saved.driveFileIds !== loaded.set.driveFileIds &&
        Array.isArray(saved.driveFileIds)
          ? {
              driveFileIds: admin.firestore.FieldValue.arrayUnion(
                ...(saved.driveFileIds as string[])
              ),
            }
          : {}),
        updatedAt: now,
        claudeEditedAt: now,
        [REVIEW_MARK]: now,
      },
      { merge: true }
    );
  }
  return {
    set_id: saved.id,
    title: saved.title,
    step_count: saved.steps.length,
    previous_version_revision_id: revisionId,
    ...(anchorsRequested > 0
      ? {
          anchors_requested: anchorsRequested,
          anchors_note:
            'Controls with no anchor were sent to a developer to tag. Once that ships, Live tour health in the Help Center admin offers Rebind, which points these steps at the new anchor.',
        }
      : {}),
    note:
      loaded.source === 'building'
        ? 'Saved. A published live tour keeps its old steps until it is republished in the Studio.'
        : 'Saved. Open it in the Guided Learning Studio to check placement.',
  };
}

export function applyEdit(loaded: Loaded, input: EditInput): GlSet {
  const { set } = loaded;
  const steps = input.steps
    ? mergeSteps(set.steps, input.steps, set.imageUrls.length)
    : set.steps;
  if (
    input.steps &&
    (set.schemaVersion ?? 1) < 2 &&
    steps.some(usesSpotlight)
  ) {
    throw new ToolError(
      'This set uses an older spotlight format. Open it once in SpartBoard and save it, then edit it here.'
    );
  }
  if (input.mode && set.mode === 'tour')
    throw new ToolError("A live tour's mode can't be changed.");
  const next: GlSet = {
    ...set,
    title: input.title ?? set.title,
    mode: input.mode ?? set.mode,
    steps,
    schemaVersion: input.steps
      ? requiredSchemaVersion(steps)
      : set.schemaVersion,
  };
  if (input.description !== undefined)
    next.description = input.description || undefined;
  if (input.welcome_enabled !== undefined)
    next.welcomeEnabled = input.welcome_enabled;
  if (input.welcome_message !== undefined)
    next.welcomeMessage = input.welcome_message || undefined;
  if (input.welcome_image_alt !== undefined) {
    if (typeof set.welcomeImageUrl !== 'string')
      throw new ToolError(
        'This set has no welcome image. The teacher adds one in the Guided Learning Studio.'
      );
    next.welcomeImageAlt = input.welcome_image_alt.trim() || undefined;
  }
  return next;
}

export const MAX_SLIDE_CHANGES = 10;

export interface SlideChanges {
  add_slides?: string[];
  replace_slides?: { slide_index: number; image: string }[];
}

/** Checks slide changes against the set before anything uploads. */
export function checkSlideChanges(set: GlSet, input: SlideChanges): void {
  const replaced = input.replace_slides ?? [];
  if (!input.add_slides?.length && replaced.length === 0) return;
  if (set.mode === 'tour') throw new ToolError('Live tours have no slides.');
  const seen = new Set<number>();
  for (const { slide_index } of replaced) {
    if (slide_index >= set.imageUrls.length)
      throw new ToolError(
        `replace_slides: slide ${slide_index} is past the last slide (${set.imageUrls.length - 1}).`
      );
    if (seen.has(slide_index))
      throw new ToolError(
        `replace_slides: slide ${slide_index} is listed twice.`
      );
    seen.add(slide_index);
  }
}

/** The set with uploaded slides swapped in and appended; `uploaded` holds replacements first, then additions. */
export function applySlideChanges(
  set: GlSet,
  input: SlideChanges,
  uploaded: { urls: string[]; paths: string[]; driveIds: string[] }
): GlSet {
  const replaced = input.replace_slides ?? [];
  const added = uploaded.urls.slice(replaced.length);
  const imageUrls = [...set.imageUrls];
  const kinds = Array.isArray(set.imageKinds)
    ? [...(set.imageKinds as string[])]
    : null;
  const trims = Array.isArray(set.videoTrims)
    ? [...(set.videoTrims as unknown[])]
    : null;
  replaced.forEach(({ slide_index }, i) => {
    imageUrls[slide_index] = uploaded.urls[i];
    if (kinds && slide_index < kinds.length) kinds[slide_index] = 'image';
    if (trims && slide_index < trims.length) trims[slide_index] = null;
  });
  imageUrls.push(...added);
  if (kinds) {
    while (kinds.length < set.imageUrls.length) kinds.push('image');
    kinds.push(...added.map(() => 'image'));
  }
  const next: GlSet = { ...set, imageUrls };
  if (kinds) next.imageKinds = kinds.includes('video') ? kinds : undefined;
  if (trims) next.videoTrims = trims.some((t) => t != null) ? trims : undefined;
  if (uploaded.paths.length > 0)
    next.imagePaths = [
      ...(Array.isArray(set.imagePaths) ? (set.imagePaths as string[]) : []),
      ...uploaded.paths,
    ];
  if (uploaded.driveIds.length > 0)
    next.driveFileIds = [
      ...(Array.isArray(set.driveFileIds)
        ? (set.driveFileIds as string[])
        : []),
      ...uploaded.driveIds,
    ];
  return next;
}

export interface EditInput {
  title?: string;
  description?: string;
  mode?: 'structured' | 'guided' | 'explore';
  welcome_enabled?: boolean;
  welcome_message?: string;
  welcome_image_alt?: string;
  steps?: StepInput[];
}

/** Whether a revision's steps still point at slides the set has; tour steps don't use slides. */
export const revisionStepsFitSlides = (
  set: Pick<GlSet, 'mode' | 'imageUrls'>,
  steps: readonly Pick<Step, 'imageIndex'>[]
): boolean =>
  set.mode === 'tour' ||
  steps.every((s) => !(s.imageIndex >= (set.imageUrls?.length ?? 0)));

/** restore_revision for Guided Learning; called from tools.ts. */
export async function restoreGuidedLearningRevision(
  ctx: ToolContext,
  rev: admin.firestore.DocumentSnapshot
) {
  const data = rev.get('data') as Record<string, unknown>;
  const source: Source = data.source === 'building' ? 'building' : 'mine';
  await assertAccess(ctx, source);
  const loaded = await loadSet(ctx, source, String(rev.get('itemId')));
  const steps = (data.steps as Step[] | undefined) ?? loaded.set.steps;
  if (!revisionStepsFitSlides(loaded.set, steps)) {
    throw new ToolError(
      "The set's slides changed since that version, so it can't be restored here. Restore it in SpartBoard."
    );
  }
  await reserveWrite(ctx);
  const next: GlSet = { ...loaded.set, steps };
  for (const key of EDITABLE)
    if (key !== 'steps' && key in data) next[key] = data[key] as never;
  return saveSet(ctx, loaded, next, 'restore');
}

// Guided Learning slides upload to the uploader's hotspot_images folder; building sets may hold any admin's.
export function glSlideStoragePath(
  url: URL,
  bucketName: string,
  uid: string,
  source: 'mine' | 'building'
): string {
  const match = /^\/v0\/b\/([^/]+)\/o\/([^/?#]+)$/.exec(url.pathname);
  const path = match ? decodeURIComponent(match[2]) : '';
  const owner = source === 'mine' ? uid : '[^/]+';
  if (
    match?.[1] !== bucketName ||
    path.split('/').some((part) => part === '..' || part === '.') ||
    !new RegExp(`^users/${owner}/hotspot_images/[^/]+$`).test(path)
  )
    throw new ToolError('That slide is stored somewhere Claude cannot read.');
  return path;
}

export async function slideBytes(
  ctx: ToolContext,
  url: string,
  source: 'mine' | 'building'
): Promise<{ data: Buffer; mimeType: string }> {
  const data = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(url);
  if (data) return { data: Buffer.from(data[2], 'base64'), mimeType: data[1] };
  const parsed = new URL(url);
  if (parsed.hostname === 'firebasestorage.googleapis.com') {
    const bucket = admin.storage().bucket();
    const file = bucket.file(
      glSlideStoragePath(parsed, bucket.name, ctx.uid, source)
    );
    const [meta] = await file.getMetadata();
    const mimeType = String(meta.contentType ?? '');
    if (!/^image\/(png|jpeg|webp|gif)$/.test(mimeType))
      throw new ToolError('That slide is not an image Claude can show.');
    const [bytes] = await file.download();
    return { data: bytes, mimeType };
  }
  const driveId =
    parsed.hostname === 'lh3.googleusercontent.com'
      ? /^\/d\/([^/?#=]+)/.exec(parsed.pathname)?.[1]
      : undefined;
  if (driveId) return readDriveBytes(await driveTokenFor(ctx.uid), driveId);
  throw new ToolError('That slide is stored somewhere Claude cannot read.');
}

export function registerGuidedLearningTools(
  server: McpServer,
  ctx: ToolContext
): void {
  const sourceInput = z
    .enum(['mine', 'building'])
    .default('mine')
    .describe('"building" for building and Help Center sets (admins only).');

  server.registerTool(
    'list_guided_learning',
    {
      title: 'List Guided Learning sets',
      description: `Lists Guided Learning sets and live tours, newest first, ${PAGE_SIZE} per page. Every live tour, draft or published, is a "building" set (admins only); kind "live_tour" lists only those, and their set_id goes to get_live_tour. source "help_center" lists only sets filed in the Help Center, so a draft tour may be missing there. "building" and "help_center" list only your own district's sets.`,
      inputSchema: {
        source: z.enum(['mine', 'building', 'help_center']).default('mine'),
        kind: z
          .enum(['live_tour', 'guided_learning'])
          .optional()
          .describe('Only live tours, or only Guided Learning sets.'),
        search: z
          .string()
          .max(100)
          .optional()
          .describe('Words that must all appear in the title.'),
        cursor: z.string().optional().describe('From next_cursor.'),
      },
      annotations: READ_ONLY,
    },
    ({ source, kind, search, cursor }) =>
      run('list_guided_learning', ctx, async () => {
        await assertAccess(ctx, source);
        const mine = source === 'mine';
        const district = mine ? undefined : await buildingDistrict(ctx);
        const coll = ctx.db.collection(
          mine ? `users/${ctx.uid}/${PERSONAL}` : BUILDING
        );
        const scoped: admin.firestore.Query = district
          ? coll.where('orgId', '==', district)
          : coll;
        const snap = await scoped
          .select(
            'title',
            'updatedAt',
            'helpCenter',
            'stepCount',
            'mode',
            'folderId',
            'orgId'
          )
          .limit(MAX_SCAN)
          .get();
        const docs = mine
          ? snap.docs
          : snap.docs.filter((d) => setDistrict(d.get('orgId')) === district);
        const all = filterSetRows(
          docs.map((d) => ({
            id: d.id,
            title: String(d.get('title') ?? ''),
            helpCenter: d.get('helpCenter') === true,
            liveTour: d.get('mode') === 'tour',
            folderId: (d.get('folderId') as string | null | undefined) ?? null,
            updatedAt: d.get('updatedAt') as unknown,
          })),
          { helpCenterOnly: source === 'help_center', kind, search }
        );
        const start = Math.max(0, Number(cursor ?? 0) || 0);
        return {
          sets: all.slice(start, start + PAGE_SIZE).map((d) => ({
            set_id: d.id,
            source: source === 'mine' ? 'mine' : 'building',
            title: d.title,
            live_tour: d.liveTour,
            help_center: d.helpCenter,
            ...(source === 'mine' ? { folder_id: d.folderId } : {}),
            updated_at: iso(d.updatedAt),
          })),
          next_cursor:
            start + PAGE_SIZE < all.length ? String(start + PAGE_SIZE) : null,
        };
      })
  );

  server.registerTool(
    'list_tour_anchors',
    {
      title: 'List live tour anchors',
      description:
        'Lists the SpartBoard controls a live tour step can point at (tour.anchor). With no filter it returns each namespace and its count; pass namespace, surface, search, scope or widget_type for the anchors, 100 at a time (next_cursor). Scope "widget type" refs add ":<type>" (dock.item:clock), "field" refs add ":<type>#<key>"; keys lists every valid suffix when the app spells them all out; otherwise key_pattern (a regex over the suffix) and key_hint describe them. row_wildcard marks a list whose ref also takes "#row-*", which binds a step to whichever row the teacher clicks. cycles marks a button that steps to the next option on each click, so a select step must use the control it names instead. routes give the surface each anchor sits on and its path: the anchors to click, in order, from the board to show it (no path means the way in is not mapped yet; reveal is a tab or menu inside the surface; needs lists what must exist first). persists marks a click that changes the teacher\'s real account; sandboxed marks one a tour with materials keeps in its sandbox. A control not listed can use anchor "" with a fallback role and accessible name, English only; describe it in the step\'s missing_anchor so a developer adds an anchor. To ask for one before writing the step, use request_tour_anchors. widget_type also returns that widget\'s settings drawer refs with their English labels.',
      inputSchema: {
        search: z
          .string()
          .max(100)
          .optional()
          .describe('Matches the id or label, e.g. "assign" or "quiz".'),
        namespace: z
          .string()
          .max(60)
          .optional()
          .describe('An id prefix before the first dot, e.g. "quiz-editor".'),
        surface: z
          .string()
          .max(100)
          .optional()
          .describe(
            'A route surface, e.g. "quiz.editor"; also matches surfaces under it.'
          ),
        scope: z.enum(['board', 'widget', 'widget type', 'field']).optional(),
        widget_type: z
          .string()
          .max(60)
          .optional()
          .describe(
            'Anchors on this widget, plus its settings drawer refs, e.g. "schedule".'
          ),
        cursor: z.string().max(20).optional(),
      },
      annotations: READ_ONLY,
    },
    (query) =>
      run('list_tour_anchors', ctx, async () => {
        await assertAccess(ctx, 'mine');
        const result = queryTourAnchors(query);
        if (!query.widget_type) return result;
        const words = (query.search ?? '')
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean);
        const settings_fields = settingsFieldsOf(query.widget_type).filter(
          (f) =>
            words.every((w) =>
              `${f.anchor} ${f.label}`.toLowerCase().includes(w)
            )
        );
        return { ...result, settings_fields };
      })
  );

  server.registerTool(
    'get_guided_learning',
    {
      title: 'Get a Guided Learning set',
      description:
        'Returns a set with every step. xPct/yPct and region sizes are % of the slide image. Use get_guided_learning_slide to see a slide before moving a target.',
      inputSchema: { set_id: z.string().min(1), source: sourceInput },
      annotations: READ_ONLY,
    },
    ({ set_id, source }) =>
      run('get_guided_learning', ctx, async () => {
        await assertAccess(ctx, source);
        return fullSet(await loadSet(ctx, source, set_id));
      })
  );

  server.registerTool(
    'get_guided_learning_slide',
    {
      title: 'View a Guided Learning slide',
      description:
        'Returns one slide image and the steps placed on it, so targets and callouts can be checked or moved.',
      inputSchema: {
        set_id: z.string().min(1),
        source: sourceInput,
        slide_index: z.number().int().min(0),
      },
      annotations: READ_ONLY,
    },
    async ({ set_id, source, slide_index }): Promise<CallToolResult> => {
      let image: { data: Buffer; mimeType: string } | null = null;
      const result = await run('get_guided_learning_slide', ctx, async () => {
        await assertAccess(ctx, source);
        const { set } = await loadSet(ctx, source, set_id);
        const url = set.imageUrls[slide_index];
        if (url === undefined)
          throw new ToolError(
            `The set has ${set.imageUrls.length} slides, numbered from 0.`
          );
        const kinds = Array.isArray(set.imageKinds)
          ? (set.imageKinds as unknown[])
          : [];
        if (kinds[slide_index] === 'video')
          throw new ToolError(
            'That slide is a video and cannot be shown here.'
          );
        image = await slideBytes(ctx, url, source);
        if (image.data.length > MAX_SLIDE_BYTES)
          throw new ToolError('That slide image is too large to show here.');
        return {
          slide_index,
          steps_on_this_slide: set.steps.flatMap((s, i) =>
            s.imageIndex === slide_index
              ? [{ number: i + 1, ...publicStep(s) }]
              : []
          ),
        };
      });
      const shown = image as { data: Buffer; mimeType: string } | null;
      if (result.isError || !shown) return result;
      return {
        content: [
          {
            type: 'image',
            data: shown.data.toString('base64'),
            mimeType: shown.mimeType,
          },
          ...result.content,
        ],
      };
    }
  );

  server.registerTool(
    'update_guided_learning',
    {
      title: 'Edit a Guided Learning set',
      description:
        'Edits a set; only passed fields change. `steps` replaces the whole list in play order: send every step to keep, with its id. add_slides and replace_slides change slide pictures. Slides cannot be removed. Text is one paragraph, or a second short caveat paragraph after a blank line. A click step on a full-screen slide wants a region and pan-zoom-spotlight.',
      inputSchema: {
        set_id: z.string().min(1),
        source: sourceInput,
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(1000).optional(),
        mode: z.enum(['structured', 'guided', 'explore']).optional(),
        welcome_enabled: z.boolean().optional(),
        welcome_message: z.string().max(300).optional(),
        welcome_image_alt: z
          .string()
          .max(200)
          .optional()
          .describe(
            'Alt text for the welcome image, when the set has one; empty marks it decorative. The image itself is set in SpartBoard.'
          ),
        steps: z.array(stepInput).min(1).max(MAX_STEPS).optional(),
        add_slides: z
          .array(z.string().max(2000))
          .min(1)
          .max(MAX_SLIDE_CHANGES)
          .optional()
          .describe(
            'Slides to add at the end: picture refs from start_picture_upload or public https image links.'
          ),
        replace_slides: z
          .array(
            z
              .object({
                slide_index: z.number().int().min(0),
                image: z.string().max(2000),
              })
              .strict()
          )
          .min(1)
          .max(MAX_SLIDE_CHANGES)
          .optional()
          .describe(
            "Swaps a slide's picture. Its steps stay where they were. Check their placement after."
          ),
      },
      annotations: OVERWRITES,
    },
    ({ set_id, source, add_slides, replace_slides, ...input }) =>
      run('update_guided_learning', ctx, async () => {
        await assertAccess(ctx, source);
        const loaded = await loadSet(ctx, source, set_id);
        const slideInput = { add_slides, replace_slides };
        checkSlideChanges(loaded.set, slideInput);
        const refs = [
          ...(replace_slides ?? []).map((r) => r.image),
          ...(add_slides ?? []),
        ];
        const slidesFor = (urls: string[]) =>
          refs.length > 0
            ? {
                ...loaded,
                set: applySlideChanges(loaded.set, slideInput, {
                  urls,
                  paths: [],
                  driveIds: [],
                }),
              }
            : loaded;
        // Steps are checked against the new slide count before any picture is copied.
        applyEdit(slidesFor(refs), input);
        await reserveWrite(ctx);
        let working = loaded;
        let token: string | null = null;
        let newDriveIds: string[] = [];
        let newPaths: string[] = [];
        // Copies made for this edit go when it didn't save, so no link-shared copy is left behind.
        const discardNew = async () => {
          if (token) {
            const drive = token;
            await Promise.all(
              newDriveIds.map((id) => trashDriveFile(drive, id))
            );
          }
          if (newPaths.length > 0) {
            const bucket = admin.storage().bucket();
            await Promise.all(
              newPaths.map((path) =>
                bucket
                  .file(path)
                  .delete()
                  .catch(() => undefined)
              )
            );
          }
        };
        if (refs.length > 0) {
          const { uploadSlides } = await import('./glCreate');
          token =
            loaded.source === 'mine' ? await driveTokenFor(ctx.uid) : null;
          const uploaded = await uploadSlides(ctx, refs, token, 'slides');
          newDriveIds = uploaded.driveIds;
          newPaths = uploaded.paths;
          working = {
            ...loaded,
            set: applySlideChanges(loaded.set, slideInput, uploaded),
          };
        }
        let next: GlSet;
        let requests: AnchorRequest[] = [];
        try {
          next = applyEdit(working, input);
          if (input.steps)
            await applyStepTargets(
              ctx,
              next.steps,
              input.steps,
              loaded.set.steps
            );
          if (loaded.source === 'building' && input.steps) {
            const notes = new Map<string, MissingAnchorNote>();
            for (const s of input.steps)
              if (s.missing_anchor) notes.set(s.id, s.missing_anchor);
            const planned = planAnchorRequests(
              next.steps,
              loaded.set.steps,
              notes
            );
            next.steps = planned.steps as GlSet['steps'];
            requests = planned.requests;
          }
        } catch (err) {
          await discardNew();
          throw err;
        }
        try {
          return await saveSet(ctx, loaded, next, 'update', requests);
        } catch (err) {
          // saveSet's ToolErrors come before the set changes; any other failure may have landed.
          if (err instanceof ToolError) await discardNew();
          throw err;
        }
      })
  );
}
