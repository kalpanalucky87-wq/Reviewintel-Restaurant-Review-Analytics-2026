import React, { useEffect, useMemo, useState } from 'react';
import { Badge, StatusPill } from '../components/Badge';
import { Icon } from '../components/Icon';
import {
  fetchCompetitorsApi,
  fetchCompetitorsSummaryApi,
  getStoredToken,
} from '../api/client';
import {
  DATASET_AVG_RATING,
  getAspectPositiveTone,
  getPerformanceTone,
  getRatingTone,
} from '../utils/colorCoding';

const COLUMNS = [
  { key: 'name', label: 'Restaurant' },
  { key: 'region', label: 'Area' },
  { key: 'cuisine', label: 'Cuisine' },
  { key: 'price_for_two', label: 'Price (2)' },
  { key: 'review_count', label: 'Reviews' },
  { key: 'avg_rating', label: 'Avg Rating' },
  { key: 'positive_pct', label: 'Positive %' },
  { key: 'food_sentiment', label: 'Food' },
  { key: 'service_sentiment', label: 'Service' },
  { key: 'cleanliness', label: 'Ambience' },
];

function MiniTrendBars({ points = [] }) {
  if (!Array.isArray(points) || points.length === 0) return null;
  return (
    <div className="flex items-end gap-1 h-9" aria-label="6-month rating trend">
      {points.map((pt, idx) => {
        const h = Math.max(4, Math.round(((pt.avg_rating || 0) / 5) * 32));
        return (
          <div key={`${pt.month}-${idx}`} className="flex-1 flex flex-col items-center gap-0.5">
            <div
              className="w-full max-w-[14px] rounded-t ri-bar-grow-y bg-[var(--accent-primary)]/85"
              style={{ height: `${h}px` }}
              title={`${pt.month}: ${pt.avg_rating}★ (${pt.count} reviews)`}
            />
            <span className="font-mono text-[9px] text-[var(--text-secondary)]">
              {pt.month}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function CompetitorsPage({ restaurantId }) {
  const [rowsData, setRowsData] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('desc');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!getStoredToken() || !restaurantId) {
        setRowsData([]);
        setSummary(null);
        return;
      }
      setLoading(true);
      try {
        const [compRes, sumRes] = await Promise.all([
          fetchCompetitorsApi(restaurantId),
          fetchCompetitorsSummaryApi(restaurantId).catch(() => null),
        ]);
        if (!cancelled) {
          setRowsData(compRes || []);
          setSummary(sumRes);
        }
      } catch {
        if (!cancelled) {
          setRowsData([]);
          setSummary(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const rows = useMemo(() => {
    if (!sortKey) return rowsData;
    return [...rowsData].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'desc' ? bv - av : av - bv;
      }
      return sortDir === 'desc'
        ? String(bv ?? '').localeCompare(String(av ?? ''))
        : String(av ?? '').localeCompare(String(bv ?? ''));
    });
  }, [rowsData, sortKey, sortDir]);

  const peers = useMemo(() => rowsData.filter((r) => !r.is_self), [rowsData]);

  if (loading) {
    return (
      <div className="flex flex-col gap-6" role="status" aria-live="polite">
        <div className="ri-card p-6 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)] animate-pulse" />
            <span className="font-label text-label-lg text-[var(--text-primary)]">
              Analyzing restaurant reviews &amp; nearby Bangalore competitors...
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="h-24 rounded-xl ri-shimmer bg-[var(--border-subtle)]/40" />
            <div className="h-24 rounded-xl ri-shimmer bg-[var(--border-subtle)]/40" />
            <div className="h-24 rounded-xl ri-shimmer bg-[var(--border-subtle)]/40" />
          </div>
        </div>
        <div className="ri-card p-6 h-56 ri-shimmer bg-[var(--border-subtle)]/30" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Comparison Summary */}
      {summary && (
        <section className="ri-card p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
                Competitive Position — {summary.restaurant_name}
              </h2>
              <p className="font-body text-body-sm text-[var(--text-secondary)]">
                Benchmarked against {peers.length} similar Bangalore peers by area, cuisine, and price range
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-2">
              <span className="font-label text-label-sm uppercase tracking-wider text-[var(--sentiment-positive)]">
                Where You Lead
              </span>
              {summary.leads?.length > 0 ? (
                <ul className="flex flex-col gap-1.5 text-xs text-[var(--text-primary)]">
                  {summary.leads.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <Icon name="trending_up" size={15} className="text-[var(--sentiment-positive)] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Close to peer averages across core metrics.
                </p>
              )}
            </div>

            <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-2">
              <span className="font-label text-label-sm uppercase tracking-wider text-[var(--sentiment-negative)]">
                Where You Lag
              </span>
              {summary.lags?.length > 0 ? (
                <ul className="flex flex-col gap-1.5 text-xs text-[var(--text-primary)]">
                  {summary.lags.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <Icon name="trending_down" size={15} className="text-[var(--sentiment-negative)] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Leading or matching peers in every measured category.
                </p>
              )}
            </div>

            <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-2">
              <span className="font-label text-label-sm uppercase tracking-wider text-[var(--accent-primary)]">
                Key Recommendations
              </span>
              <ul className="flex flex-col gap-1.5 text-xs text-[var(--text-primary)]">
                {(summary.recommendations || []).map((rec, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <Icon name="lightbulb" size={15} className="text-[var(--accent-primary)] shrink-0 mt-0.5" />
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Competitor Cards Grid */}
      {peers.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {peers.map((peer) => {
            const ratingTone = getRatingTone(peer.avg_rating, peer.review_count);
            return (
              <div
                key={peer.restaurant_id}
                className="ri-card p-5 flex flex-col gap-3.5 justify-between"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-headline text-title-md text-[var(--text-primary)] truncate">
                      {peer.name}
                    </h3>
                    <p className="font-body text-xs text-[var(--text-secondary)] truncate">
                      {peer.region} • {peer.cuisine} • ₹{peer.price_for_two} for two
                    </p>
                  </div>
                  <StatusPill toneInfo={ratingTone} />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] tabular-nums">
                    <span>{peer.review_count.toLocaleString()} reviews</span>
                    <span>
                      {peer.positive_pct}% Pos / {peer.neutral_pct}% Neu / {peer.negative_pct}% Neg
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full overflow-hidden flex bg-[var(--bg-track)]">
                    <div
                      className="h-full bg-[var(--sentiment-positive)]"
                      style={{ width: `${peer.positive_pct}%` }}
                    />
                    <div
                      className="h-full bg-[var(--sentiment-neutral)]"
                      style={{ width: `${peer.neutral_pct}%` }}
                    />
                    <div
                      className="h-full bg-[var(--sentiment-negative)]"
                      style={{ width: `${peer.negative_pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {(peer.top_liked || []).map((t) => (
                    <span
                      key={`pos-${t}`}
                      className="px-2 py-0.5 rounded-full bg-[var(--sentiment-positive-bg)] text-[var(--sentiment-positive)] font-label"
                    >
                      + {t}
                    </span>
                  ))}
                  {(peer.top_disliked || []).map((t) => (
                    <span
                      key={`neg-${t}`}
                      className="px-2 py-0.5 rounded-full bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] font-label"
                    >
                      − {t}
                    </span>
                  ))}
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
                  <span className="text-[11px] font-label text-[var(--text-secondary)] shrink-0">
                    6-Mo Trend
                  </span>
                  <div className="flex-1">
                    <MiniTrendBars points={peer.monthly_trend} />
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Comparison Table */}
      <section className="ri-card overflow-hidden">
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-light-outline-variant bg-light-surface-container-low">
                {COLUMNS.map((col) => {
                  const isSorted = sortKey === col.key;
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className="px-4 py-3.5 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant whitespace-nowrap"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className="inline-flex items-center gap-1 uppercase hover:text-light-on-surface transition-colors duration-state-change"
                      >
                        <span>{col.label}</span>
                        {isSorted && (
                          <Icon
                            name={sortDir === 'desc' ? 'arrow_downward' : 'arrow_upward'}
                            size={14}
                          />
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant">
              {rows.length === 0 || peers.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-8 text-center font-body text-body-md text-light-on-surface-variant">
                    No peer restaurants available for comparison.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const ratingTone = getRatingTone(row.avg_rating, row.review_count);
                  const serviceTone = getAspectPositiveTone(row.service_sentiment, row.review_count);
                  const cleanTone = getAspectPositiveTone(row.cleanliness, row.review_count);
                  return (
                    <tr key={row.restaurant_id} className={row.is_self ? 'bg-teal-surface/30' : ''}>
                      <td className="px-4 py-3.5 font-title text-title-md text-light-on-surface whitespace-nowrap">
                        {row.name}
                        {row.is_self && (
                          <Badge tone="teal" className="ml-2">
                            Selected
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm text-light-on-surface-variant whitespace-nowrap">
                        {row.region}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm text-light-on-surface-variant whitespace-nowrap">
                        {row.cuisine}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-mono-sm tabular-nums whitespace-nowrap">
                        ₹{row.price_for_two}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-mono-sm tabular-nums">
                        {row.review_count.toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusPill toneInfo={ratingTone} />
                      </td>
                      <td className="px-4 py-3.5 font-label text-label-lg tabular-nums">
                        {row.review_count > 0 ? `${row.positive_pct}%` : 'N/A'}
                      </td>
                      <td
                        className={`px-4 py-3.5 font-label text-label-lg tabular-nums ${
                          row.food_sentiment >= 80 ? 'text-positive' : 'text-light-on-surface'
                        }`}
                      >
                        {row.review_count > 0 ? `${row.food_sentiment}%` : 'N/A'}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusPill toneInfo={serviceTone} />
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusPill toneInfo={cleanTone} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
