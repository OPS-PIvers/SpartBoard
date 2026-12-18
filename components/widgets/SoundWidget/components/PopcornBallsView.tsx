import React, { useRef, useEffect, useState } from 'react';
import { POSTER_LEVELS } from '../constants';
import { STANDARD_COLORS } from '@/config/colors';

const TARGET_LINE_COLOR = STANDARD_COLORS.slate;

export const PopcornBallsView: React.FC<{
  volume: number;
  limit?: number | null;
}> = ({ volume, limit = null }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const balls = useRef<{ x: number; y: number; vy: number; color: string }[]>(
    []
  );

  const volumeRef = useRef(volume);
  const limitRef = useRef(limit);
  useEffect(() => {
    volumeRef.current = volume;
    limitRef.current = limit;
  }, [volume, limit]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width: w, height: h } = entry.contentRect;
        setSize({ width: Math.round(w), height: Math.round(h) });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (width === 0 || height === 0) return;
    balls.current = [];
    for (let i = 0; i < 30; i++) {
      balls.current.push({
        x: Math.random() * width,
        y: height - 10,
        vy: 0,
        color:
          POSTER_LEVELS[Math.floor(Math.random() * POSTER_LEVELS.length)].color,
      });
    }
  }, [width, height]);

  useEffect(() => {
    if (width === 0 || height === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    const render = () => {
      ctx.clearRect(0, 0, width, height);
      const impulse = (volumeRef.current / 100) * (height * 0.1);

      balls.current.forEach((b) => {
        if (b.y >= height - 10 && impulse > 2) {
          b.vy = -impulse * (0.5 + Math.random());
        }
        b.vy += 0.5;
        b.y += b.vy;

        if (b.y > height - 10) {
          b.y = height - 10;
          b.vy = 0;
        }

        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 6, 0, Math.PI * 2);
        ctx.fill();
      });

      const limitNow = limitRef.current;
      if (limitNow !== null) {
        const jump = Math.pow((limitNow / 100) * height * 0.1, 2);
        const y = Math.max(8, height - 10 - jump);
        ctx.save();
        ctx.setLineDash([8, 5]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = TARGET_LINE_COLOR;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        ctx.restore();
      }
      animId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(animId);
  }, [width, height]);

  return (
    <div ref={containerRef} className="w-full h-full">
      <canvas
        ref={canvasRef}
        className="w-full h-full"
        width={width}
        height={height}
      />
    </div>
  );
};
