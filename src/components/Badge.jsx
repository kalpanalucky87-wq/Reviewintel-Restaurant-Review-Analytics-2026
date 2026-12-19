import React from 'react';
import { getSentimentTone } from '../utils/colorCoding';

const TONE_MAP = {
  positive: 'bg-[var(--sentiment-positive-bg)] text-[var(--sentiment-positive)] border border-emerald-200/80 dark:border-emerald-800/60',
  negative: 'bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] border border-red-200/80 dark:border-red-800/60',
  neutral: 'bg-[var(--sentiment-neutral-bg)] text-[var(--sentiment-neutral)] border border-amber-200/80 dark:border-amber-800/60',
  violet: 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--accent-border)]',
  teal: 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--accent-border)]',
  muted: 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]',
  primary: 'bg-[var(--accent-primary)] text-white',
};

export function Badge({ children, tone = 'muted', mono = false, className = '' }) {
  const toneClasses = TONE_MAP[tone] || TONE_MAP.muted;
  const fontClasses = mono ? 'font-mono text-mono-sm' : 'font-label text-label-sm';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full whitespace-nowrap tabular-nums ${fontClasses} ${toneClasses} ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusPill({ toneInfo, prefix = '', className = '' }) {
  if (!toneInfo) return null;
  return (
    <span
      style={{
        color: toneInfo.color,
        backgroundColor: toneInfo.bg,
        borderColor: toneInfo.border,
      }}
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border font-label text-label-sm whitespace-nowrap tabular-nums ${className}`}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: toneInfo.color }}
      />
      {toneInfo.key === 'red' && (
        <span className="dark-red-arrow hidden text-[10px] leading-none" aria-hidden="true">
          ▼
        </span>
      )}
      <span>{prefix ? `${prefix} · ${toneInfo.label}` : toneInfo.label}</span>
    </span>
  );
}

export function SentimentBadge({ sentiment }) {
  const toneInfo = getSentimentTone(sentiment);
  return <StatusPill toneInfo={toneInfo} />;
}
