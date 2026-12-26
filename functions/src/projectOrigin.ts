import { appOriginForProject } from './googleTasksCore';

export const projectOrigin = () =>
  appOriginForProject(
    process.env.GCLOUD_PROJECT ||
      (
        JSON.parse(process.env.FIREBASE_CONFIG ?? '{}') as {
          projectId?: string;
        }
      ).projectId
  );
