import { cluesOf } from './playback/frameScript';
import { assessTarget } from './playback/locate';

Object.assign(globalThis, { __sbCapture: cluesOf, __sbAssess: assessTarget });
