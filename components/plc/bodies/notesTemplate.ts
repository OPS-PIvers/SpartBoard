export function buildMeetingNoteTemplate(labels: {
  agenda: string;
  discussionNotes: string;
}): string {
  return [
    `## ${labels.agenda}`,
    '- ',
    '',
    `## ${labels.discussionNotes}`,
    '- ',
    '',
  ].join('\n');
}
