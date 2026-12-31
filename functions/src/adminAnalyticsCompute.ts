import * as admin from './firebaseAdmin';
import {
  type ActivityPoint,
  type AnalyticsHistory,
  type DayActivityDoc,
  buildActivitySeries,
  buildCohorts,
  addDays,
  buildRetention,
  buildNewUsersByMonth,
  chicagoDateKey,
  estimateActivityDays,
  measuredDateKey,
  readActivityDays,
  writeActivityDays,
} from './adminAnalyticsHistory';
import { OPEN_SOURCES } from './adminActiveStudents';
import {
  isEmailOnDomains,
  loadExclusiveOrgDomains,
} from './orgDomainOwnership';
import { chunk as chunksOf } from './utils/chunk';
import { readWithin } from './utils/withDeadline';
import {
  type WidgetUsage,
  WidgetUsageTracker,
  readWidgetDay,
  widgetDayCounts,
  writeWidgetDay,
} from './adminWidgetUsage';
import { type ClaudeUsage, readClaudeUsage } from './adminAnalyticsClaude';
import {
  type AssignmentTotals,
  recordAndSummarizeAssignments,
} from './adminAssignmentDays';
import {
  type BuildingTrend,
  type OnboardingSummary,
  type TeacherProfile,
  type WidgetTrend,
  buildBuildingTrend,
  buildWidgetTrend,
  readTeacherProfiles,
  summarizeOnboarding,
  widgetTrendDates,
} from './adminAnalyticsProfiles';
import {
  type AiLimitsReached,
  AiLimitTracker,
  readAdminUids,
  readAiLimits,
} from './adminAiLimits';

export interface AdminAnalyticsPayload {
  users: {
    total: number;
    registered: number;
    registeredIsFallback: boolean;
    monthly: number;
    weekly: number;
    daily: number;
    withDashboards: number;
    domains: Record<string, EngagementCounts>;
    buildings: Record<string, EngagementCounts>;
    domainBuilding: Record<string, Record<string, EngagementCounts>>;
    userList: AnalyticsUserRow[];
  };
  widgets: {
    totalInstances: Record<string, number>;
    activeInstances: Record<string, number>;
    usersByType: Record<string, { count: number; emails: string[] }>;
    usage?: Record<string, WidgetUsage>;
    trend?: WidgetTrend;
  };
  dashboards: {
    total: number;
    avgWidgetsPerDashboard: number;
  };
  api: {
    totalCalls: number;
    activeUsers: number;
    topUsers: { uid: string; count: number; email: string }[];
    avgDailyCalls: number;
    avgDailyCallsPerUser: number;
    byFeature: Record<string, number>;
    recentByFeature?: Record<string, number>;
    limitsReached?: AiLimitsReached;
  };
  students?: ActiveStudentCounts;
  history?: AnalyticsHistory;
  claude?: ClaudeUsage;
  assignments?: AssignmentTotals;
  onboarding?: OnboardingSummary;
  buildingTrend?: BuildingTrend;
  meta?: {
    partial?: boolean;
  };
}

interface EngagementCounts {
  total: number;
  monthly: number;
  weekly: number;
  daily: number;
}

export interface ActiveStudentCounts {
  total: number;
  monthly: number;
  weekly: number;
  daily: number;
}

interface AnalyticsUserRow {
  email: string;
  buildings: string[];
  lastSignInMs: number;
  lastEditMs: number;
  lastActiveMs: number;
  hasAccount: boolean;
  hasDashboard: boolean;
  isMonthlyActive: boolean;
  isWeeklyActive: boolean;
  isDailyActive: boolean;
  grades?: string[];
  subjects?: string[];
}

interface DashboardData {
  createdAt?: number;
  updatedAt?: number;
  widgets?: { type: string; lastUse?: unknown }[];
}

interface MemberLite {
  email: string;
  uid: string | null;
  buildingIds: string[];
  lastActiveStampMs: number;
}

export const countActiveStudents = (
  lastSignInMs: number[],
  now: number
): ActiveStudentCounts => {
  let total = 0;
  let monthly = 0;
  let weekly = 0;
  let daily = 0;
  for (const ms of lastSignInMs) {
    if (!(ms > 0)) continue;
    total += 1;
    const age = now - ms;
    if (age <= 30 * 24 * 60 * 60 * 1000) monthly += 1;
    if (age <= 7 * 24 * 60 * 60 * 1000) weekly += 1;
    if (age <= 24 * 60 * 60 * 1000) daily += 1;
  }
  return { total, monthly, weekly, daily };
};

