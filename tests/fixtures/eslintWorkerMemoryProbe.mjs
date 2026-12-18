import {
  Worker,
  isMainThread,
  resourceLimits,
  parentPort,
  SHARE_ENV,
} from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

if (isMainThread) {
  const worker = new Worker(fileURLToPath(import.meta.url), { env: SHARE_ENV });
  worker.once('message', (limits) => {
    process.stdout.write(JSON.stringify(limits));
    process.exit(0);
  });
  worker.once('error', (err) => {
    process.stderr.write(String(err));
    process.exit(1);
  });
} else {
  parentPort.postMessage(resourceLimits);
}
