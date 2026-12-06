// Sample Activity Walls, one per layout, shared by the grader fixtures and the Playground wall views.
import type {
  LibraryFolder,
  ActivityWallComment,
  ActivityWallLayout,
  ActivityWallLibraryEntry,
  ActivityWallSubmission,
} from '@/types';
import { STRESS, range } from './stress';

const T0 = Date.UTC(2026, 8, 1, 14, 0);
const MIN = 60_000;

/** A picture served with the app, so it shows with saving off. */
export const samplePicture = (
  name: 'leaf' | 'cell' | 'mountains' | 'volcano'
): string =>
  `${typeof window === 'undefined' ? '' : window.location.origin}/playground-samples/${name}.svg`;

const NAMES = [
  'Maya R.',
  'Jonah P.',
  'Ava L.',
  'Sam K.',
  'Leo M.',
  'Priya S.',
  'Eli W.',
  'Mia T.',
  'Omar H.',
  'Grace D.',
  'Noah B.',
  'Zoë A.',
];

export const wallEntry = (
  id: string,
  title: string,
  prompt: string,
  layout: ActivityWallLayout,
  extra: Partial<ActivityWallLibraryEntry> = {}
): ActivityWallLibraryEntry => ({
  id,
  title,
  prompt,
  mode: layout === 'wordcloud' ? 'text' : 'photo',
  moderationEnabled: false,
  identificationMode: 'name',
  layout,
  showNames: true,
  allowLikes: true,
  allowComments: true,
  allowCommentResponses: true,
  allowedTypes: { photo: true, link: true, file: false, video: false },
  acceptingResponses: true,
  createdAt: T0,
  updatedAt: T0,
  ...extra,
});

type Post = Partial<ActivityWallSubmission> & { content: string };

const posts = (prefix: string, list: Post[]): ActivityWallSubmission[] =>
  list.map((p, i) => ({
    id: `${prefix}-${i}`,
    type: 'text',
    status: 'approved',
    submittedAt: T0 + i * MIN,
    participantLabel: NAMES[i % NAMES.length],
    isGuest: false,
    ...p,
  }));

export const WALL_SAMPLE_FOLDERS: LibraryFolder[] = [
  {
    id: 'awf-science',
    name: 'Science',
    parentId: null,
    order: 0,
    createdAt: T0,
    color: 'green',
  },
  {
    id: 'awf-history',
    name: 'Social studies',
    parentId: null,
    order: 1,
    createdAt: T0,
    color: 'blue',
  },
];

export interface SampleWall {
  entry: ActivityWallLibraryEntry;
  posts: ActivityWallSubmission[];
}

const photosynthesis: SampleWall = {
  entry: wallEntry(
    'wall-1',
    'Exit ticket: photosynthesis',
    'What is one thing you learned today? Add a picture if it helps.',
    'wall'
  ),
  posts: posts('p', [
    { content: 'Plants make their own food from light, water and air.' },
    {
      type: 'photo',
      title: 'Our leaf under the lamp',
      content: samplePicture('leaf'),
    },
    { content: 'Sunlight is the energy source.', pinned: true },
    { content: 'Chlorophyll is why leaves look green.' },
    {
      type: 'photo',
      title: 'Plant cell sketch',
      content: samplePicture('cell'),
    },
    { content: 'Oxygen is a by-product we breathe in.' },
    {
      type: 'link',
      content: 'https://www.britannica.com/science/photosynthesis',
      linkPreview: {
        title: 'Photosynthesis | Definition, Formula, Process',
        domain: 'www.britannica.com',
      },
    },
    { content: 'I still wonder how roots help.' },
    { content: 'Glucose gets stored as starch for later.' },
    {
      title: 'Question',
      content: 'Do plants do this at night too?',
      authorRole: 'teacher',
      participantLabel: 'Mr. Ivers',
    },
  ]),
};

