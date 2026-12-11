// Content for the dev-only Gradebook demo seed (devGradebookDemo.ts).

export const PREFIX = 'gbdemo-';

export type DemoName = [string, string];

export const demoEmail = ([first, last]: DemoName): string =>
  `${first}.${last}@gradebook-demo.invalid`.toLowerCase();

/** A standing accommodation from the class editor; Analysis filters on it. */
export interface DemoAccommodation {
  timeMultiplier?: 1.5 | 2;
  readAloud?: boolean;
  speechToText?: boolean;
}

export interface DemoClass {
  slug: string;
  title: string;
  /** Class size once filled; the named students come first. */
  size: number;
  names: DemoName[];
  /** Student teams, for the Analysis student filter and Reteach. */
  teams: { name: string; members: DemoName[] }[];
  accommodations: [DemoName, DemoAccommodation][];
}

const NAMED_CLASSES: DemoClass[] = [
  {
    slug: `${PREFIX}science-p1`,
    title: 'Science 8 Period 1',
    size: 24,
    names: [],
    teams: [],
    accommodations: [],
  },
  {
    slug: `${PREFIX}science-p2`,
    title: 'Science 8 Period 2',
    size: 28,
    names: [
      ['Sofia', 'Aguilar'],
      ['Liam', 'Bennett'],
      ['Grace', 'Chen'],
      ['Owen', 'Dahl'],
      ['Maya', 'Ellison'],
      ['Yusuf', 'Farah'],
      ['Isabella', 'Gomez'],
      ['Ethan', 'Hansen'],
      ['Amina', 'Ibrahim'],
      ['Noah', 'Johnson'],
      ['Ava', 'Kowalski'],
      ['Elias', 'Lindqvist'],
      ['Kalia', 'Moua'],
      ['Priya', 'Nair'],
    ],
    teams: [
      {
        name: 'Lab group A',
        members: [
          ['Sofia', 'Aguilar'],
          ['Owen', 'Dahl'],
          ['Isabella', 'Gomez'],
          ['Ava', 'Kowalski'],
        ],
      },
      {
        name: 'Lab group B',
        members: [
          ['Liam', 'Bennett'],
          ['Maya', 'Ellison'],
          ['Ethan', 'Hansen'],
          ['Kalia', 'Moua'],
        ],
      },
      {
        name: 'Intervention',
        members: [
          ['Yusuf', 'Farah'],
          ['Noah', 'Johnson'],
          ['Elias', 'Lindqvist'],
        ],
      },
    ],
    accommodations: [
      [['Yusuf', 'Farah'], { timeMultiplier: 1.5 }],
      [['Noah', 'Johnson'], { timeMultiplier: 2, readAloud: true }],
      [['Kalia', 'Moua'], { speechToText: true }],
    ],
  },
  {
    slug: `${PREFIX}science-p5`,
    title: 'Science 8 Period 5',
    size: 20,
    names: [
      ['Mateo', 'Ortiz'],
      ['Harper', 'Quinn'],
      ['Jonah', 'Reyes'],
      ['Zoe', 'Sandoval'],
      ['Caleb', 'Thao'],
      ['Leah', 'Underwood'],
      ['Dmitri', 'Volkov'],
      ['Nora', 'Whitfield'],
      ['Samuel', 'Xiong'],
      ['Chloe', 'Yang'],
      ['Marcus', 'Young'],
      ['Fatima', 'Zahid'],
    ],
    teams: [
      {
        name: 'Table 1',
        members: [
          ['Mateo', 'Ortiz'],
          ['Zoe', 'Sandoval'],
          ['Dmitri', 'Volkov'],
        ],
      },
      {
        name: 'Table 2',
        members: [
          ['Harper', 'Quinn'],
          ['Caleb', 'Thao'],
          ['Samuel', 'Xiong'],
        ],
      },
    ],
    accommodations: [
      [['Jonah', 'Reyes'], { timeMultiplier: 1.5 }],
      [['Marcus', 'Young'], { readAloud: true }],
    ],
  },
  {
    slug: `${PREFIX}science-p3`,
    title: 'Science 8 Period 3',
    size: 34,
    names: [],
    teams: [],
    accommodations: [],
  },
  {
    slug: `${PREFIX}science-p6`,
    title: 'Science 8 Period 6',
    size: 31,
    names: [],
    teams: [],
    accommodations: [],
  },
];

