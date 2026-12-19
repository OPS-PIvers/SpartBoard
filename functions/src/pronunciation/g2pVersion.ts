import { PRONUNCIATION_MODEL } from './voices';

export const ESPEAK_PACKAGE = '@echogarden/espeak-ng-emscripten@0.3.5';
export const SPEAK_G2P_VERSION = `${ESPEAK_PACKAGE}+1.51norm/cmudict-7479086/voices-r2-${PRONUNCIATION_MODEL.md5Prefix}/phrases-2`;
export const SPEAK_G2P_VOICES_PENDING = `${SPEAK_G2P_VERSION}/pending`;
