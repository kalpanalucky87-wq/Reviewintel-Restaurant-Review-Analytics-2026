import React, { useEffect, useMemo, useState } from 'react';
import { Card } from '../components/Card';
import { SectionErrorBoundary } from '../components/SectionErrorBoundary';
import { TimeTravelBar } from '../components/TimeTravelBar';
import { useTimeTravel } from '../context/TimeTravelContext';
import { useCountUp } from '../hooks/useCountUp';
import { Icon } from '../components/Icon';
import { Badge, SentimentBadge, StatusPill } from '../components/Badge';
import { MarkdownContent } from '../components/MarkdownContent';
import { getRatingTone, STATUS_COLORS } from '../utils/colorCoding';
import {
  fetchDashboardSummaryApi,
  fetchOffersApi,
  fetchRecommendationsApi,
  getStoredToken,
  queryAssistantApi,
} from '../api/client';

function SkeletonLine({ className = 'h-4 w-full' }) {
  return <div className={`ri-shimmer rounded bg-[var(--border-subtle)]/50 ${className}`} />;
}

function RestaurantHealthScoreCard({ totalReviews, avgRating, positivePct, loading }) {
  const [showTooltip, setShowTooltip] = useState(false);

  const hasData = totalReviews > 0;
  const ratingComponent = hasData ? (Number(avgRating ?? 0) / 5) * 100 : 0;
  const positiveComponent = hasData ? Number(positivePct ?? 0) : 0;
  const rawScore = 0.6 * ratingComponent + 0.4 * positiveComponent;
  const score = hasData ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0;

  let statusLabel = 'Needs attention';
  let statusColor = 'var(--sentiment-negative)';
  let badgeClass = 'bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)]';
  if (score >= 75) {
    statusLabel = 'Good';
    statusColor = 'var(--sentiment-positive)';
    badgeClass = 'bg-[var(--sentiment-positive-bg)] text-[var(--sentiment-positive)]';
  } else if (score >= 50) {
    statusLabel = 'Average';
    statusColor = 'var(--accent-orange)';
    badgeClass = 'bg-[var(--accent-orange-tint)] text-[var(--accent-orange)]';
  }

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = hasData ? circumference - (score / 100) * circumference : circumference;

  return (
    <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
      <div className="flex items-center gap-5">
        <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
          <svg
            viewBox="0 0 100 100"
            className="w-24 h-24 -rotate-90"
            role="img"
            aria-label={hasData ? `Restaurant Health Score ${score} out of 100` : 'Restaurant Health Score unavailable'}
          >
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="transparent"
              stroke="var(--bg-track)"
              strokeWidth="10"
            />
            {hasData && !loading && (
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="transparent"
                stroke={statusColor}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="ri-donut-ring"
              />
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-headline text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {loading ? '...' : hasData ? score : '—'}
            </span>
            <span className="font-label text-[10px] text-[var(--text-secondary)]">
              / 100
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-2 relative">
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Restaurant Health Score
            </h2>
            <button
              type="button"
              onClick={() => setShowTooltip((p) => !p)}
              onMouseEnter={() => setShowTooltip(true)}
              onMouseLeave={() => setShowTooltip(false)}
              onFocus={() => setShowTooltip(true)}
              onBlur={() => setShowTooltip(false)}
              aria-label="How Restaurant Health Score is calculated"
              className="text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
            >
              <Icon name="info" size={18} />
            </button>
            {showTooltip && (
              <div
                role="tooltip"
                className="absolute left-0 top-7 z-20 w-72 p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg text-xs text-[var(--text-primary)] leading-relaxed"
              >
                Health Score = 60% &times; (Average Rating &divide; 5 &times; 100) + 40% &times; Positive Reviews %.
              </div>
            )}
          </div>

          {loading ? (
            <SkeletonLine className="h-5 w-32" />
          ) : !hasData ? (
            <p className="font-body text-body-md text-[var(--text-secondary)]">
              Not enough data
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`px-2.5 py-0.5 rounded-full font-label text-label-sm font-semibold ${badgeClass}`}>
                {statusLabel}
              </span>
              <span className="font-body text-body-sm text-[var(--text-secondary)] tabular-nums">
                60% rating ({Number(avgRating ?? 0).toFixed(1)}&#9733;) + 40% positive ({positiveComponent}%)
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap sm:flex-col items-start sm:items-end gap-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[var(--sentiment-positive)]" />
          <span>75–100: Good</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[var(--accent-orange)]" />
          <span>50–74: Average</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[var(--sentiment-negative)]" />
          <span>Below 50: Needs attention</span>
        </span>
      </div>
    </Card>
  );
}

function SentimentDonutChart({ positivePct, neutralPct, negativePct, positiveCount, neutralCount, negativeCount, total }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const posLen = (positivePct / 100) * circumference;
  const neuLen = (neutralPct / 100) * circumference;
  const negLen = Math.max(0, circumference - posLen - neuLen);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 140 140" className="w-36 h-36 -rotate-90" role="img" aria-label="Sentiment distribution donut chart">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="transparent"
            stroke="var(--bg-track)"
            strokeWidth="18"
          />
          {positivePct > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="transparent"
              stroke={STATUS_COLORS.green.hex}
              strokeWidth="18"
              strokeDasharray={`${posLen} ${circumference}`}
              strokeDashoffset="0"
              className="ri-donut-ring"
            />
          )}
          {neutralPct > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="transparent"
              stroke={STATUS_COLORS.orange.hex}
              strokeWidth="18"
              strokeDasharray={`${neuLen} ${circumference}`}
              strokeDashoffset={-posLen}
              className="ri-donut-ring"
            />
          )}
          {negativePct > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="transparent"
              stroke={STATUS_COLORS.red.hex}
              strokeWidth="18"
              strokeDasharray={`${negLen} ${circumference}`}
              strokeDashoffset={-(posLen + neuLen)}
              className="ri-donut-ring"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="font-headline text-display-lg text-[var(--text-primary)] tabular-nums">
            {positivePct}%
          </span>
          <span className="font-label text-label-sm text-[var(--text-secondary)]">
            Positive
          </span>
        </div>
      </div>

      <div className="flex-1 w-full flex flex-col gap-3">
        <div className="flex items-center justify-between text-body-md">
          <span className="inline-flex items-center gap-2 font-label text-label-lg text-[var(--text-primary)]">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--sentiment-positive)]" />
            Positive
          </span>
          <span className="font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
            {positivePct}% ({positiveCount.toLocaleString()})
          </span>
        </div>
        <div className="flex items-center justify-between text-body-md">
          <span className="inline-flex items-center gap-2 font-label text-label-lg text-[var(--text-primary)]">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--sentiment-neutral)]" />
            Neutral
          </span>
          <span className="font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
            {neutralPct}% ({neutralCount.toLocaleString()})
          </span>
        </div>
        <div className="flex items-center justify-between text-body-md">
          <span className="inline-flex items-center gap-2 font-label text-label-lg text-[var(--text-primary)]">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--sentiment-negative)]" />
            Negative
          </span>
          <span className="font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
            {negativePct}% ({negativeCount.toLocaleString()})
          </span>
        </div>
        <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between">
          <span className="font-label text-label-sm text-[var(--text-secondary)]">Total Analyzed</span>
          <span className="font-label text-label-lg text-[var(--text-primary)] tabular-nums">
            {total.toLocaleString()} reviews
          </span>
        </div>
      </div>
    </div>
  );
}

