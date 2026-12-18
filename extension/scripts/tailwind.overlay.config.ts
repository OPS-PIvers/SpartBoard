import { fileURLToPath } from 'node:url';
import type { Config } from 'tailwindcss';
import rootConfig from '../../tailwind.config.js';

const root = fileURLToPath(new URL('../../', import.meta.url)).replace(
  /\\/g,
  '/'
);

export default {
  presets: [rootConfig],
  content: [
    `${root}extension/src/overlay/**/*.{ts,tsx}`,
    `${root}extension/src/sidepanel/**/*.{ts,tsx}`,
    `${root}extension/src/focus/**/*.{ts,tsx}`,
    `${root}components/tours/Tour{Bar,Spotlight,Tip,WaitingChip,PictureMarkup,WherePicture}.tsx`,
    `${root}components/tours/steps/**/*.{ts,tsx}`,
    `${root}components/common/lightChrome.ts`,
    `${root}components/tours/web/BlurBoxes.tsx`,
    `${root}components/common/Toggle.tsx`,
    `${root}utils/selectMenu.ts`,
    `${root}components/widgets/GuidedLearning/utils/richText.tsx`,
  ],
} satisfies Config;
