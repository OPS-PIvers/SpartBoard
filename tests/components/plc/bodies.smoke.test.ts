import { describe, it, expect } from 'vitest';

import { PlcAssessmentsBody } from '@/components/plc/bodies/PlcAssessmentsBody';
import { NotesBody } from '@/components/plc/bodies/NotesBody';
import { PlcSharedBoardsBody } from '@/components/plc/bodies/PlcSharedBoardsBody';
import { MembersBody } from '@/components/plc/bodies/MembersBody';

describe('plc bodies — module shape', () => {
  it('the unified Assessments host body (Wave-4) is a function component', () => {
    expect(typeof PlcAssessmentsBody).toBe('function');
  });

  it('the bodies the dashboard now mounts directly are exported (no shim layer)', () => {
    expect(typeof NotesBody).toBe('function');
    expect(typeof PlcSharedBoardsBody).toBe('function');
    expect(typeof MembersBody).toBe('function');
  });
});
