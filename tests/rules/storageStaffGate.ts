const STAFF_GATE = 'liveToken() && ownDistrictStaff())';

export function storageRulesWithTestStaff(rules: string): string {
  if (rules.split(STAFF_GATE).length !== 2)
    throw new Error('Expected one staff gate in userFileUpload.');
  return rules.replace(
    STAFF_GATE,
    "liveToken() && request.auth.token.get('testStaff', false) == true)"
  );
}
