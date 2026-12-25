import { SectionLabel } from '@/components/common/SectionLabel';

export const StatTile: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}> = ({ icon, label, value }) => (
  <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-[0_1px_2px_rgba(29,42,93,.06)]">
    <SectionLabel
      as="div"
      size="mini"
      weight="semibold"
      tracking="wide"
      block={false}
      className="flex items-center gap-2"
    >
      <span className="text-slate-400">{icon}</span>
      {label}
    </SectionLabel>
    <div className="mt-2 text-2xl font-bold text-slate-900">{value}</div>
  </div>
);
