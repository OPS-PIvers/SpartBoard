/**
 * Organization migration script (Phase 1 of the Organization wiring plan).
 *
 * Creates the /organizations/{orgId} hierarchy and seeds it with:
 *   - the org doc (name, shortCode, plan, aiEnabled, …)
 *   - buildings, domains, system roles, studentPageConfig/default
 *   - members for every current /admins/* email (roleId: domain_admin)
 *
 * All writes use `{ merge: true }`. On a re-run, existing docs keep their user
 * counts, dates, domain status and student page settings. Seed values, building
 * admins, the building count and system roles are written every time, except the
 * permissions of a system role saved in the app (`permsEdited`).
 *
 * Usage:
 *   node scripts/setup-organization.js [--dry-run] [--seed <path>]
 *
 * Seed config is loaded from scripts/org-seed.json by default (gitignored).
 * Copy scripts/org-seed.example.json → scripts/org-seed.json and edit before
 * running for real.
 *
 * Credentials resolution (checked in order):
 *   1. FIREBASE_SERVICE_ACCOUNT env var (JSON) — used by CI
 *   2. scripts/service-account-key.json — used by local dev
 *   3. GOOGLE_APPLICATION_CREDENTIALS → Application Default Credentials
 *      (e.g. `gcloud auth application-default login` or a keyfile)
 */

import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const ALL_CAPS = [
  'viewBoards',
  'editBoards',
  'shareBoards',
  'saveTemplate',
  'accessAdmin',
  'manageUsers',
  'manageRoles',
  'manageBuildings',
  'configureWidgets',
  'manageBackgrounds',
  'postAnnouncements',
  'manageHelpResources',
  'editOrg',
  'manageDomains',
  'editStudentPage',
  'manageOrgs',
  'toggleAI',
  'viewPlatform',
  'joinSession',
  'viewAssignments',
];

const allWith = (value) => Object.fromEntries(ALL_CAPS.map((c) => [c, value]));

const SYSTEM_ROLES = [
  {
    id: 'super_admin',
    name: 'Super admin',
    blurb: 'SpartBoard staff. Full access across every organization.',
    color: 'rose',
    system: true,
    perms: allWith('full'),
  },
  {
    id: 'domain_admin',
    name: 'Domain admin',
    blurb: 'District IT. Full access within this organization.',
    color: 'indigo',
    system: true,
    perms: {
      ...allWith('full'),
      manageOrgs: 'none',
      toggleAI: 'none',
      viewPlatform: 'none',
    },
  },
  {
    id: 'building_admin',
    name: 'Building admin',
    blurb: 'Principals and site leads. Scoped to their building(s).',
    color: 'violet',
    system: true,
    perms: {
      ...allWith('none'),
      viewBoards: 'full',
      editBoards: 'full',
      shareBoards: 'full',
      saveTemplate: 'full',
      accessAdmin: 'full',
      manageUsers: 'building',
      configureWidgets: 'building',
      manageBackgrounds: 'building',
      postAnnouncements: 'building',
    },
  },
  {
    id: 'teacher',
    name: 'Teacher',
    blurb: 'Classroom teachers. Can build and share boards.',
    color: 'emerald',
    system: true,
    perms: {
      ...allWith('none'),
      viewBoards: 'full',
      editBoards: 'full',
      shareBoards: 'full',
      saveTemplate: 'full',
    },
  },
  {
    id: 'student',
    name: 'Student',
    blurb: 'Students. Can join sessions and view assignments.',
    color: 'sky',
    system: true,
    perms: {
      ...allWith('none'),
      joinSession: 'full',
      viewAssignments: 'full',
    },
  },
];