const rockCycle: SampleWall = {
  entry: wallEntry(
    'wall-columns',
    'Rock cycle sort',
    'Post a rock you found and put it in the column where it formed.',
    'columns',
    {
      sections: [
        { id: 'igneous', label: 'Igneous' },
        { id: 'sedimentary', label: 'Sedimentary' },
        { id: 'metamorphic', label: 'Metamorphic' },
      ],
    }
  ),
  posts: posts('rc', [
    {
      sectionId: 'igneous',
      type: 'photo',
      title: 'Lava cools fast',
      content: samplePicture('volcano'),
    },
    { sectionId: 'igneous', title: 'Granite', content: 'Big crystals.' },
    { sectionId: 'igneous', title: 'Obsidian', content: 'Shiny black glass.' },
    {
      sectionId: 'sedimentary',
      title: 'Sandstone',
      content: 'Layers of sand pressed together.',
    },
    {
      sectionId: 'sedimentary',
      title: 'Limestone',
      content: 'Has tiny shells in it!',
    },
    {
      sectionId: 'metamorphic',
      type: 'photo',
      title: 'Mountain folds',
      content: samplePicture('mountains'),
    },
    {
      sectionId: 'metamorphic',
      title: 'Marble',
      content: 'Limestone after heat and pressure.',
    },
    {
      sectionId: 'metamorphic',
      title: 'Slate',
      content: 'Splits into flat sheets.',
    },
  ]),
};

const spaceRace: SampleWall = {
  entry: wallEntry(
    'wall-timeline',
    'The space race',
    'Add one event with its date and why it mattered.',
    'timeline',
    {
      timePeriods: [
        { id: 'early', label: 'First satellites', from: '1957', to: '1961' },
        { id: 'apollo', label: 'Apollo program', from: '1961', to: '1972' },
      ],
    }
  ),
  posts: posts('sr', [
    {
      label: 'October 4, 1957',
      title: 'Sputnik 1',
      content: 'The Soviet Union launches the first satellite.',
    },
    {
      label: 'November 3, 1957',
      title: 'Laika',
      content: 'The first animal goes into orbit.',
    },
    {
      label: 'January 31, 1958',
      title: 'Explorer 1',
      content: 'The first American satellite.',
    },
    {
      label: 'April 12, 1961',
      title: 'Yuri Gagarin',
      content: 'The first person in space.',
    },
    {
      label: 'May 25, 1961',
      title: 'Kennedy speech',
      content: 'Sets the goal of landing on the Moon.',
    },
    {
      label: 'February 20, 1962',
      title: 'John Glenn orbits Earth',
      content: 'Three trips around the planet.',
    },
    {
      label: 'June 16, 1963',
      title: 'Valentina Tereshkova',
      content: 'The first woman in space.',
    },
    {
      label: 'July 20, 1969',
      title: 'Apollo 11',
      content: 'Armstrong and Aldrin walk on the Moon.',
      pinned: true,
    },
    {
      label: 'April 1970',
      title: 'Apollo 13',
      content: 'The crew gets home after an oxygen tank fails.',
    },
    {
      label: 'December 1972',
      title: 'Apollo 17',
      content: 'The last crewed Moon landing so far.',
    },
  ]),
};

const biomes: SampleWall = {
  entry: wallEntry(
    'wall-table',
    'Biome comparison',
    'Fill one box with what you found in your research.',
    'table',
    {
      tableRows: [
        { id: 'desert', label: 'Desert' },
        { id: 'rainforest', label: 'Rainforest' },
        { id: 'tundra', label: 'Tundra' },
      ],
      tableCols: [
        { id: 'climate', label: 'Climate' },
        { id: 'plants', label: 'Plants' },
        { id: 'animals', label: 'Animals' },
      ],
    }
  ),
  posts: posts('bi', [
    {
      cellKey: 'desert|climate',
      content: 'Hot days, cold nights, little rain.',
    },
    { cellKey: 'desert|plants', content: 'Cactus stores water.' },
    { cellKey: 'desert|animals', content: 'Camels, lizards, fennec foxes.' },
    { cellKey: 'rainforest|climate', content: 'Warm and wet all year.' },
    { cellKey: 'rainforest|plants', content: 'Tall trees and vines.' },
    { cellKey: 'rainforest|animals', content: 'Jaguars, toucans, tree frogs.' },
    { cellKey: 'tundra|climate', content: 'Very cold with a short summer.' },
    { cellKey: 'tundra|plants', content: 'Moss and small shrubs.' },
    {
      cellKey: 'tundra|animals',
      content: 'Caribou, arctic foxes, snowy owls.',
    },
  ]),
};

