const ACCOUNT_LIBRARY_COLLECTIONS = new Set([
  'projects',
  'quizzes',
  'video_activities',
  'guided_learning',
  'flashcard_sets',
  'writing_assignments',
  'writing_assignment_records',
  'miniapps',
]);

const LIBRARY_ROW_WORDS: Record<string, string[]> = {
  projects: ['steps', 'Updated', 'Set up groups'],
  writing: ['Ungraded', 'points', 'Updated', 'Assign'],
  'video-activity': ['Updated', 'Assign'],
  'guided-learning': ['steps', 'Updated', 'Structured', 'Play', 'Assign'],
  miniApp: ['Assign'],
};

export function accountLibraryText(
  docs: Record<string, Record<string, unknown>> | undefined,
  type = ''
): string {
  const words = new Set<string>();
  for (const [path, data] of Object.entries(docs ?? {})) {
    const [root, , collection] = path.split('/');
    if (root !== 'users' || !ACCOUNT_LIBRARY_COLLECTIONS.has(collection))
      continue;
    if (typeof data.title === 'string') words.add(data.title);
  }
  if (words.size && Object.hasOwn(LIBRARY_ROW_WORDS, type))
    for (const w of LIBRARY_ROW_WORDS[type]) words.add(w);
  return [...words].join(' ');
}

const ROSTER_LIST_WORDS: Record<string, string[]> = {
  classes: ['Active', 'Students', 'Switch To'],
};

export const rosterListText = (type: string): string =>
  (Object.hasOwn(ROSTER_LIST_WORDS, type) ? ROSTER_LIST_WORDS[type] : []).join(
    ' '
  );
