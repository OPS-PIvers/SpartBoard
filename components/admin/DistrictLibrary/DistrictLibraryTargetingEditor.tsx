import { TextAreaField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
import React, { useContext, useState } from 'react';

import { AuthContext } from '@/context/AuthContextValue';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';
import { tourFieldAttr } from '@/config/tourAnchors';
import { canonicalBuildingId, type Building } from '@/config/buildings';
import { ALL_GRADES, gradeLabel } from '@/utils/gradeMatch';
import { parseEmails } from '@/utils/districtLibraryTargeting';
import type {
  DistrictLibraryItem,
  DistrictLibraryTargeting,
} from '@/types/districtLibrary';
import { Checkbox } from '@/components/common/Checkbox';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface Props {
  item: Pick<DistrictLibraryItem, 'id'> & DistrictLibraryTargeting;
  buildings: readonly Building[];
  onSave: (targeting: DistrictLibraryTargeting) => Promise<void>;
  onCancel: () => void;
}

const toggle = (list: string[], value: string): string[] =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export const DistrictLibraryTargetingEditor: React.FC<Props> = ({
  item,
  buildings,
  onSave,
  onCancel,
}) => {
  const auth = useContext(AuthContext);
  const ownDomain =
    auth?.orgId && auth.orgId !== OPERATOR_ORG_ID
      ? auth.user?.email?.split('@')[1]
      : undefined;
  const [everyone, setEveryone] = useState(item.everyone);
  const [picked, setPicked] = useState<string[]>(() => [
    ...new Set(item.targetBuildings.map(canonicalBuildingId)),
  ]);
  const [grades, setGrades] = useState<string[]>(item.targetGrades);
  const [emailText, setEmailText] = useState(item.targetEmails.join('\n'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { invalid } = parseEmails(emailText);

  const save = async () => {
    if (invalid.length > 0) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({
        everyone,
        targetBuildings: picked,
        targetGrades: grades,
        targetEmails: parseEmails(emailText).emails,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
      setSaving(false);
    }
  };

  const key = item.id;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <Checkbox
          checked={everyone}
          onChange={(checked) => setEveryone(checked)}
          anchor={tourFieldAttr(
            'admin.district-library.everyone',
            'admin',
            key
          )}
        />
        Every teacher in the district
      </label>
      {!everyone && (
        <>
          <fieldset>
            <SectionLabel as="legend" size="xs" tracking="wider" space="xs">
              Buildings
            </SectionLabel>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
              {buildings.map((b) => (
                <label
                  key={b.id}
                  className="flex items-center gap-2 text-sm text-slate-700"
                >
                  <Checkbox
                    checked={picked.includes(b.id)}
                    onChange={() => setPicked((prev) => toggle(prev, b.id))}
                    anchor={tourFieldAttr(
                      'admin.district-library.building',
                      'admin',
                      b.id
                    )}
                  />
                  {b.name}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <SectionLabel as="legend" size="xs" tracking="wider" space="xs">
              Grades
            </SectionLabel>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
              {ALL_GRADES.map((g) => (
                <label
                  key={g}
                  className="flex items-center gap-2 text-sm text-slate-700"
                >
                  <Checkbox
                    checked={grades.includes(g)}
                    onChange={() => setGrades((prev) => toggle(prev, g))}
                    anchor={tourFieldAttr(
                      'admin.district-library.grade',
                      'admin',
                      g
                    )}
                  />
                  {gradeLabel(g)}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Teachers who haven&apos;t picked their grades match by building.
            </p>
          </fieldset>
          <label className="block">
            <SectionLabel as="span" size="xs" tracking="wider" block={false}>
              Teachers
            </SectionLabel>
            <TextAreaField
              value={emailText}
              onChange={setEmailText}
              rows={3}
              placeholder={`name@${ownDomain ?? 'orono.k12.mn.us'}`}
              anchor={tourFieldAttr(
                'admin.district-library.teachers',
                'admin',
                key
              )}
              className="mt-1"
            />
            {invalid.length > 0 && (
              <span role="alert" className="text-xs text-red-600">
                Not an email: {invalid.join(', ')}
              </span>
            )}
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          onClick={() => void save()}
          disabled={saving || invalid.length > 0}
          {...tourFieldAttr(
            'admin.district-library.save-targeting',
            'admin',
            key
          )}
          textCase="sentence"
        >
          {saving && <Spinner size="sm" />}
          Save
        </Button>
        <Button
          type="button"
          onClick={onCancel}
          disabled={saving}
          {...tourFieldAttr(
            'admin.district-library.cancel-targeting',
            'admin',
            key
          )}
          variant="quiet"
          textCase="sentence"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
};