function parseArgs(argv) {
  const args = { dryRun: false, seedPath: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run' || a === '-n') args.dryRun = true;
    else if (a === '--seed') args.seedPath = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

function loadCredentials() {
  const envJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (envJson) {
    try {
      return {
        source: 'FIREBASE_SERVICE_ACCOUNT env',
        creds: JSON.parse(envJson),
        useApplicationDefault: false,
      };
    } catch (e) {
      throw new Error(
        `Failed to parse FIREBASE_SERVICE_ACCOUNT env var as JSON: ${e.message}`,
        { cause: e }
      );
    }
  }
  const path = join(__dirname, 'service-account-key.json');
  try {
    return {
      source: 'scripts/service-account-key.json',
      creds: JSON.parse(readFileSync(path, 'utf8')),
      useApplicationDefault: false,
    };
  } catch {
    // Fall through to ADC.
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return {
      source: `GOOGLE_APPLICATION_CREDENTIALS=${process.env.GOOGLE_APPLICATION_CREDENTIALS}`,
      creds: null,
      useApplicationDefault: true,
    };
  }
  throw new Error(
    'Firebase Admin credentials not found. Options:\n' +
      '  1. Set FIREBASE_SERVICE_ACCOUNT env var (JSON)\n' +
      '  2. Save a service account key at scripts/service-account-key.json\n' +
      '  3. Set GOOGLE_APPLICATION_CREDENTIALS to a credentials file (user or service account)'
  );
}

function loadSeed(customPath) {
  const path = customPath ? customPath : join(__dirname, 'org-seed.json');
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error(
      `Org seed config not found at ${path}. Copy scripts/org-seed.example.json ` +
        'to scripts/org-seed.json (or pass --seed <path>) and edit before running.'
    );
  }
}

class Writer {
  constructor(db, { dryRun }) {
    this.db = db;
    this.dryRun = dryRun;
    this.queued = [];
  }

  set(refPath, data, onCreate = {}, onExisting = () => data) {
    this.queued.push({ path: refPath, data, onCreate, onExisting });
  }

  async resolve() {
    const resolved = await Promise.all(
      this.queued.map(async ({ path, data, onCreate, onExisting }) => {
        const snap = await this.db.doc(path).get();
        return {
          path,
          data: snap.exists
            ? onExisting(snap.data())
            : { ...onCreate, ...data },
        };
      })
    );
    this.queued = resolved;
  }

  async flush() {
    await this.resolve();
    if (this.dryRun) {
      console.log(`\n[dry-run] Would write ${this.queued.length} documents:`);
      for (const q of this.queued) {
        console.log(`  - ${q.path}`);
      }
      return;
    }
    console.log(`\n✏️  Writing ${this.queued.length} documents…`);
    for (let i = 0; i < this.queued.length; i += 400) {
      const batch = this.db.batch();
      for (const { path, data } of this.queued.slice(i, i + 400)) {
        batch.set(this.db.doc(path), data, { merge: true });
      }
      await batch.commit();
    }
    console.log(`✅ Wrote ${this.queued.length} documents.`);
  }
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node scripts/setup-organization.js [--dry-run] [--seed <path>]'
    );
    process.exit(0);
  }

  const { source, creds, useApplicationDefault } = loadCredentials();
  console.log(`✅ Using credentials from ${source}`);

  const seed = loadSeed(args.seedPath);
  if (!seed.orgId || !seed.org) {
    throw new Error('Seed config must include "orgId" and "org" fields.');
  }
  const orgId = seed.orgId;
  console.log(`🏢 Migrating organization: ${orgId}`);

  initializeApp({
    credential: useApplicationDefault ? applicationDefault() : cert(creds),
    ...(useApplicationDefault && process.env.FIREBASE_PROJECT_ID
      ? { projectId: process.env.FIREBASE_PROJECT_ID }
      : {}),
  });
  const db = getFirestore();
  const writer = new Writer(db, { dryRun: args.dryRun });

  const nowIso = new Date().toISOString();
  const buildings = seed.buildings ?? [];
  const given = (source, keys) =>
    Object.fromEntries(
      keys.filter((k) => source[k] != null).map((k) => [k, source[k]])
    );
  writer.set(
    `organizations/${orgId}`,
    {
      id: orgId,
      name: seed.org.name,
      buildings: buildings.length,
      ...given(seed.org, [
        'shortCode',
        'shortName',
        'state',
        'plan',
        'status',
        'seedColor',
      ]),
      ...(seed.org.aiEnabled == null
        ? {}
        : { aiEnabled: Boolean(seed.org.aiEnabled) }),
      ...(seed.org.primaryAdminEmail == null
        ? {}
        : { primaryAdminEmail: seed.org.primaryAdminEmail.toLowerCase() }),
      ...(seed.org.supportUrl ? { supportUrl: seed.org.supportUrl } : {}),
    },
    {
      shortName: seed.org.name,
      state: '',
      plan: 'basic',
      aiEnabled: false,
      primaryAdminEmail: seed.org.primaryAdminEmail?.toLowerCase() ?? '',
      status: 'active',
      seedColor: 'bg-indigo-600',
      createdAt: nowIso,
      users: 0,
    }
  );

  for (const b of buildings) {
    if (!b.id) throw new Error('Every building must have an "id".');
    writer.set(
      `organizations/${orgId}/buildings/${b.id}`,
      {
        id: b.id,
        orgId,
        name: b.name,
        ...given(b, ['type', 'address', 'grades']),
        adminEmails: (b.adminEmails ?? []).map((e) => e.toLowerCase()),
      },
      { type: 'other', address: '', grades: '', users: 0 }
    );
  }

  const domains = seed.domains ?? [];
  for (const d of domains) {
    if (!d.id) throw new Error('Every domain must have an "id".');
    writer.set(
      `organizations/${orgId}/domains/${d.id}`,
      {
        id: d.id,
        orgId,
        domain: d.domain,
        ...given(d, ['authMethod', 'role']),
      },
      {
        authMethod: 'google',
        status: d.status ?? 'pending',
        role: 'staff',
        addedAt: nowIso,
        users: 0,
      }
    );
  }

  for (const role of SYSTEM_ROLES) {
    const { perms: _perms, ...withoutPerms } = role;
    writer.set(
      `organizations/${orgId}/roles/${role.id}`,
      role,
      {},
      (existing) => (existing.permsEdited ? withoutPerms : role)
    );
  }

  const studentPage = seed.studentPage ?? {};
  writer.set(
    `organizations/${orgId}/studentPageConfig/default`,
    {
      orgId,
    },
    {
      showAnnouncements: studentPage.showAnnouncements ?? true,
      showTeacherDirectory: studentPage.showTeacherDirectory ?? true,
      showLunchMenu: studentPage.showLunchMenu ?? false,
      accentColor: studentPage.accentColor ?? '#2d3f89',
      heroText:
        studentPage.heroText ??
        `Welcome, ${seed.org.shortName ?? seed.org.name ?? ''}!`.trim(),
    }
  );

  console.log('👥 Scanning /admins/* for domain admins…');
  const adminsSnap = await db.collection('admins').get();
  const adminEmails = adminsSnap.docs.map((d) => d.id.toLowerCase());
  console.log(`   Found ${adminEmails.length} admin email(s).`);

  const allMemberEmails = new Set(adminEmails);
  let skippedExisting = 0;
  for (const email of allMemberEmails) {
    const existing = await db
      .doc(`organizations/${orgId}/members/${email}`)
      .get();
    if (existing.exists) {
      skippedExisting++;
      continue;
    }
    const roleId = 'domain_admin';
    writer.set(`organizations/${orgId}/members/${email}`, {
      email,
      orgId,
      roleId,
      buildingIds: [],
      status: 'active',
      addedBySource: 'migration:setup-organization',
      invitedAt: nowIso,
    });
  }

  console.log(`   Skipped ${skippedExisting} existing member doc(s).`);

  await writer.flush();

  if (args.dryRun) {
    console.log('\nℹ️  Dry run only — no writes were committed.');
  } else {
    console.log('\n✨ Organization setup complete!');
    console.log(`   Org: /organizations/${orgId}`);
    console.log(`   Buildings: ${buildings.length}`);
    console.log(`   Domains: ${domains.length}`);
    console.log(`   System roles: ${SYSTEM_ROLES.length}`);
    console.log(`   Members: ${allMemberEmails.size}`);
  }

  process.exit(0);
}

run().catch((err) => {
  console.error('\n❌ setup-organization failed:', err.message ?? err);
  if (err.stack) console.error(err.stack);
  process.exit(1);
});
