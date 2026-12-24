const ACCENT_PALETTE = [
  'bg-brand-blue-primary',
  'bg-emerald-700',
  'bg-rose-700',
  'bg-slate-600',
  'bg-cyan-700',
  'bg-orange-700',
  'bg-purple-700',
  'bg-lime-700',
];

export function teacherCardAccent(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return (
    ACCENT_PALETTE[Math.abs(hash) % ACCENT_PALETTE.length] ?? 'bg-slate-500'
  );
}

export function teacherInitials(name: string): string {
  if (!name) return '?';
  const cleaned = name.replace(/[<>]/g, '').trim();
  if (cleaned.includes('@')) {
    const local = cleaned.split('@')[0] ?? cleaned;
    return local.slice(0, 2).toUpperCase();
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatExpiresAt(ts: number, now = Date.now()): string {
  const ms = ts - now;
  if (ms <= 0) return 'Expired';
  const hours = ms / (60 * 60 * 1000);
  if (hours < 1) {
    const mins = Math.max(1, Math.round(ms / 60000));
    return `Expires in ${mins} min`;
  }
  const d = new Date(ts);
  const today = new Date(now);
  const tomorrow = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + 1
  );
  const isToday =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();
  const timeStr = d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (isToday) return `Expires today, ${timeStr}`;
  if (isTomorrow) return `Expires tomorrow, ${timeStr}`;
  return `Expires ${d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })}, ${timeStr}`;
}
