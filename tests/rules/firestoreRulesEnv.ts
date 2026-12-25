import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

const [host, port] = (
  process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'
).split(':');

export const firestoreRulesProjectId = `rules-worker-${process.env.VITEST_POOL_ID ?? '1'}`;

export const startFirestoreRulesEnv =
  async (): Promise<RulesTestEnvironment> => {
    const testEnv = await initializeTestEnvironment({
      projectId: firestoreRulesProjectId,
      firestore: { host, port: Number(port) },
    });
    await testEnv.clearFirestore();
    return testEnv;
  };