const FIRST_NAMES = [
  'Aaliyah',
  'Abdi',
  'Adrian',
  'Alejandro',
  'Amara',
  'Anders',
  'Anika',
  'Arjun',
  'Aubrey',
  'Bao',
  'Beatriz',
  'Brooks',
  'Camila',
  'Carter',
  'Cora',
  'Dalia',
  'Declan',
  'Delilah',
  'Diego',
  'Eli',
  'Emeka',
  'Esme',
  'Evelyn',
  'Ezra',
  'Farhan',
  'Finn',
  'Gabriel',
  'Gemma',
  'Hailey',
  'Hamza',
  'Hana',
  'Henry',
  'Hudson',
  'Ingrid',
  'Isaiah',
  'Ivy',
  'Jada',
  'Jasper',
  'Jia',
  'Josiah',
  'Juniper',
  'Kai',
  'Keira',
  'Khadija',
  'Leo',
  'Lila',
  'Lucas',
  'Luna',
  'Malik',
  'Mariam',
  'Mason',
  'Mei',
  'Miles',
  'Mira',
  'Nadia',
  'Nico',
  'Olivia',
  'Omar',
  'Paige',
  'Paolo',
  'Quinn',
  'Rahul',
  'Rosa',
  'Ruby',
  'Sage',
  'Santiago',
  'Sienna',
  'Silas',
  'Tariq',
  'Tessa',
  'Theo',
  'Uma',
  'Valentina',
  'Vivian',
  'Wesley',
  'Willa',
  'Xavier',
  'Yara',
  'Zain',
  'Zara',
];

const LAST_NAMES = [
  'Abdullahi',
  'Andersen',
  'Arnold',
  'Baker',
  'Becker',
  'Bjork',
  'Brooks',
  'Carlson',
  'Castillo',
  'Cha',
  'Christensen',
  'Cruz',
  'Diaz',
  'Dougherty',
  'Erickson',
  'Evans',
  'Flores',
  'Fischer',
  'Garcia',
  'Gustafson',
  'Haddad',
  'Her',
  'Hoang',
  'Holm',
  'Jama',
  'Jensen',
  'Kaur',
  'Keller',
  'Kim',
  'Lane',
  'Larson',
  'Lee',
  'Lopez',
  'Lor',
  'Martinez',
  'Meyer',
  'Mohamed',
  'Morales',
  'Nelson',
  'Nguyen',
  'Novak',
  'Olson',
  'Osei',
  'Park',
  'Patel',
  'Pham',
  'Peterson',
  'Ramirez',
  'Rasmussen',
  'Rivera',
  'Rossi',
  'Schmidt',
  'Shah',
  'Sorensen',
  'Swanson',
  'Tran',
  'Vang',
  'Vasquez',
  'Walker',
  'Warsame',
  'Weber',
  'Wright',
  'Yusuf',
  'Zimmerman',
];

