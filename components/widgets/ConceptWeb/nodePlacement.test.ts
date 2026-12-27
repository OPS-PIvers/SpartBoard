import { describe, expect, it } from 'vitest';
import { newNodePosition } from './nodePlacement';

const add = (count: number, width: number, height: number) => {
  const nodes: { x: number; y: number; width: number; height: number }[] = [];
  for (let i = 0; i < count; i += 1)
    nodes.push({ ...newNodePosition(nodes, width, height), width, height });
  return nodes;
};

describe('newNodePosition', () => {
  it('puts the first node in the middle', () => {
    expect(newNodePosition([], 15, 15)).toEqual({ x: 42.5, y: 42.5 });
  });

  it('gives the first dozen nodes a spot of their own inside the widget', () => {
    const nodes = add(12, 15, 15);
    nodes.forEach((a, i) => {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.x + a.width).toBeLessThanOrEqual(100);
      expect(a.y + a.height).toBeLessThanOrEqual(100);
      nodes.slice(i + 1).forEach((b) => {
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart).toBe(true);
      });
    });
  });

  it('steps each node down and right when no free spot is left', () => {
    const nodes = add(4, 60, 60);
    const spots = nodes.map((n) => `${n.x},${n.y}`);
    expect(new Set(spots).size).toBe(4);
  });
});
