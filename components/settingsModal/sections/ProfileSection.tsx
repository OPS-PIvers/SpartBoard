/**
 * ProfileSection — who the teacher is: building(s), grades taught, content
 * areas taught. Grades default from the buildings and drive grade-gated
 * widgets plus the standards picker; subjects only filter standards/targets.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, GraduationCap, Library, UserCircle } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useSubjects } from '@/hooks/useSubjects';
import { ALL_GRADES } from '@/utils/gradeMatch';
import { SettingsSectionHeader } from '@/components/settingsModal/SettingsSectionHeader';
import { tourAttr } from '@/config/tourAnchors';

import { TextLinkButton } from '@/components/common/TextLinkButton';
const chipClass = (selected: boolean) =>
  `min-w-10 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${
    selected
      ? 'bg-brand-blue-primary border-brand-blue-primary text-white'
      : 'bg-white border-slate-200 text-slate-600 hover:border-brand-blue-light'
  }`;

const GroupHeading: React.FC<{
  icon: React.ReactNode;
  title: string;
  action?: React.ReactNode;
}> = ({ icon, title, action }) => (
  <div className="flex items-start gap-2.5">
    <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 shrink-0">
      {icon}
    </div>
    <div className="flex-1 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-slate-700">{title}</h3>
        {action}
      </div>
    </div>
  </div>
);

export const ProfileSection: React.FC = () => {
  const { t } = useTranslation();
  const {
    selectedBuildings,
    setSelectedBuildings,
    gradesTaught,
    effectiveGrades,
    subjectsTaught,
    updateTeachingProfile,
  } = useAuth();
  const buildings = useAdminBuildings();
  const { active: subjects } = useSubjects();

  const toggleBuilding = (id: string) => {
    const next = selectedBuildings.includes(id)
      ? selectedBuildings.filter((b) => b !== id)
      : [...selectedBuildings, id];
    void setSelectedBuildings(next);
  };

  const toggleGrade = (grade: string) => {
    const next = effectiveGrades.includes(grade)
      ? effectiveGrades.filter((g) => g !== grade)
      : [...effectiveGrades, grade];
    void updateTeachingProfile({ gradesTaught: next });
  };

  const toggleSubject = (id: string) => {
    const next = subjectsTaught.includes(id)
      ? subjectsTaught.filter((s) => s !== id)
      : [...subjectsTaught, id];
    void updateTeachingProfile({ subjectsTaught: next });
  };

  return (
    <div className="p-5 space-y-6">
      <SettingsSectionHeader
        icon={<UserCircle className="w-4 h-4" />}
        title={t('settings.profile.title', { defaultValue: 'Profile' })}
        scopeLabel={t('settings.scopeAllBoards', {
          defaultValue: 'All boards',
        })}
      />

      <section className="space-y-3">
        <GroupHeading
          icon={<Building2 className="w-4 h-4" />}
          title={t('sidebar.settings.myBuildings', {
            defaultValue: 'My Building(s)',
          })}
        />
        <div {...tourAttr('profile.buildings')} className="flex flex-col gap-2">
          {buildings.map((building) => {
            const isSelected = selectedBuildings.includes(building.id);
            return (
              <button // no-tour-anchor: option inside profile.buildings
                key={building.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleBuilding(building.id)}
                className={`flex items-center justify-between px-4 py-3 rounded-xl border-2 transition-all text-left ${
                  isSelected
                    ? 'bg-brand-blue-primary border-brand-blue-primary text-white shadow-md shadow-brand-blue-primary/15'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-brand-blue-light hover:shadow-xs'
                }`}
              >
                <span className="text-xs font-bold tracking-tight">
                  {building.name}
                </span>
                <span
                  className={`text-xxs font-black px-2.5 py-1 rounded-full uppercase tracking-widest ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {building.gradeLabel}
                </span>
              </button>
            );
          })}
        </div>
        {selectedBuildings.length === 0 && (
          <p className="text-xxs text-slate-500 px-1 italic">
            {t('sidebar.settings.noBuildingSelected', {
              defaultValue: 'Showing content for all buildings.',
            })}
          </p>
        )}
      </section>

      <section className="space-y-3">
        <GroupHeading
          icon={<GraduationCap className="w-4 h-4" />}
          title={t('settings.profile.gradesTaught', {
            defaultValue: 'Grades taught',
          })}
          action={
            gradesTaught !== null && (
              <TextLinkButton
                onClick={() =>
                  void updateTeachingProfile({ gradesTaught: null })
                }
                anchor={tourAttr('profile.reset-grades')}
                tone="brand"
                size="xxs"
                underline
                className="whitespace-nowrap"
              >
                {t('settings.profile.resetGrades', {
                  defaultValue: 'Reset to building default',
                })}
              </TextLinkButton>
            )
          }
        />
        <div
          {...tourAttr('profile.grades')}
          role="group"
          aria-label={t('settings.profile.gradesTaught', {
            defaultValue: 'Grades taught',
          })}
          className="flex flex-wrap gap-1.5"
        >
          {ALL_GRADES.map((grade) => {
            const selected = effectiveGrades.includes(grade);
            return (
              <button // no-tour-anchor: option inside profile.grades
                key={grade}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleGrade(grade)}
                className={chipClass(selected)}
              >
                {grade}
              </button>
            );
          })}
        </div>
        {effectiveGrades.length === 0 && (
          <p className="text-xxs text-slate-500 px-1 italic">
            {t('settings.profile.noGrades', {
              defaultValue: 'Showing all grades.',
            })}
          </p>
        )}
      </section>

      <section className="space-y-3">
        <GroupHeading
          icon={<Library className="w-4 h-4" />}
          title={t('settings.profile.subjectsTaught', {
            defaultValue: 'Content areas taught (optional)',
          })}
        />
        <div
          {...tourAttr('profile.subjects')}
          role="group"
          aria-label={t('settings.profile.subjectsTaught', {
            defaultValue: 'Content areas taught (optional)',
          })}
          className="flex flex-wrap gap-1.5"
        >
          {subjects.map((subject) => {
            const selected = subjectsTaught.includes(subject.id);
            return (
              <button // no-tour-anchor: option inside profile.subjects
                key={subject.id}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleSubject(subject.id)}
                className={chipClass(selected)}
              >
                {subject.label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
