import React, { useEffect, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { fetchRecommendationsApi, getStoredToken } from '../api/client';

export function RecommendationsPage({ restaurantId, onInspectAspect }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!getStoredToken() || !restaurantId) {
        setData(null);
        return;
      }
      setLoading(true);
      try {
        const res = await fetchRecommendationsApi(restaurantId);
        if (!cancelled) setData(res);
      } catch {
        if (!cancelled) setData(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  if (loading) {
    return (
      <Card>
        <p className="font-body text-body-md text-light-on-surface-variant">
          Analyzing complaints for recommendations...
        </p>
      </Card>
    );
  }

  const totalReviews = data?.total_reviews ?? 0;
  const items = data?.items || [];

  if (totalReviews === 0) {
    return (
      <Card>
        <p className="font-body text-body-md text-light-on-surface-variant">
          No reviews available
        </p>
      </Card>
    );
  }

  if (items.length === 0) {
    return (
      <Card>
        <p className="font-body text-body-md text-light-on-surface-variant">
          No negative complaint clusters found across {totalReviews} real reviews for{' '}
          {data?.restaurant_name || 'this restaurant'}.
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div
        role="status"
        className="px-4 py-2.5 rounded bg-violet-surface text-on-violet-surface font-mono text-mono-sm flex items-center justify-between"
      >
        <span>
          Evidence-backed improvement areas derived from {totalReviews.toLocaleString()} reviews
          for {data.restaurant_name}.
        </span>
        <span>Real Zomato Data</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {items.map((rec) => (
          <Card key={rec.id} className="flex flex-col justify-between gap-4 h-full">
            <div className="flex flex-col gap-3">
              <header className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-headline text-title-lg text-light-on-surface">
                    {rec.title}
                  </h2>
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                    {rec.supporting_count} negative review(s) · {rec.aspect}
                  </span>
                </div>
                <Badge tone={rec.evidence_tone}>{rec.evidence_badge}</Badge>
              </header>

              <ul className="list-disc pl-5 flex flex-col gap-1.5 font-body text-body-md text-light-on-surface">
                {rec.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>

              <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant font-body text-body-sm text-light-on-surface-variant">
                &ldquo;{rec.quote}&rdquo; —{' '}
                <span className="font-mono text-mono-sm">{rec.quote_id}</span>
              </div>
            </div>

            <footer className="pt-3 border-t border-light-outline-variant flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Grounded in negative review evidence
              </span>
              <Button
                variant="primary"
                size="sm"
                onClick={() => onInspectAspect?.(rec.aspect)}
              >
                Inspect {rec.supporting_count} Reviews
              </Button>
            </footer>
          </Card>
        ))}
      </div>
    </div>
  );
}
