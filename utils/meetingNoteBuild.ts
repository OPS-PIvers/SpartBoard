import type { Plc, PlcNoteBlock, TeamTypeDefaults } from '@/types';
import { getPlcGroupType } from '@/types';
import { BUILT_IN_TEAM_TYPE_PRESETS } from '@/config/teamTypePresets';
import { newBlockId } from '@/utils/plcNoteBlocks';
import type { ParsedMeetingNoteTemplate } from '@/utils/meetingNoteTemplate';

export type MeetingTemplateSource = 'team' | 'admin' | 'preset' | 'none';

export function resolveMeetingNoteTemplate(
  plc: Pick<Plc, 'groupType' | 'meetingNoteTemplate'>,
  adminDefaults?: TeamTypeDefaults | null
): { markdown: string | null; source: MeetingTemplateSource } {
  if (typeof plc.meetingNoteTemplate === 'string') {
    return plc.meetingNoteTemplate.trim()
      ? { markdown: plc.meetingNoteTemplate, source: 'team' }
      : { markdown: null, source: 'none' };
  }
  const groupType = getPlcGroupType(plc);
  const admin = adminDefaults?.types[groupType];
  if (admin) {
    return admin.meetingNoteTemplate
      ? { markdown: admin.meetingNoteTemplate, source: 'admin' }
      : { markdown: null, source: 'none' };
  }
  const builtIn = BUILT_IN_TEAM_TYPE_PRESETS[groupType].meetingNoteTemplate;
  return builtIn
    ? { markdown: builtIn, source: 'preset' }
    : { markdown: null, source: 'none' };
}

export interface MeetingNoteDraft {
  body: string;
  blocks: PlcNoteBlock[];
}

export function buildMeetingNoteFromTemplate(
  template: ParsedMeetingNoteTemplate,
  ctx: { uid: string; now: number; latestAssessmentId: string | null }
): MeetingNoteDraft {
  const blocks: PlcNoteBlock[] = [];
  const parts: string[] = [];
  if (template.preamble.trim()) parts.push(template.preamble.trim());
  for (const s of template.sections) {
    const heading = s.heading.replace(/\s+/g, ' ').trim();
    if (!heading) continue;
    parts.push(
      s.body.trim() ? `## ${heading}\n\n${s.body.trim()}` : `## ${heading}`
    );
    const base = {
      id: newBlockId(),
      section: heading,
      createdBy: ctx.uid,
      createdAt: ctx.now,
    };
    if (s.kind === 'data') {
      blocks.push({
        ...base,
        kind: 'data',
        assessmentId: ctx.latestAssessmentId,
      });
    } else if (s.kind === 'decision') {
      blocks.push({
        ...base,
        kind: 'decision',
        text: '',
        status: 'open',
        decidedAt: null,
        revisitAt: null,
        link: null,
      });
    }
  }
  return { body: parts.length ? `${parts.join('\n\n')}\n` : '', blocks };
}