const WORDS = [
  'sunlight',
  'chlorophyll',
  'energy',
  'sunlight',
  'glucose',
  'oxygen',
  'leaves',
  'sunlight',
  'water',
  'energy',
  'carbon dioxide',
  'green',
  'chlorophyll',
  'sugar',
  'sunlight',
  'growth',
  'oxygen',
  'energy',
];

const wordCloud: SampleWall = {
  entry: wallEntry(
    'wall-wordcloud',
    'One word for photosynthesis',
    'Add one word that comes to mind.',
    'wordcloud',
    { allowedTypes: { photo: false, link: false, file: false, video: false } }
  ),
  posts: posts(
    'wc',
    WORDS.map((content) => ({ type: 'word' as const, content }))
  ),
};

const volcanoes: SampleWall = {
  entry: wallEntry(
    'wall-map',
    'Volcanoes we studied',
    'Pin a volcano and say one fact about it.',
    'map',
    { mapCenter: { lat: 25, lng: -100, zoom: 3 } }
  ),
  posts: posts('vm', [
    {
      lat: 46.2,
      lng: -122.18,
      title: 'Mount St. Helens',
      content: 'Erupted in 1980.',
    },
    {
      lat: 19.42,
      lng: -155.29,
      title: 'Kīlauea',
      content: 'Lava flows into the sea.',
    },
    {
      lat: 19.02,
      lng: -98.62,
      title: 'Popocatépetl',
      content: 'Near Mexico City.',
    },
    {
      lat: 44.43,
      lng: -110.67,
      title: 'Yellowstone',
      content: 'A supervolcano.',
    },
    {
      lat: 60.49,
      lng: -152.74,
      title: 'Mount Redoubt',
      content: 'Alaska, 2009.',
    },
    {
      lat: 14.47,
      lng: -90.88,
      title: 'Volcán de Fuego',
      content: 'Erupts often.',
    },
  ]),
};

const guestSpeaker: SampleWall = {
  entry: wallEntry(
    'wall-moderated',
    'Questions for our guest scientist',
    'Post one question. Your teacher checks each one first.',
    'wall',
    { moderationEnabled: true }
  ),
  posts: posts('gs', [
    { content: 'What made you want to study volcanoes?' },
    { content: 'Have you ever been close to lava?', status: 'pending' },
    { content: 'How do you know when one will erupt?' },
    { content: 'What tools do you bring?', status: 'pending' },
    { content: 'What is the biggest eruption you have seen?' },
    {
      content: 'Is it scary?? lol',
      status: 'pending',
      participantLabel: 'Sam K.',
    },
    {
      type: 'link',
      content: 'https://www.usgs.gov/programs/VHP',
      linkPreview: { title: 'Volcano Hazards Program', domain: 'www.usgs.gov' },
      status: 'pending',
    },
    { content: 'Do you work with other countries?' },
  ]),
};

const FOLDER_OF: Record<string, string> = {
  'wall-columns': 'awf-science',
  'wall-table': 'awf-science',
  'wall-timeline': 'awf-history',
};

export const TYPICAL_WALLS: readonly SampleWall[] = [
  photosynthesis,
  rockCycle,
  spaceRace,
  biomes,
  wordCloud,
  volcanoes,
  guestSpeaker,
].map((wall, order) => ({
  ...wall,
  entry: { ...wall.entry, order, folderId: FOLDER_OF[wall.entry.id] ?? null },
}));

