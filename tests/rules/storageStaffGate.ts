// The Storage emulator cannot resolve the staff member lookup, so a `testStaff` token flag stands in for it in userFileUpload.
// The real check is pinned by source in userStorageFiles.test.ts.
const STAFF_GATE = 'liveToken() && ownDistrictStaff())';

export function storageRulesWithTestStaff(rules: string): string {
  if (rules.split(STAFF_GATE).length !== 2)
    throw new Error('Expected one staff gate in userFileUpload.');
  return rules.replace(
    STAFF_GATE,
    "liveToken() && request.auth.token.get('testStaff', false) == true)"
  );
}
