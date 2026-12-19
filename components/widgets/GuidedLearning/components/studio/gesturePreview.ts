import { calloutArrowPaths } from '../interactions/CalloutArrow';
import {
  FIT_BODY_VAR,
  measureCalloutFit,
  measureCalloutHeight,
} from '../interactions/useFitCalloutText';
import { connectorFor } from '../../utils/calloutPlacement';
import type { PxRect } from '../../types/stage';

export interface GesturePreview {
  shift: (dx: number, dy: number) => void;
  size: (w: number, h: number) => number;
  bodyPx: () => number | null;
  heightAt: (w: number, bodyPx: number) => number | null;
  shape: (d: string) => void;
  anchor: (dx: number, dy: number) => void;
  route: (box: PxRect, target: PxRect) => void;
  restore: () => void;
}

interface PreviewOptions {
  callout: 'card' | 'overlay' | null;
  spot: boolean;
}

const byAttr = (root: Element, attr: string, id: string): Element[] =>
  [...root.querySelectorAll(`[${attr}]`)].filter(
    (el) => el.getAttribute(attr) === id
  );

type Styled = Element & { style: CSSStyleDeclaration };

export function createGesturePreview(
  stage: Element | null | undefined,
  stepId: string,
  { callout, spot }: PreviewOptions
): GesturePreview {
  const shifted: Styled[] = [];
  const cards: Styled[] = [];
  const shapes: Element[] = [];
  const anchors: Styled[] = [];
  const connectors: Styled[] = [];
  if (stage) {
    if (callout !== 'overlay') {
      anchors.push(...(byAttr(stage, 'data-gl-anchor', stepId) as Styled[]));
      connectors.push(
        ...(byAttr(stage, 'data-gl-connector', stepId) as Styled[])
      );
    }
    if (callout === 'overlay') {
      shifted.push(...(byAttr(stage, 'data-gl-overlay', stepId) as Styled[]));
    } else if (callout === 'card') {
      cards.push(...(byAttr(stage, 'data-gl-callout', stepId) as Styled[]));
      shifted.push(...cards);
    }
    if (spot) {
      const spots = byAttr(stage, 'data-gl-spot', stepId);
      shifted.push(...(spots as Styled[]));
      shapes.push(...spots.filter((el) => el.tagName.toLowerCase() === 'path'));
    }
  }
  const translates = shifted.map((el) => el.style.translate);
  const sizes = cards.map((el) => ({
    width: el.style.width,
    minHeight: el.style.minHeight,
    maxWidth: el.style.maxWidth,
    fit: el.style.getPropertyValue(FIT_BODY_VAR),
  }));
  const paths = shapes.map((el) => el.getAttribute('d'));
  const anchorTranslates = anchors.map((el) => el.style.translate);
  const lines = connectors.flatMap((svg) => [
    ...svg.querySelectorAll('[data-gl-connector-line]'),
  ]);
  const heads = connectors.flatMap((svg) => [
    ...svg.querySelectorAll('[data-gl-connector-head]'),
  ]);
  const lineDs = lines.map((el) => el.getAttribute('d'));
  const headPoints = heads.map((el) => el.getAttribute('points'));
  const displays = connectors.map((el) => el.style.display);
  const setAttr = (el: Element, name: string, value: string | null) => {
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  };
  return {
    shift: (dx, dy) => {
      const value = dx === 0 && dy === 0 ? '' : `${dx}px ${dy}px`;
      shifted.forEach((el) => (el.style.translate = value));
    },
    size: (w, h) => {
      let drawn = h;
      cards.forEach((el) => {
        el.setAttribute('data-gl-previewing', '');
        const fit = measureCalloutFit(el as HTMLElement, w, h);
        el.style.setProperty(FIT_BODY_VAR, `${fit.bodyPx}px`);
        el.style.width = `${w}px`;
        el.style.minHeight = `${fit.heightPx}px`;
        el.style.maxWidth = 'none';
        drawn = Math.max(drawn, fit.heightPx);
      });
      return drawn;
    },
    bodyPx: () => {
      const px = cards[0] && parseFloat(getComputedStyle(cards[0]).fontSize);
      return px && Number.isFinite(px) ? px : null;
    },
    heightAt: (w, bodyPx) =>
      cards[0]
        ? measureCalloutHeight(cards[0] as HTMLElement, w, bodyPx)
        : null,
    shape: (d) => shapes.forEach((el) => el.setAttribute('d', d)),
    anchor: (dx, dy) => {
      const value = dx === 0 && dy === 0 ? '' : `${dx}px ${dy}px`;
      anchors.forEach((el) => (el.style.translate = value));
    },
    route: (box, target) => {
      const arrow = connectorFor(box, target);
      const p = arrow && calloutArrowPaths(arrow.from, arrow.to, arrow.normal);
      connectors.forEach((el) => (el.style.display = p ? '' : 'none'));
      if (!p) return;
      lines.forEach((el) => el.setAttribute('d', p.d));
      heads.forEach((el) => el.setAttribute('points', p.head));
    },
    restore: () => {
      anchors.forEach((el, i) => (el.style.translate = anchorTranslates[i]));
      connectors.forEach((el, i) => (el.style.display = displays[i]));
      lines.forEach((el, i) => setAttr(el, 'd', lineDs[i]));
      heads.forEach((el, i) => setAttr(el, 'points', headPoints[i]));
      shifted.forEach((el, i) => (el.style.translate = translates[i]));
      cards.forEach((el, i) => {
        const { fit, ...size } = sizes[i];
        Object.assign(el.style, size);
        if (fit) el.style.setProperty(FIT_BODY_VAR, fit);
        else el.style.removeProperty(FIT_BODY_VAR);
        el.removeAttribute('data-gl-previewing');
      });
      shapes.forEach((el, i) => setAttr(el, 'd', paths[i]));
    },
  };
}