/** Fills each class to its size with names no other class uses, the same every run. */
function fillClasses(classes: DemoClass[]): DemoClass[] {
  const used = new Set(classes.flatMap((c) => c.names.map(demoEmail)));
  let seed = 0x2f6b9a3d;
  const next = (n: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 11) % n;
  };
  return classes
    .map((cls) => {
      const names = [...cls.names];
      const lastUsed = new Set(names.map((n) => n[1]));
      while (names.length < cls.size) {
        const name: DemoName = [
          FIRST_NAMES[next(FIRST_NAMES.length)],
          LAST_NAMES[next(LAST_NAMES.length)],
        ];
        if (used.has(demoEmail(name)) || lastUsed.has(name[1])) {
          if (lastUsed.size < LAST_NAMES.length) continue;
          if (used.has(demoEmail(name))) continue;
        }
        used.add(demoEmail(name));
        lastUsed.add(name[1]);
        names.push(name);
      }
      // Generated classes get teams and accommodations from their own names.
      const teams =
        cls.teams.length > 0
          ? cls.teams
          : [0, 1, 2].map((t) => ({
              name: `Table ${t + 1}`,
              members: names.filter((_, i) => i % 6 === t),
            }));
      const accommodations: [DemoName, DemoAccommodation][] =
        cls.accommodations.length > 0
          ? cls.accommodations
          : [
              [names[3], { timeMultiplier: 1.5 }],
              [names[8], { timeMultiplier: 2, readAloud: true }],
              [names[14], { speechToText: true }],
              [names[19], { readAloud: true }],
            ];
      return { ...cls, names, teams, accommodations };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

export const CLASSES: DemoClass[] = fillClasses(NAMED_CLASSES);

/** The real mock SSO student; sits in every sample class with no work, so Paul can sign in as a student. */
export const MOCK_STUDENT_EMAIL = 'sstudent25@orono.k12.mn.us';
export const MOCK_STUDENT_NAME: DemoName = ['sstudent25', 'Test'];

export interface DemoTarget {
  id: string;
  kind: 'personal';
  code: string;
  label: string;
}

export const TARGETS: DemoTarget[] = [
  ['LT1', 'I can measure mass and volume with the right tools and units.'],
  ['LT2', 'I can calculate density and use it to identify a substance.'],
  ['LT3', 'I can describe solids, liquids and gases by particle motion.'],
  ['LT4', 'I can explain phase changes in terms of energy.'],
  ['LT5', 'I can use the periodic table to describe an element.'],
  ['LT6', 'I can tell a chemical change from a physical change.'],
  ['LT7', 'I can explain conservation of mass in a reaction.'],
].map(([code, label]) => ({
  id: `${PREFIX}${code.toLowerCase()}`,
  kind: 'personal',
  code,
  label,
}));

export const tag = (code: string): DemoTarget => {
  const t = TARGETS.find((x) => x.code === code);
  if (!t) throw new Error(`Unknown target ${code}`);
  return { ...t };
};

/** [text, correct answer, wrong answers, target code] */
export type DemoQuestion = [string, string, string[], string];

export interface DemoAssignment {
  key: string;
  kind:
    | 'quiz'
    | 'video-activity'
    | 'guided-learning'
    | 'flashcards'
    | 'mini-app'
    | 'writing'
    | 'activity-wall';
  title: string;
  /** Due date in days from today. */
  due: number;
  category: 'achievement' | 'practice';
  counts?: boolean;
  points?: number;
  questions?: DemoQuestion[];
  columnTargets?: string[];
  steps?: number;
  attemptLimit?: number;
  attemptPolicy?: 'latest' | 'highest' | 'average';
  unpublished?: boolean;
  freeResponse?: { text: string; points: number; target: string };
  /** Still running today: open now, paused for everyone, or opening later. */
  live?: 'active' | 'paused' | 'scheduled';
  /** Scheduled only: opens this many days from today. */
  opens?: number;
}

export const ASSIGNMENTS: DemoAssignment[] = [
  {
    key: 'a01',
    kind: 'quiz',
    title: 'Lab Safety Check',
    due: -26,
    category: 'practice',
    counts: false,
    points: 1,
    questions: [
      [
        'What should you do first if a chemical splashes in your eye?',
        'Rinse at the eyewash station',
        ['Rub it with a towel', 'Finish the lab', 'Wait for it to stop'],
        'LT1',
      ],
      [
        'When should safety goggles be worn?',
        'Whenever chemicals or heat are in use',
        [
          'Only when heating',
          'Only during cleanup',
          'Only if you wear glasses',
        ],
        'LT1',
      ],
      [
        'How should you smell a substance in lab?',
        'Waft the vapor toward your nose',
        ['Sniff it directly', 'Taste a small amount', 'Pour it on your hand'],
        'LT1',
      ],
      [
        'Where does broken glass go?',
        'The broken glass box',
        ['The trash can', 'The sink', 'Your lab partner'],
        'LT1',
      ],
      [
        'What is the first thing to do if there is a fire?',
        'Tell the teacher right away',
        ['Open a window', 'Throw water on it', 'Keep working'],
        'LT1',
      ],
      [
        'Long hair in lab should be:',
        'Tied back',
        ['Left down', 'Covered with a hat', 'Sprayed with water'],
        'LT1',
      ],
      [
        'Which tool measures liquid volume most precisely?',
        'Graduated cylinder',
        ['Beaker', 'Flask', 'Test tube'],
        'LT1',
      ],
      [
        'Leftover chemicals should be:',
        'Disposed of as the teacher directs',
        ['Poured back in the bottle', 'Taken home', 'Mixed together'],
        'LT1',
      ],
    ],
  },
  {
    key: 'a02',
    kind: 'guided-learning',
    title: 'Metric Measurement Tour',
    due: -23,
    category: 'practice',
    columnTargets: ['LT1'],
    steps: 6,
    questions: [
      [
        'Which unit fits the length of a pencil?',
        'Centimeters',
        ['Liters', 'Grams', 'Degrees'],
        'LT1',
      ],
      [
        'One kilometer equals how many meters?',
        '1,000',
        ['100', '10', '10,000'],
        'LT1',
      ],
      [
        'Which tool measures the volume of a liquid?',
        'Graduated cylinder',
        ['Balance', 'Ruler', 'Thermometer'],
        'LT1',
      ],
      [
        'What is the base unit of mass?',
        'Gram',
        ['Meter', 'Liter', 'Second'],
        'LT1',
      ],
    ],
  },
  {
    key: 'a03',
    kind: 'video-activity',
    title: 'Density in Action',
    due: -21,
    category: 'practice',
    points: 1,
    questions: [
      [
        'Why does the oil float on the water?',
        'Oil is less dense than water',
        ['Oil is heavier', 'Oil is warmer', 'Water pushes it up by magnetism'],
        'LT2',
      ],
      [
        'Density is mass divided by:',
        'Volume',
        ['Weight', 'Area', 'Temperature'],
        'LT2',
      ],
      [
        'A 20 g block has a volume of 10 cm³. Its density is:',
        '2 g/cm³',
        ['200 g/cm³', '0.5 g/cm³', '30 g/cm³'],
        'LT2',
      ],
      [
        'Which tool did the scientist use to find mass?',
        'Balance',
        ['Ruler', 'Thermometer', 'Graduated cylinder'],
        'LT1',
      ],
      [
        'If you cut a gold bar in half, its density:',
        'Stays the same',
        ['Halves', 'Doubles', 'Becomes zero'],
        'LT2',
      ],
    ],
  },
  {
    key: 'a04',
    kind: 'quiz',
    title: 'Density Quiz',
    due: -19,
    category: 'achievement',
    points: 2,
    questions: [
      [
        'A rock has mass 30 g and volume 10 cm³. What is its density?',
        '3 g/cm³',
        ['300 g/cm³', '0.33 g/cm³', '40 g/cm³'],
        'LT2',
      ],
      [
        'Which object will sink in water (1 g/cm³)?',
        'A bolt at 7.8 g/cm³',
        ['Cork at 0.24 g/cm³', 'Ice at 0.92 g/cm³', 'Wax at 0.9 g/cm³'],
        'LT2',
      ],
      [
        'How can you find the volume of an irregular rock?',
        'Water displacement',
        ['Measure its length', 'Weigh it twice', 'Heat it'],
        'LT1',
      ],
      [
        'The unit g/mL is used for:',
        'Density',
        ['Mass', 'Speed', 'Length'],
        'LT2',
      ],
      [
        'A liquid has density 0.8 g/mL. 50 mL has a mass of:',
        '40 g',
        ['62.5 g', '50 g', '0.016 g'],
        'LT2',
      ],
      [
        'Reading a graduated cylinder, you read the:',
        'Bottom of the meniscus',
        ['Top of the meniscus', 'Side of the glass', 'Highest mark'],
        'LT1',
      ],
    ],
  },
  {
    key: 'a05',
    kind: 'guided-learning',
    title: 'States of Matter Explorer',
    due: -16,
    category: 'practice',
    columnTargets: ['LT3'],
    steps: 8,
    questions: [
      [
        'Which state of matter keeps its own shape?',
        'Solid',
        ['Liquid', 'Gas', 'Plasma'],
        'LT3',
      ],
      [
        'In which state do particles move fastest?',
        'Gas',
        ['Solid', 'Liquid', 'Crystal'],
        'LT3',
      ],
      [
        'Melting turns a solid into a:',
        'Liquid',
        ['Gas', 'Solid', 'Plasma'],
        'LT3',
      ],
      [
        'Which state spreads out to fill its whole container?',
        'Gas',
        ['Solid', 'Liquid', 'Ice'],
        'LT3',
      ],
    ],
  },
  {
    key: 'a06',
    kind: 'video-activity',
    title: 'Phase Changes',
    due: -14,
    category: 'practice',
    points: 1,
    questions: [
      [
        'What happens to particles as ice melts?',
        'They move faster and spread out',
        ['They stop moving', 'They get smaller', 'They disappear'],
        'LT4',
      ],
      [
        'Liquid to gas is called:',
        'Evaporation',
        ['Condensation', 'Freezing', 'Deposition'],
        'LT4',
      ],
      [
        'Which state has a fixed shape and volume?',
        'Solid',
        ['Liquid', 'Gas', 'Plasma'],
        'LT3',
      ],
      [
        'Water droplets on a cold can form by:',
        'Condensation',
        ['Melting', 'Evaporation', 'Sublimation'],
        'LT4',
      ],
      [
        'During melting, the temperature of ice water:',
        'Stays the same',
        ['Keeps rising', 'Drops quickly', 'Goes to zero kelvin'],
        'LT4',
      ],
      [
        'Gas particles are:',
        'Far apart and moving quickly',
        ['Packed tightly', 'Not moving', 'Arranged in rows'],
        'LT3',
      ],
    ],
  },
  {
    key: 'a07',
    kind: 'quiz',
    title: 'Atoms and Elements Quiz',
    due: -12,
    category: 'achievement',
    points: 1,
    attemptLimit: 2,
    attemptPolicy: 'highest',
    questions: [
      [
        'The atomic number tells you the number of:',
        'Protons',
        ['Neutrons', 'Electron shells', 'Isotopes'],
        'LT5',
      ],
      [
        'Elements in the same column share:',
        'Similar properties',
        ['The same mass', 'The same color', 'The same number of neutrons'],
        'LT5',
      ],
      ['What is the symbol for sodium?', 'Na', ['So', 'Sd', 'S'], 'LT5'],
      [
        'Where are metals found on the periodic table?',
        'On the left and middle',
        ['Only on the right', 'Only the top row', 'Only the bottom rows'],
        'LT5',
      ],
      [
        'Which particle has a negative charge?',
        'Electron',
        ['Proton', 'Neutron', 'Nucleus'],
        'LT5',
      ],
      [
        'A row on the periodic table is called a:',
        'Period',
        ['Group', 'Family', 'Block'],
        'LT5',
      ],
      [
        'Which element is a noble gas?',
        'Neon',
        ['Oxygen', 'Iron', 'Carbon'],
        'LT5',
      ],
      [
        'The nucleus contains:',
        'Protons and neutrons',
        ['Only electrons', 'Protons and electrons', 'Nothing'],
        'LT5',
      ],
      [
        'Carbon has atomic number 6. How many protons does it have?',
        '6',
        ['12', '3', '14'],
        'LT5',
      ],
      [
        'Which is a nonmetal?',
        'Sulfur',
        ['Copper', 'Aluminum', 'Magnesium'],
        'LT5',
      ],
      [
        'Atomic mass is mostly from:',
        'Protons and neutrons',
        ['Electrons', 'Empty space', 'Energy levels'],
        'LT5',
      ],
      [
        'Metals are usually:',
        'Good conductors',
        ['Brittle', 'Dull', 'Poor conductors'],
        'LT5',
      ],
    ],
  },
  {
    key: 'a08',
    kind: 'guided-learning',
    title: 'Periodic Table Walkthrough',
    due: -9,
    category: 'practice',
    columnTargets: ['LT5'],
    steps: 7,
    questions: [
      [
        'Elements in the same column share:',
        'Similar properties',
        ['The same mass', 'The same color', 'The same name'],
        'LT5',
      ],
      [
        'What does the atomic number count?',
        'Protons',
        ['Neutrons', 'Isotopes', 'Molecules'],
        'LT5',
      ],
      [
        'Where are most metals on the table?',
        'Left side',
        ['Right side', 'Top row only', 'Bottom row only'],
        'LT5',
      ],
    ],
  },
  {
    key: 'a09',
    kind: 'video-activity',
    title: 'Chemical or Physical?',
    due: -7,
    category: 'practice',
    points: 1,
    questions: [
      [
        'Burning paper is a:',
        'Chemical change',
        ['Physical change', 'Phase change', 'Mixture'],
        'LT6',
      ],
      [
        'Which is a sign of a chemical change?',
        'A gas forms unexpectedly',
        ['Ice melts', 'Paper is cut', 'Sugar dissolves'],
        'LT6',
      ],
      [
        'Crushing a can is a:',
        'Physical change',
        ['Chemical change', 'Nuclear change', 'Reaction'],
        'LT6',
      ],
      [
        'Rust forming on a bike is:',
        'A chemical change',
        ['A physical change', 'Evaporation', 'Melting'],
        'LT6',
      ],
      [
        'Baking a cake is a chemical change because:',
        'New substances form',
        ['It gets warm', 'It changes shape', 'It is mixed'],
        'LT6',
      ],
      [
        'Dissolving salt in water is:',
        'A physical change',
        ['A chemical change', 'Combustion', 'Rusting'],
        'LT6',
      ],
    ],
  },
  {
    key: 'a10',
    kind: 'quiz',
    title: 'Unit 1 Test',
    due: -4,
    category: 'achievement',
    points: 2,
    unpublished: true,
    questions: [
      [
        'Density of 60 g in 20 cm³ is:',
        '3 g/cm³',
        ['1200 g/cm³', '0.33 g/cm³', '80 g/cm³'],
        'LT2',
      ],
      [
        'Which measurement needs a balance?',
        'Mass',
        ['Volume', 'Length', 'Temperature'],
        'LT1',
      ],
      [
        'Particles in a liquid:',
        'Slide past each other',
        ['Are fixed in place', 'Fill any container fully', 'Do not touch'],
        'LT3',
      ],
      [
        'Freezing releases energy because particles:',
        'Slow down and lock in place',
        ['Speed up', 'Split apart', 'Gain mass'],
        'LT4',
      ],
      ['Sublimation is solid to:', 'Gas', ['Liquid', 'Plasma', 'Solid'], 'LT4'],
      [
        'Oxygen is in group 16. Its neighbor to the left is:',
        'Nitrogen',
        ['Fluorine', 'Sulfur', 'Neon'],
        'LT5',
      ],
      [
        'Elements in group 1 are:',
        'Very reactive metals',
        ['Noble gases', 'Halogens', 'Nonmetals'],
        'LT5',
      ],
      [
        'Which is a chemical change?',
        'Milk going sour',
        ['Boiling water', 'Tearing paper', 'Melting butter'],
        'LT6',
      ],
      [
        'Mixing vinegar and baking soda makes bubbles. This shows:',
        'A gas is produced',
        ['A phase change', 'A physical mixture only', 'No reaction'],
        'LT6',
      ],
      [
        'In a closed container, the mass after a reaction is:',
        'The same as before',
        ['Greater', 'Less', 'Zero'],
        'LT7',
      ],
    ],
    freeResponse: {
      text: 'Explain whether toasting bread is a chemical or physical change. Use evidence.',
      points: 5,
      target: 'LT6',
    },
  },
  {
    key: 'a11',
    kind: 'video-activity',
    title: 'Conservation of Mass Lab Video',
    due: -2,
    category: 'practice',
    points: 1,
    questions: [
      [
        'Why was the bag sealed before mixing?',
        'So no gas could escape',
        ['To keep it cold', 'To make it faster', 'To change the color'],
        'LT7',
      ],
      [
        'The mass before and after in the sealed bag was:',
        'The same',
        ['Higher after', 'Lower after', 'Zero'],
        'LT7',
      ],
      [
        'In the open cup the mass went down because:',
        'Gas escaped into the air',
        ['Atoms were destroyed', 'The scale broke', 'Water froze'],
        'LT7',
      ],
      [
        'Atoms in a reaction are:',
        'Rearranged, not created or destroyed',
        ['Destroyed', 'Created', 'Turned into energy'],
        'LT7',
      ],
      [
        'The bubbles showed a:',
        'Chemical change',
        ['Physical change', 'Phase change', 'Mixture'],
        'LT6',
      ],
    ],
  },
  {
    key: 'a12',
    kind: 'quiz',
    title: 'Reaction Rates Exit Ticket',
    due: 2,
    category: 'practice',
    points: 1,
    unpublished: true,
    live: 'active',
    questions: [
      [
        'Raising temperature usually makes a reaction:',
        'Faster',
        ['Slower', 'Stop', 'Unchanged'],
        'LT7',
      ],
      [
        'Crushing a tablet speeds up fizzing because:',
        'More surface area is exposed',
        ['It gets heavier', 'It cools down', 'It loses mass'],
        'LT7',
      ],
      [
        'A catalyst:',
        'Speeds up a reaction without being used up',
        ['Stops a reaction', 'Is always a gas', 'Adds mass'],
        'LT7',
      ],
      [
        'More concentrated acid reacts:',
        'Faster',
        ['Slower', 'The same', 'Not at all'],
        'LT7',
      ],
      [
        'Which will dissolve fastest?',
        'Powdered sugar in hot water',
        [
          'A sugar cube in cold water',
          'A sugar cube in hot water',
          'Rock candy in cold water',
        ],
        'LT7',
      ],
    ],
  },
  {
    key: 'a13',
    kind: 'quiz',
    title: 'Balancing Equations Practice',
    due: 3,
    category: 'practice',
    points: 1,
    unpublished: true,
    live: 'paused',
    questions: [
      [
        'A balanced equation has the same number of each:',
        'Atom on both sides',
        [
          'Molecule on both sides',
          'Color on both sides',
          'Phase on both sides',
        ],
        'LT7',
      ],
      [
        'To balance an equation you change the:',
        'Coefficients',
        ['Subscripts', 'Elements', 'Arrow'],
        'LT7',
      ],
      [
        'H2 + O2 makes H2O. The balanced coefficients are:',
        '2, 1, 2',
        ['1, 1, 1', '1, 2, 1', '2, 2, 1'],
        'LT7',
      ],
      [
        'Balancing an equation shows:',
        'Conservation of mass',
        ['A phase change', 'Density', 'Reaction rate'],
        'LT7',
      ],
      [
        'The substances on the left of the arrow are the:',
        'Reactants',
        ['Products', 'Catalysts', 'Solutions'],
        'LT6',
      ],
    ],
  },
  {
    key: 'a14',
    kind: 'quiz',
    title: 'Unit 2 Pretest',
    due: 7,
    opens: 3,
    category: 'practice',
    counts: false,
    points: 1,
    unpublished: true,
    live: 'scheduled',
    questions: [
      [
        'Energy that is stored is called:',
        'Potential energy',
        ['Kinetic energy', 'Thermal energy', 'Sound energy'],
        'LT4',
      ],
      [
        'A moving bike has:',
        'Kinetic energy',
        ['Only potential energy', 'No energy', 'Chemical energy only'],
        'LT4',
      ],
      [
        'Heat moves from:',
        'Warmer objects to cooler ones',
        ['Cooler objects to warmer ones', 'Only liquids to solids', 'Nowhere'],
        'LT3',
      ],
    ],
  },
  {
    key: 'a15',
    kind: 'flashcards',
    title: 'States of Matter Vocabulary',
    due: -12,
    category: 'practice',
    columnTargets: ['LT3'],
    // Flashcards: [term, definition, [], target]; wrong choices are the other definitions.
    questions: [
      ['Solid', 'Matter with a fixed shape and volume', [], 'LT3'],
      [
        'Liquid',
        'Matter with a fixed volume that takes the shape of its container',
        [],
        'LT3',
      ],
      ['Gas', 'Matter that fills its whole container', [], 'LT3'],
      ['Melting', 'A solid changing into a liquid', [], 'LT4'],
      ['Evaporation', 'A liquid changing into a gas', [], 'LT4'],
      ['Condensation', 'A gas changing into a liquid', [], 'LT4'],
      ['Freezing', 'A liquid changing into a solid', [], 'LT4'],
      ['Particle', 'A tiny piece of matter that is always moving', [], 'LT3'],
    ],
  },
  {
    key: 'a16',
    kind: 'flashcards',
    title: 'Chemical Change Vocabulary',
    due: 3,
    category: 'practice',
    columnTargets: ['LT6'],
    live: 'active',
    questions: [
      ['Chemical change', 'A change that makes a new substance', [], 'LT6'],
      [
        'Physical change',
        'A change in form that makes no new substance',
        [],
        'LT6',
      ],
      ['Precipitate', 'A solid that forms when two liquids mix', [], 'LT6'],
      ['Reactant', 'A substance you start with in a reaction', [], 'LT7'],
      ['Product', 'A substance a reaction makes', [], 'LT7'],
      ['Conservation of mass', 'Mass stays the same in a reaction', [], 'LT7'],
    ],
  },
  {
    key: 'a17',
    kind: 'mini-app',
    title: 'Density Lab Practice',
    due: -6,
    category: 'practice',
    columnTargets: ['LT2'],
    questions: [
      [
        'A block has a mass of 20 g and a volume of 10 mL. What is its density?',
        '2 g/mL',
        ['0.5 g/mL', '30 g/mL', '200 g/mL'],
        'LT2',
      ],
      [
        'Which object floats in water?',
        'One with a density below 1 g/mL',
        [
          'One with a density above 1 g/mL',
          'Any heavy object',
          'Any object made of metal',
        ],
        'LT2',
      ],
      [
        'Cutting a block in half changes its density to:',
        'The same density',
        ['Half the density', 'Twice the density', 'Zero'],
        'LT2',
      ],
      [
        'Which tool measures mass?',
        'Balance',
        ['Graduated cylinder', 'Ruler', 'Thermometer'],
        'LT1',
      ],
    ],
  },
  {
    key: 'a18',
    kind: 'mini-app',
    title: 'Phase Change Sort',
    due: 2,
    category: 'practice',
    columnTargets: ['LT4'],
    live: 'active',
    questions: [
      [
        'Ice turning into water is:',
        'Melting',
        ['Freezing', 'Condensation', 'Evaporation'],
        'LT4',
      ],
      [
        'Dew forming on grass is:',
        'Condensation',
        ['Melting', 'Evaporation', 'Freezing'],
        'LT4',
      ],
      [
        'When a liquid boils, its particles:',
        'Gain energy and spread apart',
        ['Lose energy', 'Stop moving', 'Get smaller'],
        'LT3',
      ],
    ],
  },
  {
    key: 'a19',
    kind: 'writing',
    title: 'Lab Report: The Density Mystery',
    due: -4,
    category: 'achievement',
    columnTargets: ['LT2'],
    freeResponse: {
      text: 'Write a lab report on how you identified the mystery liquid. Use your density data as evidence.',
      points: 10,
      target: 'LT2',
    },
  },
  {
    key: 'a20',
    kind: 'writing',
    title: 'Explain a Phase Change',
    due: 4,
    category: 'practice',
    columnTargets: ['LT4'],
    live: 'active',
    freeResponse: {
      text: 'Pick one phase change you have seen at home. Explain what happens to the particles and the energy.',
      points: 8,
      target: 'LT4',
    },
  },
  {
    key: 'a21',
    kind: 'activity-wall',
    title: 'Where Do You See Density?',
    due: 5,
    category: 'practice',
    counts: false,
    live: 'active',
    freeResponse: {
      text: 'Post one place you see density at work outside of school.',
      points: 1,
      target: 'LT2',
    },
  },
];

export type WorkState = 'none' | 'progress' | 'late' | 'done';

export interface DemoMark {
  a: string;
  s: number;
  want: WorkState[];
  override?: number;
  flags?: string[];
  suppressedAuto?: string[];
  publishOverride?: 'published' | 'unpublished';
  comment?: [string, boolean];
}

// `want` picks a student whose work is in that state, starting at index `s`.
export const MARKS: Record<string, DemoMark[]> = {
  [`${PREFIX}science-p2`]: [
    {
      a: 'a04',
      s: 2,
      want: ['progress', 'done'],
      override: 11,
      suppressedAuto: ['missing'],
      comment: ['Took it on paper after the lab make-up.', false],
    },
    {
      a: 'a05',
      s: 3,
      want: ['none', 'done'],
      flags: ['excused', 'absent'],
      suppressedAuto: ['missing'],
      comment: ['Out sick the whole week.', false],
    },
    {
      a: 'a06',
      s: 5,
      want: ['progress', 'done'],
      flags: ['incomplete'],
      comment: ['Finish the last two questions for full credit.', true],
    },
    {
      a: 'a07',
      s: 9,
      want: ['none'],
      flags: ['missing'],
      comment: ['Reminder sent home.', false],
    },
    {
      a: 'a08',
      s: 10,
      want: ['late'],
      suppressedAuto: ['late'],
      comment: ['Extension approved.', false],
    },
    {
      a: 'a10',
      s: 12,
      want: ['done'],
      publishOverride: 'published',
      comment: ['Went over the test together at conferences.', true],
    },
    {
      a: 'a09',
      s: 13,
      want: ['done'],
      comment: ['Great evidence on the rust question!', true],
    },
    {
      a: 'a03',
      s: 1,
      want: ['done'],
      comment: ['Nice work on the density calculations.', true],
    },
    {
      a: 'a10',
      s: 4,
      want: ['done'],
      comment: ['Strong explanation on the written response.', true],
    },
    { a: 'a02', s: 6, want: ['done'], flags: ['absent'] },
    {
      a: 'a01',
      s: 11,
      want: ['done'],
      override: 8,
      comment: ['Safety contract signed; full credit.', false],
    },
    {
      a: 'a11',
      s: 8,
      want: ['none', 'done'],
      flags: ['excused'],
      suppressedAuto: ['missing'],
      comment: ['Joined the class this week.', false],
    },
  ],
  [`${PREFIX}science-p5`]: [
    {
      a: 'a04',
      s: 0,
      want: ['done'],
      comment: ['Check units on question 5.', true],
    },
    {
      a: 'a05',
      s: 4,
      want: ['none', 'done'],
      flags: ['excused'],
      suppressedAuto: ['missing'],
      comment: ['Field trip.', false],
    },
    {
      a: 'a07',
      s: 6,
      want: ['done'],
      override: 11,
      comment: ['Oral retake counted.', false],
    },
    {
      a: 'a09',
      s: 2,
      want: ['progress', 'done'],
      flags: ['incomplete'],
      comment: ['Needs to finish the video.', true],
    },
    {
      a: 'a10',
      s: 9,
      want: ['done'],
      comment: ['Awesome growth since the Density Quiz!', true],
    },
    {
      a: 'a06',
      s: 10,
      want: ['none', 'progress'],
      flags: ['missing', 'absent'],
    },
    {
      a: 'a03',
      s: 7,
      want: ['done'],
      comment: ['Rewatch the float test at 1:30.', true],
    },
  ],
};