function InfoTooltip({ text, label }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={label}
        className="text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded"
      >
        <Icon name="info" size={15} />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-0 top-6 z-30 w-56 p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg text-xs text-[var(--text-primary)] leading-relaxed font-normal normal-case"
        >
          {text}
        </span>
      )}
    </span>
  );
}

function TrendIndicator({ hasPreviousData, delta, unit = '', invertGood = false }) {
  if (!hasPreviousData || delta === null || delta === undefined) {
    return (
      <span className="font-label text-xs text-[var(--text-secondary)]">
        No previous data
      </span>
    );
  }
  const num = Number(delta);
  if (num === 0) {
    return (
      <span className="font-label text-xs text-[var(--text-secondary)] tabular-nums">
        — 0{unit} vs prev
      </span>
    );
  }
  const isPositiveChange = num > 0;
  const isGood = invertGood ? !isPositiveChange : isPositiveChange;
  const arrow = isPositiveChange ? '▲' : '▼';
  const color = isGood ? STATUS_COLORS.green.hex : STATUS_COLORS.red.hex;
  return (
    <span className="font-label text-xs font-medium tabular-nums" style={{ color }}>
      {arrow} {Math.abs(num)}{unit} vs prev
    </span>
  );
}

function SentimentTrendChart({ points = [], loading = false }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  if (loading) {
    return (
      <div className="py-4 flex flex-col gap-3">
        <SkeletonLine className="h-32 w-full" />
        <SkeletonLine className="h-4 w-1/3" />
      </div>
    );
  }

  if (!points || points.length === 0) {
    return (
      <div className="py-10 text-center font-body text-body-md text-[var(--text-secondary)]">
        Not enough dated reviews for a trend chart yet.
      </div>
    );
  }

  const maxVal = Math.max(1, ...points.flatMap((p) => [p.positive || 0, p.negative || 0]));
  const chartHeight = 140;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-end gap-4 text-xs text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: STATUS_COLORS.green.hex }} />
          Positive
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: STATUS_COLORS.red.hex }} />
          Negative
        </span>
      </div>

      <div className="w-full overflow-x-auto pb-1">
        <div className="min-w-[420px] flex items-end justify-between gap-2 pt-6 px-2 border-b border-[var(--border-subtle)]" style={{ height: `${chartHeight + 36}px` }}>
          {points.map((pt, idx) => {
            const posH = Math.max(pt.positive > 0 ? 4 : 0, Math.round(((pt.positive || 0) / maxVal) * chartHeight));
            const negH = Math.max(pt.negative > 0 ? 4 : 0, Math.round(((pt.negative || 0) / maxVal) * chartHeight));
            const isHovered = hoveredIdx === idx;
            return (
              <div
                key={`${pt.month}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="relative flex-1 flex flex-col items-center gap-1.5 group"
              >
                {isHovered && (
                  <div
                    role="tooltip"
                    className="absolute -top-8 z-20 px-2 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-md text-[11px] text-[var(--text-primary)] whitespace-nowrap tabular-nums"
                  >
                    {pt.month}: +{pt.positive} / -{pt.negative}
                  </div>
                )}
                <div className="flex items-end gap-1 h-[140px]">
                  <div
                    className="w-3 sm:w-3.5 rounded-t ri-bar-grow-y transition-all duration-state-change"
                    style={{ height: `${posH}px`, backgroundColor: STATUS_COLORS.green.hex }}
                    title={`${pt.month} Positive: ${pt.positive}`}
                  />
                  <div
                    className="w-3 sm:w-3.5 rounded-t ri-bar-grow-y transition-all duration-state-change"
                    style={{ height: `${negH}px`, backgroundColor: STATUS_COLORS.red.hex }}
                    title={`${pt.month} Negative: ${pt.negative}`}
                  />
                </div>
                <span className="font-mono text-[10px] text-[var(--text-secondary)] whitespace-nowrap">
                  {pt.month}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function cleanSummaryMarkdown(text) {
  if (!text) return '';
  return String(text)
    .replace(/\(\s*\[Z-\d+\](?:\s*,\s*\[Z-\d+\])*\s*\)/g, '')
    .replace(/\b(?:and|in|from|per|see)\s+\[Z-\d+\](?:\s*,\s*\[Z-\d+\])*/gi, '')
    .replace(/\[Z-\d+\]/g, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/\b(?:and|with|in|from)\s*([.,;:!?])/gi, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function MiniSparkline({ values = [], color = 'var(--accent)' }) {
  if (!Array.isArray(values) || values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 84;
  const h = 24;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
        className="ri-line-draw"
        style={{ filter: `drop-shadow(0 0 4px ${color})` }}
      />
    </svg>
  );
}

function DualAxisTrendChart({ trend = [], loading = false }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const points = useMemo(() => {
    if (!Array.isArray(trend) || trend.length === 0) return [];
    return trend;
  }, [trend]);

  if (loading && points.length === 0) {
    return (
      <Card className="flex flex-col gap-3">
        <SkeletonLine className="h-5 w-48" />
        <SkeletonLine className="h-44 w-full" />
      </Card>
    );
  }

  if (points.length === 0) {
    return (
      <Card className="flex flex-col gap-2">
        <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
          Reviews &amp; Average Rating Trend
        </h2>
        <p className="font-body text-body-sm text-[var(--text-secondary)] py-6 text-center">
          No trend data for this date.
        </p>
      </Card>
    );
  }

  const maxCount = Math.max(1, ...points.map((p) => p.count || 0));
  const w = 680;
  const h = 200;
  const padX = 36;
  const padY = 18;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2 - 14;
  const barW = Math.max(12, Math.min(34, innerW / Math.max(1, points.length) - 10));

  const getX = (i) =>
    padX + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);

  const ratingPath = points
    .map((p, i) => {
      const x = getX(i);
      const rVal = Math.max(1, Math.min(5, Number(p.avg_rating || 3)));
      const y = padY + innerH - ((rVal - 1) / 4) * innerH;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;
  const activeX = hoverIdx !== null ? getX(hoverIdx) : 0;
  const labelStep = points.length <= 12 ? 1 : Math.ceil(points.length / 10);

  return (
    <Card className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
            Reviews &amp; Average Rating Trend
          </h2>
          <p className="font-body text-body-sm text-[var(--text-secondary)]">
            Monthly review count (bars) and average rating (gold line)
          </p>
        </div>
        {activePoint ? (
          <div className="px-3 py-1 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-xs text-[var(--text-primary)] flex items-center gap-3 tabular-nums">
            <span className="font-semibold">{activePoint.month || activePoint.date}</span>
            <span>{activePoint.count} reviews</span>
            <span className="font-semibold text-[#F0B266]">
              ★ {Number(activePoint.avg_rating || 0).toFixed(1)}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#F0B266]/45 border border-[#F0B266]" /> Reviews / month
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-0.5 bg-[#F0B266]" /> Avg rating (1–5)
            </span>
          </div>
        )}
      </header>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full min-w-[360px] h-52 select-none"
          role="img"
          aria-label="Dual axis chart showing monthly reviews and average rating"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padY + t * innerH;
            return (
              <line
                key={t}
                x1={padX}
                x2={w - padX}
                y1={y}
                y2={y}
                stroke="var(--chart-track)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            );
          })}

          {/* Monthly review bars */}
          {points.map((p, i) => {
            const x = getX(i);
            const barH = ((p.count || 0) / maxCount) * innerH;
            const y = padY + innerH - barH;
            return (
              <rect
                key={p.month_key || p.month || p.date || i}
                x={x - barW / 2}
                y={y}
                width={barW}
                height={Math.max(2, barH)}
                rx="3"
                fill={hoverIdx === i ? '#F0B266' : 'rgba(240, 178, 102, 0.28)'}
                stroke="#F0B266"
                strokeOpacity={hoverIdx === i ? 1 : 0.65}
                onMouseEnter={() => setHoverIdx(i)}
                className="transition-all duration-200 cursor-pointer"
              />
            );
          })}

          {/* Average rating line (#F0B266) */}
          <path
            d={ratingPath}
            fill="none"
            stroke="#F0B266"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Data dots for each month */}
          {points.map((p, i) => {
            const x = getX(i);
            const rVal = Math.max(1, Math.min(5, Number(p.avg_rating || 3)));
            const y = padY + innerH - ((rVal - 1) / 4) * innerH;
            return (
              <circle
                key={`dot-${p.month_key || p.month || i}`}
                cx={x}
                cy={y}
                r={hoverIdx === i ? 4.5 : 3}
                fill="#F0B266"
                stroke="#201E2E"
                strokeWidth="1.5"
                onMouseEnter={() => setHoverIdx(i)}
                className="cursor-pointer"
              />
            );
          })}

          {/* Crosshair on hover */}
          {activePoint && (
            <line
              x1={activeX}
              x2={activeX}
              y1={padY}
              y2={padY + innerH}
              stroke="#F0B266"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Rating axis labels (1 to 5) */}
          <text x={2} y={padY + 4} fontSize="10" fill="var(--text-muted)">5.0★</text>
          <text x={2} y={padY + innerH / 2 + 3} fontSize="10" fill="var(--text-muted)">3.0★</text>
          <text x={2} y={padY + innerH} fontSize="10" fill="var(--text-muted)">1.0★</text>

          {/* Month labels on X-axis */}
          {points.map((p, i) => {
            if (i % labelStep !== 0 && i !== points.length - 1) return null;
            return (
              <text
                key={`lbl-${p.month_key || p.month || i}`}
                x={getX(i)}
                y={h - 4}
                fontSize="10"
                textAnchor="middle"
                fill="var(--text-muted)"
              >
                {p.month || p.date}
              </text>
            );
          })}
        </svg>
      </div>
    </Card>
  );
}

export function DashboardPage({
  restaurant,
  summaryData = null,
  loading = false,
  onNavigate,
  onInspectAspect,
}) {
  const { snapshot, selectedDate, isLive, snapshotLoading } = useTimeTravel();
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [filteredSummary, setFilteredSummary] = useState(null);
  const [loadingFiltered, setLoadingFiltered] = useState(false);

  const effectiveSummary = dateRange === 'all' ? summaryData : (filteredSummary || summaryData);
  const effectiveLoading = loading || (dateRange !== 'all' && loadingFiltered);

  const baseStats = effectiveSummary?.restaurant || restaurant || {};
  const useSnapshotStats = dateRange === 'all' && snapshot?.has_data;
  const activeStats = useSnapshotStats
    ? {
      ...baseStats,
      totalReviews: snapshot.total_reviews,
      avgRating: snapshot.avg_rating,
      positiveCount: snapshot.positive_count,
      neutralCount: snapshot.neutral_count,
      negativeCount: snapshot.negative_count,
      positivePct: snapshot.positive_pct,
      neutralPct: snapshot.neutral_pct,
      negativePct: snapshot.negative_pct,
    }
    : baseStats;
  const restaurantId = activeStats?.id || restaurant?.id || '';
  const totalReviews = activeStats.totalReviews ?? 0;
  const sparkReviews = useMemo(
    () => (snapshot?.trend || []).slice(-14).map((p) => p.count || 0),
    [snapshot]
  );
  const sparkRating = useMemo(
    () => (snapshot?.trend || []).slice(-14).map((p) => Number(p.avg_rating || 0)),
    [snapshot]
  );
  const animatedTotalReviews = useCountUp(totalReviews, { duration: 450, decimals: 0 });
  const animatedAvgRating = useCountUp(totalReviews > 0 ? Number(activeStats.avgRating ?? 0) : 0, {
    duration: 450,
    decimals: 1,
  });
  const animatedPosPct = useCountUp(totalReviews > 0 ? Number(activeStats.positivePct ?? 0) : 0, {
    duration: 450,
    decimals: 0,
  });
  const animatedNeuPct = useCountUp(totalReviews > 0 ? Number(activeStats.neutralPct ?? 0) : 0, {
    duration: 450,
    decimals: 0,
  });
  const animatedNegPct = useCountUp(totalReviews > 0 ? Number(activeStats.negativePct ?? 0) : 0, {
    duration: 450,
    decimals: 0,
  });
  const ratingDistribution = effectiveSummary?.ratingDistribution || [];
  const sentimentTrends = effectiveSummary?.sentimentTrends || [];
  const trends = effectiveSummary?.trends || null;
  const appreciated = effectiveSummary?.appreciatedAspects || [];
  const complained = effectiveSummary?.complainedAspects || [];
  const recentReviews = useMemo(() => {
    const raw = effectiveSummary?.recentReviews || [];
    if (!useSnapshotStats || !selectedDate) return raw;
    return raw.filter((rev) => !rev.reviewDate || rev.reviewDate <= selectedDate);
  }, [effectiveSummary, useSnapshotStats, selectedDate]);
  const excludedCount = effectiveSummary?.excludedCount ?? 0;

  const [aiSummary, setAiSummary] = useState('');
  const [loadingAi, setLoadingAi] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [topAction, setTopAction] = useState(null);
  const [loadingAction, setLoadingAction] = useState(false);
  const [activeOffers, setActiveOffers] = useState([]);
  const [offerBannerDismissed, setOfferBannerDismissed] = useState(false);

  useEffect(() => {
    setFilteredSummary(null);
  }, [restaurantId]);

  useEffect(() => {
    let cancelled = false;
    async function loadFiltered() {
      if (dateRange === 'all' || !getStoredToken() || !restaurantId) {
        setFilteredSummary(null);
        setLoadingFiltered(false);
        return;
      }
      if (dateRange === 'custom' && (!customStartDate || !customEndDate)) {
        return;
      }
      setLoadingFiltered(true);
      try {
        const res = await fetchDashboardSummaryApi(restaurantId, {
          dateRange,
          startDate: customStartDate,
          endDate: customEndDate,
        });
        if (!cancelled) {
          setFilteredSummary(res);
        }
      } catch {
        if (!cancelled) {
          setFilteredSummary(null);
        }
      } finally {
        if (!cancelled) {
          setLoadingFiltered(false);
        }
      }
    }
    loadFiltered();
    return () => {
      cancelled = true;
    };
  }, [restaurantId, dateRange, customStartDate, customEndDate]);

  useEffect(() => {
    setOfferBannerDismissed(false);
    async function loadOffersBanner() {
      if (!getStoredToken() || !restaurantId) {
        setActiveOffers([]);
        return;
      }
      try {
        const rows = await fetchOffersApi(restaurantId);
        setActiveOffers((rows || []).filter((o) => o.status === 'Active'));
      } catch {
        setActiveOffers([]);
      }
    }
    loadOffersBanner();
  }, [restaurantId]);

  useEffect(() => {
    let cancelled = false;
    async function loadInsights() {
      if (!getStoredToken() || !restaurantId || totalReviews === 0) {
        setAiSummary('');
        setTopAction(null);
        return;
      }
      setLoadingAi(true);
      setLoadingAction(true);
      try {
        const [aiRes, recRes] = await Promise.allSettled([
          queryAssistantApi(
            restaurantId,
            'Summarize in 1-2 concise sentences what customers appreciate and what complaints appear most.'
          ),
          fetchRecommendationsApi(restaurantId),
        ]);
        if (cancelled) return;

        if (aiRes.status === 'fulfilled' && aiRes.value?.sections?.[0]?.body) {
          setAiSummary(cleanSummaryMarkdown(aiRes.value.sections[0].body));
        } else {
          const topStr = appreciated[0]?.name;
          const topCmp = complained[0]?.name;
          if (topStr && topCmp) {
            setAiSummary(
              `Customers most appreciate ${topStr} (${appreciated[0].pct}% positive), while ${topCmp} appears most frequently in complaints (${complained[0].pct}% negative).`
            );
          } else {
            setAiSummary('');
          }
        }

        if (recRes.status === 'fulfilled' && Array.isArray(recRes.value?.items) && recRes.value.items.length > 0) {
          setTopAction(recRes.value.items[0]);
        } else {
          setTopAction(null);
        }
      } finally {
        if (!cancelled) {
          setLoadingAi(false);
          setLoadingAction(false);
        }
      }
    }
    loadInsights();
    return () => {
      cancelled = true;
    };
  }, [restaurantId, totalReviews]);

  const topActionPriority = topAction
    ? topAction.supporting_count >= 5
      ? { label: 'High', tone: 'negative' }
      : topAction.supporting_count >= 2
        ? { label: 'Medium', tone: 'neutral' }
        : { label: 'Low', tone: 'positive' }
    : null;

  const handleCopySummary = async () => {
    if (!aiSummary) return;
    try {
      await navigator.clipboard.writeText(aiSummary);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadCsvReport = () => {
    const rows = [
      ['Metric', 'Value'],
      ['Restaurant', activeStats.name || 'Selected Restaurant'],
      ['Date Range', dateRange],
      ['Total Reviews', String(totalReviews)],
      ['Average Rating', String(activeStats.avgRating ?? 0)],
      ['Positive %', `${activeStats.positivePct ?? 0}% (${activeStats.positiveCount ?? 0})`],
      ['Neutral %', `${activeStats.neutralPct ?? 0}% (${activeStats.neutralCount ?? 0})`],
      ['Negative %', `${activeStats.negativePct ?? 0}% (${activeStats.negativeCount ?? 0})`],
      ['Top Praises', appreciated.slice(0, 3).map((a) => `${a.name} (${a.count})`).join('; ') || 'None'],
      ['Top Issues', complained.slice(0, 3).map((c) => `${c.name} (${c.count})`).join('; ') || 'None'],
      ['AI ', (aiSummary || '').replace(/\r?\n/g, ' ')],
    ];
    const csv = rows
      .map((cols) => cols.map((val) => `"${String(val).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(activeStats.shortName || 'overview').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-overview-report.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6 pb-6">
      <SectionErrorBoundary name="Time-Travel Timeline">
        <TimeTravelBar />
      </SectionErrorBoundary>
      {/* Overview Controls: Date Filter, Quick Actions, Download Report */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="overview-date-range" className="font-label text-label-sm text-[var(--text-secondary)]">
            Period:
          </label>
          <select
            id="overview-date-range"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)]"
          >
            <option value="all">All time</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
            <option value="custom">Custom</option>
          </select>
          {dateRange === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Start date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)]"
              />
              <span className="text-xs text-[var(--text-secondary)]">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {excludedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-orange-tint)] text-[var(--accent-orange)] font-label text-label-sm">
              <Icon name="visibility_off" size={14} />
              {excludedCount} {excludedCount === 1 ? 'review' : 'reviews'} excluded
            </span>
          )}
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-primary)] text-white font-label text-label-sm hover:opacity-90 transition-opacity"
          >
            <Icon name="auto_awesome" size={15} />
            Ask AI
          </button>
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-label text-label-sm hover:bg-[var(--accent-tint)] transition-colors"
          >
            <Icon name="rate_review" size={15} />
            Reply to reviews
          </button>
          <button
            type="button"
            onClick={() => onNavigate('offers')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-label text-label-sm hover:bg-[var(--accent-tint)] transition-colors"
          >
            <Icon name="local_offer" size={15} />
            Create offer
          </button>
          <button
            type="button"
            onClick={handleDownloadCsvReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-label text-label-sm hover:bg-[var(--accent-tint)] transition-colors"
          >
            <Icon name="download" size={15} />
            Download Report
          </button>
        </div>
      </div>
      {!offerBannerDismissed && activeOffers.length > 0 && (
        <div className="px-4 py-3 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon name="local_offer" size={18} className="text-[var(--accent-primary)] shrink-0" />
            <span className="font-body text-body-sm text-[var(--text-primary)] truncate">
              <strong className="font-semibold">Active offer:</strong> {activeOffers[0].title} ({activeOffers[0].price_or_discount}) · {activeOffers[0].countdown_label}
              {activeOffers.length > 1 ? ` (+${activeOffers.length - 1} more)` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('offers')}
              className="font-label text-label-sm text-[var(--accent-primary)] hover:underline"
            >
              View offers
            </button>
            <button
              type="button"
              onClick={() => setOfferBannerDismissed(true)}
              aria-label="Dismiss active offers banner"
              className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
      )}

      {/* 1. AI  Card (Light Maroon Tint) */}
      <section
        aria-label="AI Review Summary"
        className="rounded-[16px] p-6 bg-[var(--accent-tint)] border border-[var(--accent-border)] shadow-sm flex flex-col gap-2"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon name="auto_awesome" size={18} className="text-[var(--accent-primary)]" />
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              AI
            </h2>
          </div>
          <div className="flex items-center gap-3">
            {aiSummary && totalReviews > 0 && (
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1 font-label text-label-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                <Icon name="content_copy" size={14} />
                {copiedSummary ? 'Copied' : 'Copy'}
              </button>
            )}
            {restaurantId && totalReviews > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('assistant')}
                className="font-label text-label-sm text-[var(--accent-primary)] hover:underline"
              >
                Ask AI
              </button>
            )}
          </div>
        </div>

        {effectiveLoading || loadingAi ? (
          <div className="flex flex-col gap-2 pt-1">
            <SkeletonLine className="h-4 w-5/6" />
            <SkeletonLine className="h-4 w-2/3" />
            <SkeletonLine className="h-4 w-1/2" />
          </div>
        ) : totalReviews === 0 || !aiSummary ? (
          <p className="font-body text-body-md text-[var(--text-secondary)]">
            Not enough data yet to summarize reviews for this restaurant.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <div className={!summaryExpanded ? 'line-clamp-4 overflow-hidden' : ''}>
              <MarkdownContent content={aiSummary} />
            </div>
            {aiSummary.length > 220 && (
              <button
                type="button"
                onClick={() => setSummaryExpanded((prev) => !prev)}
                className="self-start font-label text-label-sm text-[var(--accent-primary)] hover:underline"
              >
                {summaryExpanded ? 'Show less' : 'Read more'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. KPI Cards (5-Card Grid: Total, Avg Rating, Positive %, Neutral %, Negative %) */}
      <section
        aria-label="Key Performance Metrics"
        className="ri-card-stagger grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-stretch"
      >
        <Card interactive className="flex flex-col justify-between gap-3 h-full border-t-2 border-t-[var(--accent-primary)]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-[var(--text-secondary)]">
              Total Reviews
              <InfoTooltip
                label="How Total Reviews is calculated"
                text="Count of verified non-duplicate Zomato reviews in the selected period."
              />
            </span>
            <span className="w-9 h-9 rounded-xl bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--accent-border)] flex items-center justify-center shrink-0">
              <Icon name="forum" size={18} />
            </span>
          </div>
          {effectiveLoading ? (
            <SkeletonLine className="h-8 w-20" />
          ) : (
            <div className="flex flex-col gap-1">
              <div className="flex items-end justify-between gap-2">
                <span className="font-headline text-[28px] leading-tight font-bold text-[var(--text-primary)] tabular-nums">
                  {animatedTotalReviews.toLocaleString()}
                </span>
                <MiniSparkline values={sparkReviews} color="var(--accent)" />
              </div>
              <TrendIndicator hasPreviousData={trends?.hasPreviousData} delta={trends?.totalReviewsDelta} />
            </div>
          )}
        </Card>

        <Card interactive className="flex flex-col justify-between gap-3 h-full border-t-2" style={{ borderTopColor: getRatingTone(activeStats.avgRating, totalReviews).color }}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-[var(--text-secondary)]">
              Average Rating
              <InfoTooltip
                label="How Average Rating is calculated"
                text="Mean 1-5 star rating across all scoped reviews in the selected period."
              />
            </span>
            {(() => {
              const rTone = getRatingTone(activeStats.avgRating, totalReviews);
              return (
                <span
                  className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                  style={{ color: rTone.color, backgroundColor: rTone.bg, borderColor: rTone.border }}
                >
                  <Icon name="star" size={18} />
                </span>
              );
            })()}
          </div>
          {effectiveLoading ? (
            <SkeletonLine className="h-8 w-16" />
          ) : (
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <span
                  className="font-headline text-[28px] leading-tight font-bold tabular-nums"
                  style={{ color: getRatingTone(activeStats.avgRating, totalReviews).color }}
                >
                  {totalReviews > 0 ? animatedAvgRating.toFixed(1) : getRatingTone(activeStats.avgRating, totalReviews).label}
                </span>
                {totalReviews > 0 && (
                  <span className="font-body text-body-sm text-[var(--text-secondary)]">
                    / 5.0
                  </span>
                )}
              </div>
              <TrendIndicator hasPreviousData={trends?.hasPreviousData} delta={trends?.avgRatingDelta} />
            </div>
          )}
        </Card>

        <Card interactive className="flex flex-col justify-between gap-3 h-full border-t-2 border-t-[#22c55e]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-[var(--text-secondary)]">
              Positive %
              <InfoTooltip
                label="How Positive % is calculated"
                text="Share of scoped reviews classified as Positive sentiment."
              />
            </span>
            <span
              className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
              style={{
                color: totalReviews > 0 ? STATUS_COLORS.green.hex : STATUS_COLORS.grey.hex,
                backgroundColor: totalReviews > 0 ? STATUS_COLORS.green.bg : STATUS_COLORS.grey.bg,
                borderColor: totalReviews > 0 ? STATUS_COLORS.green.border : STATUS_COLORS.grey.border,
              }}
            >
              <Icon name="thumb_up" size={18} />
            </span>
          </div>
          {effectiveLoading ? (
            <SkeletonLine className="h-8 w-16" />
          ) : (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span
                    className="font-headline text-[28px] leading-tight font-bold tabular-nums"
                    style={{ color: totalReviews > 0 ? STATUS_COLORS.green.hex : STATUS_COLORS.grey.hex }}
                  >
                    {totalReviews > 0 ? `${animatedPosPct}%` : 'No data'}
                  </span>
                  {totalReviews > 0 && (
                    <span className="font-body text-body-sm text-[var(--text-secondary)] tabular-nums">
                      ({(activeStats.positiveCount ?? 0).toLocaleString()})
                    </span>
                  )}
                </div>
              </div>
              <TrendIndicator hasPreviousData={trends?.hasPreviousData} delta={trends?.positivePctDelta} unit="%" />
            </div>
          )}
        </Card>

        <Card interactive className="flex flex-col justify-between gap-3 h-full border-t-2 border-t-[#f59e0b]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-[var(--text-secondary)]">
              Neutral %
              <InfoTooltip
                label="How Neutral % is calculated"
                text="Share of scoped reviews classified as Neutral (so Positive + Neutral + Negative = 100%)."
              />
            </span>
            <span
              className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
              style={{
                color: totalReviews > 0 ? 'var(--accent-orange)' : STATUS_COLORS.grey.hex,
                backgroundColor: totalReviews > 0 ? 'var(--accent-orange-tint)' : STATUS_COLORS.grey.bg,
                borderColor: totalReviews > 0 ? 'rgba(245, 158, 11, 0.35)' : STATUS_COLORS.grey.border,
              }}
            >
              <Icon name="sentiment_neutral" size={18} />
            </span>
          </div>
          {effectiveLoading ? (
            <SkeletonLine className="h-8 w-16" />
          ) : (
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <span
                  className="font-headline text-[28px] leading-tight font-bold tabular-nums"
                  style={{ color: totalReviews > 0 ? 'var(--accent-orange)' : STATUS_COLORS.grey.hex }}
                >
                  {totalReviews > 0 ? `${animatedNeuPct}%` : 'No data'}
                </span>
                {totalReviews > 0 && (
                  <span className="font-body text-body-sm text-[var(--text-secondary)] tabular-nums">
                    ({(activeStats.neutralCount ?? 0).toLocaleString()})
                  </span>
                )}
              </div>
              <span className="font-label text-xs text-[var(--text-secondary)]">
                Balanced feedback
              </span>
            </div>
          )}
        </Card>

        <Card interactive className="flex flex-col justify-between gap-3 h-full border-t-2 border-t-[#ef4444]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-[var(--text-secondary)]">
              Negative %
              <InfoTooltip
                label="How Negative % is calculated"
                text="Share of scoped reviews classified as Negative sentiment."
              />
            </span>
            <span
              className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
              style={{
                color: totalReviews > 0 ? STATUS_COLORS.red.hex : STATUS_COLORS.grey.hex,
                backgroundColor: totalReviews > 0 ? STATUS_COLORS.red.bg : STATUS_COLORS.grey.bg,
                borderColor: totalReviews > 0 ? STATUS_COLORS.red.border : STATUS_COLORS.grey.border,
              }}
            >
              <Icon name="thumb_down" size={18} />
            </span>
          </div>
          {effectiveLoading ? (
            <SkeletonLine className="h-8 w-16" />
          ) : (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span
                    className="font-headline text-[28px] leading-tight font-bold tabular-nums"
                    style={{ color: totalReviews > 0 ? STATUS_COLORS.red.hex : STATUS_COLORS.grey.hex }}
                  >
                    {totalReviews > 0 ? `${animatedNegPct}%` : 'No data'}
                  </span>
                  {totalReviews > 0 && (
                    <span className="font-body text-body-sm text-[var(--text-secondary)] tabular-nums">
                      ({(activeStats.negativeCount ?? 0).toLocaleString()})
                    </span>
                  )}
                </div>
              </div>
              <TrendIndicator hasPreviousData={trends?.hasPreviousData} delta={trends?.negativePctDelta} unit="%" invertGood />
            </div>
          )}
        </Card>
      </section>

      {/* 2b. Restaurant Health Score */}
      <RestaurantHealthScoreCard
        totalReviews={totalReviews}
        avgRating={activeStats.avgRating}
        positivePct={activeStats.positivePct}
        loading={effectiveLoading}
      />

      {/* 2c. Dual-Axis Monthly Reviews & Rating Trend (synced with Period filter) */}
      <DualAxisTrendChart
        trend={effectiveSummary?.monthlyRatingTrend || []}
        loading={effectiveLoading}
      />

      {/* 2d. Reviewer Hotspot & Quick Owner Insights */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5 flex flex-col gap-3">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Reviewer Hotspot
            </h2>
            {isLive && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ef4444]/15 text-[#ef4444] text-[11px] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444] animate-pulse" />
                Live
              </span>
            )}
          </header>
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-[var(--accent)]" />
            </span>
            <div className="min-w-0">
              <p className="font-label text-label-lg text-[var(--text-primary)] truncate">
                {activeStats.region || 'Location unavailable'}
              </p>
              <p className="font-body text-xs text-[var(--text-secondary)]">
                {totalReviews.toLocaleString()} Zomato reviews tracked · Top keywords:{' '}
                {(snapshot?.top_keywords || []).slice(0, 4).map((k) => k.keyword).join(', ') || 'N/A'}
              </p>
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-7 flex flex-col gap-3">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Owner Questions, Answered
            </h2>
            <span className="font-label text-label-sm text-[var(--text-secondary)]">
              Ask AI from real reviews
            </span>
          </header>
          <div className="flex flex-wrap gap-2">
            {[
              'What are the top complaints up to now?',
              'Which dishes do customers praise most?',
              'How can I improve my rating this week?',
            ].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onNavigate?.('assistant', q)}
                className="px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors text-left"
              >
                {q}
              </button>
            ))}
          </div>
        </Card>
      </section>

      {/* 3 & 4. Sentiment Donut Chart + Rating Distribution */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <Card className="lg:col-span-6 flex flex-col gap-4 justify-between">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Sentiment Breakdown
            </h2>
            <span className="font-label text-label-sm text-[var(--text-secondary)]">
              Share of reviews
            </span>
          </header>

          {loading ? (
            <div className="py-6 flex flex-col gap-3">
              <SkeletonLine className="h-5 w-3/4" />
              <SkeletonLine className="h-5 w-1/2" />
              <SkeletonLine className="h-5 w-2/3" />
            </div>
          ) : totalReviews === 0 ? (
            <div className="py-10 text-center font-body text-body-md text-[var(--text-secondary)]">
              Not enough data yet
            </div>
          ) : (
            <SentimentDonutChart
              positivePct={activeStats.positivePct ?? 0}
              neutralPct={activeStats.neutralPct ?? 0}
              negativePct={activeStats.negativePct ?? 0}
              positiveCount={activeStats.positiveCount ?? 0}
              neutralCount={activeStats.neutralCount ?? 0}
              negativeCount={activeStats.negativeCount ?? 0}
              total={totalReviews}
            />
          )}
        </Card>

        <Card className="lg:col-span-6 flex flex-col gap-4 justify-between">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Rating Distribution
            </h2>
            <span className="font-label text-label-sm text-[var(--text-secondary)]">
              1 to 5 stars
            </span>
          </header>

          {loading ? (
            <div className="py-4 flex flex-col gap-3">
              <SkeletonLine className="h-3 w-full" />
              <SkeletonLine className="h-3 w-5/6" />
              <SkeletonLine className="h-3 w-4/5" />
            </div>
          ) : totalReviews === 0 ? (
            <div className="py-10 text-center font-body text-body-md text-[var(--text-secondary)]">
              Not enough data yet
            </div>
          ) : (
            <div className="flex flex-col gap-3 pt-1">
              {ratingDistribution.map((row) => {
                const starNum = parseFloat(String(row.star || '').replace(/[^0-9.]/g, ''));
                const barTone = getRatingTone(starNum);
                return (
                  <div key={row.star} className="flex items-center gap-3">
                    <span className="font-label text-label-sm w-10 text-[var(--text-primary)] tabular-nums">
                      {row.star.replace('★', ' st')}
                    </span>
                    <div className="flex-1 h-2.5 rounded-full bg-[var(--bg-track)] overflow-hidden">
                      <div
                        className="h-2.5 rounded-full transition-all duration-state-change"
                        style={{ width: `${row.pct}%`, backgroundColor: barTone.color }}
                      />
                    </div>
                    <span className="font-mono text-mono-sm w-24 text-right text-[var(--text-secondary)] tabular-nums">
                      {row.pct}% ({row.count})
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </section>

      {/* 4b. Sentiment Trend Chart */}
      <Card as="section" className="flex flex-col gap-3">
        <header className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Sentiment Trend
            </h2>
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              Positive vs negative reviews over time
            </p>
          </div>
          <span className="font-label text-label-sm text-[var(--text-secondary)]">
            {dateRange === '7d' || dateRange === '30d' ? 'Weekly' : 'Monthly'}
          </span>
        </header>
        <SentimentTrendChart points={sentimentTrends} loading={effectiveLoading} />
      </Card>

      {/* 5. Top Praises & Top Issues (Three Most Mentioned Topics Each) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        <Card className="flex flex-col gap-4 h-full">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Strengths &amp; Top Praises
            </h2>
            <Badge tone="positive">Most Appreciated</Badge>
          </div>

          {effectiveLoading ? (
            <SkeletonLine className="h-8 w-2/3" />
          ) : appreciated.length === 0 ? (
            <p className="font-body text-body-md text-[var(--text-secondary)]">
              Not enough data yet
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {appreciated.slice(0, 3).map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--sentiment-positive-bg)] border border-emerald-500/25"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-label text-label-md text-[var(--sentiment-positive)] truncate">
                      {item.name}
                    </span>
                    <span className="font-mono text-mono-sm text-[var(--sentiment-positive)] tabular-nums shrink-0">
                      {item.count} mentions ({item.pct}%)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectAspect(item.name)}
                    className="font-label text-label-sm text-[var(--accent-primary)] hover:underline shrink-0"
                  >
                    View reviews
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="flex flex-col gap-4 h-full">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Issues &amp; Top Complaints
            </h2>
            <Badge tone="negative">Repeated Complaints</Badge>
          </div>

          {effectiveLoading ? (
            <SkeletonLine className="h-8 w-2/3" />
          ) : complained.length === 0 ? (
            <p className="font-body text-body-md text-[var(--text-secondary)]">
              Not enough data yet
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {complained.slice(0, 3).map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--sentiment-negative-bg)] border border-red-500/25"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-label text-label-md text-[var(--sentiment-negative)] truncate">
                      {item.name}
                    </span>
                    <span className="font-mono text-mono-sm text-[var(--sentiment-negative)] tabular-nums shrink-0">
                      {item.count} mentions ({item.pct}%)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectAspect(item.name)}
                    className="font-label text-label-sm text-[var(--accent-primary)] hover:underline shrink-0"
                  >
                    View reviews
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>

      {/* 6. Top Action Card (from Recommendations API) */}
      <Card as="section" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon name="lightbulb" size={18} className="text-[var(--accent-primary)]" />
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Top Recommended Action
            </h2>
          </div>
          {topActionPriority && (
            <Badge tone={topActionPriority.tone}>{topActionPriority.label} Priority</Badge>
          )}
        </div>

        {loading || loadingAction ? (
          <div className="flex flex-col gap-2">
            <SkeletonLine className="h-5 w-1/3" />
            <SkeletonLine className="h-4 w-3/4" />
          </div>
        ) : !topAction ? (
          <p className="font-body text-body-md text-[var(--text-secondary)]">
            Not enough data yet
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-title text-title-md text-[var(--text-primary)]">
                {topAction.title} ({topAction.supporting_count} supporting reviews)
              </span>
              <button
                type="button"
                onClick={() => onNavigate('recommendations')}
                className="font-label text-label-sm text-[var(--accent-primary)] hover:underline"
              >
                View all recommendations
              </button>
            </div>
            {topAction.bullets?.[0] && (
              <p className="font-body text-body-md text-[var(--text-secondary)]">
                {topAction.bullets[0]}
              </p>
            )}
            {topAction.quote && (
              <p className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-secondary)]">
                &ldquo;{topAction.quote}&rdquo; —{' '}
                <span className="font-mono text-mono-sm text-[var(--accent-primary)]">
                  {topAction.quote_id}
                </span>
              </p>
            )}
          </div>
        )}
      </Card>

      {/* Customer Feedback Sample Table */}
      <Card as="section" className="flex flex-col gap-4">
        <header className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Recent Customer Reviews
            </h2>
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              Latest reviews with sentiment and aspect tags
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="font-label text-label-lg text-[var(--accent-primary)] hover:underline whitespace-nowrap"
          >
            View all {totalReviews.toLocaleString()}
          </button>
        </header>

        {loading ? (
          <div className="flex flex-col gap-2.5 py-2">
            <SkeletonLine className="h-8 w-full" />
            <SkeletonLine className="h-8 w-full" />
          </div>
        ) : recentReviews.length === 0 ? (
          <div className="py-12 px-6 text-center border border-dashed border-[var(--border-subtle)] rounded-xl bg-[var(--bg-surface-subtle)]/50 flex flex-col items-center gap-2">
            <span className="w-11 h-11 rounded-full bg-[var(--accent-orange-tint)] text-[var(--accent-orange)] flex items-center justify-center">
              <Icon name="rate_review" size={22} />
            </span>
            <p className="font-headline text-title-md text-[var(--text-primary)]">
              No reviews available yet
            </p>
            <p className="font-body text-body-sm text-[var(--text-secondary)] max-w-sm">
              Select another restaurant from the banner above or add a new review in the Reviews tab.
            </p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
                  <th
                    scope="col"
                    className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    ID
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Review Excerpt
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Rating
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Sentiment
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Aspects
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {recentReviews.map((review) => (
                  <tr
                    key={review.id}
                    onClick={() => onNavigate('explorer')}
                    className="hover:bg-[var(--accent-tint)]/50 cursor-pointer transition-colors duration-state-change"
                  >
                    <td className="px-4 py-3.5 font-mono text-mono-sm text-[var(--text-secondary)] whitespace-nowrap">
                      {review.id}
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-md text-[var(--text-primary)] max-w-md">
                      {review.text}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <StatusPill toneInfo={getRatingTone(review.rating)} />
                    </td>
                    <td className="px-4 py-3.5">
                      <SentimentBadge sentiment={review.sentiment} />
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-sm text-[var(--text-secondary)]">
                      {review.aspectSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
