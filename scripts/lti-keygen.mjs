import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const kid = process.argv[2] || 'spartboard-lti-2026-06';
const ltiDir = join(process.cwd(), 'functions', 'src', 'lti');
const modulePath = join(ltiDir, 'toolJwks.ts');

const field = (block, name) =>
  new RegExp(`\\b${name}["']?\\s*:\\s*["']([^"']+)["']`).exec(block)?.[1];

function publishedKeys() {
  if (!existsSync(modulePath)) return [];
  const source = readFileSync(modulePath, 'utf8');
  const list = source.slice(source.indexOf('TOOL_PUBLIC_JWKS'));
  const array = /keys\s*:\s*\[([\s\S]*)\]/.exec(list)?.[1] ?? '';
  const keys = [...array.matchAll(/\{[^{}]*\}/g)].map(([block]) => ({
    kty: field(block, 'kty'),
    n: field(block, 'n'),
    e: field(block, 'e'),
    use: field(block, 'use'),
    alg: field(block, 'alg'),
    kid: field(block, 'kid'),
  }));
  if (
    keys.length === 0 ||
    keys.some((k) => Object.values(k).includes(undefined))
  ) {
    console.error(`Could not read the published keys in ${modulePath}.`);
    process.exit(1);
  }
  return keys;
}

const published = publishedKeys();
if (published.some((k) => k.kid === kid)) {
  console.error(
    `Key id ${kid} is already published. Pass a new one: node scripts/lti-keygen.mjs <new-kid>`
  );
  process.exit(1);
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});

const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const jwk = publicKey.export({ format: 'jwk' });
const publicJwk = {
  kty: jwk.kty,
  n: jwk.n,
  e: jwk.e,
  use: 'sig',
  alg: 'RS256',
  kid,
};

const pemPath = join(tmpdir(), 'lti_tool_private.pem');
writeFileSync(pemPath, privatePem, { encoding: 'utf8' });

mkdirSync(ltiDir, { recursive: true });

const moduleSource = `export interface ToolPublicJwk {
  kty: string;
  n: string;
  e: string;
  use: 'sig';
  alg: 'RS256';
  kid: string;
}

export const TOOL_SIGNING_KID = '${kid}';

export const TOOL_PUBLIC_JWKS: { keys: ToolPublicJwk[] } = {
  keys: ${JSON.stringify([publicJwk, ...published])},
};
`;

writeFileSync(modulePath, moduleSource, { encoding: 'utf8' });

console.log('KID=' + kid);
console.log('PEM_PATH=' + pemPath);
console.log('WROTE=functions/src/lti/toolJwks.ts');
