import { defineFixtures, userPath } from './types';
import { STRESS, range } from './stress';

const page = (title: string, body: string) =>
  `<!doctype html><body style="font-family:sans-serif;padding:16px"><h2>${title}</h2>${body}</body>`;

const app = (title: string, body: string) => ({
  id: 'grader-app',
  title,
  createdAt: Date.UTC(2026, 8, 1),
  html: page(title, body),
});

interface SeedApp {
  id: string;
  title: string;
  body: string;
  collectsResults?: boolean;
}

const LIBRARY: SeedApp[] = [
  {
    id: 'fraction-pizza',
    title: 'Fraction Pizza',
    body: '<button>Slice</button>',
    collectsResults: true,
  },
  {
    id: 'fraction-tiles',
    title: 'Fraction Tiles',
    body: '<button>Add a tile</button>',
  },
  {
    id: 'place-value',
    title: 'Place Value Blocks',
    body: '<button>Add a ten</button>',
    collectsResults: true,
  },
  {
    id: 'spelling-bee',
    title: 'Spelling Bee Practice',
    body: '<input placeholder="Spell it">',
  },
  {
    id: 'map-states',
    title: 'Name the Midwest States',
    body: '<p>Select a state.</p>',
    collectsResults: true,
  },
  {
    id: 'coin-counter',
    title: 'Coin Counter',
    body: '<button>Add a dime</button>',
  },
];

const docsFor = (apps: SeedApp[]) =>
  Object.fromEntries(
    apps.map((a, i) => [
      userPath(`miniapps/${a.id}`),
      {
        id: a.id,
        title: a.title,
        html: page(a.title, a.body),
        createdAt: Date.UTC(2026, 8, 1 + i),
        order: i,
        ...(a.collectsResults ? { collectsResults: true } : {}),
      },
    ])
  );

export const miniAppFixtures = defineFixtures<'miniApp'>({
  empty: { config: { activeApp: null } },
  typical: {
    config: {
      activeApp: app('Fraction Tiles', '<button>Add a tile</button>'),
    },
    firestoreDocs: docsFor(LIBRARY),
  },
  stress: {
    customTitle: STRESS.title,
    config: {
      activeApp: app(
        STRESS.title,
        range(STRESS.itemCount, (i) => `<p>${STRESS.longLabel(i)}</p>`).join('')
      ),
    },
    firestoreDocs: docsFor(
      range(STRESS.itemCount, (i) => ({
        id: `stress-app-${i}`,
        title: STRESS.longLabel(i),
        body: '<p>Sample</p>',
        collectsResults: i % 2 === 0,
      }))
    ),
  },
});
