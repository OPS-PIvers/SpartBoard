import type { KpiUser } from './analyticsData';
import { lastActiveOf } from './overviewMetrics';

const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
};

export function peopleCsv(
  users: readonly KpiUser[],
  nameOf: (id: string) => string
): string {
  const rows = users.map((u) => {
    const last = lastActiveOf(u);
    return [
      u.email,
      u.buildings.map(nameOf).join('; '),
      last > 0 ? new Date(last).toLocaleDateString() : 'Never',
      (u.grades ?? []).join('; '),
      (u.subjects ?? []).join('; '),
    ];
  });
  return [['Email', 'Building', 'Last active', 'Grades', 'Subjects'], ...rows]
    .map((row) => row.map(cell).join(','))
    .join('\n');
}
