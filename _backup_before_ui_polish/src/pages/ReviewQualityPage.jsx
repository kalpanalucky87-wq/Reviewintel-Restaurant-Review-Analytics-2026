import React, { useCallback, useEffect, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import {
  fetchQualitySummaryApi,
  getStoredToken,
  updateReviewApi,
} from '../api/client';

export function ReviewQualityPage({ restaurantId }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [examining, setExamining] = useState(null);

  const loadQuality = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setSummary(null);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchQualitySummaryApi(restaurantId);
      setSummary(res);
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    loadQuality();
  }, [loadQuality]);

  const handleResolve = async (record, nextStatus) => {
    try {
      await updateReviewApi(record.db_id, { quality_status: nextStatus });
      await loadQuality();
    } finally {
      setExamining(null);
    }
  };

  if (loading) {
    return (
      <Card>
        <p className="font-body text-body-md text-light-on-surface-variant">
          Running quality checks on reviews...
        </p>
      </Card>
    );
  }

  const totalReviews = summary?.total_reviews ?? 0;
  const records = summary?.records || [];

  if (totalReviews === 0) {
    return (
      <Card>
        <p className="font-body text-body-md text-light-on-surface-variant">
          No reviews available
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card padding="p-5">
          <span className="font-title text-title-md text-light-on-surface-variant block">
            Duplicate Text Matches
          </span>
          <span className="font-headline text-display-lg text-light-on-surface tabular-nums">
            {summary?.duplicate_matches ?? 0}
          </span>
        </Card>
        <Card padding="p-5">
          <span className="font-title text-title-md text-light-on-surface-variant block">
            Short Reviews (&lt;= 4 words)
          </span>
          <span className="font-headline text-display-lg text-neutral-sentiment tabular-nums">
            {summary?.short_generic_flags ?? 0}
          </span>
        </Card>
        <Card padding="p-5">
          <span className="font-title text-title-md text-light-on-surface-variant block">
            Overall Corpus Quality
          </span>
          <span className="font-headline text-display-lg text-positive tabular-nums">
            {(summary?.corpus_quality_pct ?? 100).toFixed(1)}%
          </span>
        </Card>
      </section>

      <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
        <header className="px-5 py-4 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-title-lg text-light-on-surface">
              Flagged Records for Human Examination
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Computed from exact text-normalization and short-review checks across{' '}
              {totalReviews.toLocaleString()} stored reviews.
            </p>
          </div>
          <Badge tone="neutral">{records.length} Flagged</Badge>
        </header>

        {records.length === 0 ? (
          <div className="p-8 text-center font-body text-body-md text-light-on-surface-variant">
            No duplicate or ultra-short reviews flagged for this restaurant.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant bg-light-surface-container-low">
                  <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-light-on-surface-variant">
                    ID
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-light-on-surface-variant">
                    Review Text
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-light-on-surface-variant">
                    Signal
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-light-on-surface-variant">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {records.map((rec) => {
                  const statusTone =
                    rec.status === 'Marked Authentic'
                      ? 'positive'
                      : rec.status === 'Excluded Duplicate'
                      ? 'negative'
                      : 'neutral';
                  return (
                    <tr key={rec.id}>
                      <td className="px-4 py-3.5 font-mono text-mono-sm whitespace-nowrap">
                        {rec.id}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-md text-light-on-surface">
                        {rec.text}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="neutral">{rec.signal}</Badge>
                          {rec.status !== 'Verified' && (
                            <Badge tone={statusTone}>{rec.status}</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => setExamining(rec)}
                          className="px-3 py-1 rounded border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container-low transition-colors duration-state-change"
                        >
                          Examine
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {examining && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-light-primary/40"
          role="dialog"
          aria-modal="true"
          aria-label={`Examine flagged record ${examining.id}`}
        >
          <div className="w-full max-w-lg bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between pb-3 border-b border-light-outline-variant">
              <div className="flex items-center gap-2">
                <span className="font-mono text-mono-sm text-light-on-surface">
                  {examining.id}
                </span>
                <Badge tone="neutral">{examining.signal}</Badge>
              </div>
              <button
                type="button"
                onClick={() => setExamining(null)}
                aria-label="Close examination dialog"
                className="text-light-outline hover:text-light-on-surface"
              >
                <Icon name="close" size={20} />
              </button>
            </div>

            <p className="font-body text-body-md text-light-on-surface">
              &ldquo;{examining.text}&rdquo;
            </p>

            <div className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              <div>
                <strong className="text-light-on-surface">Comparison Target:</strong>{' '}
                <span className="font-mono">{examining.matched_id}</span> ({examining.similarity})
              </div>
              <div>
                <strong className="text-light-on-surface">Note:</strong> {examining.notes}
              </div>
            </div>

            <div className="pt-3 border-t border-light-outline-variant flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleResolve(examining, 'Excluded Duplicate')}
              >
                Exclude Duplicate
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleResolve(examining, 'Marked Authentic')}
              >
                Mark Authentic
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