const stressPost = (
  prefix: string,
  i: number,
  extra: Partial<ActivityWallSubmission> = {}
): ActivityWallSubmission => ({
  id: `${prefix}-${i}`,
  type: 'text',
  status: i % 5 === 0 ? 'pending' : 'approved',
  submittedAt: T0 + i * MIN,
  participantLabel:
    i % 4 === 0
      ? 'Maximiliana-Josephine Vanderbilt-Oyelaran-Castellanos'
      : NAMES[i % NAMES.length],
  isGuest: false,
  title: i % 3 === 0 ? STRESS.longLabel(i) : undefined,
  content: i % 3 === 0 ? STRESS.sentence : i % 3 === 1 ? STRESS.word : 'Short',
  ...extra,
});

/** Every sample wall again with long titles, long words and a crowd of posts. */
export const STRESS_WALLS: readonly SampleWall[] = TYPICAL_WALLS.map(
  ({ entry }) => {
    const count = STRESS.itemCount + 6;
    const make = (i: number): Partial<ActivityWallSubmission> => {
      switch (entry.layout) {
        case 'columns': {
          const ids = (entry.sections ?? []).map((s) => s.id);
          return { sectionId: ids[i % ids.length] };
        }
        case 'table': {
          const rows = entry.tableRows ?? [];
          const cols = entry.tableCols ?? [];
          return {
            cellKey: `${rows[i % rows.length]?.id}|${cols[Math.floor(i / rows.length) % cols.length]?.id}`,
          };
        }
        case 'timeline':
          return {
            label: `${['March', 'July', 'October'][i % 3]} ${1950 + i}`,
          };
        case 'wordcloud':
          return {
            type: 'word',
            content: i % 2 === 0 ? STRESS.word : WORDS[i % WORDS.length],
            title: undefined,
          };
        case 'map':
          return { lat: 20 + (i % 9) * 4, lng: -125 + (i % 11) * 6 };
        default:
          return i % 7 === 2
            ? { type: 'photo', content: samplePicture('leaf') }
            : {};
      }
    };
    return {
      entry: {
        ...entry,
        title: `${entry.title}: ${STRESS.title}`,
        prompt: STRESS.sentence,
      },
      posts: range(count, (i) => stressPost(entry.id, i, make(i))),
    };
  }
);

/** Likes and comments on the typical photosynthesis wall, for the student and present views. */
export const SAMPLE_LIKES: ReadonlyMap<string, number> = new Map([
  ['p-0', 6],
  ['p-1', 11],
  ['p-2', 4],
  ['p-4', 8],
  ['p-6', 2],
  ['p-8', 3],
]);

export const SAMPLE_COMMENTS: readonly ActivityWallComment[] = [
  {
    id: 'c1',
    submissionId: 'p-1',
    parentCommentId: null,
    content: 'That leaf is huge!',
    participantLabel: 'Ava L.',
    authorUid: 's3',
    createdAt: T0 + 20 * MIN,
  },
  {
    id: 'c2',
    submissionId: 'p-1',
    parentCommentId: 'c1',
    content: 'It came from the oak by the gym.',
    participantLabel: 'Jonah P.',
    authorUid: 's2',
    createdAt: T0 + 22 * MIN,
  },
  {
    id: 'c3',
    submissionId: 'p-0',
    parentCommentId: null,
    content: 'Air means carbon dioxide, right?',
    participantLabel: 'Eli W.',
    authorUid: 's7',
    createdAt: T0 + 25 * MIN,
  },
  {
    id: 'c4',
    submissionId: 'p-4',
    parentCommentId: null,
    content: 'Nice labels on the chloroplasts.',
    participantLabel: 'Grace D.',
    authorUid: 's10',
    createdAt: T0 + 30 * MIN,
  },
];

export const findSampleWall = (
  walls: readonly SampleWall[],
  id: string
): SampleWall => walls.find((w) => w.entry.id === id) ?? walls[0];
