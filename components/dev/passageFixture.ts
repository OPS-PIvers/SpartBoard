import type { QuizPassage, QuizQuestion, QuizStimulus } from '@/types';
import { flattenPassage } from '@/utils/quizPassage';

const marshPicture = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#e0f2fe"/><rect y="220" width="640" height="140" fill="#7dd3fc"/><path d="M180 250 q140 -150 290 0 z" fill="#92400e"/><path d="M210 235 l60 -30 M260 215 l90 -20 M330 235 l80 -30" stroke="#451a03" stroke-width="10" fill="none"/><ellipse cx="90" cy="300" rx="45" ry="20" fill="#78350f"/><path d="M40 220 v-90 M60 220 v-70 M575 220 v-100 M600 220 v-60" stroke="#166534" stroke-width="8"/><text x="24" y="44" font-family="sans-serif" font-size="26" fill="#1e293b">A beaver lodge in winter</text></svg>'
)}`;

const paragraph = (id: string, text: string) => ({
  id,
  kind: 'paragraph' as const,
  text,
});

export const beaverPassage: QuizPassage = {
  title: 'The Builders of Cold Creek',
  byline: 'by a fourth grade science team',
  numbered: true,
  blocks: [
    paragraph(
      'p1',
      'Every October, the water in Cold Creek turns the color of weak tea. Leaves drift past the rocks. If you sit very still on the bank near sunset, you may see a flat tail slap the surface and vanish.'
    ),
    paragraph(
      'p2',
      'That tail belongs to a beaver. A beaver is about as heavy as a second grader, and it has four orange front teeth that never stop growing. Chewing on wood keeps those teeth short and sharp.'
    ),
    { id: 'h1', kind: 'heading', text: 'A Wall Across the Water' },
    paragraph(
      'p3',
      'Beavers do not look for a deep pond. They **make** one. First, a family drags sticks into the narrowest part of the creek and pushes the thick ends into the mud.'
    ),
    paragraph(
      'p4',
      'Next, they pile on stones, grass, and more branches. Then they pack mud into the gaps with their front paws. Night after night, the wall grows taller, and the water behind it spreads into the meadow.'
    ),
    paragraph(
      'p5',
      'A dam is never really finished. When a beaver hears water trickling through a crack, it swims over to patch the leak.'
    ),
    {
      id: 'img',
      kind: 'image',
      url: marshPicture,
      alt: 'A dome of sticks and mud surrounded by pond water',
    },
    { id: 'h2', kind: 'heading', text: 'Home Before the Ice' },
    paragraph(
      'p6',
      'In the middle of the new pond, the family builds a lodge. It looks like a messy heap of sticks, but inside there is a dry room above the water. The only doors are underneath, where a hungry coyote cannot follow.'
    ),
    paragraph(
      'p7',
      'Before the pond freezes, the beavers stack fresh branches at the bottom near their door. All winter, they swim under the ice to fetch a snack of bark. The cold water works like a refrigerator.'
    ),
    paragraph(
      'p8',
      'The pond helps more than the beavers. Frogs lay eggs in the _shallow_ edges. Ducks rest among the reeds. Even in a dry summer, the trapped water soaks into the ground and keeps nearby plants green.'
    ),
    paragraph(
      'p9',
      'Some farmers once thought of beavers only as pests, because a flooded field cannot be planted. Today many people look for ways to share the land, such as placing a pipe through a dam so the water cannot rise too high.'
    ),
    paragraph(
      'p10',
      'So the next time you pass a tangle of sticks across a stream, look closely. It might be the front wall of a whole neighborhood.'
    ),
  ],
};

export const beaverStimulus: QuizStimulus = {
  id: 'stim-beaver',
  type: 'text',
  url: '',
  label: 'The Builders of Cold Creek',
  text: flattenPassage(beaverPassage),
  passage: beaverPassage,
};

export const beaverQuestions: QuizQuestion[] = [
  {
    id: 'q-beaver-1',
    type: 'MC',
    text: 'Read paragraphs 3 to 4. What do the beavers do right after they push sticks into the mud?',
    correctAnswer: 'They pile on stones, grass, and branches.',
    incorrectAnswers: [
      'They build a lodge in the middle of the pond.',
      'They store bark for the winter.',
      'They look for a deeper pond.',
    ],
    timeLimit: 0,
    stimulusIds: [beaverStimulus.id],
    passageRef: { stimulusId: beaverStimulus.id, from: 3, to: 4 },
  },
  {
    id: 'q-beaver-2',
    type: 'free-response',
    text: 'How does the pond help other living things? Use a detail from the passage.',
    correctAnswer: '',
    incorrectAnswers: [],
    timeLimit: 0,
    stimulusIds: [beaverStimulus.id],
    passageRef: { stimulusId: beaverStimulus.id, from: 8, to: 8 },
  },
];
