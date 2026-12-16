// Admin Settings > Support staff on fixture data at /support-staff-admin-dev (auth-bypass only); ?worst=1 loads a long list, ?layout=lines the class-lines layout.

import React from 'react';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { SupportStaffAdminPanel } from '@/components/admin/SupportStaff/SupportStaffAdminPanel';
import { primeStaffDirectory } from '@/hooks/useStaffDirectory';
import type {
  SupportStaffApproval,
  SupportStaffCaseloadClass,
  SupportStaffCaseloadRow,
} from '@/utils/supportStaff/contract';

const ORG = 'orono-dev-harness';
const AUTH = { orgId: ORG } as unknown as AuthContextType;
const params = new URLSearchParams(window.location.search);
const worst = params.get('worst') === '1';
const layout = params.get('layout') === 'lines' ? 'lines' : 'grid';

const STAFF = [
  ['Jordan Rivera', 'jordan.rivera'],
  ['Kim Okafor', 'kim.okafor'],
  ['Alex Thompson-Vanderberg', 'alex.thompsonvanderberg'],
  ['Sam Lee', 'sam.lee'],
  ['Maria Gutiérrez', 'maria.gutierrez'],
  ['Chris Nguyen', 'chris.nguyen'],
] as const;
const FIRST = ['Ana', 'Marcus', 'J', 'Sofía', 'Theo', 'Priya', 'Liam', 'Zoe'];
const LAST = [
  'Lee',
  'Okonkwo-Bramwell',
  'Ng',
  'Hernández',
  'Anderson',
  'Raman',
  'Schwarzenegger-Whitfield',
  'Olson',
  'Park',
  'Johnson',
  'Abara',
];
const CLASSES = [
  ['Period 1 Science 7', 'Sam Sci'],
  ['Period 2 English 7', 'Erin Wells'],
  ['Period 3 Math 7', 'Paul Ivers'],
  ['Period 4 Social Studies 7: Minnesota History and Government', 'Dana Holt'],
  ['Period 5 PE', 'Coach Berg'],
  ['Period 6 Spanish 1', 'Luis Mora'],
  ['Period 7 Art', 'Ruth Kim'],
] as const;

const email = (local: string) => `${local}@orono.k12.mn.us`;

const rows = (): SupportStaffCaseloadRow[] => {
  const staff = worst
    ? Array.from({ length: 40 }, (_, i) => email(`staff${i + 1}`))
    : STAFF.map(([, local]) => email(local));
  const out: SupportStaffCaseloadRow[] = [];
  staff.forEach((staffEmail, si) => {
    const count = worst ? 35 : [12, 4, 7, 1, 3, 0][si];
    for (let i = 0; i < count; i += 1) {
      const n = si * 7 + i;
      const classCount = (n % 6) + 1;
      const classList: SupportStaffCaseloadClass[] = Array.from(
        { length: classCount },
        (_, c) => {
          const [className, teacherName] = CLASSES[(n + c) % CLASSES.length];
          const approval: SupportStaffApproval =
            n % 9 === 2 && c === 0
              ? 'pending'
              : n % 11 === 4 && c === 1
                ? 'declined'
                : 'approved';
          return { className, teacherName, approval };
        }
      ).sort((a, b) =>
        a.className.localeCompare(b.className, undefined, { numeric: true })
      );
      const missing = n === 5;
      out.push({
        id: `${staffEmail}-${i}`,
        staffEmail,
        studentSourcedId: `stu-${n}`,
        studentName: missing
          ? null
          : `${LAST[n % LAST.length]}, ${FIRST[n % FIRST.length]}`,
        grade: missing ? null : ['06', '07', '08', 'KG'][n % 4],
        addedByEmail: email('paul.ivers'),
        addedAt: Date.now(),
        classes: classList.filter((c) => c.approval === 'approved').length,
        waiting: classList.filter((c) => c.approval === 'pending').length,
        declined: classList.filter((c) => c.approval === 'declined').length,
        classList,
      });
    }
  });
  return out;
};

primeStaffDirectory(
  ORG,
  STAFF.map(([name, local]) => ({ email: email(local), name }))
);

// Answers the list callable with fixture rows; everything else falls through.
const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (url.endsWith('/listSupportStaffCaseloadV1'))
    return Promise.resolve(
      new Response(
        JSON.stringify({
          result: {
            entries: rows(),
            notice: 'notice',
            district: true,
            nextCursor: null,
          },
        }),
        { headers: { 'Content-Type': 'application/json' } }
      )
    );
  return realFetch(input, init);
};

export const SupportStaffAdminDevHarness: React.FC = () => (
  <AuthContext.Provider value={AUTH}>
    <div className="h-dvh overflow-y-auto bg-white">
      <SupportStaffAdminPanel classLayout={layout} />
    </div>
  </AuthContext.Provider>
);
