import React, { useEffect, useState } from 'react';
import { Card } from '../components/Card';
import { Badge, StatusPill } from '../components/Badge';
import { fetchSentimentSummaryApi, getStoredToken } from '../api/client';
import { getAspectPositiveTone, STATUS_COLORS } from '../utils/colorCoding';

export function SentimentAnalysisPage({ restaurantId, onInspectAspect }) {
  const [liveSummary, setLiveSummary] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!getStoredToken() || !restaurantId) {
        setLiveSummary(null);
        return;
      }
      setLoading(true);
      try {
        const res = await fetchSentimentSummaryApi(restaurantId);
        if (!cancelled) {
          setLiveSummary(res);
        }
      } catch {
        if (!cancelled) {
          setLiveSummary(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const aspects = (liveSummary?.aspects || []).map((a) => ({
    name: a.name,
    total: a.total,
    pos: a.positive_pct,
    neu: a.neutral_pct,
    neg: a.negative_pct,
  }));
  const complaints = liveSummary?.recurring_complaints || [];
  const totalReviewsCount = liveSummary?.total_reviews ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <Card as="section" className="flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Sentiment Distribution Across 8 Core Aspects
            </h2>
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              {loading
                ? 'Loading aspect breakdown...'
                : totalReviewsCount > 0
                ? `Aspect-based classification across ${totalReviewsCount.toLocaleString()} real reviews`
                : 'Not enough data yet'}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS.green.hex }} />
              Positive
            </span>
            <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS.orange.hex }} />
              Neutral
            </span>
            <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS.red.hex }} />
              Negative
            </span>
          </div>
        </header>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2">
            <div className="h-8 rounded bg-[var(--border-subtle)]/70 animate-pulse" />
            <div className="h-8 rounded bg-[var(--border-subtle)]/70 animate-pulse" />
          </div>
        ) : totalReviewsCount === 0 ? (
          <div className="py-6 text-center font-body text-body-md text-[var(--text-secondary)]">
            Not enough data yet
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
            {aspects.map((aspect) => (
              <button
                key={aspect.name}
                type="button"
                onClick={() => onInspectAspect(aspect.name)}
                className="text-left flex flex-col gap-1.5 p-1.5 -m-1.5 rounded hover:bg-light-surface-container-low transition-colors duration-state-change group"
                title={`Filter Reviews by ${aspect.name}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-body-md">
                  <div className="flex items-center gap-2">
                    <span className="font-title text-title-md text-light-on-surface group-hover:text-light-secondary">
                      {aspect.name} ({aspect.total})
                    </span>
                    <StatusPill toneInfo={getAspectPositiveTone(aspect.pos, aspect.total)} />
                  </div>
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                    {aspect.total > 0 ? `${aspect.pos}% pos · ${aspect.neu}% neu · ${aspect.neg}% neg` : 'No data'}
                  </span>
                </div>
                <div className="w-full h-3 rounded-full overflow-hidden flex bg-light-surface-container">
                  <div style={{ width: `${aspect.pos}%`, backgroundColor: STATUS_COLORS.green.hex }} />
                  <div
                    style={{ width: `${aspect.neu}%`, backgroundColor: STATUS_COLORS.orange.hex }}
                  />
                  <div style={{ width: `${aspect.neg}%`, backgroundColor: STATUS_COLORS.red.hex }} />
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      {complaints.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          {complaints.map((item) => (
            <Card
              key={item.title}
              padding="p-5"
              className="flex flex-col justify-between gap-3 h-full"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-headline text-title-lg text-light-on-surface">
                  {item.title}
                </span>
                <Badge tone={item.tone}>{item.mentions} mentions</Badge>
              </div>
              <p className="font-body text-body-md text-light-on-surface-variant">
                {item.description}{' '}
                <span className="font-mono text-mono-sm">({item.sample_review_code})</span>
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onInspectAspect(item.aspect)}
                  className="font-label text-label-sm text-light-secondary hover:underline"
                >
                  Inspect {item.aspect} reviews →
                </button>
              </div>
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}
