import React from 'react';

const TONE_MAP = {
  positive: 'bg-positive-container text-on-positive-container',
  negative: 'bg-negative-container text-on-negative-container',
  neutral: 'bg-neutral-sentiment-container text-on-neutral-sentiment-container',
  violet: 'bg-violet-surface text-on-violet-surface',
  teal: 'bg-teal-surface text-on-teal-surface',
  muted: 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant',
  primary: 'bg-light-primary text-light-on-primary',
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

export function SentimentBadge({ sentiment }) {
  const normalized = (sentiment || '').toLowerCase();
  const tone =
    normalized === 'positive'
      ? 'positive'
      : normalized === 'negative'
      ? 'negative'
      : 'neutral';
  return <Badge tone={tone}>{sentiment}</Badge>;
}
