import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { EventCategory } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function fmtPrice(v: number | null | undefined, dp = 2): string {
  if (v == null || !isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function fmtSigned(v: number | null | undefined, dp = 2, suffix = ''): string {
  if (v == null || !isFinite(v)) return '—';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return `${v >= 0 ? '+' : '−'}${s}${suffix}`;
}

export function timeAgo(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function fmtUtc(iso: string): string {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

export const CATEGORY_META: Record<EventCategory, { label: string; color: string; short: string }> = {
  CYBER: { label: 'CYBER ATTACKS', short: 'CYBER', color: '#00F0FF' },
  MARITIME_HORMUZ: { label: 'HORMUZ / MARITIME', short: 'MARITIME', color: '#F59E0B' },
  AI_INFRA: { label: 'AI & INFRA', short: 'AI/INFRA', color: '#A78BFA' },
  GEOPOLITICAL: { label: 'GEOPOLITICAL', short: 'GEOPOL', color: '#FF3B5C' },
};

export function severityColor(sev: number): string {
  if (sev >= 8) return '#FF3B5C';
  if (sev >= 6) return '#F59E0B';
  if (sev >= 4) return '#00F0FF';
  return '#64748B';
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
