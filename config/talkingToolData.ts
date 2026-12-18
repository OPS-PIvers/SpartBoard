import { BuildingTalkingToolContent, TalkingToolCategory } from '@/types';
import { canonicalBuildingId } from '@/config/buildings';

// Starting point an admin can add for a building; Schumann's own Student Discourse words.
export const SCHUMANN_DISCOURSE_SEED: BuildingTalkingToolContent = {
  starters: [
    {
      id: 'sd-s1',
      text: 'I think ________ because ________.',
      imageUrl: '/student-discourse/starters/think.png',
    },
    {
      id: 'sd-s2',
      text: 'I agree because ________.',
      imageUrl: '/student-discourse/starters/agree.png',
    },
    {
      id: 'sd-s3',
      text: 'Can you explain what you mean by ________?',
      imageUrl: '/student-discourse/starters/explain.png',
    },
    {
      id: 'sd-s4',
      text: 'I’m adding on to ________. I think ________.',
      imageUrl: '/student-discourse/starters/add-on.png',
    },
  ],
  signals: [
    {
      id: 'sd-g1',
      label: 'Adding on',
      imageUrl: '/student-discourse/adding-on.png',
    },
    {
      id: 'sd-g2',
      label: 'Agreeing',
      imageUrl: '/student-discourse/agreeing.png',
    },
    {
      id: 'sd-g3',
      label: 'Different idea',
      imageUrl: '/student-discourse/different-idea.png',
    },
  ],
};

/** First of the teacher's buildings that has a filled-in set, or null. */
export const resolveBuildingContent = (
  buildingContent: Record<string, BuildingTalkingToolContent> | undefined,
  selectedBuildings: readonly string[]
): BuildingTalkingToolContent | null => {
  if (!buildingContent) return null;
  const byCanonical = new Map(
    Object.entries(buildingContent).map(([k, v]) => [canonicalBuildingId(k), v])
  );
  for (const id of selectedBuildings) {
    const set = byCanonical.get(canonicalBuildingId(id));
    const starters = set?.starters ?? [];
    const signals = set?.signals ?? [];
    const categories = set?.categories ?? [];
    if (starters.length > 0 || signals.length > 0 || categories.length > 0) {
      return {
        starters,
        signals,
        ...(categories.length > 0 ? { categories } : {}),
      };
    }
  }
  return null;
};

export const DEFAULT_TALKING_TOOL_CATEGORIES: TalkingToolCategory[] = [
  {
    id: 'listen',
    label: 'Listen Closely',
    color: '#008ab6',
    icon: 'Ear',
    stems: [
      { id: 'l1', text: 'What do you mean by ________?' },
      { id: 'l2', text: 'Can you tell me more about ________?' },
      { id: 'l3', text: 'What evidence supports your idea?' },
      { id: 'l4', text: 'How does your idea relate to ________?' },
    ],
  },
  {
    id: 'share',
    label: 'Share What You Think',
    color: '#009cc3',
    icon: 'MessageCircle',
    stems: [
      { id: 's1', text: 'I think ________ because ________.' },
      { id: 's2', text: 'First, ________. Also, ________. Finally, ________.' },
      { id: 's3', text: 'I agree and I will add that ________.' },
      { id: 's4', text: 'I disagree because ________.' },
      {
        id: 's5',
        text: 'I hear you say that ________. This makes me think that ________.',
      },
      { id: 's6', text: 'I hear you say that ________. However, ________.' },
    ],
  },
  {
    id: 'support',
    label: 'Support What You Say',
    color: '#5aafd1',
    icon: 'BookOpen',
    stems: [
      { id: 'su1', text: 'In the text, ________.' },
      { id: 'su2', text: 'For example, ________.' },
      {
        id: 'su3',
        text: 'One reason is ________. Another reason is ________.',
      },
      { id: 'su4', text: 'This evidence shows ________.' },
      { id: 'su5', text: 'This evidence means ________.' },
      { id: 'su6', text: 'This evidence is important because ________.' },
    ],
  },
];