const parseTimeMs = (raw: unknown): number => {
  if (typeof raw !== 'string' || !raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
};

export interface HistoryOptions {
  record: boolean;
  saveDay: boolean;
  estimate: boolean;
}

const OPTIONAL_READ_MS = 120_000;
const OPTIONAL_READS_MS = 180_000;

const ESTIMATE_LIBRARY_COLLECTIONS = [
  'quizzes',
  'quiz_assignments',
  'guided_learning',
  'miniapps',
  'activity_wall_activities',
  'notebooks',
  'rubrics',
];

const toMs = (raw: unknown): number => {
  if (typeof raw === 'number') return raw;
  const ts = raw as { toMillis?: () => number } | null;
  return typeof ts?.toMillis === 'function' ? ts.toMillis() : 0;
};

export async function computeAnalyticsForOrg(
  orgId: string,
  logContext: { requestId?: string; scheduled?: boolean } = {},
  historyOptions: HistoryOptions = {
    record: false,
    saveDay: false,
    estimate: false,
  },
  optionalReadsUntil?: number
): Promise<AdminAnalyticsPayload> {
  const db = admin.firestore();
  const now = Date.now();
  const readsUntil = optionalReadsUntil ?? now + OPTIONAL_READS_MS;

  let partial = false;

  const members: MemberLite[] = [];
  const membersSnap = await db
    .collection(`organizations/${orgId}/members`)
    .get();
  for (const doc of membersSnap.docs) {
    const data = doc.data() as {
      email?: unknown;
      uid?: unknown;
      buildingIds?: unknown;
      lastActive?: unknown;
    };
    const memberEmail =
      typeof data.email === 'string' ? data.email.toLowerCase() : doc.id;
    const uid = typeof data.uid === 'string' && data.uid ? data.uid : null;
    const buildingIds = Array.isArray(data.buildingIds)
      ? data.buildingIds.filter(
          (id): id is string => typeof id === 'string' && id.length > 0
        )
      : [];
    members.push({
      email: memberEmail,
      uid,
      buildingIds,
      lastActiveStampMs: parseTimeMs(data.lastActive),
    });
  }

  const authUsersMap = new Map<
    string,
    {
      email: string;
      lastSignInMs: number;
      lastRefreshMs: number;
      creationMs: number;
    }
  >();
  const uidByEmail = new Map<string, string>();
  const exclusiveDomains = await loadExclusiveOrgDomains(db, orgId);
  const identifiers: admin.auth.UserIdentifier[] = [];
  for (const m of members) {
    if (m.uid) identifiers.push({ uid: m.uid });
    else if (isEmailOnDomains(m.email, exclusiveDomains)) {
      identifiers.push({ email: m.email });
    }
  }
  const chunks: admin.auth.UserIdentifier[][] = [];
  for (let i = 0; i < identifiers.length; i += 100) {
    chunks.push(identifiers.slice(i, i + 100));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const result = await admin.auth().getUsers(chunk);
        for (const u of result.users) {
          authUsersMap.set(u.uid, {
            email: u.email ?? '',
            lastSignInMs: parseTimeMs(u.metadata.lastSignInTime),
            lastRefreshMs: parseTimeMs(u.metadata.lastRefreshTime),
            creationMs: parseTimeMs(u.metadata.creationTime),
          });
          if (u.email) uidByEmail.set(u.email.toLowerCase(), u.uid);
        }
      } catch (err) {
        partial = true;
        console.warn('[getAdminAnalytics] auth().getUsers() chunk failed', {
          ...logContext,
          orgId,
          chunkSize: chunk.length,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })
  );
  for (const m of members) {
    if (!m.uid && isEmailOnDomains(m.email, exclusiveDomains)) {
      m.uid = uidByEmail.get(m.email) ?? null;
    }
  }

  const memberUids = new Set<string>();
  for (const m of members) {
    if (m.uid) memberUids.add(m.uid);
  }

  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const oneDayMs = 24 * 60 * 60 * 1000;

  interface Activity {
    monthly: boolean;
    weekly: boolean;
    daily: boolean;
  }
  const activityOf = (lastActiveMs: number): Activity => ({
    monthly: lastActiveMs > 0 && now - lastActiveMs <= thirtyDaysMs,
    weekly: lastActiveMs > 0 && now - lastActiveMs <= sevenDaysMs,
    daily: lastActiveMs > 0 && now - lastActiveMs <= oneDayMs,
  });

  const increment = (
    bucket: Record<string, EngagementCounts>,
    key: string,
    activity: Activity
  ) => {
    if (!bucket[key]) {
      bucket[key] = { total: 0, monthly: 0, weekly: 0, daily: 0 };
    }
    bucket[key].total += 1;
    if (activity.monthly) bucket[key].monthly += 1;
    if (activity.weekly) bucket[key].weekly += 1;
    if (activity.daily) bucket[key].daily += 1;
  };

  let totalDashboards = 0;
  const totalWidgetCounts: Record<string, number> = {};
  const activeWidgetCounts: Record<string, number> = {};
  const allDashboardOwnerUids = new Set<string>();
  let totalWidgetInstances = 0;
  const widgetUsage = new WidgetUsageTracker();
  const widgetToUserUids: Record<string, Set<string>> = {};
  const activeThreshold = now - 30 * 24 * 60 * 60 * 1000;
  const lastEditByUser = new Map<string, number>();
  const datedEvents: [string, number][] = [];
  const estimateMarkerRef = db.doc(
    `organizations/${orgId}/analytics/history_estimate`
  );
  const estimateOwed =
    historyOptions.record &&
    historyOptions.saveDay &&
    historyOptions.estimate &&
    !(await estimateMarkerRef
      .get()
      .then((snap) => snap.exists === true)
      .catch(() => true));

  const dashboardsStream = db
    .collectionGroup('dashboards')
    .select('widgets', 'updatedAt', 'createdAt')
    .stream() as unknown as AsyncIterable<admin.firestore.QueryDocumentSnapshot>;

  for await (const dashDoc of dashboardsStream) {
    if (!dashDoc.exists) continue;
    const dashData = dashDoc.data() as DashboardData;
    const updatedAt =
      typeof dashData.updatedAt === 'number' ? dashData.updatedAt : 0;
    const isActive = updatedAt > activeThreshold;

    const ownerUid: string | null = dashDoc.ref.parent.parent?.id ?? null;

    if (!ownerUid || !memberUids.has(ownerUid)) continue;

    totalDashboards++;
    allDashboardOwnerUids.add(ownerUid);
    if (estimateOwed) {
      datedEvents.push([ownerUid, toMs(dashData.createdAt)]);
      datedEvents.push([ownerUid, updatedAt]);
    }

    const prevEdit = lastEditByUser.get(ownerUid) ?? 0;
    if (updatedAt > prevEdit) {
      lastEditByUser.set(ownerUid, updatedAt);
    }

    const widgetCount = Array.isArray(dashData.widgets)
      ? dashData.widgets.length
      : 0;
    totalWidgetInstances += widgetCount;

    if (dashData.widgets && Array.isArray(dashData.widgets)) {
      dashData.widgets.forEach((w) => {
        if (w && w.type) {
          widgetUsage.add(w.type, ownerUid, w.lastUse);
          totalWidgetCounts[w.type] = (totalWidgetCounts[w.type] || 0) + 1;
          if (isActive) {
            activeWidgetCounts[w.type] = (activeWidgetCounts[w.type] || 0) + 1;
          }
          if (ownerUid) {
            if (!widgetToUserUids[w.type]) {
              widgetToUserUids[w.type] = new Set<string>();
            }
            widgetToUserUids[w.type].add(ownerUid);
          }
        }
      });
    }
  }

  const lastActiveFor = (member: MemberLite): number => {
    const authInfo = member.uid ? authUsersMap.get(member.uid) : undefined;
    return Math.max(
      member.uid ? (lastEditByUser.get(member.uid) ?? 0) : 0,
      authInfo?.lastSignInMs ?? 0,
      authInfo?.lastRefreshMs ?? 0,
      member.lastActiveStampMs
    );
  };
  const usersByDomain: Record<string, EngagementCounts> = {};
  const usersByBuilding: Record<string, EngagementCounts> = {};
  const usersByDomainAndBuilding: Record<
    string,
    Record<string, EngagementCounts>
  > = {};
  const totalEngagement: EngagementCounts = {
    total: 0,
    monthly: 0,
    weekly: 0,
    daily: 0,
  };

  for (const member of members) {
    const userEmail = member.email;
    const domain = userEmail.includes('@')
      ? userEmail.split('@')[1]
      : 'unknown';
    const activity = activityOf(lastActiveFor(member));

    totalEngagement.total += 1;
    if (activity.monthly) totalEngagement.monthly += 1;
    if (activity.weekly) totalEngagement.weekly += 1;
    if (activity.daily) totalEngagement.daily += 1;

    increment(usersByDomain, domain, activity);

    const buildings = member.buildingIds;
    if (buildings.length === 0) {
      increment(usersByBuilding, 'none', activity);
      if (!usersByDomainAndBuilding[domain]) {
        usersByDomainAndBuilding[domain] = {};
      }
      increment(usersByDomainAndBuilding[domain], 'none', activity);
    } else {
      for (const building of buildings) {
        increment(usersByBuilding, building, activity);
        if (!usersByDomainAndBuilding[domain]) {
          usersByDomainAndBuilding[domain] = {};
        }
        increment(usersByDomainAndBuilding[domain], building, activity);
      }
    }
  }

  const optional = async <T>(
    label: string,
    work: () => Promise<T>
  ): Promise<T | undefined> => {
    try {
      return await readWithin(work, {
        untilMs: readsUntil,
        maxMs: OPTIONAL_READ_MS,
      });
    } catch (err) {
      console.error(`[getAdminAnalytics] ${label} failed`, {
        ...logContext,
        orgId,
        error: err instanceof Error ? err.message : String(err),
      });
      return undefined;
    }
  };

  const profiles: Map<string, TeacherProfile> =
    (await optional('teacher profiles', () =>
      readTeacherProfiles(db, memberUids)
    )) ?? new Map<string, TeacherProfile>();

  const userList: AnalyticsUserRow[] = members.map((member) => {
    const authInfo = member.uid ? authUsersMap.get(member.uid) : undefined;
    const lastSignInMs = authInfo?.lastSignInMs ?? 0;
    const lastEditMs = member.uid ? (lastEditByUser.get(member.uid) ?? 0) : 0;
    const lastActiveMs = lastActiveFor(member);
    const activity = activityOf(lastActiveMs);
    const profile = member.uid ? profiles.get(member.uid) : undefined;
    return {
      email: member.email,
      buildings: member.buildingIds,
      lastSignInMs,
      lastEditMs,
      lastActiveMs,
      hasAccount: authInfo !== undefined,
      hasDashboard: member.uid ? allDashboardOwnerUids.has(member.uid) : false,
      isMonthlyActive: activity.monthly,
      isWeeklyActive: activity.weekly,
      isDailyActive: activity.daily,
      ...(profile && profile.grades.length > 0
        ? { grades: profile.grades }
        : {}),
      ...(profile && profile.subjects.length > 0
        ? { subjects: profile.subjects }
        : {}),
    };
  });

  const totalRegisteredUsers = authUsersMap.size;

  const memberByUid = new Map<string, MemberLite>();
  for (const m of members) if (m.uid) memberByUid.set(m.uid, m);

  const resolveUserEmailsViaAuthFallback = async (
    uids: string[],
    targetMap: Record<string, string>,
    warningContext: string
  ): Promise<void> => {
    const identifiers = uids.map((uid) => ({ uid }));
    const chunks: { uid: string }[][] = [];
    for (let i = 0; i < identifiers.length; i += 100) {
      chunks.push(identifiers.slice(i, i + 100));
    }

    await Promise.all(
      chunks.map(async (chunk, chunkIdx) => {
        try {
          const result = await admin.auth().getUsers(chunk);
          result.users.forEach((u) => {
            if (u.email) {
              targetMap[u.uid] = u.email;
            }
          });
        } catch (error) {
          partial = true;
          console.warn(
            `[getAdminAnalytics] Failed to resolve user emails via auth fallback for ${warningContext}`,
            {
              ...logContext,
              orgId,
              chunkSize: chunk.length,
              chunkStart: chunkIdx * 100,
              totalIdentifiers: identifiers.length,
              totalUids: uids.length,
              error: error instanceof Error ? error.message : String(error),
            }
          );
        }
      })
    );
  };

  const usersByType: Record<string, { count: number; emails: string[] }> = {};
  for (const [widgetType, uidSet] of Object.entries(widgetToUserUids)) {
    usersByType[widgetType] = {
      count: uidSet.size,
      emails: Array.from(uidSet)
        .map((uid) => memberByUid.get(uid)?.email ?? `Unknown (${uid})`)
        .sort()
        .slice(0, 20),
    };
  }

  let totalAiCalls = 0;
  const callsPerUser: Record<string, number> = {};
  const dailyCallCounts: Record<string, number> = {};
  const aiCallsByFeature: Record<string, number> = {};

  const GEMINI_SPECIFIC_FEATURES = [
    'smart-poll',
    'embed-mini-app',
    'video-activity-audio-transcription',
    'quiz',
    'ocr',
    'blooms-ai',
    'flashcards-ai',
    'video-activity-recommend',
    'dashboard-layout',
    'instructional-routine',
    'widget-builder',
    'widget-explainer',
    'translation',
    'paper-handwritten-responses',
    'video-activity-ai',
    'guided-learning-ai',
    'mini-app-ai',
    'drawing-ai',
    'webcam-ai',
    'plc-meeting-ai-notes',
    'plc-goal-coach',
    'quiz-document-ai-reader',
    'web-tour-writing',
    'help-center-ai',
    'universal-import',
  ];

  const DERIVED_AI_FEATURES = ['ocr-read-aloud'];
  const OCR_READ_ALOUD = DERIVED_AI_FEATURES[0];

  const AI_SUB_LIMIT_COUNTERS = [
    'plc-meeting-transcribe',
    'plc-meeting-regenerate',
    'plc-goal-coach-checks',
    'video-import-ai',
    'import-ai-flashcards',
    'import-ai-activity-wall',
    'import-ai-board',
  ];

  const NON_AI_USAGE_COUNTERS = ['tts', 'speak-voices'];

  const FEATURES_WITHOUT_OVERALL_DOC = [
    'paper-handwritten-responses',
    'translation',
  ];

  const limitTracker = await optional('ai limits', async () => {
    const [limits, adminUids] = await Promise.all([
      readAiLimits(db, GEMINI_SPECIFIC_FEATURES),
      readAdminUids(
        db,
        [...memberByUid].map(([uid, m]) => [uid, m.email] as const)
      ),
    ]);
    return new AiLimitTracker(limits, adminUids, now);
  });
  const recentAiFrom = new Date(now - thirtyDaysMs).toISOString().slice(0, 10);
  const recentAiByFeature: Record<string, number> = {};

  const aiUsageStream = db
    .collection('ai_usage')
    .select('count', 'backCount', 'readAloudCount')
    .stream() as unknown as AsyncIterable<admin.firestore.QueryDocumentSnapshot>;

  for await (const usageDoc of aiUsageStream) {
    if (!usageDoc.exists) continue;
    const idParts = usageDoc.id.split('_');
    if (idParts.length < 2) continue;

    const datePart = idParts[idParts.length - 1];
    const secondToLast = idParts[idParts.length - 2];
    if (AI_SUB_LIMIT_COUNTERS.includes(secondToLast)) continue;
    if (NON_AI_USAGE_COUNTERS.includes(secondToLast)) continue;
    const isSpecificFeature = GEMINI_SPECIFIC_FEATURES.includes(secondToLast);

    const uidParts = idParts.slice(0, isSpecificFeature ? -2 : -1);
    const uid = uidParts.join('_');

    if (!uid || !datePart) continue;

    if (!memberUids.has(uid)) continue;

    const usageData = usageDoc.data();
    const count = typeof usageData.count === 'number' ? usageData.count : 0;

    limitTracker?.add(
      isSpecificFeature ? secondToLast : null,
      uid,
      datePart,
      count
    );

    let featureCalls = 0;
    if (isSpecificFeature) {
      const backCount =
        typeof usageData.backCount === 'number' ? usageData.backCount : 0;
      featureCalls = count + backCount;
      const readAloud =
        secondToLast === 'ocr' && typeof usageData.readAloudCount === 'number'
          ? Math.min(usageData.readAloudCount, featureCalls)
          : 0;
      if (readAloud > 0)
        aiCallsByFeature[OCR_READ_ALOUD] =
          (aiCallsByFeature[OCR_READ_ALOUD] ?? 0) + readAloud;
      aiCallsByFeature[secondToLast] =
        (aiCallsByFeature[secondToLast] ?? 0) + featureCalls - readAloud;
      if (datePart > recentAiFrom) {
        if (readAloud > 0)
          recentAiByFeature[OCR_READ_ALOUD] =
            (recentAiByFeature[OCR_READ_ALOUD] ?? 0) + readAloud;
        recentAiByFeature[secondToLast] =
          (recentAiByFeature[secondToLast] ?? 0) + featureCalls - readAloud;
      }
    }

    const totalCalls = !isSpecificFeature
      ? count
      : FEATURES_WITHOUT_OVERALL_DOC.includes(secondToLast)
        ? featureCalls
        : 0;
    if (totalCalls > 0) {
      totalAiCalls += totalCalls;
      callsPerUser[uid] = (callsPerUser[uid] ?? 0) + totalCalls;
      dailyCallCounts[datePart] = (dailyCallCounts[datePart] ?? 0) + totalCalls;
      if (estimateOwed) {
        datedEvents.push([uid, parseTimeMs(`${datePart}T17:00:00Z`)]);
      }
    }
  }

  const uniqueDays = Object.keys(dailyCallCounts).length || 1;
  const avgDailyCalls = Math.round(totalAiCalls / uniqueDays);
  const activeAiUsers = Object.keys(callsPerUser).length || 1;
  const avgDailyCallsPerUser =
    Math.round((avgDailyCalls / activeAiUsers) * 10) / 10;
  const topUserCalls = Object.entries(callsPerUser)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 25);
  const topUserUids = topUserCalls.map(([uid]) => uid);
  const topUserEmails: Record<string, string> = {};
  for (const uid of topUserUids) {
    const email = memberByUid.get(uid)?.email;
    if (email) topUserEmails[uid] = email;
  }
  const unresolvedTopUserUids = topUserUids.filter(
    (uid) => !topUserEmails[uid]
  );
  if (unresolvedTopUserUids.length > 0) {
    await resolveUserEmailsViaAuthFallback(
      unresolvedTopUserUids,
      topUserEmails,
      'AI top users'
    );
  }

  const topUsers = topUserCalls.map(([uid, count]) => ({
    uid,
    count,
    email: topUserEmails[uid] ?? `Unknown (${uid})`,
  }));

  let students: ActiveStudentCounts | undefined;
  let studentSignIns: [string, number][] | undefined;
  try {
    const studentSnap = await db
      .collection('student_sections')
      .where('orgId', '==', orgId)
      .select('updatedAt')
      .get();
    studentSignIns = studentSnap.docs.map((d) => {
      const at: unknown = d.get('updatedAt');
      return [d.id, typeof at === 'number' ? at : 0];
    });
    students = countActiveStudents(
      studentSignIns.map(([, ms]) => ms),
      now
    );
  } catch (err) {
    console.warn('[getAdminAnalytics] student sign-in read failed', {
      ...logContext,
      orgId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  let history: AnalyticsHistory | undefined;
  let staffDays: DayActivityDoc[] = [];
  if (historyOptions.record) {
    try {
      ({ history, days: staffDays } = await recordAndBuildHistory({
        orgId,
        now,
        dailyActiveUids: members
          .filter((m) => m.uid && now - lastActiveFor(m) <= oneDayMs)
          .map((m) => m.uid as string),
        memberUids,
        authUsersMap,
        datedEvents,
        saveDay: historyOptions.saveDay,
        estimateMarkerRef: estimateOwed ? estimateMarkerRef : null,
      }));
    } catch (err) {
      console.error('[getAdminAnalytics] history failed', {
        ...logContext,
        orgId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    if (history && studentSignIns && studentSignIns.length > 0) {
      try {
        history.studentDays = await recordAndBuildStudentHistory({
          orgId,
          now,
          signIns: studentSignIns,
          saveDay: historyOptions.saveDay,
          estimate: historyOptions.saveDay && historyOptions.estimate,
        });
      } catch (err) {
        console.error('[getAdminAnalytics] student history failed', {
          ...logContext,
          orgId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const widgetDay = measuredDateKey(now);
  const readWidgetDayOrNull = (date: string) =>
    historyOptions.record
      ? readWidgetDay(orgId, date).catch((err: unknown) => {
          console.warn('[getAdminAnalytics] widget day read failed', {
            ...logContext,
            orgId,
            date,
            error: err instanceof Error ? err.message : String(err),
          });
          return null;
        })
      : Promise.resolve(null);
  const [prevWidgetDay, monthAgoWidgetDay] = await Promise.all([
    readWidgetDayOrNull(addDays(widgetDay, -1)),
    readWidgetDayOrNull(addDays(widgetDay, -30)),
  ]);
  let usage: Record<string, WidgetUsage> | undefined;
  try {
    usage = widgetUsage.build({
      now,
      day: widgetDay,
      members: memberByUid,
      prevDay: prevWidgetDay,
      monthAgo: monthAgoWidgetDay,
    });
  } catch (err) {
    console.error('[getAdminAnalytics] widget usage failed', {
      ...logContext,
      orgId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  if (usage && historyOptions.record && historyOptions.saveDay) {
    try {
      await writeWidgetDay(orgId, widgetDay, widgetDayCounts(usage));
    } catch (err) {
      console.error('[getAdminAnalytics] widget day write failed', {
        ...logContext,
        orgId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const buildingsByUid = new Map(
    [...memberByUid].map(([uid, m]) => [uid, m.buildingIds])
  );
  const lastSavedDay = historyOptions.saveDay
    ? widgetDay
    : addDays(widgetDay, -1);
  const buildingTrend =
    staffDays.length > 0
      ? buildBuildingTrend(staffDays, buildingsByUid, lastSavedDay)
      : undefined;
  const onboarding =
    staffDays.length > 0 && profiles.size > 0
      ? summarizeOnboarding(profiles, staffDays, lastSavedDay, chicagoDateKey)
      : undefined;
  const widgetTrend = historyOptions.record
    ? await optional('widget trend', async () => {
        const dates = widgetTrendDates(lastSavedDay);
        const days = await Promise.all(
          dates.map((date) => readWidgetDay(orgId, date))
        );
        return buildWidgetTrend(dates, days);
      })
    : undefined;
  const assignments = historyOptions.record
    ? await optional('assignment totals', () =>
        recordAndSummarizeAssignments({
          db,
          orgId,
          today: lastSavedDay,
          saveDay: historyOptions.saveDay,
          buildingsByUid,
        })
      )
    : undefined;

  let claude: ClaudeUsage | undefined;
  try {
    const emailByUid = new Map<string, string>();
    for (const [uid, m] of memberByUid) emailByUid.set(uid, m.email);
    claude = await readClaudeUsage(db, memberUids, emailByUid, now);
  } catch (err) {
    console.error('[getAdminAnalytics] claude usage failed', {
      ...logContext,
      orgId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return {
    users: {
      total: totalEngagement.total,
      registered: totalRegisteredUsers,
      registeredIsFallback: false,
      monthly: totalEngagement.monthly,
      weekly: totalEngagement.weekly,
      daily: totalEngagement.daily,
      withDashboards: allDashboardOwnerUids.size,
      domains: usersByDomain,
      buildings: usersByBuilding,
      domainBuilding: usersByDomainAndBuilding,
      userList,
    },
    widgets: {
      totalInstances: totalWidgetCounts,
      activeInstances: activeWidgetCounts,
      usersByType,
      ...(usage ? { usage } : {}),
      ...(widgetTrend ? { trend: widgetTrend } : {}),
    },
    dashboards: {
      total: totalDashboards,
      avgWidgetsPerDashboard:
        totalDashboards > 0
          ? Math.round((totalWidgetInstances / totalDashboards) * 10) / 10
          : 0,
    },
    api: {
      totalCalls: totalAiCalls,
      activeUsers: Object.keys(callsPerUser).length,
      topUsers,
      avgDailyCalls,
      avgDailyCallsPerUser,
      byFeature: aiCallsByFeature,
      recentByFeature: recentAiByFeature,
      ...(limitTracker ? { limitsReached: limitTracker.build() } : {}),
    },
    ...(students ? { students } : {}),
    ...(history ? { history } : {}),
    ...(claude ? { claude } : {}),
    ...(assignments ? { assignments } : {}),
    ...(onboarding ? { onboarding } : {}),
    ...(buildingTrend ? { buildingTrend } : {}),
    ...(partial ? { meta: { partial: true } } : {}),
  };
}

async function recordAndBuildHistory(input: {
  orgId: string;
  now: number;
  dailyActiveUids: string[];
  memberUids: Set<string>;
  authUsersMap: Map<
    string,
    { lastSignInMs: number; lastRefreshMs: number; creationMs: number }
  >;
  datedEvents: [string, number][];
  saveDay: boolean;
  estimateMarkerRef: admin.firestore.DocumentReference | null;
}): Promise<{ history: AnalyticsHistory; days: DayActivityDoc[] }> {
  const { orgId, now, memberUids, authUsersMap } = input;
  const today = measuredDateKey(now);
  const existing = await readActivityDays(orgId);
  const toWrite: DayActivityDoc[] = input.saveDay
    ? [
        {
          date: today,
          activeUids: [...new Set(input.dailyActiveUids)].sort(),
          estimated: false,
        },
      ]
    : [];

  const markerRef = input.estimateMarkerRef;
  if (markerRef) {
    const firstMeasured = existing
      .filter((d) => !d.estimated)
      .map((d) => d.date)
      .reduce((min, d) => (d < min ? d : min), today);
    const events = [...input.datedEvents];
    for (const [uid, info] of authUsersMap) {
      events.push([uid, info.creationMs], [uid, info.lastSignInMs]);
    }
    events.push(...(await readLibraryEvents(memberUids)));
    toWrite.push(...estimateActivityDays(events, firstMeasured));
  }

  if (toWrite.length > 0) await writeActivityDays(orgId, toWrite);
  if (markerRef) {
    await markerRef.set({
      estimatedAt: now,
      days: toWrite.length - 1,
    });
  }
  const byDate = new Map(existing.map((d) => [d.date, d]));
  for (const d of toWrite) byDate.set(d.date, d);
  const days = [...byDate.values()];

  const signupByUid = new Map<string, number>();
  for (const [uid, info] of authUsersMap) signupByUid.set(uid, info.creationMs);

  const retention = buildRetention(signupByUid, days, now);
  return {
    days,
    history: {
      days: buildActivitySeries(days),
      newUsersByMonth: buildNewUsersByMonth([...signupByUid.values()], now),
      cohorts: buildCohorts(signupByUid, days, now),
      ...(retention ? { retention } : {}),
    },
  };
}

async function recordAndBuildStudentHistory(input: {
  orgId: string;
  now: number;
  signIns: [string, number][];
  saveDay: boolean;
  estimate: boolean;
}): Promise<ActivityPoint[]> {
  const { orgId, now, signIns } = input;
  const db = admin.firestore();
  const today = measuredDateKey(now);
  const existing = await readActivityDays(orgId, 'students');
  const toWrite: DayActivityDoc[] = input.saveDay
    ? [
        {
          date: today,
          activeUids: signIns
            .filter(([, ms]) => ms > 0 && now - ms <= 24 * 60 * 60 * 1000)
            .map(([uid]) => uid)
            .sort(),
          estimated: false,
        },
      ]
    : [];

  const markerRef = db.doc(
    `organizations/${orgId}/analytics/student_history_estimate`
  );
  let estimateOwed =
    input.estimate &&
    !(await markerRef
      .get()
      .then((snap) => snap.exists === true)
      .catch(() => true));
  if (estimateOwed) {
    const firstMeasured = existing
      .filter((d) => !d.estimated)
      .map((d) => d.date)
      .reduce((min, d) => (d < min ? d : min), today);
    try {
      const opens = await readStudentOpenEvents(signIns.map(([uid]) => uid));
      toWrite.push(
        ...estimateActivityDays([...signIns, ...opens], firstMeasured)
      );
    } catch (err) {
      estimateOwed = false;
      console.error('[getAdminAnalytics] student estimate failed', {
        orgId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (toWrite.length > 0) await writeActivityDays(orgId, toWrite, 'students');
  if (estimateOwed) {
    await markerRef.set({ estimatedAt: now, days: toWrite.length - 1 });
  }
  const byDate = new Map(existing.map((d) => [d.date, d]));
  for (const d of toWrite) byDate.set(d.date, d);
  return buildActivitySeries([...byDate.values()]);
}

async function readStudentOpenEvents(
  studentUids: string[]
): Promise<[string, number][]> {
  const db = admin.firestore();
  const events: [string, number][] = [];
  const jobs = OPEN_SOURCES.flatMap((src) =>
    chunksOf(studentUids, 30).map((ids) => ({ src, ids }))
  );
  for (const batch of chunksOf(jobs, 8)) {
    await Promise.all(
      batch.map(async ({ src, ids }) => {
        const snap = await db
          .collectionGroup(src.group)
          .where(src.studentField, 'in', ids)
          .where(src.timeField, '>=', 0)
          .select(src.studentField, src.timeField)
          .get();
        for (const doc of snap.docs) {
          if (doc.ref.parent.parent?.parent.id !== src.sessions) continue;
          const uid: unknown = doc.get(src.studentField);
          if (typeof uid !== 'string') continue;
          events.push([uid, toMs(doc.get(src.timeField))]);
        }
      })
    );
  }
  return events;
}

async function readLibraryEvents(
  memberUids: Set<string>
): Promise<[string, number][]> {
  const db = admin.firestore();
  const events: [string, number][] = [];
  for (const name of ESTIMATE_LIBRARY_COLLECTIONS) {
    const stream = db
      .collectionGroup(name)
      .select('createdAt', 'updatedAt')
      .stream() as unknown as AsyncIterable<admin.firestore.QueryDocumentSnapshot>;
    for await (const doc of stream) {
      const owner = doc.ref.parent.parent;
      if (!owner || owner.parent.id !== 'users') continue;
      if (!memberUids.has(owner.id)) continue;
      const data = doc.data();
      events.push([owner.id, toMs(data.createdAt)]);
      events.push([owner.id, toMs(data.updatedAt)]);
    }
  }
  return events;
}
